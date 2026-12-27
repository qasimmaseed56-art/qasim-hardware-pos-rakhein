import type { DB } from "../db";
import { assertCan, can } from "../permissions";
import { isSection, type Section } from "../sections";
import { addDays, localDate } from "../time";
import type { Actor } from "./actor";
import { dueReminders } from "./customers";
import { listSuppliers, totalPayables } from "./purchases";
import { bestSelling } from "./insights";
import { expectedCash, salesSummary } from "./reports";
import { belowZeroSales } from "./sales";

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
  const lowStock = can(role, "stock.browse")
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

  // Owner: items sold below zero stock that still need a stock correction.
  const belowZero = can(role, "stock.adjust")
    ? new Set(belowZeroSales(db, actor).filter((r) => r.stockNow < 0).map((r) => r.productId)).size
    : null;

  return { sales, cashInDrawer, udhaar, lowStock, payables, openQuotes, belowZero };
}

// ---------- Charts on the Owner and Cashier dashboards (owner's request, 15 Dec 2026) ----------

export type DayPoint = { date: string; sales: number; bills: number; profit?: number };

/** Sale of each of the last `days` days (today last), days with no sale included as 0. Profit only for the Owner. */
export function salesByDay(db: DB, actor: Actor, days = 14, today = localDate()): DayPoint[] {
  assertCan(actor.role, "report.basic");
  const from = addDays(today, -(days - 1));
  const s = salesSummary(db, actor, from, today);
  const byDate = new Map(s.daily.map((d) => [d.date, d]));
  const out: DayPoint[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    const d = byDate.get(date);
    const p: DayPoint = { date, sales: d?.netSales ?? 0, bills: d?.bills ?? 0 };
    if (can(actor.role, "report.profit")) p.profit = d?.profit ?? 0;
    out.push(p);
  }
  return out;
}

/** How the money of the last `days` days came in: each payment method, plus the udhaar given on bills. */
export function moneyMix(db: DB, actor: Actor, days = 7, today = localDate()) {
  assertCan(actor.role, "report.basic");
  const s = salesSummary(db, actor, addDays(today, -(days - 1)), today);
  const methods = (["cash", "easypaisa", "jazzcash", "bank", "card"] as const)
    .map((m) => ({ key: m as string, amount: Math.max(0, s.receivedByMethod[m] ?? 0) }));
  return [...methods, { key: "udhaar", amount: s.udhaarGiven }].filter((r) => r.amount > 0);
}

/** Top items of the last `days` days by amount sold. */
export function topItems(db: DB, actor: Actor, days = 7, limit = 5, today = localDate()) {
  return bestSelling(db, actor, addDays(today, -(days - 1)), today, undefined, 500)
    .sort((a, b) => b.amount - a.amount)
    .slice(0, limit)
    .map((r) => ({ id: r.product_id, name: r.name, amount: r.amount, qty: r.qty, unit: r.unit }));
}

/** This month so far (Owner): sale, profit after returns, expenses and what is left. */
export function monthSoFar(db: DB, actor: Actor, today = localDate()) {
  assertCan(actor.role, "report.profit");
  const s = salesSummary(db, actor, today.slice(0, 8) + "01", today);
  return { sales: s.netSales, profit: s.profit ?? 0, expenses: s.expenses, netProfit: s.netProfit ?? 0, bills: s.bills };
}

/** Pakistan time is UTC+5 all year, so the shop hour of a bill is its UTC hour + 5. */
const shopHour = (iso: string) => (new Date(iso).getUTCHours() + 5) % 24;

/** Cashier's own day: bills they made today, money they took, udhaar they gave, sale per hour, latest bills. */
export function myDay(db: DB, actor: Actor, today = localDate()) {
  assertCan(actor.role, "sale.view");
  const bills = db.prepare(
    `SELECT s.id, s.bill_no, s.created_at, s.total, s.paid_amount, s.credit_amount, s.section, s.status, c.name AS customer_name
     FROM sales s JOIN customers c ON c.id = s.customer_id WHERE s.user_id = ? AND s.local_date = ? ORDER BY s.id DESC`,
  ).all(actor.id, today) as { id: number; bill_no: string; created_at: string; total: number; paid_amount: number; credit_amount: number; section: Section; status: string; customer_name: string }[];
  const done = bills.filter((b) => b.status === "completed");
  const hours = new Map<number, { sales: number; bills: number }>();
  for (const b of done) {
    const h = shopHour(b.created_at);
    const v = hours.get(h) ?? { sales: 0, bills: 0 };
    v.sales += b.total; v.bills += 1;
    hours.set(h, v);
  }
  // Shop hours shown: 9 AM to 9 PM, wider if a bill was made outside them.
  const used = [...hours.keys()];
  const start = Math.min(9, ...used), end = Math.max(21, ...used);
  const byHour = [];
  for (let h = start; h <= end; h++) byHour.push({ hour: h, ...(hours.get(h) ?? { sales: 0, bills: 0 }) });
  const cash = (db.prepare(
    `SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount ELSE -amount END),0) AS c FROM payments WHERE user_id = ? AND local_date = ?`,
  ).get(actor.id, today) as { c: number }).c;
  return {
    bills: done.length,
    sales: done.reduce((a, b) => a + b.total, 0),
    udhaar: done.reduce((a, b) => a + b.credit_amount, 0),
    received: cash,
    byHour,
    recent: bills.slice(0, 8),
  };
}

/** Owner: today's details next to yesterday's (owner's request: "details bhi dalo jo zaroori hon"). */
export function todayDetails(db: DB, actor: Actor, today = localDate()) {
  assertCan(actor.role, "report.profit");
  const yesterday = addDays(today, -1);
  const day = (d: string) => db.prepare(
    `SELECT COUNT(*) AS bills, COALESCE(SUM(total),0) AS sales, COALESCE(SUM(discount),0) AS discount, COALESCE(SUM(credit_amount),0) AS udhaar
     FROM sales WHERE status='completed' AND local_date = ?`,
  ).get(d) as { bills: number; sales: number; discount: number; udhaar: number };
  const t = day(today), y = day(yesterday);
  const collected = (db.prepare("SELECT COALESCE(SUM(amount),0) AS a FROM payments WHERE kind='khata' AND local_date = ?").get(today) as { a: number }).a;
  const returns = (db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS a FROM customer_returns WHERE local_date = ?").get(today) as { n: number; a: number });
  // Bills cancelled or edited today (Pakistan time = UTC + 5).
  const cancelled = (db.prepare("SELECT COUNT(*) AS n FROM sales WHERE status='cancelled' AND date(cancelled_at, '+5 hours') = ?").get(today) as { n: number }).n;
  const byLogin = db.prepare(
    `SELECT u.id, u.name, u.role, COUNT(s.id) AS bills, COALESCE(SUM(s.total),0) AS sales
     FROM users u LEFT JOIN sales s ON s.user_id = u.id AND s.status='completed' AND s.local_date = ?
     WHERE u.active = 1 GROUP BY u.id ORDER BY sales DESC, u.id`,
  ).all(today) as { id: number; name: string; role: string; bills: number; sales: number }[];
  return {
    sales: t.sales, bills: t.bills, avgBill: t.bills ? Math.round(t.sales / t.bills) : 0,
    yesterdaySales: y.sales, yesterdayBills: y.bills, yesterdayAvg: y.bills ? Math.round(y.sales / y.bills) : 0,
    discount: t.discount, udhaarGiven: t.udhaar, udhaarCollected: collected,
    returns: returns.a, returnsCount: returns.n, cancelled, byLogin,
  };
}

export type MoneyMove = {
  key: string; at: string; dir: "in" | "out" | "due"; amount: number; method: string | null; who: string | null;
  kind: "bill" | "khata" | "refund" | "expense" | "supplier" | "supplierRefund" | "transport"; ref: string | null; id: number | null;
};

/**
 * Today's money for the dashboard, latest first: bills, udhaar collected, money given back, expenses and suppliers.
 * Udhaar given on a bill is its own line ("due"), because no money moved. Each login sees only what it may see
 * elsewhere: supplier money needs purchase.manage, other logins' expenses need expense.review.
 */
export function moneyMoves(db: DB, actor: Actor, today = localDate(), limit = 60): MoneyMove[] {
  assertCan(actor.role, "report.basic");
  const all = (sql: string, ...p: (string | number)[]) => db.prepare(sql).all(...p) as MoneyMove[];
  const rows = [
    // A split payment is one line.
    ...all(`SELECT 'b' || s.id AS key, MAX(p.created_at) AS at, 'in' AS dir, SUM(p.amount) AS amount,
              CASE WHEN COUNT(DISTINCT p.method) = 1 THEN MAX(p.method) END AS method, c.name AS who, 'bill' AS kind, s.bill_no AS ref, s.id AS id
            FROM payments p JOIN sales s ON s.id = p.sale_id JOIN customers c ON c.id = s.customer_id
            WHERE p.kind = 'sale' AND p.direction = 'in' AND p.local_date = ? GROUP BY s.id`, today),
    ...all(`SELECT 'd' || s.id AS key, s.created_at AS at, 'due' AS dir, s.credit_amount AS amount, NULL AS method, c.name AS who, 'bill' AS kind, s.bill_no AS ref, s.id AS id
            FROM sales s JOIN customers c ON c.id = s.customer_id WHERE s.status = 'completed' AND s.credit_amount > 0 AND s.local_date = ?`, today),
    ...all(`SELECT 'k' || p.id AS key, p.created_at AS at, 'in' AS dir, p.amount, p.method, c.name AS who, 'khata' AS kind, NULL AS ref, p.customer_id AS id
            FROM payments p LEFT JOIN customers c ON c.id = p.customer_id WHERE p.kind = 'khata' AND p.direction = 'in' AND p.local_date = ?`, today),
    ...all(`SELECT 'r' || p.id AS key, p.created_at AS at, 'out' AS dir, p.amount, p.method, c.name AS who, 'refund' AS kind, s.bill_no AS ref, s.id AS id
            FROM payments p LEFT JOIN sales s ON s.id = p.sale_id LEFT JOIN customers c ON c.id = p.customer_id WHERE p.direction = 'out' AND p.local_date = ?`, today),
    ...(can(actor.role, "expense.manage")
      ? all(`SELECT 'e' || id AS key, created_at AS at, 'out' AS dir, amount, method, category AS who, 'expense' AS kind, NULL AS ref, NULL AS id
             FROM expenses WHERE status = 'active' AND local_date = ? AND (? = 1 OR user_id = ?)`, today, can(actor.role, "expense.review") ? 1 : 0, actor.id)
      : []),
    ...(can(actor.role, "purchase.manage") ? [
      ...all(`SELECT 's' || p.id AS key, p.created_at AS at, 'out' AS dir, p.amount, p.method, s.name AS who, 'supplier' AS kind, NULL AS ref, s.id AS id
              FROM supplier_payments p JOIN suppliers s ON s.id = p.supplier_id WHERE p.local_date = ?`, today),
      ...all(`SELECT 'f' || p.id AS key, p.created_at AS at, 'in' AS dir, p.amount, p.method, s.name AS who, 'supplierRefund' AS kind, NULL AS ref, s.id AS id
              FROM supplier_refunds p JOIN suppliers s ON s.id = p.supplier_id WHERE p.local_date = ?`, today),
      ...all(`SELECT 't' || p.id AS key, p.received_at AS at, 'out' AS dir, p.transport_cost AS amount, p.transport_method AS method, s.name AS who, 'transport' AS kind, p.purchase_no AS ref, p.id AS id
              FROM purchases p JOIN suppliers s ON s.id = p.supplier_id
              WHERE p.status = 'received' AND p.transport_paid_by = 'shop' AND p.transport_cost > 0 AND p.received_date = ?`, today),
    ] : []),
  ];
  return rows.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)).slice(0, limit);
}
