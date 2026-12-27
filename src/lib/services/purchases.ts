import type { DB } from "../db";
import { audit, nextCounter } from "../db";
import { assertCan } from "../permissions";
import { formatRs, landedCosts, lineTotal } from "../money";
import { localDate, nowIso } from "../time";
import { type Actor, UserError } from "./actor";
import { assertDayOpen } from "./daylock";
import { round3, type ProductRow } from "./products";
import { PAYMENT_METHODS, type PaymentMethod } from "./sales";

// Supplier balance =
//   received purchases − payments made − goods returned to supplier + refunds the supplier paid back.
// Above zero the shop owes the supplier ("payable", Dena hai). Below zero the supplier owes the shop
// ("receivable", Supplier se lena hai): that happens when goods are returned after full payment. The credit is
// used up by the next purchase on its own, or the supplier pays it back (supplierRefund).
// Payable is never shown negative: the two are separate numbers and at most one of them is above zero.
const BALANCE_SQL = `(
  COALESCE((SELECT SUM(p.total) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'received'), 0)
  - COALESCE((SELECT SUM(sp.amount) FROM supplier_payments sp WHERE sp.supplier_id = s.id), 0)
  - COALESCE((SELECT SUM(r.total) FROM supplier_returns r WHERE r.supplier_id = s.id), 0)
  + COALESCE((SELECT SUM(rf.amount) FROM supplier_refunds rf WHERE rf.supplier_id = s.id), 0))`;
const PAYABLE_SQL = `MAX(${BALANCE_SQL}, 0)`;
const RECEIVABLE_SQL = `MAX(-${BALANCE_SQL}, 0)`;

export type SupplierRow = {
  id: number; name: string; phone: string | null; notes: string | null; active: number; created_at: string;
  payable: number; receivable: number; total_purchases: number; total_paid: number; total_returns: number; total_refunds: number;
};

const SUPPLIER_SELECT = `SELECT s.*, ${PAYABLE_SQL} AS payable, ${RECEIVABLE_SQL} AS receivable,
  COALESCE((SELECT SUM(rf.amount) FROM supplier_refunds rf WHERE rf.supplier_id = s.id), 0) AS total_refunds,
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

/** Corrects a supplier's details. Purchases, payments and the balance stay as they are. */
export function updateSupplier(db: DB, actor: Actor, id: number, input: { name: string; phone?: string; notes?: string }) {
  assertCan(actor.role, "purchase.manage");
  if (!input.name?.trim()) throw new UserError("Supplier ka naam zaroori hai.");
  const before = db.prepare("SELECT name, phone, notes FROM suppliers WHERE id = ?").get(id) as { name: string; phone: string | null; notes: string | null } | undefined;
  if (!before) throw new UserError("Supplier nahi mila.");
  const after = { name: input.name.trim(), phone: input.phone?.trim() || null, notes: input.notes?.trim() || null };
  db.prepare("UPDATE suppliers SET name = ?, phone = ?, notes = ? WHERE id = ?").run(after.name, after.phone, after.notes, id);
  audit(db, { userId: actor.id, action: "supplier.update", target: `supplier:${id}`, before, after });
}

export type PurchaseItemInput = {
  productId: number; quantity: number; unitCost: number;
  newSalePrice?: number | null;   // FR-15: change the product's sale price when the goods are received
};

/** FR-12: transport on a purchase. 'supplier' = on the supplier's bill (added to what we owe); 'shop' = the shop paid it separately. */
export type TransportInput = { amount: number; paidBy: "supplier" | "shop"; method?: PaymentMethod };

export type PurchaseInput = {
  supplierId: number;
  items: PurchaseItemInput[];
  invoiceNo?: string;
  notes?: string;
  receiveNow: boolean;                                    // true = goods already arrived (GRN in one step)
  payment?: { method: PaymentMethod; amount: number } | null; // paid at receipt
  transport?: TransportInput | null;
};

function validateItems(db: DB, items: PurchaseItemInput[]) {
  if (!items?.length) throw new UserError("Kam az kam aik product add karein.");
  return items.map((it) => {
    if (!(it.quantity > 0) || !Number.isFinite(it.quantity)) throw new UserError("Quantity sahi nahi hai.");
    if (!Number.isInteger(it.unitCost) || it.unitCost < 0) throw new UserError("Purchase price sahi nahi hai.");
    if (it.newSalePrice != null && (!Number.isInteger(it.newSalePrice) || it.newSalePrice <= 0)) throw new UserError("Nayi sale price sahi nahi hai.");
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
    if (input.receiveNow) receivePurchase(db, actor, id, { payment: input.payment ?? null, transport: input.transport ?? null, items: input.items });
    return { id, purchaseNo };
  })();
}

/**
 * Goods Received Note: the order's goods arrived. Stock goes up, and each product's
 * saved purchase price is updated to this purchase's cost. Quantities/costs can be corrected at receipt.
 */
export function receivePurchase(
  db: DB, actor: Actor, purchaseId: number,
  opts: { items?: PurchaseItemInput[]; invoiceNo?: string; payment?: { method: PaymentMethod; amount: number } | null; transport?: TransportInput | null } = {},
) {
  assertCan(actor.role, "purchase.manage");
  if (opts.transport && (!Number.isInteger(opts.transport.amount) || opts.transport.amount < 0)) throw new UserError("Transport kharcha sahi nahi hai.");
  const t = opts.transport && opts.transport.amount > 0 ? opts.transport : null;
  if (t) {
    if (t.paidBy !== "supplier" && t.paidBy !== "shop") throw new UserError("Transport kis ne diya, chunein.");
    if (t.paidBy === "shop" && !PAYMENT_METHODS.includes(t.method ?? "cash")) throw new UserError("Payment method sahi nahi hai.");
  }
  db.transaction(() => {
    const p = db.prepare("SELECT * FROM purchases WHERE id = ?").get(purchaseId) as
      { id: number; purchase_no: string; status: string; supplier_id: number } | undefined;
    if (!p) throw new UserError("Purchase nahi mila.");
    if (p.status !== "ordered") throw new UserError("Yeh purchase pehle hi receive ya cancel ho chuka hai.");
    const creditBefore = supplierBalance(db, p.supplier_id).receivable;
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
    const items = db.prepare("SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY id").all(purchaseId) as
      { id: number; product_id: number; quantity: number; unit_cost: number; line_total: number }[];
    const goods = items.reduce((s, i) => s + i.line_total, 0);
    // FR-12: transport goes into each product's cost (landed cost), so profit is worked out on the real cost.
    if (t?.paidBy === "shop") assertDayOpen(db, today);
    const landed = landedCosts(items.map((i) => ({ unitCost: i.unit_cost, qty: i.quantity })), t?.amount ?? 0);
    const total = goods + (t?.paidBy === "supplier" ? t.amount : 0);
    const newSale = new Map((opts.items ?? []).filter((i) => i.newSalePrice).map((i) => [i.productId, i.newSalePrice!]));

    for (const [k, it] of items.entries()) {
      const prod = db.prepare("SELECT quantity, purchase_price, sale_price FROM products WHERE id = ?").get(it.product_id) as { quantity: number; purchase_price: number; sale_price: number };
      const balance = round3(prod.quantity + it.quantity);
      const cost = landed[k];
      db.prepare("UPDATE purchase_items SET landed_cost = ? WHERE id = ?").run(cost, it.id);
      db.prepare("UPDATE products SET quantity = ?, purchase_price = ?, updated_at = ? WHERE id = ?").run(balance, cost, now, it.product_id);
      const sp = newSale.get(it.product_id);
      if (sp && sp !== prod.sale_price) {
        db.prepare("UPDATE products SET sale_price = ? WHERE id = ?").run(sp, it.product_id);
        audit(db, {
          userId: actor.id, action: "product.price_change", target: `product:${it.product_id}`, reason: `Purchase ${p.purchase_no} (sale price)`,
          before: { sale_price: prod.sale_price }, after: { sale_price: sp },
        });
      }
      db.prepare(
        `INSERT INTO stock_movements(product_id, created_at, type, qty_change, balance_after, reference, reason, user_id)
         VALUES (?,?, 'purchase', ?, ?, ?, 'Goods received', ?)`,
      ).run(it.product_id, now, it.quantity, balance, p.purchase_no, actor.id);
      if (prod.purchase_price !== cost) {
        audit(db, {
          userId: actor.id, action: "product.price_change", target: `product:${it.product_id}`, reason: `Purchase ${p.purchase_no}`,
          before: { purchase_price: prod.purchase_price }, after: { purchase_price: cost },
        });
      }
    }
    db.prepare(
      `UPDATE purchases SET status='received', total=?, received_at=?, received_date=?, received_by=?, invoice_no=COALESCE(?, invoice_no),
         transport_cost=?, transport_paid_by=?, transport_method=? WHERE id=?`,
    ).run(total, now, today, actor.id, opts.invoiceNo?.trim() || null,
      t?.amount ?? 0, t?.paidBy ?? null, t?.paidBy === "shop" ? t.method ?? "cash" : null, purchaseId);
    // A credit from an earlier return ("Supplier se lena hai") is used up by this purchase first.
    const creditUsed = creditBefore - supplierBalance(db, p.supplier_id).receivable;
    audit(db, { userId: actor.id, action: "purchase.receive", target: `purchase:${purchaseId}`, after: { total, transport: t, creditUsed } });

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

/**
 * A supplier return can only send back what was really bought from this supplier:
 * for each product, quantity and value received from them minus everything already returned to them
 * (duplicate lines in one request are added together first). If the return is worth more than the shop still
 * owes (goods already paid for), the payable stops at zero and the rest becomes "Supplier se lena hai".
 */
function assertSupplierReturnAllowed(db: DB, supplierId: number, lines: ReturnType<typeof validateItems>) {
  const asked = new Map<number, { name: string; qty: number; value: number }>();
  for (const l of lines) {
    const a = asked.get(l.p.id) ?? { name: l.p.name, qty: 0, value: 0 };
    a.qty = round3(a.qty + l.qty);
    a.value += l.total;
    asked.set(l.p.id, a);
  }
  // Value bought: the price on the bill, or the landed cost when transport made it higher
  // (the return screen offers the product's saved cost, which is the landed cost).
  const bought = db.prepare(
    `SELECT COALESCE(SUM(i.quantity), 0) AS qty,
            COALESCE(SUM(MAX(i.line_total, ROUND(i.quantity * COALESCE(i.landed_cost, i.unit_cost)))), 0) AS value
     FROM purchase_items i JOIN purchases p ON p.id = i.purchase_id
     WHERE p.supplier_id = ? AND p.status = 'received' AND i.product_id = ?`,
  );
  const returned = db.prepare(
    `SELECT COALESCE(SUM(ri.quantity), 0) AS qty, COALESCE(SUM(ri.line_total), 0) AS value
     FROM supplier_return_items ri JOIN supplier_returns r ON r.id = ri.return_id
     WHERE r.supplier_id = ? AND ri.product_id = ?`,
  );
  for (const [productId, a] of asked) {
    const b = bought.get(supplierId, productId) as { qty: number; value: number };
    const r = returned.get(supplierId, productId) as { qty: number; value: number };
    const qtyLeft = Math.max(0, round3(b.qty - r.qty));
    if (a.qty > qtyLeft + 1e-9) {
      throw new UserError(qtyLeft > 0
        ? `${a.name}: is supplier ko sirf ${qtyLeft} wapis ho sakte hain (jitna in se khareeda, us se pehle ki wapsi minus).`
        : `${a.name}: is supplier se khareeda hi nahi gaya, ya sara pehle hi wapis ho chuka hai.`);
    }
    const valueLeft = Math.max(0, b.value - r.value);
    if (a.value > valueLeft) {
      throw new UserError(`${a.name}: wapsi ki raqam khareed se zyada hai. Zyada se zyada ${formatRs(valueLeft)} ki wapsi ho sakti hai.`);
    }
  }
}

function supplierBalance(db: DB, supplierId: number): { payable: number; receivable: number } {
  return db.prepare(`SELECT ${PAYABLE_SQL} AS payable, ${RECEIVABLE_SQL} AS receivable FROM suppliers s WHERE s.id = ?`).get(supplierId) as { payable: number; receivable: number };
}

/**
 * The supplier pays back the credit left by a return ("Supplier se lena hai"). It cannot be more than that credit.
 * Cash refunds go into the drawer for the day.
 */
export function supplierRefund(
  db: DB, actor: Actor,
  input: { supplierId: number; amount: number; method: PaymentMethod; notes?: string },
) {
  assertCan(actor.role, "purchase.manage");
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new UserError("Raqam sahi nahi hai.");
  if (!PAYMENT_METHODS.includes(input.method)) throw new UserError("Payment method sahi nahi hai.");
  return db.transaction(() => {
    assertDayOpen(db);
    if (!db.prepare("SELECT 1 FROM suppliers WHERE id = ?").get(input.supplierId)) throw new UserError("Supplier nahi mila.");
    const { receivable } = supplierBalance(db, input.supplierId);
    if (input.amount > receivable) {
      throw new UserError(receivable > 0
        ? `Raqam supplier se lene wali raqam (${formatRs(receivable)}) se zyada hai.`
        : "Is supplier se kuch lena nahi hai.");
    }
    const id = Number(db.prepare(
      `INSERT INTO supplier_refunds(supplier_id, created_at, local_date, method, amount, notes, user_id) VALUES (?,?,?,?,?,?,?)`,
    ).run(input.supplierId, nowIso(), localDate(), input.method, input.amount, input.notes?.trim() || null, actor.id).lastInsertRowid);
    audit(db, { userId: actor.id, action: "supplier.refund", target: `supplier:${input.supplierId}`, after: { amount: input.amount, method: input.method } });
    return { id, remaining: receivable - input.amount };
  })();
}

/** Return goods to a supplier: stock goes down and the amount owed goes down (or a credit builds up if already paid). */
export function supplierReturn(
  db: DB, actor: Actor,
  input: { supplierId: number; items: PurchaseItemInput[]; reason: string },
) {
  assertCan(actor.role, "purchase.manage");
  if (!input.reason?.trim()) throw new UserError("Wapsi ki wajah likhna zaroori hai.");
  if (!db.prepare("SELECT 1 FROM suppliers WHERE id = ?").get(input.supplierId)) throw new UserError("Supplier nahi mila.");
  const lines = validateItems(db, input.items);
  return db.transaction(() => {
    assertSupplierReturnAllowed(db, input.supplierId, lines);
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
    const bal = supplierBalance(db, input.supplierId);
    audit(db, { userId: actor.id, action: "supplier.return", target: `supplier:${input.supplierId}`, reason: input.reason, after: { returnNo, total, ...bal } });
    return { id, returnNo, total, ...bal };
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
  ).get(id) as (PurchaseListRow & {
    notes: string | null; created_at: string; user_name: string; received_by_name: string | null;
    transport_cost: number; transport_paid_by: "supplier" | "shop" | null; transport_method: string | null;
  }) | undefined;
  if (!p) return null;
  const items = db.prepare("SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY id").all(id) as
    { id: number; product_id: number; product_name: string; unit: string; quantity: number; unit_cost: number; line_total: number; landed_cost: number | null }[];
  const payments = db.prepare("SELECT created_at, method, amount FROM supplier_payments WHERE purchase_id = ?").all(id) as
    { created_at: string; method: string; amount: number }[];
  return { ...p, items, payments };
}

/**
 * Supplier statement: purchases and refunds received (+), payments and returns (−), with running balance.
 * A negative balance means the supplier owes the shop (Supplier se lena hai).
 */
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
       UNION ALL
       SELECT created_at, 'refund', method || COALESCE(' - ' || notes, ''), amount, 0, NULL FROM supplier_refunds WHERE supplier_id = ?
     ) ORDER BY at`,
  ).all(supplierId, supplierId, supplierId, supplierId) as { at: string; kind: "purchase" | "payment" | "return" | "refund"; ref: string; debit: number; credit: number; link_id: number | null }[];
  let running = 0;
  return rows.map((r) => ({ ...r, balance: (running += r.debit - r.credit) }));
}

export function totalPayables(db: DB, actor: Actor): number {
  assertCan(actor.role, "purchase.manage");
  return (db.prepare(`SELECT COALESCE(SUM(x.payable),0) AS t FROM (SELECT ${PAYABLE_SQL} AS payable FROM suppliers s) x`).get() as { t: number }).t;
}

/** Total the suppliers owe the shop (credit from returns after full payment), shown apart from payables. */
export function totalReceivables(db: DB, actor: Actor): number {
  assertCan(actor.role, "purchase.manage");
  return (db.prepare(`SELECT COALESCE(SUM(x.r),0) AS t FROM (SELECT ${RECEIVABLE_SQL} AS r FROM suppliers s) x`).get() as { t: number }).t;
}

export function purchaseSummary(db: DB, actor: Actor, from: string, to: string) {
  assertCan(actor.role, "purchase.manage");
  const received = db.prepare(
    "SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS total FROM purchases WHERE status='received' AND received_date BETWEEN ? AND ?",
  ).get(from, to) as { n: number; total: number };
  const paid = (db.prepare("SELECT COALESCE(SUM(amount),0) AS t FROM supplier_payments WHERE local_date BETWEEN ? AND ?").get(from, to) as { t: number }).t;
  const returned = (db.prepare("SELECT COALESCE(SUM(total),0) AS t FROM supplier_returns WHERE local_date BETWEEN ? AND ?").get(from, to) as { t: number }).t;
  const transport = db.prepare(
    "SELECT COALESCE(SUM(CASE WHEN transport_paid_by='shop' THEN transport_cost ELSE 0 END),0) AS shop, COALESCE(SUM(CASE WHEN transport_paid_by='supplier' THEN transport_cost ELSE 0 END),0) AS supplier FROM purchases WHERE status='received' AND received_date BETWEEN ? AND ?",
  ).get(from, to) as { shop: number; supplier: number };
  return {
    purchases: received.n,
    purchaseTotal: received.total,
    paidToSuppliers: paid,
    returnedToSuppliers: returned,
    transportByShop: transport.shop,
    transportBySupplier: transport.supplier,
  };
}
