import type { DB } from "../db";
import { audit } from "../db";
import { assertCan } from "../permissions";
import { daysBetween, localDate, nowIso } from "../time";
import { type Actor, UserError } from "./actor";
import { PAYMENT_METHODS, type PaymentMethod } from "./sales";
import { assertDayOpen } from "./daylock";

// Customer balance (khata) = unpaid udhaar on completed bills.
const BALANCE_SQL = `COALESCE((SELECT SUM(s.credit_amount - s.credit_paid) FROM sales s
  WHERE s.customer_id = c.id AND s.status = 'completed'), 0)`;

// SRS FR-24: customer types.
export const CUSTOMER_TYPES = ["regular", "walkin", "contractor", "shopkeeper"] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];

export type CustomerRow = {
  id: number; name: string; phone: string | null; notes: string | null; address: string | null; customer_type: CustomerType;
  is_walkin: number; is_dummy: number;
  balance: number; next_due: string | null;
};

export function listCustomers(db: DB, actor: Actor, opts: { q?: string; withBalanceOnly?: boolean } = {}): CustomerRow[] {
  assertCan(actor.role, "customer.view");
  const where = ["c.is_walkin = 0"];
  const params: (string | number)[] = [];
  if (opts.q?.trim()) {
    where.push("(c.name LIKE ? OR c.phone LIKE ? OR c.address LIKE ?)");
    params.push(`%${opts.q.trim()}%`, `%${opts.q.trim()}%`, `%${opts.q.trim()}%`);
  }
  const rows = db.prepare(
    `SELECT c.*, ${BALANCE_SQL} AS balance,
       (SELECT MIN(s.due_date) FROM sales s WHERE s.customer_id = c.id AND s.status='completed' AND s.credit_amount > s.credit_paid) AS next_due
     FROM customers c WHERE ${where.join(" AND ")} ORDER BY c.name`,
  ).all(...params) as CustomerRow[];
  return opts.withBalanceOnly ? rows.filter((r) => r.balance > 0) : rows;
}

export function createCustomer(
  db: DB, actor: Actor, input: { name: string; phone?: string; notes?: string; address?: string; customerType?: string },
): number {
  assertCan(actor.role, "customer.create");
  if (!input.name?.trim()) throw new UserError("Customer ka naam zaroori hai.");
  const type = (input.customerType?.trim() || "regular") as CustomerType;
  if (!CUSTOMER_TYPES.includes(type)) throw new UserError("Customer type sahi nahi hai.");
  const phone = input.phone?.trim() || null;
  if (phone) {
    const dup = db.prepare("SELECT name FROM customers WHERE phone = ?").get(phone) as { name: string } | undefined;
    if (dup) throw new UserError(`Yeh phone number pehle se "${dup.name}" ka hai.`);
  }
  const r = db.prepare("INSERT INTO customers(name, phone, notes, address, customer_type, created_at) VALUES (?,?,?,?,?,?)")
    .run(input.name.trim(), phone, input.notes?.trim() || null, input.address?.trim() || null, type, nowIso());
  const id = Number(r.lastInsertRowid);
  audit(db, { userId: actor.id, action: "customer.create", target: `customer:${id}`, after: input });
  return id;
}

export type OpenBill = {
  id: number; bill_no: string; local_date: string; due_date: string | null; credit_amount: number; credit_paid: number;
  outstanding: number; age_days: number; overdue: boolean;
};

export function customerKhata(db: DB, actor: Actor, customerId: number, today = localDate()) {
  assertCan(actor.role, "customer.view");
  const customer = db.prepare(`SELECT c.*, ${BALANCE_SQL} AS balance FROM customers c WHERE c.id = ?`).get(customerId) as CustomerRow | undefined;
  if (!customer) return null;
  // SRS 2.1: the customer's udhaar shows Section A and Paints amounts separately, plus the total.
  const bySection = db.prepare(
    `SELECT section, COALESCE(SUM(credit_amount - credit_paid),0) AS amount FROM sales
     WHERE customer_id = ? AND status = 'completed' GROUP BY section`,
  ).all(customerId) as { section: string; amount: number }[];
  const balanceA = bySection.find((r) => r.section === "A")?.amount ?? 0;
  const balanceElectric = bySection.find((r) => r.section === "electric")?.amount ?? 0;
  const balancePaint = bySection.find((r) => r.section === "paint")?.amount ?? 0;
  // SRS PT-04: custom-mixed shades the customer took, for future matching.
  const paintMixes = db.prepare(
    `SELECT s.id AS sale_id, s.bill_no, s.local_date, i.product_name, i.quantity, i.unit, i.mix_note
     FROM sale_items i JOIN sales s ON s.id = i.sale_id
     WHERE s.customer_id = ? AND s.status = 'completed' AND i.mix_note IS NOT NULL ORDER BY s.id DESC LIMIT 50`,
  ).all(customerId) as { sale_id: number; bill_no: string; local_date: string; product_name: string; quantity: number; unit: string; mix_note: string }[];
  const openBills = (db.prepare(
    `SELECT id, bill_no, local_date, due_date, credit_amount, credit_paid FROM sales
     WHERE customer_id = ? AND status = 'completed' AND credit_amount > credit_paid ORDER BY local_date, id`,
  ).all(customerId) as Omit<OpenBill, "outstanding" | "age_days" | "overdue">[]).map((b) => ({
    ...b,
    outstanding: b.credit_amount - b.credit_paid,
    age_days: daysBetween(b.local_date, today),
    overdue: !!b.due_date && b.due_date <= today,
  }));
  const ledger = db.prepare(
    `SELECT * FROM (
       SELECT s.created_at, 'bill' AS kind, s.bill_no AS ref, NULL AS notes, s.credit_amount AS debit, 0 AS credit, s.id AS sale_id
       FROM sales s WHERE s.customer_id = ? AND s.status = 'completed' AND s.credit_amount > 0
       UNION ALL
       SELECT p.created_at, 'payment', p.method, p.notes, 0, p.amount, NULL
       FROM payments p WHERE p.customer_id = ? AND p.kind = 'khata'
       UNION ALL
       SELECT r.created_at, 'return', r.return_no, r.reason, 0, r.udhaar_adjusted, r.sale_id
       FROM customer_returns r WHERE r.customer_id = ? AND r.udhaar_adjusted > 0
     ) ORDER BY created_at`,
  ).all(customerId, customerId, customerId) as { created_at: string; kind: "bill" | "payment" | "return"; ref: string; notes: string | null; debit: number; credit: number; sale_id: number | null }[];
  let running = 0;
  const statement = ledger.map((l) => ({ ...l, balance: (running += l.debit - l.credit) }));
  return { customer, openBills, statement, ageing: ageingBuckets(openBills), balanceA, balanceElectric, balancePaint, paintMixes };
}

export function ageingBuckets(bills: { outstanding: number; age_days: number }[]) {
  const b = { d0_30: 0, d31_60: 0, d61_90: 0, d90plus: 0 };
  for (const x of bills) {
    if (x.age_days <= 30) b.d0_30 += x.outstanding;
    else if (x.age_days <= 60) b.d31_60 += x.outstanding;
    else if (x.age_days <= 90) b.d61_90 += x.outstanding;
    else b.d90plus += x.outstanding;
  }
  return b;
}

/** Record a khata payment and apply it to the oldest unpaid bill first. */
export function receiveCustomerPayment(
  db: DB, actor: Actor,
  input: { customerId: number; amount: number; method: PaymentMethod; notes?: string },
) {
  assertCan(actor.role, "khata.receive_payment");
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new UserError("Raqam sahi nahi hai.");
  if (!PAYMENT_METHODS.includes(input.method)) throw new UserError("Payment method sahi nahi hai.");
  return db.transaction(() => {
    assertDayOpen(db);
    const bills = db.prepare(
      `SELECT id, credit_amount - credit_paid AS outstanding FROM sales
       WHERE customer_id = ? AND status = 'completed' AND credit_amount > credit_paid ORDER BY local_date, id`,
    ).all(input.customerId) as { id: number; outstanding: number }[];
    const totalDue = bills.reduce((s, b) => s + b.outstanding, 0);
    if (totalDue === 0) throw new UserError("Is customer ka koi udhaar baqi nahi hai.");
    if (input.amount > totalDue) throw new UserError("Raqam baqi udhaar se zyada hai.");
    const now = nowIso();
    const paymentId = Number(db.prepare(
      `INSERT INTO payments(created_at, local_date, kind, direction, method, amount, customer_id, user_id, notes)
       VALUES (?,?, 'khata', 'in', ?, ?, ?, ?, ?)`,
    ).run(now, localDate(), input.method, input.amount, input.customerId, actor.id, input.notes?.trim() || null).lastInsertRowid);
    let left = input.amount;
    const allocations: { saleId: number; amount: number }[] = [];
    for (const b of bills) {
      if (left === 0) break;
      const take = Math.min(left, b.outstanding);
      db.prepare("UPDATE sales SET credit_paid = credit_paid + ? WHERE id = ?").run(take, b.id);
      db.prepare("INSERT INTO payment_allocations(payment_id, sale_id, amount) VALUES (?,?,?)").run(paymentId, b.id, take);
      allocations.push({ saleId: b.id, amount: take });
      left -= take;
    }
    audit(db, { userId: actor.id, action: "khata.payment", target: `customer:${input.customerId}`, after: { amount: input.amount, method: input.method, allocations } });
    return { paymentId, allocations, remaining: totalDue - input.amount };
  })();
}

/** "Aaj kis se lena hai": customers with udhaar whose due date is today or earlier. Stays until paid. */
export function dueReminders(db: DB, actor: Actor, today = localDate()) {
  assertCan(actor.role, "customer.view");
  return db.prepare(
    `SELECT c.id, c.name, c.phone, MIN(s.due_date) AS oldest_due, SUM(s.credit_amount - s.credit_paid) AS due_amount, COUNT(*) AS bills
     FROM sales s JOIN customers c ON c.id = s.customer_id
     WHERE s.status = 'completed' AND s.credit_amount > s.credit_paid AND s.due_date <= ?
     GROUP BY c.id ORDER BY oldest_due`,
  ).all(today) as { id: number; name: string; phone: string | null; oldest_due: string; due_amount: number; bills: number }[];
}

/** Edit a customer's details (not the khata). */
export function updateCustomer(
  db: DB, actor: Actor, id: number, input: { name: string; phone?: string; notes?: string; address?: string; customerType?: string },
) {
  assertCan(actor.role, "customer.create");
  if (!input.name?.trim()) throw new UserError("Customer ka naam zaroori hai.");
  const type = (input.customerType?.trim() || "regular") as CustomerType;
  if (!CUSTOMER_TYPES.includes(type)) throw new UserError("Customer type sahi nahi hai.");
  const before = db.prepare("SELECT name, phone, notes, address, customer_type, is_walkin FROM customers WHERE id = ?").get(id) as
    { name: string; phone: string | null; notes: string | null; address: string | null; customer_type: string; is_walkin: number } | undefined;
  if (!before || before.is_walkin) throw new UserError("Customer nahi mila.");
  const phone = input.phone?.trim() || null;
  if (phone) {
    const dup = db.prepare("SELECT name FROM customers WHERE phone = ? AND id <> ?").get(phone, id) as { name: string } | undefined;
    if (dup) throw new UserError(`Yeh phone number pehle se "${dup.name}" ka hai.`);
  }
  db.prepare("UPDATE customers SET name=?, phone=?, notes=?, address=?, customer_type=? WHERE id=?")
    .run(input.name.trim(), phone, input.notes?.trim() || null, input.address?.trim() || null, type, id);
  audit(db, { userId: actor.id, action: "customer.update", target: `customer:${id}`, before, after: { ...input, phone } });
}

/** Adds or changes only the phone number (used on New Bill when udhaar is given to a customer saved without one). */
export function setCustomerPhone(db: DB, actor: Actor, id: number, phone: string) {
  assertCan(actor.role, "customer.create");
  const p = phone?.trim();
  if (!p || p.replace(/\D/g, "").length < 7) throw new UserError("Phone number sahi likhein.");
  const before = db.prepare("SELECT phone, is_walkin FROM customers WHERE id = ?").get(id) as { phone: string | null; is_walkin: number } | undefined;
  if (!before || before.is_walkin) throw new UserError("Customer nahi mila.");
  const dup = db.prepare("SELECT name FROM customers WHERE phone = ? AND id <> ?").get(p, id) as { name: string } | undefined;
  if (dup) throw new UserError(`Yeh phone number pehle se "${dup.name}" ka hai.`);
  db.prepare("UPDATE customers SET phone = ? WHERE id = ?").run(p, id);
  audit(db, { userId: actor.id, action: "customer.update", target: `customer:${id}`, before: { phone: before.phone }, after: { phone: p } });
}
