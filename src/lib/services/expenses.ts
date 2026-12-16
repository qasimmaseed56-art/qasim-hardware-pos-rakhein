import type { DB } from "../db";
import { audit } from "../db";
import { assertCan } from "../permissions";
import { localDate, nowIso } from "../time";
import { type Actor, UserError } from "./actor";
import { assertDayOpen } from "./daylock";
import { PAYMENT_METHODS, type PaymentMethod } from "./sales";

// SRS FR-30: daily shop expenses (rent, electricity, transport, tea, repairs ...).
export const EXPENSE_CATEGORIES = ["rent", "electricity", "transport", "tea", "repairs", "salary", "other"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export type ExpenseRow = {
  id: number; created_at: string; local_date: string; category: ExpenseCategory; amount: number; method: PaymentMethod;
  note: string | null; user_name: string; status: "active" | "cancelled"; cancel_reason: string | null;
};

export function addExpense(db: DB, actor: Actor, input: { category: string; amount: number; method?: string; note?: string }): number {
  assertCan(actor.role, "expense.manage");
  const category = input.category as ExpenseCategory;
  if (!EXPENSE_CATEGORIES.includes(category)) throw new UserError("Kharche ki qisam sahi nahi hai.");
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new UserError("Raqam sahi nahi hai.");
  const method = (input.method || "cash") as PaymentMethod;
  if (!PAYMENT_METHODS.includes(method)) throw new UserError("Payment method sahi nahi hai.");
  if (category === "other" && !input.note?.trim()) throw new UserError("\"Doosra\" kharche ke saath note likhein.");
  // Owner's decision (16 Dec 2026): a Cashier's expense always needs a written reason; the Owner sees them separately.
  if (actor.role === "cashier" && (input.note?.trim().length ?? 0) < 3) throw new UserError("Cashier ke kharche ke saath wajah likhna zaroori hai.");
  return db.transaction(() => {
    assertDayOpen(db);
    const id = Number(db.prepare(
      "INSERT INTO expenses(created_at, local_date, category, amount, method, note, user_id) VALUES (?,?,?,?,?,?,?)",
    ).run(nowIso(), localDate(), category, input.amount, method, input.note?.trim() || null, actor.id).lastInsertRowid);
    audit(db, { userId: actor.id, action: "expense.add", target: `expense:${id}`, after: { category, amount: input.amount, method, note: input.note } });
    return id;
  })();
}

/** A wrong entry is cancelled with a reason (never deleted). Only today's open day can be changed. */
export function cancelExpense(db: DB, actor: Actor, id: number, reason: string) {
  assertCan(actor.role, "expense.manage");
  if (!reason?.trim()) throw new UserError("Cancel karne ki wajah likhna zaroori hai.");
  db.transaction(() => {
    const e = db.prepare("SELECT local_date, status FROM expenses WHERE id = ?").get(id) as { local_date: string; status: string } | undefined;
    if (!e) throw new UserError("Kharcha nahi mila.");
    if (e.status === "cancelled") throw new UserError("Ye kharcha pehle hi cancel hai.");
    assertDayOpen(db, e.local_date);
    db.prepare("UPDATE expenses SET status='cancelled', cancel_reason=?, cancelled_by=?, cancelled_at=? WHERE id=?")
      .run(reason.trim(), actor.id, nowIso(), id);
    audit(db, { userId: actor.id, action: "expense.cancel", target: `expense:${id}`, reason: reason.trim() });
  })();
}

export function listExpenses(db: DB, actor: Actor, from: string, to: string): ExpenseRow[] {
  assertCan(actor.role, "expense.manage");
  return db.prepare(
    `SELECT e.id, e.created_at, e.local_date, e.category, e.amount, e.method, e.note, e.status, e.cancel_reason, u.name AS user_name
     FROM expenses e JOIN users u ON u.id = e.user_id WHERE e.local_date BETWEEN ? AND ? ORDER BY e.id DESC`,
  ).all(from, to) as ExpenseRow[];
}

/** Active expenses in a date range, total and per category. Cancelled ones are not counted. */
export function expenseTotals(db: DB, from: string, to: string, method?: PaymentMethod) {
  const rows = db.prepare(
    `SELECT category, SUM(amount) AS amount FROM expenses
     WHERE status='active' AND local_date BETWEEN ? AND ? ${method ? "AND method = ?" : ""} GROUP BY category`,
  ).all(...(method ? [from, to, method] : [from, to])) as { category: ExpenseCategory; amount: number }[];
  const byCategory: Partial<Record<ExpenseCategory, number>> = {};
  for (const r of rows) byCategory[r.category] = r.amount;
  return { total: rows.reduce((s, r) => s + r.amount, 0), byCategory };
}

export type CashierExpenseRow = { id: number; created_at: string; category: ExpenseCategory; amount: number; method: PaymentMethod; note: string | null; user_name: string; status: "active" | "cancelled" };

/** The Cashier's expenses in a date range, listed separately for the Owner in the day report (owner's decision, 16 Dec 2026). */
export function cashierExpenses(db: DB, actor: Actor, from: string, to: string) {
  assertCan(actor.role, "expense.review");
  const rows = db.prepare(
    `SELECT e.id, e.created_at, e.category, e.amount, e.method, e.note, e.status, u.name AS user_name
     FROM expenses e JOIN users u ON u.id = e.user_id WHERE u.role = 'cashier' AND e.local_date BETWEEN ? AND ? ORDER BY e.id`,
  ).all(from, to) as CashierExpenseRow[];
  return { rows, total: rows.filter((r) => r.status === "active").reduce((s, r) => s + r.amount, 0) };
}
