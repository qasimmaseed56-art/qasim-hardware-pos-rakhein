import type { DB } from "../db";
import { audit } from "../db";
import { assertCan, can } from "../permissions";
import { localDate, nowIso } from "../time";
import { type Actor, UserError } from "./actor";
import { expenseTotals } from "./expenses";
import { isDayClosed } from "./daylock";
import type { Section } from "../sections";

export type SalesSummary = {
  from: string; to: string;
  bills: number; cancelledBills: number;
  subtotal: number; discount: number; netSales: number;
  receivedByMethod: Record<string, number>;   // money in at sale time + khata payments, minus refunds
  udhaarGiven: number; udhaarReceived: number;
  returns: number; returnsCount: number;      // value of goods customers brought back (SRS FR-28)
  salesAfterReturns: number;                  // netSales − returns: what was really sold
  marginPct?: number | null;                  // Owner only. profit ÷ sale after returns, in %
  expenses: number;                           // active expenses (SRS FR-30)
  expensesByCategory: Record<string, number>;
  cost?: number; profit?: number;             // Owner only. profit = sales − returns − (cost − returned cost)
  netProfit?: number;                         // Owner only. profit − expenses (SRS: "after purchase cost and expenses")
  daily: { date: string; bills: number; netSales: number; profit?: number }[];
};

export type { Section } from "../sections";

/**
 * Sales report for a date range. With `section` (SRS section 2 + PT-08) only that section's bills,
 * returns and money are counted; expenses belong to the whole shop, so net profit is only for the full shop.
 */
export function salesSummary(db: DB, actor: Actor, from: string, to: string, section?: Section): SalesSummary {
  assertCan(actor.role, "report.basic");
  const showProfit = can(actor.role, "report.profit");
  const sec = section ? " AND s.section = ?" : "";
  const args = (...a: (string | number)[]) => (section ? [...a, section] : a);
  const agg = db.prepare(
    `SELECT COUNT(*) AS bills, COALESCE(SUM(subtotal),0) AS subtotal, COALESCE(SUM(discount),0) AS discount,
            COALESCE(SUM(total),0) AS net, COALESCE(SUM(credit_amount),0) AS credit
     FROM sales s WHERE status='completed' AND local_date BETWEEN ? AND ?${sec}`,
  ).get(...args(from, to)) as { bills: number; subtotal: number; discount: number; net: number; credit: number };
  const cancelled = (db.prepare(`SELECT COUNT(*) AS c FROM sales s WHERE status='cancelled' AND local_date BETWEEN ? AND ?${sec}`).get(...args(from, to)) as { c: number }).c;

  const receivedByMethod: Record<string, number> = {};
  let udhaarReceived: number;
  if (!section) {
    const pays = db.prepare(
      `SELECT method, SUM(CASE WHEN direction='in' THEN amount ELSE -amount END) AS amt
       FROM payments WHERE local_date BETWEEN ? AND ? GROUP BY method`,
    ).all(from, to) as { method: string; amt: number }[];
    for (const p of pays) receivedByMethod[p.method] = p.amt;
    udhaarReceived = (db.prepare(
      "SELECT COALESCE(SUM(amount),0) AS a FROM payments WHERE kind='khata' AND local_date BETWEEN ? AND ?",
    ).get(from, to) as { a: number }).a;
  } else {
    // Bill money of this section, plus the part of each udhaar payment that went to this section's bills.
    const billPays = db.prepare(
      `SELECT p.method, SUM(CASE WHEN p.direction='in' THEN p.amount ELSE -p.amount END) AS amt
       FROM payments p JOIN sales s ON s.id = p.sale_id WHERE p.kind <> 'khata' AND p.local_date BETWEEN ? AND ?${sec} GROUP BY p.method`,
    ).all(...args(from, to)) as { method: string; amt: number }[];
    const khataPays = db.prepare(
      `SELECT p.method, SUM(a.amount) AS amt FROM payment_allocations a JOIN payments p ON p.id = a.payment_id JOIN sales s ON s.id = a.sale_id
       WHERE p.kind = 'khata' AND p.local_date BETWEEN ? AND ?${sec} GROUP BY p.method`,
    ).all(...args(from, to)) as { method: string; amt: number }[];
    for (const p of [...billPays, ...khataPays]) receivedByMethod[p.method] = (receivedByMethod[p.method] ?? 0) + p.amt;
    udhaarReceived = khataPays.reduce((a, p) => a + p.amt, 0);
  }

  const dailyRows = db.prepare(
    `SELECT s.local_date AS date, COUNT(*) AS bills, SUM(s.total) AS netSales,
            SUM(s.total) - COALESCE(SUM((SELECT ROUND(SUM(i.cost_price * i.quantity)) FROM sale_items i WHERE i.sale_id = s.id)),0) AS profit
     FROM sales s WHERE s.status='completed' AND s.local_date BETWEEN ? AND ?${sec} GROUP BY s.local_date ORDER BY s.local_date`,
  ).all(...args(from, to)) as { date: string; bills: number; netSales: number; profit: number }[];

  // Returns per day, so each day's profit matches the total below.
  const retByDay = new Map((db.prepare(
    `SELECT r.local_date AS d, SUM(r.total - r.cost_total) AS p FROM customer_returns r JOIN sales s ON s.id = r.sale_id
     WHERE r.local_date BETWEEN ? AND ?${sec} GROUP BY r.local_date`,
  ).all(...args(from, to)) as { d: string; p: number }[]).map((r) => [r.d, r.p]));
  for (const d of dailyRows) d.profit -= retByDay.get(d.date) ?? 0;
  const ret = db.prepare(
    `SELECT COUNT(*) AS n, COALESCE(SUM(r.total),0) AS total, COALESCE(SUM(r.cost_total),0) AS cost
     FROM customer_returns r JOIN sales s ON s.id = r.sale_id WHERE r.local_date BETWEEN ? AND ?${sec}`,
  ).get(...args(from, to)) as { n: number; total: number; cost: number };
  const exp = expenseTotals(db, from, to);

  const summary: SalesSummary = {
    from, to, bills: agg.bills, cancelledBills: cancelled, subtotal: agg.subtotal, discount: agg.discount,
    netSales: agg.net, receivedByMethod, udhaarGiven: agg.credit, udhaarReceived,
    returns: ret.total, returnsCount: ret.n, salesAfterReturns: agg.net - ret.total, expenses: exp.total, expensesByCategory: exp.byCategory,
    daily: dailyRows.map((d) => (showProfit ? d : { date: d.date, bills: d.bills, netSales: d.netSales })),
  };
  if (showProfit) {
    const cost = (db.prepare(
      `SELECT COALESCE(ROUND(SUM(i.cost_price * i.quantity)),0) AS c FROM sale_items i JOIN sales s ON s.id = i.sale_id
       WHERE s.status='completed' AND s.local_date BETWEEN ? AND ?${sec}`,
    ).get(...args(from, to)) as { c: number }).c;
    summary.cost = cost;
    // Final profit = selling price - purchase cost - discount (netSales already has discount removed).
    // Goods brought back are taken out of both the sale and the cost.
    summary.profit = agg.net - ret.total - (cost - ret.cost);
    summary.marginPct = summary.salesAfterReturns > 0 ? Math.round((summary.profit / summary.salesAfterReturns) * 1000) / 10 : null;
    if (!section) summary.netProfit = summary.profit - exp.total;
  }
  return summary;
}

/** Cash that should be in the drawer for a day: cash in − cash refunds − cash paid to suppliers − cash expenses. */
export function expectedCash(db: DB, date: string): number {
  const fromCustomers = (db.prepare(
    `SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount ELSE -amount END),0) AS c
     FROM payments WHERE method='cash' AND local_date = ?`,
  ).get(date) as { c: number }).c;
  const toSuppliers = purchaseCashOut(db, date);
  const expenses = expenseTotals(db, date, date, "cash").total;
  return fromCustomers - toSuppliers - expenses;
}

/**
 * Cash out for purchases on a day: cash paid to suppliers + transport the shop paid in cash (FR-12)
 * − cash a supplier paid back after a return (supplier refund).
 */
export function purchaseCashOut(db: DB, date: string): number {
  const sup = (db.prepare("SELECT COALESCE(SUM(amount),0) AS c FROM supplier_payments WHERE method='cash' AND local_date = ?").get(date) as { c: number }).c;
  const refunds = (db.prepare("SELECT COALESCE(SUM(amount),0) AS c FROM supplier_refunds WHERE method='cash' AND local_date = ?").get(date) as { c: number }).c;
  const transport = (db.prepare(
    "SELECT COALESCE(SUM(transport_cost),0) AS c FROM purchases WHERE status='received' AND transport_paid_by='shop' AND transport_method='cash' AND received_date = ?",
  ).get(date) as { c: number }).c;
  return sup + transport - refunds;
}

/** SRS WF-02: the day summary shown on the Day Closing page. */
export function daySummary(db: DB, date: string) {
  const sales = db.prepare(
    "SELECT COUNT(*) AS bills, COALESCE(SUM(total),0) AS total, COALESCE(SUM(credit_amount),0) AS udhaar FROM sales WHERE status='completed' AND local_date = ?",
  ).get(date) as { bills: number; total: number; udhaar: number };
  const sum = (sql: string) => (db.prepare(sql).get(date) as { a: number }).a;
  const cashIn = sum("SELECT COALESCE(SUM(amount),0) AS a FROM payments WHERE method='cash' AND direction='in' AND local_date = ?");
  const cashRefunds = sum("SELECT COALESCE(SUM(amount),0) AS a FROM payments WHERE method='cash' AND direction='out' AND local_date = ?");
  const oldUdhaarReceived = sum("SELECT COALESCE(SUM(amount),0) AS a FROM payments WHERE kind='khata' AND local_date = ?");
  const returns = sum("SELECT COALESCE(SUM(total),0) AS a FROM customer_returns WHERE local_date = ?");
  const supplierCash = purchaseCashOut(db, date);
  const exp = expenseTotals(db, date, date);
  const expCash = expenseTotals(db, date, date, "cash").total;
  return {
    date, bills: sales.bills, totalSale: sales.total, udhaarGiven: sales.udhaar, cashIn, cashRefunds,
    oldUdhaarReceived, returns, supplierCash, expenses: exp.total, expensesCash: expCash,
    expected: cashIn - cashRefunds - supplierCash - expCash,
    closed: isDayClosed(db, date),
    bySection: cashBySection(db, date),
  };
}

/**
 * SRS 2.1 / WF-01: one cash drawer, but day closing shows cash for Hardware, Electric and Paints, and the total.
 * Udhaar payments are split by the bills they paid; supplier payments and expenses are for the whole shop.
 */
export function cashBySection(db: DB, date: string) {
  const part = (section: Section) => {
    const bill = (db.prepare(
      `SELECT COALESCE(SUM(CASE WHEN p.direction='in' THEN p.amount ELSE -p.amount END),0) AS a
       FROM payments p JOIN sales s ON s.id = p.sale_id WHERE p.method='cash' AND p.kind <> 'khata' AND p.local_date = ? AND s.section = ?`,
    ).get(date, section) as { a: number }).a;
    const khata = (db.prepare(
      `SELECT COALESCE(SUM(a.amount),0) AS a FROM payment_allocations a JOIN payments p ON p.id = a.payment_id JOIN sales s ON s.id = a.sale_id
       WHERE p.method='cash' AND p.kind='khata' AND p.local_date = ? AND s.section = ?`,
    ).get(date, section) as { a: number }).a;
    const sale = (db.prepare("SELECT COALESCE(SUM(total),0) AS a FROM sales WHERE status='completed' AND local_date = ? AND section = ?").get(date, section) as { a: number }).a;
    return { cash: bill + khata, sale };
  };
  const a = part("A");
  const electric = part("electric");
  const paint = part("paint");
  const shared = -purchaseCashOut(db, date) - expenseTotals(db, date, date, "cash").total;
  return { A: a, electric, paint, sharedCash: shared, totalCash: a.cash + electric.cash + paint.cash + shared };
}

export function closeDay(db: DB, actor: Actor, input: { countedCash: number; notes?: string; date?: string }) {
  assertCan(actor.role, "day_close.create");
  if (!Number.isInteger(input.countedCash) || input.countedCash < 0) throw new UserError("Gini hui raqam sahi nahi hai.");
  const date = input.date ?? localDate();
  if (isDayClosed(db, date)) throw new UserError("Is din ki closing pehle hi ho chuki hai.");
  const expected = expectedCash(db, date);
  const difference = input.countedCash - expected;
  const id = Number(db.prepare(
    `INSERT INTO day_closings(local_date, expected_cash, counted_cash, difference, notes, user_id, created_at)
     VALUES (?,?,?,?,?,?,?)`,
  ).run(date, expected, input.countedCash, difference, input.notes?.trim() || null, actor.id, nowIso()).lastInsertRowid);
  audit(db, { userId: actor.id, action: "day.close", target: `day_closing:${id}`, after: { date, expected, counted: input.countedCash, difference } });
  return { id, expected, difference };
}

/** SRS WF-03: the Owner reopens a closed day (for a correction), with a reason in the activity log. */
export function reopenDay(db: DB, actor: Actor, date: string, reason: string) {
  assertCan(actor.role, "day_close.reopen");
  if (!reason?.trim()) throw new UserError("Din kholne ki wajah likhna zaroori hai.");
  const r = db.prepare(
    "UPDATE day_closings SET reopened_at = ?, reopened_by = ?, reopen_reason = ? WHERE local_date = ? AND reopened_at IS NULL",
  ).run(nowIso(), actor.id, reason.trim(), date);
  if (!r.changes) throw new UserError("Ye din band nahi hai.");
  audit(db, { userId: actor.id, action: "day.reopen", target: `day:${date}`, reason: reason.trim() });
}

export function listDayClosings(db: DB, actor: Actor) {
  assertCan(actor.role, "day_close.create");
  return db.prepare(
    `SELECT d.*, u.name AS user_name FROM day_closings d JOIN users u ON u.id = d.user_id ORDER BY d.id DESC LIMIT 60`,
  ).all() as {
    id: number; local_date: string; expected_cash: number; counted_cash: number; difference: number; notes: string | null;
    user_name: string; created_at: string; reopened_at: string | null; reopen_reason: string | null;
  }[];
}

export function todaySalesTotal(db: DB): { bills: number; total: number } {
  return db.prepare(
    "SELECT COUNT(*) AS bills, COALESCE(SUM(total),0) AS total FROM sales WHERE status='completed' AND local_date = ?",
  ).get(localDate()) as { bills: number; total: number };
}
