import type { DB } from "../db";
import { audit } from "../db";
import { assertCan, can } from "../permissions";
import { localDate, nowIso } from "../time";
import { type Actor, UserError } from "./actor";

export type SalesSummary = {
  from: string; to: string;
  bills: number; cancelledBills: number;
  subtotal: number; discount: number; netSales: number;
  receivedByMethod: Record<string, number>;   // money in at sale time + khata payments, minus refunds
  udhaarGiven: number; udhaarReceived: number;
  cost?: number; profit?: number;             // Owner only
  daily: { date: string; bills: number; netSales: number; profit?: number }[];
};

export function salesSummary(db: DB, actor: Actor, from: string, to: string): SalesSummary {
  assertCan(actor.role, "report.basic");
  const showProfit = can(actor.role, "report.profit");
  const agg = db.prepare(
    `SELECT COUNT(*) AS bills, COALESCE(SUM(subtotal),0) AS subtotal, COALESCE(SUM(discount),0) AS discount,
            COALESCE(SUM(total),0) AS net, COALESCE(SUM(credit_amount),0) AS credit
     FROM sales WHERE status='completed' AND local_date BETWEEN ? AND ?`,
  ).get(from, to) as { bills: number; subtotal: number; discount: number; net: number; credit: number };
  const cancelled = (db.prepare("SELECT COUNT(*) AS c FROM sales WHERE status='cancelled' AND local_date BETWEEN ? AND ?").get(from, to) as { c: number }).c;

  const pays = db.prepare(
    `SELECT method, SUM(CASE WHEN direction='in' THEN amount ELSE -amount END) AS amt
     FROM payments WHERE local_date BETWEEN ? AND ? GROUP BY method`,
  ).all(from, to) as { method: string; amt: number }[];
  const receivedByMethod: Record<string, number> = {};
  for (const p of pays) receivedByMethod[p.method] = p.amt;
  const udhaarReceived = (db.prepare(
    "SELECT COALESCE(SUM(amount),0) AS a FROM payments WHERE kind='khata' AND local_date BETWEEN ? AND ?",
  ).get(from, to) as { a: number }).a;

  const dailyRows = db.prepare(
    `SELECT s.local_date AS date, COUNT(*) AS bills, SUM(s.total) AS netSales,
            SUM(s.total) - COALESCE(SUM((SELECT ROUND(SUM(i.cost_price * i.quantity)) FROM sale_items i WHERE i.sale_id = s.id)),0) AS profit
     FROM sales s WHERE s.status='completed' AND s.local_date BETWEEN ? AND ? GROUP BY s.local_date ORDER BY s.local_date`,
  ).all(from, to) as { date: string; bills: number; netSales: number; profit: number }[];

  const summary: SalesSummary = {
    from, to, bills: agg.bills, cancelledBills: cancelled, subtotal: agg.subtotal, discount: agg.discount,
    netSales: agg.net, receivedByMethod, udhaarGiven: agg.credit, udhaarReceived,
    daily: dailyRows.map((d) => (showProfit ? d : { date: d.date, bills: d.bills, netSales: d.netSales })),
  };
  if (showProfit) {
    const cost = (db.prepare(
      `SELECT COALESCE(ROUND(SUM(i.cost_price * i.quantity)),0) AS c FROM sale_items i JOIN sales s ON s.id = i.sale_id
       WHERE s.status='completed' AND s.local_date BETWEEN ? AND ?`,
    ).get(from, to) as { c: number }).c;
    summary.cost = cost;
    // Final profit = selling price - purchase cost - discount (netSales already has discount removed).
    summary.profit = agg.net - cost;
  }
  return summary;
}

/** Cash that should be in the drawer for a day: cash in − cash refunds − cash paid to suppliers. */
export function expectedCash(db: DB, date: string): number {
  const fromCustomers = (db.prepare(
    `SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount ELSE -amount END),0) AS c
     FROM payments WHERE method='cash' AND local_date = ?`,
  ).get(date) as { c: number }).c;
  const toSuppliers = (db.prepare(
    "SELECT COALESCE(SUM(amount),0) AS c FROM supplier_payments WHERE method='cash' AND local_date = ?",
  ).get(date) as { c: number }).c;
  return fromCustomers - toSuppliers;
}

export function closeDay(db: DB, actor: Actor, input: { countedCash: number; notes?: string; date?: string }) {
  assertCan(actor.role, "day_close.create");
  if (!Number.isInteger(input.countedCash) || input.countedCash < 0) throw new UserError("Gini hui raqam sahi nahi hai.");
  const date = input.date ?? localDate();
  const expected = expectedCash(db, date);
  const difference = input.countedCash - expected;
  const id = Number(db.prepare(
    `INSERT INTO day_closings(local_date, expected_cash, counted_cash, difference, notes, user_id, created_at)
     VALUES (?,?,?,?,?,?,?)`,
  ).run(date, expected, input.countedCash, difference, input.notes?.trim() || null, actor.id, nowIso()).lastInsertRowid);
  audit(db, { userId: actor.id, action: "day.close", target: `day_closing:${id}`, after: { date, expected, counted: input.countedCash, difference } });
  return { id, expected, difference };
}

export function listDayClosings(db: DB, actor: Actor) {
  assertCan(actor.role, "day_close.create");
  return db.prepare(
    `SELECT d.*, u.name AS user_name FROM day_closings d JOIN users u ON u.id = d.user_id ORDER BY d.id DESC LIMIT 60`,
  ).all() as { id: number; local_date: string; expected_cash: number; counted_cash: number; difference: number; notes: string | null; user_name: string; created_at: string }[];
}

export function todaySalesTotal(db: DB): { bills: number; total: number } {
  return db.prepare(
    "SELECT COUNT(*) AS bills, COALESCE(SUM(total),0) AS total FROM sales WHERE status='completed' AND local_date = ?",
  ).get(localDate()) as { bills: number; total: number };
}
