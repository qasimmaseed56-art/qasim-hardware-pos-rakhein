import type { DB } from "../db";
import { can } from "../permissions";
import { isSection, type Section } from "../sections";
import { localDate } from "../time";
import type { Actor } from "./actor";
import { dueReminders } from "./customers";
import { listSuppliers, totalPayables } from "./purchases";
import { expectedCash } from "./reports";

/**
 * New SRS FR-01..FR-03: the small cards and alerts under the big billing buttons.
 * Each part is only worked out when the logged-in person is allowed to see it (null = hidden).
 */
export function dashboardData(db: DB, actor: Actor, today = localDate()) {
  const role = actor.role;

  // FR-01: today's sale for Section A, Paints and the total; cash that should be in the drawer.
  const sales = can(role, "report.basic")
    ? (() => {
        const rows = db.prepare(
          "SELECT section, COUNT(*) AS bills, COALESCE(SUM(total),0) AS total FROM sales WHERE status='completed' AND local_date = ? GROUP BY section",
        ).all(today) as { section: string; bills: number; total: number }[];
        const get = (s: string) => rows.find((r) => r.section === s) ?? { bills: 0, total: 0 };
        const a = get("A"); const e = get("electric"); const p = get("paint");
        return { A: a.total, electric: e.total, paint: p.total, total: a.total + e.total + p.total, bills: a.bills + e.bills + p.bills };
      })()
    : null;
  const cashInDrawer = can(role, "day_close.create") ? expectedCash(db, today) : null;

  // FR-02: total udhaar still to come from customers; overdue customers.
  const udhaar = can(role, "customer.view")
    ? (() => {
        const t = db.prepare(
          "SELECT COALESCE(SUM(credit_amount - credit_paid),0) AS amount, COUNT(DISTINCT customer_id) AS customers FROM sales WHERE status='completed' AND credit_amount > credit_paid",
        ).get() as { amount: number; customers: number };
        const overdue = dueReminders(db, actor, today);
        return {
          pending: t.amount, customers: t.customers,
          overdueCustomers: overdue.length, overdueAmount: overdue.reduce((s, d) => s + d.due_amount, 0),
          overdueTop: overdue.slice(0, 5),
        };
      })()
    : null;

  // FR-03: low stock (all sections), money owed to suppliers.
  const lowStock = can(role, "product.view")
    ? (() => {
        const per = db.prepare("SELECT section, COUNT(*) AS n FROM products WHERE active = 1 AND quantity <= reorder_level GROUP BY section").all() as { section: string; n: number }[];
        const bySection = { A: 0, electric: 0, paint: 0 } as Record<Section, number>;
        for (const r of per) if (isSection(r.section)) bySection[r.section] = r.n;
        const count = per.reduce((a, r) => a + r.n, 0);
        const top = db.prepare(
          "SELECT id, name, unit, quantity, reorder_level FROM products WHERE active = 1 AND quantity <= reorder_level ORDER BY quantity - reorder_level, name LIMIT 5",
        ).all() as { id: number; name: string; unit: string; quantity: number; reorder_level: number }[];
        return { count, top, bySection };
      })()
    : null;
  const payables = can(role, "purchase.manage")
    ? (() => {
        const owed = listSuppliers(db, actor).filter((s) => s.payable > 0).sort((a, b) => b.payable - a.payable);
        return { total: totalPayables(db, actor), suppliers: owed.length, top: owed.slice(0, 5).map((s) => ({ id: s.id, name: s.name, payable: s.payable })) };
      })()
    : null;

  const openQuotes = can(role, "sale.create")
    ? (db.prepare("SELECT COUNT(*) AS n FROM quotations WHERE status = 'open' AND valid_until >= ?").get(today) as { n: number }).n
    : null;

  return { sales, cashInDrawer, udhaar, lowStock, payables, openQuotes };
}
