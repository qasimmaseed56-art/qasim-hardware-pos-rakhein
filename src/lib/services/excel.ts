import type { DB } from "../db";
import { assertCan } from "../permissions";
import { buildXlsx, type Sheet } from "../xlsx";
import type { Actor } from "./actor";
import { cashBySection } from "./reports";
import { parseSection, SECTION_META } from "../sections";

// New SRS 6.1: the Excel sheets saved on Google Drive (and downloadable by the Owner, DT-02 / DT-08).
// Money is in rupees (numbers, so Excel can add them up). Everything here is read-only.

const rs = (paisa: number | null | undefined) => (paisa == null ? null : Math.round(paisa) / 100);

export function shopSheets(db: DB): Sheet[] {
  type P = Record<string, string | number | null>;
  const products = db.prepare("SELECT * FROM products WHERE is_custom = 0 ORDER BY section, category, name").all() as P[];
  const stockA: Sheet = {
    name: "Stock - Hardware & Sanitary",
    header: ["Code", "Name", "Brand", "Size", "Category", "Unit", "Quantity", "Reorder level", "Purchase price (Rs)", "Sale price (Rs)", "Stock value at cost (Rs)", "Barcode", "Active"],
    rows: products.filter((p) => p.section !== "paint" && p.section !== "electric").map((p) => [
      p.code, p.name, p.brand, p.size, p.category, p.unit, p.quantity, p.reorder_level, rs(p.purchase_price as number), rs(p.sale_price as number),
      rs(Math.round((p.purchase_price as number) * (p.quantity as number))), p.barcode, p.active ? "Yes" : "No",
    ]),
  };
  const stockElectric: Sheet = {
    name: "Stock - Electric",
    header: stockA.header,
    rows: products.filter((p) => p.section === "electric").map((p) => [
      p.code, p.name, p.brand, p.size, p.category, p.unit, p.quantity, p.reorder_level, rs(p.purchase_price as number), rs(p.sale_price as number),
      rs(Math.round((p.purchase_price as number) * (p.quantity as number))), p.barcode, p.active ? "Yes" : "No",
    ]),
  };
  const stockPaint: Sheet = {
    name: "Stock - Paints",
    header: ["Code", "Name", "Brand", "Paint type", "Shade name", "Shade code", "Colour", "Finish", "Pack size", "Unit", "Quantity", "Reorder level",
      "Purchase price (Rs)", "Sale price (Rs)", "Base", "Batch no.", "Expiry", "Active"],
    rows: products.filter((p) => p.section === "paint").map((p) => [
      p.code, p.name, p.brand, p.paint_type, p.shade_name, p.shade_code, p.shade_color, p.finish, p.size, p.unit, p.quantity, p.reorder_level,
      rs(p.purchase_price as number), rs(p.sale_price as number), p.base, p.batch_no, p.expiry_date, p.active ? "Yes" : "No",
    ]),
  };

  const sales = db.prepare(
    `SELECT s.*, c.name AS customer_name, u.name AS user_name,
       (SELECT GROUP_CONCAT(i.product_name || ' x ' || i.quantity, '; ') FROM sale_items i WHERE i.sale_id = s.id) AS items,
       (SELECT GROUP_CONCAT(DISTINCT p.method) FROM payments p WHERE p.sale_id = s.id AND p.kind = 'sale') AS methods,
       (SELECT COALESCE(SUM(r.total),0) FROM customer_returns r WHERE r.sale_id = s.id) AS returned
     FROM sales s JOIN customers c ON c.id = s.customer_id JOIN users u ON u.id = s.user_id ORDER BY s.id`,
  ).all() as P[];
  const salesSheet: Sheet = {
    name: "Sales",
    header: ["Bill no.", "Date", "Section", "Customer", "Items", "Subtotal (Rs)", "Discount (Rs)", "Total (Rs)", "Paid at sale (Rs)", "Udhaar (Rs)",
      "Udhaar paid later (Rs)", "Returned (Rs)", "Payment type", "Status", "Cancel reason", "Made by"],
    rows: sales.map((s) => [
      s.bill_no, s.local_date, SECTION_META[parseSection(s.section, "A")].excelName, s.customer_name, s.items, rs(s.subtotal as number), rs(s.discount as number),
      rs(s.total as number), rs(s.paid_amount as number), rs(s.credit_amount as number), rs(s.credit_paid as number), rs(s.returned as number),
      s.methods, s.status, s.cancel_reason, s.user_name,
    ]),
  };

  const purchases = db.prepare(
    `SELECT p.*, s.name AS supplier_name,
       (SELECT GROUP_CONCAT(i.product_name || ' x ' || i.quantity, '; ') FROM purchase_items i WHERE i.purchase_id = p.id) AS items
     FROM purchases p JOIN suppliers s ON s.id = p.supplier_id ORDER BY p.id`,
  ).all() as P[];
  const payments = db.prepare(
    `SELECT sp.*, s.name AS supplier_name FROM supplier_payments sp JOIN suppliers s ON s.id = sp.supplier_id ORDER BY sp.id`,
  ).all() as P[];
  const returns = db.prepare(
    `SELECT r.*, s.name AS supplier_name FROM supplier_returns r JOIN suppliers s ON s.id = r.supplier_id ORDER BY r.id`,
  ).all() as P[];
  const refunds = db.prepare(
    `SELECT rf.*, s.name AS supplier_name FROM supplier_refunds rf JOIN suppliers s ON s.id = rf.supplier_id ORDER BY rf.id`,
  ).all() as P[];
  const purchaseSheet: Sheet = {
    name: "Purchases",
    header: ["Type", "No.", "Date", "Supplier", "Items / note", "Amount (Rs)", "Status", "Invoice no.", "Payment type"],
    rows: [
      ...purchases.map((p) => ["Purchase", p.purchase_no, p.received_date ?? p.order_date, p.supplier_name, p.items, rs(p.total as number), p.status, p.invoice_no, null]),
      ...payments.map((p) => ["Payment", `PAY-${p.id}`, p.local_date, p.supplier_name, p.notes, rs(p.amount as number), "paid", null, p.method]),
      ...returns.map((r) => ["Return to supplier", r.return_no, r.local_date, r.supplier_name, r.reason, rs(r.total as number), "returned", null, null]),
      ...refunds.map((r) => ["Refund from supplier", `REF-${r.id}`, r.local_date, r.supplier_name, r.notes, rs(r.amount as number), "received", null, r.method]),
    ].sort((a, b) => String(a[2]).localeCompare(String(b[2]))),
  };

  const customers = db.prepare(
    `SELECT c.*,
       COALESCE((SELECT SUM(s.credit_amount - s.credit_paid) FROM sales s WHERE s.customer_id = c.id AND s.status='completed'), 0) AS balance,
       COALESCE((SELECT SUM(s.credit_amount - s.credit_paid) FROM sales s WHERE s.customer_id = c.id AND s.status='completed' AND s.section='paint'), 0) AS balance_paint,
       COALESCE((SELECT SUM(s.credit_amount - s.credit_paid) FROM sales s WHERE s.customer_id = c.id AND s.status='completed' AND s.section='electric'), 0) AS balance_electric,
       (SELECT MIN(s.due_date) FROM sales s WHERE s.customer_id = c.id AND s.status='completed' AND s.credit_amount > s.credit_paid) AS next_due,
       (SELECT MAX(s.local_date) FROM sales s WHERE s.customer_id = c.id) AS last_bill
     FROM customers c WHERE c.is_walkin = 0 ORDER BY balance DESC, c.name`,
  ).all() as P[];
  const customerSheet: Sheet = {
    name: "Customers & Udhaar",
    header: ["Name", "Phone", "Type", "Address", "Udhaar total (Rs)", "Hardware (Rs)", "Electric (Rs)", "Paints (Rs)", "Next due date", "Last bill", "Notes"],
    rows: customers.map((c) => [
      c.name, c.phone, c.customer_type, c.address, rs(c.balance as number), rs((c.balance as number) - (c.balance_paint as number) - (c.balance_electric as number)), rs(c.balance_electric as number), rs(c.balance_paint as number),
      c.next_due, c.last_bill, c.notes,
    ]),
  };

  const suppliers = db.prepare(
    `SELECT s.*,
       COALESCE((SELECT SUM(p.total) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'received'), 0) AS bought,
       COALESCE((SELECT SUM(sp.amount) FROM supplier_payments sp WHERE sp.supplier_id = s.id), 0) AS paid,
       COALESCE((SELECT SUM(r.total) FROM supplier_returns r WHERE r.supplier_id = s.id), 0) AS returned,
       COALESCE((SELECT SUM(rf.amount) FROM supplier_refunds rf WHERE rf.supplier_id = s.id), 0) AS refunded
     FROM suppliers s ORDER BY s.name`,
  ).all() as P[];
  const supplierSheet: Sheet = {
    name: "Suppliers & Payables",
    header: ["Name", "Phone", "Purchases (Rs)", "Paid (Rs)", "Returned (Rs)", "Refund received (Rs)", "Still to pay (Rs)", "To get from supplier (Rs)", "Active", "Notes"],
    rows: suppliers.map((s) => {
      const balance = (s.bought as number) - (s.paid as number) - (s.returned as number) + (s.refunded as number);
      return [s.name, s.phone, rs(s.bought as number), rs(s.paid as number), rs(s.returned as number), rs(s.refunded as number),
        rs(Math.max(balance, 0)), rs(Math.max(-balance, 0)), s.active ? "Yes" : "No", s.notes];
    }),
  };

  const expenses = db.prepare(
    "SELECT e.*, u.name AS user_name FROM expenses e JOIN users u ON u.id = e.user_id ORDER BY e.id",
  ).all() as P[];
  const expenseSheet: Sheet = {
    name: "Expenses",
    header: ["Date", "Category", "Amount (Rs)", "Payment type", "Note", "Status", "Cancel reason", "By"],
    rows: expenses.map((e) => [e.local_date, e.category, rs(e.amount as number), e.method, e.note, e.status, e.cancel_reason, e.user_name]),
  };

  const closings = db.prepare(
    "SELECT d.*, u.name AS user_name FROM day_closings d JOIN users u ON u.id = d.user_id ORDER BY d.local_date, d.id",
  ).all() as P[];
  const closingSheet: Sheet = {
    name: "Day Closing",
    header: ["Date", "Hardware sale (Rs)", "Hardware cash (Rs)", "Electric sale (Rs)", "Electric cash (Rs)", "Paints sale (Rs)", "Paints cash (Rs)", "Supplier cash + expenses (Rs)",
      "Total cash expected (Rs)", "Counted (Rs)", "Difference (Rs)", "Notes", "Closed by", "Reopened", "Reopen reason"],
    rows: closings.map((d) => {
      const c = cashBySection(db, d.local_date as string);
      return [d.local_date, rs(c.A.sale), rs(c.A.cash), rs(c.electric.sale), rs(c.electric.cash), rs(c.paint.sale), rs(c.paint.cash), rs(c.sharedCash),
        rs(d.expected_cash as number), rs(d.counted_cash as number), rs(d.difference as number), d.notes, d.user_name, d.reopened_at ? "Yes" : "", d.reopen_reason];
    }),
  };

  return [stockA, stockElectric, stockPaint, salesSheet, purchaseSheet, customerSheet, supplierSheet, expenseSheet, closingSheet];
}

/** The full Excel file. Owner only (DT-08). */
export function shopExcel(db: DB, actor: Actor): Buffer {
  assertCan(actor.role, "backup.manage");
  return buildXlsx(shopSheets(db));
}
