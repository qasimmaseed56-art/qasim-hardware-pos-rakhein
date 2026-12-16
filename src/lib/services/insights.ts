import type { DB } from "../db";
import { assertCan, can } from "../permissions";
import { addDays, localDate } from "../time";
import { buildXlsx, type Cell, type Sheet } from "../xlsx";
import type { Actor } from "./actor";
import { shadeSales } from "./paints";
import { salesSummary } from "./reports";
import { SECTION_META, type Section } from "../sections";

// New SRS step 6 (FR-31..FR-36): more reports. All read-only; purchase cost and profit only with "report.profit".

const secSql = (section?: Section) => (section ? " AND s.section = ?" : "");
const secArgs = (section: Section | undefined, ...a: (string | number)[]) => (section ? [...a, section] : a);

export type BestSellingRow = {
  product_id: number; name: string; code: string; unit: string; qty: number; returned: number; bills: number; amount: number; profit?: number;
};

/**
 * Best selling items in a date range, by quantity sold (after returns). Amount is the line price before any bill discount.
 * Profit (Owner) = (sale price − cost) × qty sold − profit on goods brought back.
 */
export function bestSelling(db: DB, actor: Actor, from: string, to: string, section?: Section, limit = 50): BestSellingRow[] {
  assertCan(actor.role, "report.basic");
  const rows = db.prepare(
    `SELECT i.product_id, p.name, p.code, i.unit, SUM(i.quantity) AS sold, COUNT(DISTINCT i.sale_id) AS bills,
            SUM(i.line_total) AS amount, ROUND(SUM((i.sale_price - i.cost_price) * i.quantity)) AS gross_profit
     FROM sale_items i JOIN sales s ON s.id = i.sale_id JOIN products p ON p.id = i.product_id
     WHERE s.status = 'completed' AND s.local_date BETWEEN ? AND ?${secSql(section)}
     GROUP BY i.product_id`,
  ).all(...secArgs(section, from, to)) as { product_id: number; name: string; code: string; unit: string; sold: number; bills: number; amount: number; gross_profit: number }[];
  const ret = new Map((db.prepare(
    `SELECT ri.product_id, SUM(ri.quantity) AS qty, SUM(ri.line_total - ri.cost_total) AS profit
     FROM customer_return_items ri JOIN customer_returns r ON r.id = ri.return_id JOIN sales s ON s.id = r.sale_id
     WHERE s.status = 'completed' AND s.local_date BETWEEN ? AND ?${secSql(section)} GROUP BY ri.product_id`,
  ).all(...secArgs(section, from, to)) as { product_id: number; qty: number; profit: number }[]).map((r) => [r.product_id, r]));
  const showProfit = can(actor.role, "report.profit");
  return rows
    .map((r) => {
      const back = ret.get(r.product_id);
      const qty = round3(r.sold - (back?.qty ?? 0));
      const row: BestSellingRow = { product_id: r.product_id, name: r.name, code: r.code, unit: r.unit, qty, returned: round3(back?.qty ?? 0), bills: r.bills, amount: r.amount };
      if (showProfit) row.profit = r.gross_profit - (back?.profit ?? 0);
      return row;
    })
    .filter((r) => r.qty > 0)
    .sort((a, b) => b.qty - a.qty || b.amount - a.amount || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export type SlowStockRow = { id: number; name: string; code: string; unit: string; quantity: number; last_sold: string | null; days_idle: number | null; stock_value?: number };

/** Items with stock that did not sell in the last `days` days (or never), oldest first. Stock value at cost for the Owner. */
export function slowStock(db: DB, actor: Actor, days = 60, section?: Section, today = localDate()): SlowStockRow[] {
  assertCan(actor.role, "report.basic");
  const since = addDays(today, -days);
  const rows = db.prepare(
    `SELECT p.id, p.name, p.code, p.unit, p.quantity, p.purchase_price,
            (SELECT MAX(s.local_date) FROM sale_items i JOIN sales s ON s.id = i.sale_id WHERE i.product_id = p.id AND s.status = 'completed') AS last_sold
     FROM products p WHERE p.active = 1 AND p.quantity > 0${section ? " AND p.section = ?" : ""}`,
  ).all(...(section ? [section] : [])) as { id: number; name: string; code: string; unit: string; quantity: number; purchase_price: number; last_sold: string | null }[];
  // Money stuck in stock is a part of Total Mall, so it follows total_mall.view (Owner only), not product.view_cost.
  const showCost = can(actor.role, "total_mall.view");
  return rows
    .filter((r) => !r.last_sold || r.last_sold < since)
    .map((r) => {
      const row: SlowStockRow = {
        id: r.id, name: r.name, code: r.code, unit: r.unit, quantity: r.quantity, last_sold: r.last_sold,
        days_idle: r.last_sold ? daysBetween(r.last_sold, today) : null,
      };
      if (showCost) row.stock_value = Math.round(r.purchase_price * r.quantity);
      return row;
    })
    .sort((a, b) => (b.days_idle ?? Infinity) - (a.days_idle ?? Infinity) || (b.stock_value ?? 0) - (a.stock_value ?? 0) || a.name.localeCompare(b.name));
}

export type CashierRow = { user_id: number; name: string; bills: number; net_sales: number; discount: number; udhaar: number; cancelled: number; returns: number };

/** Work done by each login in a date range: bills, sales, discount given, udhaar given, cancelled bills, returns taken. */
export function cashierReport(db: DB, actor: Actor, from: string, to: string, section?: Section): CashierRow[] {
  assertCan(actor.role, "report.profit");
  const sales = db.prepare(
    `SELECT u.id AS user_id, u.name,
            SUM(CASE WHEN s.status = 'completed' THEN 1 ELSE 0 END) AS bills,
            COALESCE(SUM(CASE WHEN s.status = 'completed' THEN s.total END), 0) AS net_sales,
            COALESCE(SUM(CASE WHEN s.status = 'completed' THEN s.discount END), 0) AS discount,
            COALESCE(SUM(CASE WHEN s.status = 'completed' THEN s.credit_amount END), 0) AS udhaar,
            SUM(CASE WHEN s.status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled
     FROM sales s JOIN users u ON u.id = s.user_id
     WHERE s.local_date BETWEEN ? AND ?${secSql(section)} GROUP BY u.id`,
  ).all(...secArgs(section, from, to)) as Omit<CashierRow, "returns">[];
  const returns = new Map((db.prepare(
    `SELECT r.user_id, SUM(r.total) AS t FROM customer_returns r JOIN sales s ON s.id = r.sale_id
     WHERE r.local_date BETWEEN ? AND ?${secSql(section)} GROUP BY r.user_id`,
  ).all(...secArgs(section, from, to)) as { user_id: number; t: number }[]).map((r) => [r.user_id, r.t]));
  const out = sales.map((r) => ({ ...r, returns: returns.get(r.user_id) ?? 0 }));
  for (const [uid, t] of returns) {
    if (!out.some((r) => r.user_id === uid)) {
      const u = db.prepare("SELECT name FROM users WHERE id = ?").get(uid) as { name: string } | undefined;
      out.push({ user_id: uid, name: u?.name ?? "?", bills: 0, net_sales: 0, discount: 0, udhaar: 0, cancelled: 0, returns: t });
    }
  }
  return out.sort((a, b) => b.net_sales - a.net_sales);
}

/** Expenses per category and per day in a date range (active ones only). */
export function expenseReport(db: DB, actor: Actor, from: string, to: string) {
  assertCan(actor.role, "report.basic");
  const byCategory = db.prepare(
    `SELECT category, COUNT(*) AS n, SUM(amount) AS amount FROM expenses WHERE status = 'active' AND local_date BETWEEN ? AND ?
     GROUP BY category ORDER BY amount DESC`,
  ).all(from, to) as { category: string; n: number; amount: number }[];
  const byDay = db.prepare(
    `SELECT local_date AS date, SUM(amount) AS amount FROM expenses WHERE status = 'active' AND local_date BETWEEN ? AND ?
     GROUP BY local_date ORDER BY local_date`,
  ).all(from, to) as { date: string; amount: number }[];
  return { byCategory, byDay, total: byCategory.reduce((s, r) => s + r.amount, 0) };
}

function round3(n: number) {
  return Math.round(n * 1000) / 1000;
}

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000);
}

const rs = (paisa: number | null | undefined) => (paisa == null ? null : Math.round(paisa) / 100);

/**
 * FR-34: the report on screen as an Excel file (money in rupees as numbers). Cost and profit columns
 * only for a login that may see profit; the cashier sheet is Owner only, like on screen.
 */
export function reportSheets(db: DB, actor: Actor, from: string, to: string, section: Section | undefined, slowDays: number): Sheet[] {
  assertCan(actor.role, "report.basic");
  const profit = can(actor.role, "report.profit");
  const r = salesSummary(db, actor, from, to, section);
  const where = section ? SECTION_META[section].excelName : "Whole shop";
  const summaryRows: Cell[][] = [
    ["From", from], ["To", to], ["Section", where],
    ["Bills", r.bills], ["Cancelled bills", r.cancelledBills],
    ["Gross sales (Rs)", rs(r.subtotal)], ["Discount (Rs)", rs(r.discount)], ["Net sales (Rs)", rs(r.netSales)],
    ["Udhaar given (Rs)", rs(r.udhaarGiven)], ["Udhaar received (Rs)", rs(r.udhaarReceived)],
    ["Returns (Rs)", rs(r.returns)], ["Sale after returns (Rs)", rs(r.salesAfterReturns)],
  ];
  if (!section) summaryRows.push(["Expenses (Rs)", rs(r.expenses)]);
  if (profit) {
    summaryRows.push(["Cost of goods sold (Rs)", rs(r.cost)], ["Profit after returns (Rs)", rs(r.profit)], ["Margin after returns (%)", r.marginPct ?? null]);
    if (!section) summaryRows.push(["Net profit after expenses (Rs)", rs(r.netProfit)]);
  }
  for (const [m, v] of Object.entries(r.receivedByMethod)) summaryRows.push([`Money received: ${m} (Rs)`, rs(v)]);

  const sheets: Sheet[] = [
    { name: "Summary", header: ["Item", "Value"], rows: summaryRows, widths: [34, 20] },
    {
      name: "Day by day",
      header: ["Date", "Bills", "Net sales (Rs)", ...(profit ? ["Profit (Rs)"] : [])],
      rows: r.daily.map((d) => [d.date, d.bills, rs(d.netSales), ...(profit ? [rs(d.profit)] : [])]),
    },
    {
      name: "Best selling",
      header: ["#", "Code", "Product", "Unit", "Qty sold (after returns)", "Qty returned", "Bills", "Amount before bill discount (Rs)", ...(profit ? ["Profit (Rs)"] : [])],
      rows: bestSelling(db, actor, from, to, section, 1000).map((b, i) => [
        i + 1, b.code, b.name, b.unit, b.qty, b.returned, b.bills, rs(b.amount), ...(profit ? [rs(b.profit)] : []),
      ]),
    },
  ];
  const slow = slowStock(db, actor, slowDays, section);
  const withValue = slow.some((x) => x.stock_value !== undefined);
  sheets.push({
    name: `Slow stock ${slowDays} days`,
    header: ["Code", "Product", "Unit", "Stock", "Last sold", "Days since sold", ...(withValue ? ["Stock value at cost (Rs)"] : [])],
    rows: slow.map((x) => [x.code, x.name, x.unit, x.quantity, x.last_sold ?? "Never", x.days_idle, ...(withValue ? [rs(x.stock_value)] : [])]),
  });
  if (!section) {
    const exp = expenseReport(db, actor, from, to);
    sheets.push({ name: "Expenses", header: ["Category", "Entries", "Amount (Rs)"], rows: exp.byCategory.map((c) => [c.category, c.n, rs(c.amount)]) });
  }
  if (profit) {
    sheets.push({
      name: "Per login",
      header: ["User", "Bills", "Net sales (Rs)", "Discount given (Rs)", "Udhaar given (Rs)", "Cancelled bills", "Returns taken (Rs)"],
      rows: cashierReport(db, actor, from, to, section).map((c) => [c.name, c.bills, rs(c.net_sales), rs(c.discount), rs(c.udhaar), c.cancelled, rs(c.returns)]),
    });
  }
  if (!section || section === "paint") {
    const sh = shadeSales(db, actor, from, to);
    sheets.push({
      name: "Paint shades",
      header: ["Brand", "Shade name", "Shade code", "Qty", "Bills", "Amount (Rs)"],
      rows: sh.shades.map((x) => [x.brand, x.shade_name, x.shade_code, x.qty, x.bills, rs(x.amount)]),
    });
  }
  return sheets;
}

export function reportExcel(db: DB, actor: Actor, from: string, to: string, section: Section | undefined, slowDays: number): Buffer {
  return buildXlsx(reportSheets(db, actor, from, to, section, slowDays));
}
