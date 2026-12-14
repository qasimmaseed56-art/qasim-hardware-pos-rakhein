import type { DB } from "../db";
import { audit, nextCounter } from "../db";
import { assertCan } from "../permissions";
import { lineTotal } from "../money";
import { localDate, nowIso } from "../time";
import { type Actor, UserError } from "./actor";
import { assertDayOpen } from "./daylock";
import { round3, type ProductRow } from "./products";
import { PAYMENT_METHODS, type PaymentMethod } from "./sales";

// Supplier payable (amount the shop owes) =
//   received purchases − payments made − goods returned to supplier.
const PAYABLE_SQL = `
  COALESCE((SELECT SUM(p.total) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'received'), 0)
  - COALESCE((SELECT SUM(sp.amount) FROM supplier_payments sp WHERE sp.supplier_id = s.id), 0)
  - COALESCE((SELECT SUM(r.total) FROM supplier_returns r WHERE r.supplier_id = s.id), 0)`;

export type SupplierRow = {
  id: number; name: string; phone: string | null; notes: string | null; active: number; created_at: string;
  payable: number; total_purchases: number; total_paid: number; total_returns: number;
};

const SUPPLIER_SELECT = `SELECT s.*, ${PAYABLE_SQL} AS payable,
  COALESCE((SELECT SUM(p.total) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'received'), 0) AS total_purchases,
  COALESCE((SELECT SUM(sp.amount) FROM supplier_payments sp WHERE sp.supplier_id = s.id), 0) AS total_paid,
  COALESCE((SELECT SUM(r.total) FROM supplier_returns r WHERE r.supplier_id = s.id), 0) AS total_returns
  FROM suppliers s`;

export function listSuppliers(db: DB, actor: Actor, q = ""): SupplierRow[] {
  assertCan(actor.role, "purchase.manage");
  const like = `%${q.trim()}%`;
  return db.prepare(`${SUPPLIER_SELECT} WHERE s.name LIKE ? OR IFNULL(s.phone,'') LIKE ? ORDER BY s.name`).all(like, like) as SupplierRow[];
}

export function getSupplier(db: DB, actor: Actor, id: number): SupplierRow | null {
  assertCan(actor.role, "purchase.manage");
  return (db.prepare(`${SUPPLIER_SELECT} WHERE s.id = ?`).get(id) as SupplierRow | undefined) ?? null;
}

export function createSupplier(db: DB, actor: Actor, input: { name: string; phone?: string; notes?: string }): number {
  assertCan(actor.role, "purchase.manage");
  if (!input.name?.trim()) throw new UserError("Supplier ka naam zaroori hai.");
  const id = Number(db.prepare("INSERT INTO suppliers(name, phone, notes, created_at) VALUES (?,?,?,?)")
    .run(input.name.trim(), input.phone?.trim() || null, input.notes?.trim() || null, nowIso()).lastInsertRowid);
  audit(db, { userId: actor.id, action: "supplier.create", target: `supplier:${id}`, after: input });
  return id;
}

export type PurchaseItemInput = { productId: number; quantity: number; unitCost: number };

export type PurchaseInput = {
  supplierId: number;
  items: PurchaseItemInput[];
  invoiceNo?: string;
  notes?: string;
  receiveNow: boolean;                                    // true = goods already arrived (GRN in one step)
  payment?: { method: PaymentMethod; amount: number } | null; // paid at receipt
};

function validateItems(db: DB, items: PurchaseItemInput[]) {
  if (!items?.length) throw new UserError("Kam az kam aik product add karein.");
  return items.map((it) => {
    if (!(it.quantity > 0) || !Number.isFinite(it.quantity)) throw new UserError("Quantity sahi nahi hai.");
    if (!Number.isInteger(it.unitCost) || it.unitCost < 0) throw new UserError("Purchase price sahi nahi hai.");
    const p = db.prepare("SELECT * FROM products WHERE id = ?").get(it.productId) as ProductRow | undefined;
    if (!p) throw new UserError("Product nahi mila.");
    return { p, qty: round3(it.quantity), cost: it.unitCost, total: lineTotal(it.unitCost, it.quantity) };
  });
}

/** Create a purchase order, optionally receiving it immediately. */
export function createPurchase(db: DB, actor: Actor, input: PurchaseInput): { id: number; purchaseNo: string } {
  assertCan(actor.role, "purchase.manage");
  const supplier = db.prepare("SELECT id FROM suppliers WHERE id = ?").get(input.supplierId);
  if (!supplier) throw new UserError("Supplier chunein.");
  const lines = validateItems(db, input.items);
  return db.transaction(() => {
    const now = nowIso();
    const purchaseNo = "PO-" + String(nextCounter(db, "purchase")).padStart(5, "0");
    const total = lines.reduce((s, l) => s + l.total, 0);
    const id = Number(db.prepare(
      `INSERT INTO purchases(purchase_no, supplier_id, status, invoice_no, notes, total, created_at, order_date, user_id)
       VALUES (?,?, 'ordered', ?,?,?,?,?,?)`,
    ).run(purchaseNo, input.supplierId, input.invoiceNo?.trim() || null, input.notes?.trim() || null, total, now, localDate(), actor.id).lastInsertRowid);
    const ins = db.prepare(
      `INSERT INTO purchase_items(purchase_id, product_id, product_name, unit, quantity, unit_cost, line_total) VALUES (?,?,?,?,?,?,?)`,
    );
    for (const l of lines) ins.run(id, l.p.id, l.p.name, l.p.unit, l.qty, l.cost, l.total);
    audit(db, { userId: actor.id, action: "purchase.create", target: `purchase:${id}`, after: { purchaseNo, total } });
    if (input.receiveNow) receivePurchase(db, actor, id, { payment: input.payment ?? null });
    return { id, purchaseNo };
  })();
}

/**
 * Goods Received Note: the order's goods arrived. Stock goes up, and each product's
 * saved purchase price is updated to this purchase's cost. Quantities/costs can be corrected at receipt.
 */
export function receivePurchase(
  db: DB, actor: Actor, purchaseId: number,
  opts: { items?: PurchaseItemInput[]; invoiceNo?: string; payment?: { method: PaymentMethod; amount: number } | null } = {},
) {
  assertCan(actor.role, "purchase.manage");
  db.transaction(() => {
    const p = db.prepare("SELECT * FROM purchases WHERE id = ?").get(purchaseId) as
      { id: number; purchase_no: string; status: string; supplier_id: number } | undefined;
    if (!p) throw new UserError("Purchase nahi mila.");
    if (p.status !== "ordered") throw new UserError("Yeh purchase pehle hi receive ya cancel ho chuka hai.");
    const now = nowIso();
    const today = localDate();

    if (opts.items) {
      const lines = validateItems(db, opts.items);
      db.prepare("DELETE FROM purchase_items WHERE purchase_id = ?").run(purchaseId);
      const ins = db.prepare(
        `INSERT INTO purchase_items(purchase_id, product_id, product_name, unit, quantity, unit_cost, line_total) VALUES (?,?,?,?,?,?,?)`,
      );
      for (const l of lines) ins.run(purchaseId, l.p.id, l.p.name, l.p.unit, l.qty, l.cost, l.total);
    }
    const items = db.prepare("SELECT * FROM purchase_items WHERE purchase_id = ?").all(purchaseId) as
      { product_id: number; quantity: number; unit_cost: number; line_total: number }[];
    const total = items.reduce((s, i) => s + i.line_total, 0);

    for (const it of items) {
      const prod = db.prepare("SELECT quantity, purchase_price FROM products WHERE id = ?").get(it.product_id) as { quantity: number; purchase_price: number };
      const balance = round3(prod.quantity + it.quantity);
      db.prepare("UPDATE products SET quantity = ?, purchase_price = ?, updated_at = ? WHERE id = ?").run(balance, it.unit_cost, now, it.product_id);
      db.prepare(
        `INSERT INTO stock_movements(product_id, created_at, type, qty_change, balance_after, reference, reason, user_id)
         VALUES (?,?, 'purchase', ?, ?, ?, 'Goods received', ?)`,
      ).run(it.product_id, now, it.quantity, balance, p.purchase_no, actor.id);
      if (prod.purchase_price !== it.unit_cost) {
        audit(db, {
          userId: actor.id, action: "product.price_change", target: `product:${it.product_id}`, reason: `Purchase ${p.purchase_no}`,
          before: { purchase_price: prod.purchase_price }, after: { purchase_price: it.unit_cost },
        });
      }
    }
    db.prepare(
      `UPDATE purchases SET status='received', total=?, received_at=?, received_date=?, received_by=?, invoice_no=COALESCE(?, invoice_no) WHERE id=?`,
    ).run(total, now, today, actor.id, opts.invoiceNo?.trim() || null, purchaseId);
    audit(db, { userId: actor.id, action: "purchase.receive", target: `purchase:${purchaseId}`, after: { total } });

    if (opts.payment && opts.payment.amount > 0) {
      paySupplier(db, actor, { supplierId: p.supplier_id, amount: opts.payment.amount, method: opts.payment.method, purchaseId, notes: `Payment for ${p.purchase_no}` });
    }
  })();
}

export function cancelPurchaseOrder(db: DB, actor: Actor, purchaseId: number, reason: string) {
  assertCan(actor.role, "purchase.manage");
  if (!reason?.trim()) throw new UserError("Wajah likhna zaroori hai.");
  const r = db.prepare("UPDATE purchases SET status='cancelled', notes = TRIM(IFNULL(notes,'') || ' [Cancelled: ' || ? || ']') WHERE id=? AND status='ordered'")
    .run(reason.trim(), purchaseId);
  if (!r.changes) throw new UserError("Sirf woh order cancel ho sakta hai jo abhi receive nahi hua.");
  audit(db, { userId: actor.id, action: "purchase.cancel", target: `purchase:${purchaseId}`, reason });
}

/** Record money paid to a supplier. It cannot be more than the amount owed. */
export function paySupplier(
  db: DB, actor: Actor,
  input: { supplierId: number; amount: number; method: PaymentMethod; notes?: string; purchaseId?: number },
) {
  assertCan(actor.role, "purchase.manage");
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new UserError("Raqam sahi nahi hai.");
  if (!PAYMENT_METHODS.includes(input.method)) throw new UserError("Payment method sahi nahi hai.");
  return db.transaction(() => {
    assertDayOpen(db);
    const s = db.prepare(`SELECT ${PAYABLE_SQL} AS payable FROM suppliers s WHERE s.id = ?`).get(input.supplierId) as { payable: number } | undefined;
    if (!s) throw new UserError("Supplier nahi mila.");
    if (input.amount > s.payable) throw new UserError("Raqam supplier ke baqi se zyada hai.");
    const id = Number(db.prepare(
      `INSERT INTO supplier_payments(supplier_id, purchase_id, created_at, local_date, method, amount, notes, user_id) VALUES (?,?,?,?,?,?,?,?)`,
    ).run(input.supplierId, input.purchaseId ?? null, nowIso(), localDate(), input.method, input.amount, input.notes?.trim() || null, actor.id).lastInsertRowid);
    audit(db, { userId: actor.id, action: "supplier.payment", target: `supplier:${input.supplierId}`, after: { amount: input.amount, method: input.method } });
    return { id, remaining: s.payable - input.amount };
  })();
}

/** Return goods to a supplier: stock goes down and the amount owed goes down. */
export function supplierReturn(
  db: DB, actor: Actor,
  input: { supplierId: number; items: PurchaseItemInput[]; reason: string },
) {
  assertCan(actor.role, "purchase.manage");
  if (!input.reason?.trim()) throw new UserError("Wapsi ki wajah likhna zaroori hai.");
  if (!db.prepare("SELECT 1 FROM suppliers WHERE id = ?").get(input.supplierId)) throw new UserError("Supplier nahi mila.");
  const lines = validateItems(db, input.items);
  return db.transaction(() => {
    const now = nowIso();
    const returnNo = "SR-" + String(nextCounter(db, "supplier_return")).padStart(5, "0");
    const total = lines.reduce((s, l) => s + l.total, 0);
    const id = Number(db.prepare(
      `INSERT INTO supplier_returns(return_no, supplier_id, created_at, local_date, total, reason, user_id) VALUES (?,?,?,?,?,?,?)`,
    ).run(returnNo, input.supplierId, now, localDate(), total, input.reason.trim(), actor.id).lastInsertRowid);
    for (const l of lines) {
      const cur = db.prepare("SELECT quantity FROM products WHERE id = ?").get(l.p.id) as { quantity: number };
      const balance = round3(cur.quantity - l.qty);
      if (balance < 0) throw new UserError(`${l.p.name}: stock mein sirf ${cur.quantity} hai.`);
      db.prepare("UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?").run(balance, now, l.p.id);
      db.prepare(
        `INSERT INTO stock_movements(product_id, created_at, type, qty_change, balance_after, reference, reason, user_id)
         VALUES (?,?, 'supplier_return', ?, ?, ?, ?, ?)`,
      ).run(l.p.id, now, -l.qty, balance, returnNo, input.reason.trim(), actor.id);
      db.prepare(
        `INSERT INTO supplier_return_items(return_id, product_id, product_name, quantity, unit_cost, line_total) VALUES (?,?,?,?,?,?)`,
      ).run(id, l.p.id, l.p.name, l.qty, l.cost, l.total);
    }
    audit(db, { userId: actor.id, action: "supplier.return", target: `supplier:${input.supplierId}`, reason: input.reason, after: { returnNo, total } });
    return { id, returnNo, total };
  })();
}

export type PurchaseListRow = {
  id: number; purchase_no: string; supplier_id: number; supplier_name: string; status: string; total: number;
  order_date: string; received_date: string | null; invoice_no: string | null;
};

export function listPurchases(db: DB, actor: Actor, opts: { status?: string; supplierId?: number } = {}): PurchaseListRow[] {
  assertCan(actor.role, "purchase.manage");
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (opts.status) { where.push("p.status = ?"); params.push(opts.status); }
  if (opts.supplierId) { where.push("p.supplier_id = ?"); params.push(opts.supplierId); }
  return db.prepare(
    `SELECT p.id, p.purchase_no, p.supplier_id, s.name AS supplier_name, p.status, p.total, p.order_date, p.received_date, p.invoice_no
     FROM purchases p JOIN suppliers s ON s.id = p.supplier_id ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY p.id DESC LIMIT 500`,
  ).all(...params) as PurchaseListRow[];
}

export function getPurchase(db: DB, actor: Actor, id: number) {
  assertCan(actor.role, "purchase.manage");
  const p = db.prepare(
    `SELECT p.*, s.name AS supplier_name, u.name AS user_name, ru.name AS received_by_name
     FROM purchases p JOIN suppliers s ON s.id = p.supplier_id JOIN users u ON u.id = p.user_id
     LEFT JOIN users ru ON ru.id = p.received_by WHERE p.id = ?`,
  ).get(id) as (PurchaseListRow & { notes: string | null; created_at: string; user_name: string; received_by_name: string | null }) | undefined;
  if (!p) return null;
  const items = db.prepare("SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY id").all(id) as
    { id: number; product_id: number; product_name: string; unit: string; quantity: number; unit_cost: number; line_total: number }[];
  const payments = db.prepare("SELECT created_at, method, amount FROM supplier_payments WHERE purchase_id = ?").all(id) as
    { created_at: string; method: string; amount: number }[];
  return { ...p, items, payments };
}

/** Supplier statement: purchases (+), payments and returns (−), with running balance. */
export function supplierLedger(db: DB, actor: Actor, supplierId: number) {
  assertCan(actor.role, "purchase.manage");
  const rows = db.prepare(
    `SELECT * FROM (
       SELECT received_at AS at, 'purchase' AS kind, purchase_no AS ref, total AS debit, 0 AS credit, id AS link_id
         FROM purchases WHERE supplier_id = ? AND status = 'received'
       UNION ALL
       SELECT created_at, 'payment', method || COALESCE(' - ' || notes, ''), 0, amount, NULL FROM supplier_payments WHERE supplier_id = ?
       UNION ALL
       SELECT created_at, 'return', return_no || ' - ' || reason, 0, total, NULL FROM supplier_returns WHERE supplier_id = ?
     ) ORDER BY at`,
  ).all(supplierId, supplierId, supplierId) as { at: string; kind: "purchase" | "payment" | "return"; ref: string; debit: number; credit: number; link_id: number | null }[];
  let running = 0;
  return rows.map((r) => ({ ...r, balance: (running += r.debit - r.credit) }));
}

export function totalPayables(db: DB, actor: Actor): number {
  assertCan(actor.role, "purchase.manage");
  return (db.prepare(`SELECT COALESCE(SUM(x.payable),0) AS t FROM (SELECT ${PAYABLE_SQL} AS payable FROM suppliers s) x`).get() as { t: number }).t;
}

export function purchaseSummary(db: DB, actor: Actor, from: string, to: string) {
  assertCan(actor.role, "purchase.manage");
  const received = db.prepare(
    "SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS total FROM purchases WHERE status='received' AND received_date BETWEEN ? AND ?",
  ).get(from, to) as { n: number; total: number };
  const paid = (db.prepare("SELECT COALESCE(SUM(amount),0) AS t FROM supplier_payments WHERE local_date BETWEEN ? AND ?").get(from, to) as { t: number }).t;
  const returned = (db.prepare("SELECT COALESCE(SUM(total),0) AS t FROM supplier_returns WHERE local_date BETWEEN ? AND ?").get(from, to) as { t: number }).t;
  return { purchases: received.n, purchaseTotal: received.total, paidToSuppliers: paid, returnedToSuppliers: returned };
}
