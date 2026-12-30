import type { DB } from "../db";
import { audit } from "../db";
import { toPaisa, lineTotal } from "../money";
import { assertCan } from "../permissions";
import { nowIso } from "../time";
import { type Actor, UserError } from "./actor";
import { createBackup, setSetting } from "./backup";
import { round3 } from "./products";
import { PAYMENT_METHODS, type PaymentMethod } from "./sales";
import { checkOwnPassword } from "./users";

// Owner's request (16 Dec 2026): bring in the shop's data from the old store software's backup file
// (a JSON file such as "store-backup-2026-12-10.json") and clear what is in this software now.
//
// How the old file's data is put in:
// * Products keep their stock, prices and cost exactly as in the old software (no stock is added or taken
//   again for old bills or purchases: the old stock already counts them). All go to the Paints section.
// * Old bills keep their number (INV-000004 ...) and date. Delivery/extra charges on a bill become a line
//   "Kiraya / extra charges" so the bill total stays the same.
// * "Previous balance" the old software added on a bill becomes a separate udhaar entry (BAQAYA-...) just
//   before that bill. It is udhaar only, not a sale, so sales and profit figures don't change.
// * Khata payments are applied to the customer's oldest unpaid bill first, returns cut their bill's udhaar,
//   in the same order they happened, so each customer's khata comes out as in the old software.
// * Supplier invoices are received purchases (with or without items) and payments/adjustments are supplier
//   payments, so what the shop owes each supplier comes out as in the old software.
// Logins, passwords, the backup list and backup / Google Drive settings are kept.

// ---------- the old file ----------
type Num = number | string | null | undefined;
type OldItem = { pid?: number; name?: string; qty?: Num; price?: Num; cost?: Num };
type OldProduct = {
  id: number; name?: string; sku?: string; barcode?: string; cat?: string; brand?: string; unit?: string;
  cost?: Num; price?: Num; stock?: Num; min?: Num; notes?: string;
};
type OldCustomer = { id: number; name?: string; phone?: string; addr?: string; type?: string };
type OldSupplier = { id: number; name?: string; phone?: string; addr?: string };
type OldSale = {
  id: number; no?: number; kind?: string; date?: string; cust?: number; items?: OldItem[]; disc?: Num; tax?: Num; charge?: Num;
  total?: Num; paid?: Num; method?: string; status?: string; prevExtra?: Num;
};
type OldPayment = { id: number; cust?: number; date?: string; amt?: Num; m?: string };
type OldReturn = { id: number; no?: number; date?: string; cust?: number; sale?: number; items?: OldItem[]; total?: Num; cogs?: Num; refund?: Num; note?: string };
type OldPurchase = { id: number; date?: string; sup?: number; invNo?: string; ledgerNo?: string; detail?: string; items?: OldItem[]; total?: Num; status?: string };
type OldSupplierPayment = { id: number; sup?: number; date?: string; amt?: Num; m?: string; note?: string; pur?: number | null; adj?: boolean };
type OldSettings = {
  shop?: string; addr?: string; phone?: string; ntn?: string; prefix?: string; foot?: string; terms?: string; tag?: string;
  branches?: { name?: string; addr?: string }[];
};

export type OldBackup = {
  lastBackup?: string; set?: OldSettings; cats?: string[]; units?: string[];
  products: OldProduct[]; customers: OldCustomer[]; suppliers: OldSupplier[]; sales: OldSale[]; payments: OldPayment[];
  returns: OldReturn[]; purchases: OldPurchase[]; spay: OldSupplierPayment[];
};

const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

/** Reads the old software's backup file. Throws a clear message if it is some other file. */
export function parseOldBackup(text: string): OldBackup {
  let raw: unknown;
  try { raw = JSON.parse(text.replace(/^﻿/, "")); } catch { throw new UserError("Ye purane software ka backup file nahi hai."); }
  const d = raw as Record<string, unknown>;
  if (!d || typeof d !== "object" || !Array.isArray(d.products) || !Array.isArray(d.sales) || typeof d.set !== "object") {
    throw new UserError("Ye purane software ka backup file nahi hai.");
  }
  const withId = <T extends { id: number }>(v: unknown) => list<T>(v).filter((x) => x && typeof x === "object" && Number.isFinite(Number(x.id)));
  return {
    lastBackup: typeof d.lastBackup === "string" ? d.lastBackup : undefined,
    set: (d.set ?? {}) as OldSettings,
    cats: list<string>(d.cats).filter((c) => typeof c === "string"),
    units: list<string>(d.units).filter((c) => typeof c === "string"),
    products: withId<OldProduct>(d.products), customers: withId<OldCustomer>(d.customers), suppliers: withId<OldSupplier>(d.suppliers),
    sales: withId<OldSale>(d.sales), payments: withId<OldPayment>(d.payments), returns: withId<OldReturn>(d.returns),
    purchases: withId<OldPurchase>(d.purchases), spay: withId<OldSupplierPayment>(d.spay),
  };
}

export type OldBackupPreview = {
  shop: string; backupDate: string | null;
  products: number; categories: number; customers: number; suppliers: number;
  sales: number; cancelledSales: number; payments: number; returns: number; purchases: number; supplierPayments: number;
};

export function previewOldBackup(b: OldBackup): OldBackupPreview {
  return {
    shop: b.set?.shop?.trim() || "", backupDate: b.lastBackup ?? null,
    products: b.products.length, categories: b.cats?.length ?? 0, customers: b.customers.length, suppliers: b.suppliers.length,
    sales: b.sales.filter((s) => s.status !== "cancelled").length, cancelledSales: b.sales.filter((s) => s.status === "cancelled").length,
    payments: b.payments.length, returns: b.returns.length, purchases: b.purchases.length, supplierPayments: b.spay.length,
  };
}

// ---------- clearing ----------
/** Tables emptied before the import. Every table that holds shop data must be here (a test checks it). */
export const CLEARED_TABLES = [
  "customer_return_items", "customer_returns", "payment_allocations", "payments", "held_bills", "quotation_items",
  "sale_items", "stock_movements", "product_rates", "purchase_items", "supplier_payments", "supplier_return_items",
  "supplier_returns", "supplier_refunds", "purchases", "suppliers", "expenses", "day_closings", "paint_formulas", "quotations", "sales",
  "label_prints", "product_photos", "products", "categories", "counters",
] as const;
/** Tables that are kept: logins, the log, this PC's backups and settings, units. Customers keep only "Walk-in Customer". */
export const KEPT_TABLES = ["users", "sessions", "audit_log", "login_attempts", "backups", "app_settings", "units", "customers"] as const;

function clearShopData(db: DB) {
  db.exec("UPDATE sales SET quotation_id = NULL, edited_from = NULL; UPDATE quotations SET sale_id = NULL;");
  for (const t of CLEARED_TABLES) db.exec(`DELETE FROM ${t}`);
  db.exec("DELETE FROM customers WHERE is_walkin = 0");
  if (!db.prepare("SELECT 1 FROM customers WHERE is_walkin = 1").get()) {
    db.prepare("INSERT INTO customers(name, is_walkin, created_at) VALUES ('Walk-in Customer', 1, ?)").run(nowIso());
  }
}

// ---------- import ----------
export type OldImportResult = OldBackupPreview & {
  safetyBackup: string | null;
  customerBalances: { name: string; balance: number }[];   // paisa, udhaar left
  supplierBalances: { name: string; payable: number }[];   // paisa, the shop owes
  skipped: string[];                                       // what could not be put in, in plain words
};

const n = (v: Num, d = 0) => { const x = Number(v); return Number.isFinite(x) ? x : d; };
const money = (v: Num) => Math.max(0, toPaisa(n(v)));
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const pad = (x: number, w: number) => String(x).padStart(w, "0");
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const method = (m: unknown): PaymentMethod => (PAYMENT_METHODS.includes(m as PaymentMethod) ? (m as PaymentMethod) : "cash");
const CUSTOMER_TYPE: Record<string, string> = { wholesale: "shopkeeper", shopkeeper: "shopkeeper", contractor: "contractor", retail: "regular" };
const UNIT: Record<string, string> = { liter: "litre", litre: "litre", ltr: "litre" };
const SECTION = "paint";

/**
 * Puts the old software's data in place of this software's shop data, in one transaction.
 * Used by importOldBackup (which checks the password and makes the safety backup first) and by tests.
 */
export function loadOldBackup(db: DB, actor: Actor, b: OldBackup): Omit<OldImportResult, "safetyBackup"> {
  assertCan(actor.role, "backup.manage");
  const skipped: string[] = [];
  return db.transaction(() => {
    clearShopData(db);
    const now = nowIso();
    const backupDate = isDate(b.lastBackup) ? b.lastBackup : now.slice(0, 10);
    const reason = `Purane software se (backup ${backupDate})`;
    // A time on the old date (shop time 12:00 + a few seconds per record, so the order is kept).
    let tick = 0;
    const at = (date: unknown) => {
      const d = isDate(date) ? date : backupDate;
      const t = new Date(Date.parse(`${d}T07:00:00Z`) + (tick++ % 36000) * 1000);
      return { createdAt: t.toISOString(), localDate: d };
    };

    // Categories and units
    const insCat = db.prepare("INSERT OR IGNORE INTO categories(name) VALUES (?)");
    const insUnit = db.prepare("INSERT OR IGNORE INTO units(name) VALUES (?)");
    const category = (c: unknown) => { const name = text(c) || "Other"; insCat.run(name); return name; };
    const unit = (u: unknown) => { const raw = text(u).toLowerCase() || "piece"; const name = UNIT[raw] ?? raw; insUnit.run(name); return name; };
    for (const c of b.cats ?? []) category(c);
    for (const u of b.units ?? []) unit(u);

    // Products
    const codes = new Set<string>();
    const barcodes = new Set<string>();
    const uniqueCode = (want: string) => {
      let code = want; let i = 2;
      while (codes.has(code.toLowerCase())) code = `${want}-${i++}`;
      codes.add(code.toLowerCase());
      return code;
    };
    const insProduct = db.prepare(
      `INSERT INTO products(name, code, barcode, category, unit, purchase_price, sale_price, quantity, reorder_level, brand,
                            section, active, is_dummy, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,?,?)`,
    );
    const insMove = db.prepare(
      `INSERT INTO stock_movements(product_id, created_at, type, qty_change, balance_after, reference, reason, user_id)
       VALUES (?,?, 'import', ?, ?, 'old-backup', ?, ?)`,
    );
    const productIds = new Map<number, number>();
    const productInfo = new Map<number, { name: string; unit: string }>();
    for (const p of b.products) {
      const name = text(p.name) || `Product ${p.id}`;
      const code = uniqueCode(text(p.sku) || `M-${p.id}`);
      let barcode: string | null = text(p.barcode) || null;
      if (barcode && barcodes.has(barcode)) barcode = null;
      if (barcode) barcodes.add(barcode);
      const qty = round3(n(p.stock));
      const u = unit(p.unit);
      const id = Number(insProduct.run(name, code, barcode, category(p.cat), u, money(p.cost), money(p.price), qty,
        Math.max(0, n(p.min)), text(p.brand) || null, SECTION, 1, now, now).lastInsertRowid);
      insMove.run(id, now, qty, qty, reason, actor.id);
      productIds.set(Number(p.id), id);
      productInfo.set(id, { name, unit: u });
    }
    // A product the old software had deleted but that is still on an old bill or purchase: kept as inactive.
    let deletedProducts = 0;
    const productFor = (it: OldItem): number => {
      const pid = Number(it.pid);
      const found = productIds.get(pid);
      if (found) return found;
      const name = text(it.name) || `Product ${pid}`;
      const id = Number(insProduct.run(name, uniqueCode(`OLD-${Number.isFinite(pid) ? pid : deletedProducts + 1}`), null, category("Other"), unit("piece"),
        money(it.cost), money(it.price), 0, 0, null, SECTION, 0, now, now).lastInsertRowid);
      productIds.set(pid, id);
      productInfo.set(id, { name, unit: "piece" });
      deletedProducts++;
      return id;
    };
    let chargesId: number | null = null;
    const chargesProduct = () => {
      if (chargesId) return chargesId;
      chargesId = Number(insProduct.run("Kiraya / extra charges", uniqueCode("CHARGES"), null, category("Other"), unit("piece"),
        0, 0, 0, 0, null, SECTION, 0, now, now).lastInsertRowid);
      productInfo.set(chargesId, { name: "Kiraya / extra charges", unit: "piece" });
      return chargesId;
    };

    // Customers
    const walkIn = (db.prepare("SELECT id FROM customers WHERE is_walkin = 1 LIMIT 1").get() as { id: number }).id;
    const customerIds = new Map<number, number>();
    const insCustomer = db.prepare("INSERT INTO customers(name, phone, address, customer_type, created_at) VALUES (?,?,?,?,?)");
    const phones = new Set<string>();
    for (const c of b.customers) {
      let phone: string | null = text(c.phone) || null;
      if (phone && phones.has(phone)) phone = null;
      if (phone) phones.add(phone);
      const id = Number(insCustomer.run(text(c.name) || `Customer ${c.id}`, phone, text(c.addr) || null,
        CUSTOMER_TYPE[text(c.type).toLowerCase()] ?? "regular", now).lastInsertRowid);
      customerIds.set(Number(c.id), id);
    }

    // Suppliers
    const supplierIds = new Map<number, number>();
    const insSupplier = db.prepare("INSERT INTO suppliers(name, phone, notes, created_at) VALUES (?,?,?,?)");
    for (const s of b.suppliers) {
      supplierIds.set(Number(s.id), Number(insSupplier.run(text(s.name) || `Supplier ${s.id}`, text(s.phone) || null, text(s.addr) || null, now).lastInsertRowid));
    }
    const supplierFor = (id: unknown) => {
      const k = Number(id);
      if (!supplierIds.has(k)) supplierIds.set(k, Number(insSupplier.run(`Supplier ${k} (purane software se)`, null, null, now).lastInsertRowid));
      return supplierIds.get(k)!;
    };

    // Bills, khata payments and returns, in the order they happened.
    const insSale = db.prepare(
      `INSERT INTO sales(bill_no, client_txn_id, created_at, local_date, user_id, customer_id, subtotal, discount, total, paid_amount,
                         change_given, credit_amount, status, cancel_reason, cancelled_by, cancelled_at, section)
       VALUES (?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,?)`,
    );
    const insItem = db.prepare(
      `INSERT INTO sale_items(sale_id, product_id, product_name, unit, quantity, sale_price, cost_price, line_total) VALUES (?,?,?,?,?,?,?,?)`,
    );
    const insPayment = db.prepare(
      `INSERT INTO payments(created_at, local_date, kind, direction, method, amount, sale_id, customer_id, user_id, notes)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
    );
    const billNos = new Set<string>();
    const uniqueBill = (want: string) => { let no = want; let i = 2; while (billNos.has(no)) no = `${want}-${i++}`; billNos.add(no); return no; };
    const sales = new Map<number, { id: number; customerId: number; billNo: string; items: Map<number, number> }>();
    const prefix = text(b.set?.prefix) || "INV-";

    const putSale = (s: OldSale) => {
      const cancelled = s.status === "cancelled";
      const known = customerIds.get(Number(s.cust));
      let customerId = known ?? walkIn;
      const no = Number.isFinite(Number(s.no)) ? Number(s.no) : s.id;
      const billNo = uniqueBill(s.kind === "bill" ? `B-${pad(no, 6)}` : `${prefix}${pad(no, 6)}`);
      // Lines: the old bill's items, plus delivery/extra charges and tax as one more line.
      const lines = list<OldItem>(s.items).filter((it) => n(it.qty) > 0).map((it) => {
        const pid = productFor(it);
        const qty = round3(n(it.qty));
        const price = money(it.price);
        return { pid, name: text(it.name) || productInfo.get(pid)!.name, unit: productInfo.get(pid)!.unit, qty, price, cost: money(it.cost), total: lineTotal(price, qty) };
      });
      const extra = money(s.charge) + money(s.tax);
      if (extra > 0) lines.push({ pid: chargesProduct(), name: "Kiraya / extra charges", unit: "piece", qty: 1, price: extra, cost: 0, total: extra });
      let subtotal = lines.reduce((t, l) => t + l.total, 0);
      let discount = Math.min(money(s.disc), subtotal);
      const oldTotal = s.total == null ? subtotal - discount : money(s.total);
      // If the old total differs (rounding, tax worked out differently), the bill keeps the old total.
      if (oldTotal > subtotal - discount) {
        const diff = oldTotal - (subtotal - discount);
        lines.push({ pid: chargesProduct(), name: "Kiraya / extra charges", unit: "piece", qty: 1, price: diff, cost: 0, total: diff });
        subtotal += diff;
      } else if (oldTotal < subtotal - discount) {
        discount = subtotal - oldTotal;
      }
      const total = subtotal - discount;
      const paid = Math.min(money(s.paid), total);
      let credit = total - paid;
      if (credit > 0 && !known && !cancelled) {
        // Udhaar for a customer the old software no longer had: kept under a named customer so it isn't lost.
        customerId = Number(insCustomer.run(`Customer ${s.cust} (purane software se)`, null, null, "regular", now).lastInsertRowid);
        customerIds.set(Number(s.cust), customerId);
      }
      if (customerId === walkIn) credit = 0;

      // "Previous balance" added on the bill in the old software: udhaar only, just before the bill.
      const prev = cancelled || customerId === walkIn ? 0 : money(s.prevExtra);
      if (prev > 0) {
        const t = at(s.date);
        const pb = uniqueBill(`BAQAYA-${billNo}`);
        insSale.run(pb, `old-baqaya-${s.id}`, t.createdAt, t.localDate, actor.id, customerId, 0, 0, 0, 0, prev, "completed", null, null, null, SECTION);
      }

      const t = at(s.date);
      const saleId = Number(insSale.run(billNo, `old-sale-${s.id}`, t.createdAt, t.localDate, actor.id, customerId, subtotal, discount, total,
        total - credit, credit, cancelled ? "cancelled" : "completed", cancelled ? "Purane software mein cancel tha" : null,
        cancelled ? actor.id : null, cancelled ? t.createdAt : null, SECTION).lastInsertRowid);
      const items = new Map<number, number>();
      for (const l of lines) {
        const itemId = Number(insItem.run(saleId, l.pid, l.name, l.unit, l.qty, l.price, l.cost, l.total).lastInsertRowid);
        if (!items.has(l.pid)) items.set(l.pid, itemId);
      }
      if (!cancelled && total - credit > 0) {
        insPayment.run(t.createdAt, t.localDate, "sale", "in", method(s.method), total - credit, saleId, customerId, actor.id, null);
      }
      sales.set(Number(s.id), { id: saleId, customerId, billNo, items });
    };

    const putPayment = (p: OldPayment) => {
      const customerId = customerIds.get(Number(p.cust));
      const amount = money(p.amt);
      if (!amount) return;
      if (!customerId) {
        skipped.push(`Rs ${n(p.amt).toLocaleString("en-PK")} payment (${p.date ?? ""}) of a customer the old software had deleted`);
        return;
      }
      const t = at(p.date);
      const paymentId = Number(insPayment.run(t.createdAt, t.localDate, "khata", "in", method(p.m), amount, null, customerId, actor.id, "Purane software se").lastInsertRowid);
      const bills = db.prepare(
        `SELECT id, credit_amount - credit_paid AS outstanding FROM sales
         WHERE customer_id = ? AND status = 'completed' AND credit_amount > credit_paid ORDER BY local_date, id`,
      ).all(customerId) as { id: number; outstanding: number }[];
      let left = amount;
      for (const bill of bills) {
        if (!left) break;
        const take = Math.min(left, bill.outstanding);
        db.prepare("UPDATE sales SET credit_paid = credit_paid + ? WHERE id = ?").run(take, bill.id);
        db.prepare("INSERT INTO payment_allocations(payment_id, sale_id, amount) VALUES (?,?,?)").run(paymentId, bill.id, take);
        left -= take;
      }
    };

    let returnCount = 0;
    const putReturn = (r: OldReturn) => {
      const sale = sales.get(Number(r.sale));
      if (!sale) { skipped.push(`Return no. ${r.no ?? r.id}: its bill was not in the file`); return; }
      const rows = list<OldItem>(r.items).filter((it) => n(it.qty) > 0).map((it) => {
        const pid = productFor(it);
        let itemId = sale.items.get(pid);
        if (!itemId) {
          // An item returned that is not on that bill (rare in the old software): linked to the bill's first line.
          itemId = [...sale.items.values()][0];
        }
        const qty = round3(n(it.qty));
        return { pid, itemId, name: text(it.name) || productInfo.get(pid)!.name, unit: productInfo.get(pid)!.unit, qty,
          total: lineTotal(money(it.price), qty), cost: lineTotal(money(it.cost), qty) };
      }).filter((x) => x.itemId);
      if (!rows.length) { skipped.push(`Return no. ${r.no ?? r.id}: no items`); return; }
      const total = r.total == null ? rows.reduce((s, x) => s + x.total, 0) : money(r.total);
      const cost = r.cogs == null ? rows.reduce((s, x) => s + x.cost, 0) : money(r.cogs);
      const s = db.prepare("SELECT credit_amount - credit_paid AS outstanding FROM sales WHERE id = ?").get(sale.id) as { outstanding: number };
      const adjusted = Math.min(Math.max(0, s.outstanding), total);
      const refund = total - adjusted;
      const t = at(r.date);
      returnCount++;
      const returnNo = `RT-${pad(Number.isFinite(Number(r.no)) ? Number(r.no) : returnCount, 6)}`;
      const returnId = Number(db.prepare(
        `INSERT INTO customer_returns(return_no, sale_id, customer_id, created_at, local_date, total, cost_total, udhaar_adjusted,
                                      refund_amount, refund_method, reason, user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(returnNo, sale.id, sale.customerId, t.createdAt, t.localDate, total, cost, adjusted, refund, refund > 0 ? "cash" : null,
        text(r.note) || "Purane software se", actor.id).lastInsertRowid);
      const insRetItem = db.prepare(
        `INSERT INTO customer_return_items(return_id, sale_item_id, product_id, product_name, unit, quantity, line_total, cost_total)
         VALUES (?,?,?,?,?,?,?,?)`,
      );
      for (const x of rows) insRetItem.run(returnId, x.itemId, x.pid, x.name, x.unit, x.qty, x.total, x.cost);
      if (adjusted > 0) db.prepare("UPDATE sales SET credit_paid = credit_paid + ? WHERE id = ?").run(adjusted, sale.id);
      if (refund > 0) {
        insPayment.run(t.createdAt, t.localDate, "sale_reversal", "out", "cash", refund, sale.id, sale.customerId, actor.id, `Return ${returnNo} (bill ${sale.billNo})`);
      }
    };

    type Ev = { date: string; id: number; order: number; run: () => void };
    const events: Ev[] = [
      ...b.sales.map((s) => ({ date: isDate(s.date) ? s.date : backupDate, id: Number(s.id), order: 0, run: () => putSale(s) })),
      ...b.payments.map((p) => ({ date: isDate(p.date) ? p.date : backupDate, id: Number(p.id), order: 1, run: () => putPayment(p) })),
      ...b.returns.map((r) => ({ date: isDate(r.date) ? r.date : backupDate, id: Number(r.id), order: 2, run: () => putReturn(r) })),
    ].sort((a, c) => a.date.localeCompare(c.date) || a.id - c.id || a.order - c.order);
    for (const e of events) e.run();

    // Purchases (supplier invoices) and supplier payments
    const purchases = [...b.purchases].sort((a, c) => (isDate(a.date) ? a.date : backupDate).localeCompare(isDate(c.date) ? c.date : backupDate) || a.id - c.id);
    const purchaseIds = new Map<number, number>();
    const insPurchase = db.prepare(
      `INSERT INTO purchases(purchase_no, supplier_id, status, invoice_no, notes, total, created_at, order_date, received_at, received_date, user_id, received_by)
       VALUES (?,?, 'received', ?,?,?,?,?,?,?,?,?)`,
    );
    const insPItem = db.prepare(
      `INSERT INTO purchase_items(purchase_id, product_id, product_name, unit, quantity, unit_cost, line_total, landed_cost) VALUES (?,?,?,?,?,?,?,?)`,
    );
    purchases.forEach((p, i) => {
      const t = at(p.date);
      const items = list<OldItem>(p.items).filter((it) => n(it.qty) > 0);
      const lines = items.map((it) => {
        const pid = productFor(it);
        const qty = round3(n(it.qty));
        const cost = money(it.cost);
        return { pid, name: text(it.name) || productInfo.get(pid)!.name, unit: productInfo.get(pid)!.unit, qty, cost, total: lineTotal(cost, qty) };
      });
      const total = p.total == null ? lines.reduce((s, l) => s + l.total, 0) : money(p.total);
      const notes = [text(p.detail), text(p.ledgerNo) ? `Ledger ${text(p.ledgerNo)}` : ""].filter(Boolean).join(" · ") || null;
      const id = Number(insPurchase.run(`PO-${pad(i + 1, 5)}`, supplierFor(p.sup), text(p.invNo) || null, notes, total,
        t.createdAt, t.localDate, t.createdAt, t.localDate, actor.id, actor.id).lastInsertRowid);
      for (const l of lines) insPItem.run(id, l.pid, l.name, l.unit, l.qty, l.cost, l.total, l.cost);
      purchaseIds.set(Number(p.id), id);
    });
    const insSPay = db.prepare(
      `INSERT INTO supplier_payments(supplier_id, purchase_id, created_at, local_date, method, amount, notes, user_id) VALUES (?,?,?,?,?,?,?,?)`,
    );
    const spays = [...b.spay].sort((a, c) => (isDate(a.date) ? a.date : backupDate).localeCompare(isDate(c.date) ? c.date : backupDate) || a.id - c.id);
    for (const sp of spays) {
      const amount = money(sp.amt);
      if (!amount) continue;
      const t = at(sp.date);
      const note = [text(sp.note), sp.adj ? "(adjustment / credit memo)" : ""].filter(Boolean).join(" ") || null;
      insSPay.run(supplierFor(sp.sup), sp.pur != null ? purchaseIds.get(Number(sp.pur)) ?? null : null, t.createdAt, t.localDate,
        method(sp.m), amount, note, actor.id);
    }

    // Numbers for new records continue after the imported ones (new bills are MH-000001 onwards).
    const setCounter = db.prepare("INSERT INTO counters(name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value");
    setCounter.run("purchase", purchases.length);
    const maxReturn = (db.prepare("SELECT MAX(CAST(substr(return_no, 4) AS INTEGER)) AS m FROM customer_returns").get() as { m: number | null }).m ?? 0;
    setCounter.run("customer_return", maxReturn);

    // Shop details from the old software, saved for the receipt / shop name.
    const set = b.set ?? {};
    const keep: [string, string][] = [
      ["shop_name", text(set.shop)], ["shop_phone", text(set.phone)], ["shop_address", text(set.addr)], ["shop_ntn", text(set.ntn)],
      ["shop_tagline", text(set.tag)], ["receipt_footer", text(set.foot)], ["receipt_terms", text(set.terms)],
      ["shop_branches", JSON.stringify(list<{ name?: string; addr?: string }>(set.branches).map((x) => ({ name: text(x?.name), addr: text(x?.addr) })))],
    ];
    for (const [k, v] of keep) setSetting(db, k, v && v !== "[]" ? v : null);

    if (deletedProducts) skipped.push(`${deletedProducts} products that the old software had deleted but are on old bills: kept as inactive (hidden from sale)`);
    const preview = previewOldBackup(b);
    const customerBalances = db.prepare(
      `SELECT c.name, COALESCE(SUM(s.credit_amount - s.credit_paid), 0) AS balance FROM customers c
       LEFT JOIN sales s ON s.customer_id = c.id AND s.status = 'completed' WHERE c.is_walkin = 0 GROUP BY c.id ORDER BY c.name`,
    ).all() as { name: string; balance: number }[];
    const supplierBalances = db.prepare(
      `SELECT s.name,
         COALESCE((SELECT SUM(p.total) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'received'), 0)
         - COALESCE((SELECT SUM(sp.amount) FROM supplier_payments sp WHERE sp.supplier_id = s.id), 0) AS payable
       FROM suppliers s ORDER BY s.name`,
    ).all() as { name: string; payable: number }[];
    audit(db, { userId: actor.id, action: "import.old_backup", reason, after: { ...preview, skipped } });
    // Plain objects (SQLite rows have no prototype), so the screen can show them.
    return {
      ...preview, skipped,
      customerBalances: customerBalances.map((c) => ({ name: c.name, balance: c.balance })),
      supplierBalances: supplierBalances.map((c) => ({ name: c.name, payable: c.payable })),
    };
  })();
}

/**
 * The Owner's one-click import: checks the password, makes a safety backup of the current data
 * ("Before restore" in the backup list, so the import can be undone with Restore), then imports.
 */
export function importOldBackup(db: DB, actor: Actor, input: { fileText: string; password: string }): OldImportResult {
  assertCan(actor.role, "backup.manage");
  if (!checkOwnPassword(db, actor, input.password ?? "")) throw new UserError("Password ghalat hai.");
  const b = parseOldBackup(input.fileText);
  const safety = createBackup(db, actor, "before_restore");
  return { ...loadOldBackup(db, actor, b), safetyBackup: safety.db_file };
}
