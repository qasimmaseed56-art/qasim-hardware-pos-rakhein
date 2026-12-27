import type { DB } from "../db";
import { audit, nextCounter } from "../db";
import { assertCan, can } from "../permissions";
import { lineTotal } from "../money";
import { addDays, daysBetween, localDate, nowIso } from "../time";
import { type Actor, UserError } from "./actor";
import { round3, type ProductRow } from "./products";
import { assertDayOpen } from "./daylock";
import { rateFor } from "./rates";
import { rulesFor } from "./cashier-rules";
import { cleanCustom, customProduct, type CustomItem } from "./custom";
import { isSection, parseSection, wrongSectionMessage, type Section } from "../sections";

export const PAYMENT_METHODS = ["cash", "card", "bank", "easypaisa", "jazzcash"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export type SaleItemInput = {
  productId: number;                         // ignored for a custom item
  quantity: number;
  mixNote?: string | null;                   // custom-mixed paint formula (SRS PT-04)
  /** Owner only: a different price for this item on this bill (paisa). */
  price?: number | null;
  /** An item that is not in the product list ("Bahar ki cheez"): billed by name and price, no stock. */
  custom?: CustomItem | null;
};

export type SaleInput = {
  clientTxnId: string;                       // unique id made by the browser; repeats are ignored
  items: SaleItemInput[];
  section?: Section;                         // which billing screen made the bill (Hardware "A", Electric, Paints); default A
  quotationId?: number | null;               // bill made from a quotation (FR-22): its quoted prices are used
  discount: number;                          // paisa
  customerId: number | null;                 // null = walk-in
  payments: { method: PaymentMethod; amount: number }[]; // amounts handed over (paisa)
  dueDays?: number | null;                   // for udhaar
  allowNegativeStock?: boolean;              // after the stock warning (Owner and Cashier)
  /** Required with allowNegativeStock when stock is short: why the bill is made anyway. The Owner sees these sales. */
  negativeStockReason?: string | null;
  /**
   * Present when the bill was made while the device had no connection and is being synced now.
   * The sale already happened, so it is recorded with the time and prices shown to the customer,
   * even if stock is now short (that is written to the audit log).
   */
  offline?: { createdAt: string; prices: Record<string, number> } | null;
  /** Set only by editSale: the bill being replaced. Its items keep the price they were sold at. */
  editOf?: number | null;
};

export type SaleResult = {
  saleId: number; billNo: string; total: number; paid: number; change: number; credit: number; duplicate: boolean;
};

export function walkInCustomerId(db: DB): number {
  return (db.prepare("SELECT id FROM customers WHERE is_walkin = 1 LIMIT 1").get() as { id: number }).id;
}

/** Code of the error when a Cashier's bill is beyond the Owner's limits and an Owner has to approve it. */
export const NEEDS_OWNER = "NEEDS_OWNER";

/**
 * Save a bill. Prices and costs come from the database, never from the browser; only the Owner can charge another price,
 * and a custom item carries its own. `approvedBy` is the Owner whose password was checked for this bill (never browser input).
 * Saving the bill, the payments and the stock decrease happen in one transaction.
 */
export function completeSale(db: DB, actor: Actor, input: SaleInput, approvedBy: Actor | null = null): SaleResult {
  assertCan(actor.role, "sale.create");
  if (!input.clientTxnId || input.clientTxnId.length < 8) throw new UserError("Transaction id missing.");

  // Idempotency: the same bill sent twice (double click, offline retry) is saved once.
  const existing = db.prepare("SELECT id FROM sales WHERE client_txn_id = ?").get(input.clientTxnId) as { id: number } | undefined;
  if (existing) return { ...summarize(db, existing.id), duplicate: true };

  if (!input.items?.length) throw new UserError("Bill mein koi item nahi hai.");
  const merged = new Map<number, number>();
  const mixNotes = new Map<number, string>();
  const newPrices = new Map<number, number>();
  const customs: { item: Required<CustomItem>; qty: number }[] = [];
  for (const it of input.items) {
    if (!(it.quantity > 0) || !Number.isFinite(it.quantity)) throw new UserError("Quantity sahi nahi hai.");
    if (it.custom) { customs.push({ item: cleanCustom(it.custom), qty: round3(it.quantity) }); continue; }
    if (it.price !== undefined && it.price !== null) {
      if (!Number.isInteger(it.price) || it.price < 0) throw new UserError("Qeemat sahi nahi hai.");
      newPrices.set(it.productId, it.price);
    }
    merged.set(it.productId, round3((merged.get(it.productId) ?? 0) + it.quantity));
    const note = typeof it.mixNote === "string" ? it.mixNote.trim().slice(0, 500) : "";
    if (note && !mixNotes.has(it.productId)) mixNotes.set(it.productId, note);
  }
  const section = input.section ?? "A";
  if (!isSection(section)) throw new UserError("Section sahi nahi hai.");
  const discount = input.discount ?? 0;
  if (!Number.isInteger(discount) || discount < 0) throw new UserError("Discount sahi nahi hai.");
  for (const p of input.payments ?? []) {
    if (!PAYMENT_METHODS.includes(p.method)) throw new UserError("Payment method sahi nahi hai.");
    if (!Number.isInteger(p.amount) || p.amount < 0) throw new UserError("Payment amount sahi nahi hai.");
  }
  const offline = input.offline ?? null;
  let createdAt = nowIso();
  if (offline) {
    const t = Date.parse(offline.createdAt);
    if (!Number.isFinite(t) || t > Date.now() + 10 * 60000 || t < Date.now() - 30 * 86400000) {
      throw new UserError("Offline bill ka waqt sahi nahi hai.");
    }
    createdAt = new Date(t).toISOString();
  }
  const allowNegative = !!input.allowNegativeStock || !!offline;
  if (input.allowNegativeStock) assertCan(actor.role, "sale.allow_negative_stock");

  return db.transaction((): SaleResult => {
    const now = createdAt;
    const today = localDate(new Date(createdAt));
    // A bill made offline already happened, so it is still recorded (and audited below).
    if (!offline) assertDayOpen(db, today);
    const getProduct = db.prepare("SELECT * FROM products WHERE id = ?");

    const walkIn = walkInCustomerId(db);
    const customerId = input.customerId ?? walkIn;
    const customer = db.prepare("SELECT id, is_walkin, customer_type, phone FROM customers WHERE id = ?").get(customerId) as
      { id: number; is_walkin: number; customer_type: string | null; phone: string | null } | undefined;
    if (!customer) throw new UserError("Customer nahi mila.");
    // FR-22: an open quotation keeps its quoted prices when it becomes the bill.
    let quoted: Map<number, number> | null = null;
    if (input.quotationId) {
      const q = db.prepare("SELECT id, status, section FROM quotations WHERE id = ?").get(input.quotationId) as { id: number; status: string; section: string } | undefined;
      if (!q) throw new UserError("Quotation nahi mili.");
      if (q.status !== "open") throw new UserError("Ye quotation pehle hi bill ban chuki hai ya cancel hai.");
      if (q.section !== section) throw new UserError("Section sahi nahi hai.");
      quoted = new Map((db.prepare("SELECT product_id, price FROM quotation_items WHERE quotation_id = ?").all(q.id) as { product_id: number; price: number }[])
        .map((r) => [r.product_id, r.price]));
    }

    // Editing a bill: items that were on the old bill keep the price they were sold at.
    const oldPrices = input.editOf
      ? new Map((db.prepare("SELECT product_id, sale_price FROM sale_items WHERE sale_id = ?").all(input.editOf) as { product_id: number; sale_price: number }[])
        .map((r) => [r.product_id, r.sale_price]))
      : null;

    const lines: { p: ProductRow; qty: number; total: number }[] = [];
    const priceChanges: { name: string; from: number; to: number }[] = [];
    const shortages: { name: string; available: number; requested: number }[] = [];
    for (const [productId, qty] of merged) {
      const p = getProduct.get(productId) as ProductRow | undefined;
      if (!p || p.is_custom || (!p.active && !offline)) throw new UserError("Bill mein aik product ab available nahi hai.");
      // An item is billed only in its own section (Hardware, Electric or Paints).
      if ((p.section ?? "A") !== section) {
        throw new UserError(wrongSectionMessage(p.name, parseSection(p.section, "A")));
      }
      // Price: quoted price (FR-22) > the customer's special rate (FR-25) > normal sale price.
      p.sale_price = oldPrices?.get(productId) ?? quoted?.get(productId) ?? rateFor(db, productId, customer.is_walkin ? null : customer.customer_type, p.sale_price);
      const newPrice = newPrices.get(productId);
      // Anybody else's price is ignored: the item is billed at its own price.
      if (newPrice !== undefined && newPrice !== p.sale_price && can(actor.role, "sale.change_price")) {
        priceChanges.push({ name: p.name, from: p.sale_price, to: newPrice });
        p.sale_price = newPrice;
      }
      if (offline) {
        // Use the price the customer was charged on the offline device.
        const price = offline.prices[String(productId)];
        if (price !== undefined) {
          if (!Number.isInteger(price) || price < 0) throw new UserError("Offline bill ki qeemat sahi nahi hai.");
          p.sale_price = price;
        }
      }
      if (p.quantity < qty) shortages.push({ name: p.name, available: p.quantity, requested: qty });
      lines.push({ p, qty, total: lineTotal(p.sale_price, qty) });
    }
    for (const c of customs) {
      const p: ProductRow = { ...customProduct(db, section), name: c.item.name, unit: c.item.unit, sale_price: c.item.price, purchase_price: c.item.cost ?? c.item.price };
      lines.push({ p, qty: c.qty, total: lineTotal(c.item.price, c.qty) });
    }
    // Owner's decision (16 Dec 2026): selling below zero stock needs the warning and a written reason.
    const negReason = typeof input.negativeStockReason === "string" ? input.negativeStockReason.trim().slice(0, 300) : "";
    if (shortages.length && !offline && allowNegative && negReason.length < 3) {
      throw new UserError("Zero stock par bill banane ki wajah likhna zaroori hai.", "NEGATIVE_STOCK_REASON", shortages);
    }
    if (shortages.length && !allowNegative) {
      const canOverride = can(actor.role, "sale.allow_negative_stock");
      throw new UserError(
        "Stock kam hai: " + shortages.map((s) => `${s.name} (maujood ${s.available}, chahiye ${s.requested})`).join(", "),
        canOverride ? "INSUFFICIENT_STOCK_OVERRIDABLE" : "INSUFFICIENT_STOCK",
        shortages,
      );
    }

    const subtotal = lines.reduce((s, l) => s + l.total, 0);
    if (discount > subtotal) throw new UserError("Discount bill se zyada nahi ho sakta.");
    const total = subtotal - discount;

    // The Owner's limits for a Cashier (Settings). A bill made offline already happened: it is kept and put on record.
    const beyond = beyondCashierRules(db, actor, { subtotal, discount, customs: customs.map((c) => c.item), quotationId: input.quotationId, editOf: input.editOf });
    if (beyond && !approvedBy && !offline) throw new UserError(beyond, NEEDS_OWNER);

    const tendered = (input.payments ?? []).filter((p) => p.amount > 0);
    const received = tendered.reduce((s, p) => s + p.amount, 0);
    const credit = Math.max(0, total - received);
    const changeDue = Math.max(0, received - total);
    // Change can only be given back from cash.
    const cashTendered = tendered.filter((p) => p.method === "cash").reduce((s, p) => s + p.amount, 0);
    if (changeDue > cashTendered) throw new UserError("Card/bank/mobile payment bill se zyada nahi ho sakti.");

    let dueDate: string | null = null;
    if (credit > 0) {
      if (customer.is_walkin) throw new UserError("Udhaar ke liye customer chunna zaroori hai.");
      // Owner's rule (Dec 2026): no udhaar without a way to contact the customer. A bill made offline already happened, so it is kept.
      if (!offline && !customer.phone?.trim()) throw new UserError("Udhaar ke liye customer ka phone number zaroori hai.");
      const days = input.dueDays ?? 0;
      if (!Number.isInteger(days) || days < 0 || days > 365) throw new UserError("Udhaar wapsi ke din 1 se 365 tak likhein.");
      dueDate = addDays(today, days);
    }

    const billNo = "MH-" + String(nextCounter(db, "bill")).padStart(6, "0");
    const saleId = Number(
      db.prepare(
        `INSERT INTO sales(bill_no, client_txn_id, created_at, local_date, user_id, customer_id, subtotal, discount, total,
                           paid_amount, change_given, credit_amount, due_date, sync_status, section, quotation_id, pdf_saved)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)`,
      ).run(billNo, input.clientTxnId, now, today, actor.id, customerId, subtotal, discount, total,
        total - credit, changeDue, credit, dueDate, offline ? "synced_offline" : "synced", section, quoted ? input.quotationId! : null).lastInsertRowid,
    );
    if (quoted) {
      db.prepare("UPDATE quotations SET status='converted', sale_id=? WHERE id=?").run(saleId, input.quotationId!);
      audit(db, { userId: actor.id, action: "quotation.convert", target: `quotation:${input.quotationId}`, after: { billNo } });
    }

    const insItem = db.prepare(
      `INSERT INTO sale_items(sale_id, product_id, product_name, unit, quantity, sale_price, cost_price, line_total, mix_note)
       VALUES (?,?,?,?,?,?,?,?,?)`,
    );
    const updQty = db.prepare("UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?");
    const insMove = db.prepare(
      `INSERT INTO stock_movements(product_id, created_at, type, qty_change, balance_after, reference, reason, user_id)
       VALUES (?,?, 'sale', ?, ?, ?, ?, ?)`,
    );
    for (const l of lines) {
      // The bill keeps the shade next to the name, so the receipt shows it (SRS workflow "Selling paint").
      const shade = l.p.section === "paint" && (l.p.shade_name || l.p.shade_code)
        ? ` [${[l.p.shade_name, l.p.shade_code].filter(Boolean).join(" ")}${l.p.finish ? ", " + l.p.finish : ""}]` : "";
      const lineName = shade && !l.p.name.includes(shade.trim()) ? l.p.name + shade : l.p.name;
      insItem.run(saleId, l.p.id, lineName, l.p.unit, l.qty, l.p.sale_price, l.p.purchase_price, l.total, mixNotes.get(l.p.id) ?? null);
      if (l.p.is_custom) continue;
      const balance = round3(l.p.quantity - l.qty);
      updQty.run(balance, now, l.p.id);
      insMove.run(l.p.id, now, -l.qty, balance, billNo,
        balance < 0 ? (offline ? "Offline bill synced with short stock" : `Sold below zero stock: ${negReason}`) : offline ? "Offline bill" : null, actor.id);
    }

    // Record what was actually kept: change is taken out of the cash amount.
    let changeLeft = changeDue;
    const insPay = db.prepare(
      `INSERT INTO payments(created_at, local_date, kind, direction, method, amount, sale_id, customer_id, user_id)
       VALUES (?,?, 'sale', 'in', ?, ?, ?, ?, ?)`,
    );
    for (const p of tendered) {
      let amount = p.amount;
      if (p.method === "cash" && changeLeft > 0) {
        const take = Math.min(changeLeft, amount);
        amount -= take;
        changeLeft -= take;
      }
      if (amount > 0) insPay.run(now, today, p.method, amount, saleId, customerId, actor.id);
    }

    if (shortages.length) {
      audit(db, { userId: actor.id, action: offline ? "sale.offline_negative_stock" : "sale.negative_stock", target: `sale:${saleId}`,
        reason: offline ? undefined : negReason, after: shortages });
    }
    if (priceChanges.length) audit(db, { userId: actor.id, action: "sale.change_price", target: `sale:${saleId}`, after: priceChanges });
    if (customs.length) audit(db, { userId: actor.id, action: "sale.custom_item", target: `sale:${saleId}`, after: customs.map((c) => ({ ...c.item, qty: c.qty })) });
    if (beyond) {
      audit(db, { userId: approvedBy?.id ?? actor.id, action: approvedBy ? "sale.owner_approved" : "sale.offline_beyond_limit", target: `sale:${saleId}`,
        reason: beyond, after: { billNo, cashier: actor.name, subtotal, discount } });
    }
    if (offline) {
      audit(db, { userId: actor.id, action: "sale.offline_sync", target: `sale:${saleId}`, after: { createdAt, prices: offline.prices } });
    }
    return { saleId, billNo, total, paid: total - credit, change: changeDue, credit, duplicate: false };
  })();
}

/**
 * Why this bill needs the Owner's approval, or null. What the Owner already agreed to stays allowed: the discount and
 * custom items of the Owner's quotation, and those of the saved bill that is being corrected.
 */
function beyondCashierRules(db: DB, actor: Actor, bill: {
  subtotal: number; discount: number; customs: Required<CustomItem>[]; quotationId?: number | null; editOf?: number | null;
}): string | null {
  const rules = rulesFor(db, actor);
  if (!rules) return null;
  const agreed: { subtotal: number; discount: number; customs: { name: string; price: number }[] }[] = [];
  if (bill.quotationId) {
    const q = db.prepare("SELECT q.subtotal, q.discount, u.role FROM quotations q JOIN users u ON u.id = q.user_id WHERE q.id = ?")
      .get(bill.quotationId) as { subtotal: number; discount: number; role: Actor["role"] } | undefined;
    if (q && can(q.role, "sale.approve")) {
      agreed.push({ ...q, customs: db.prepare("SELECT product_name AS name, price FROM quotation_items WHERE quotation_id = ?").all(bill.quotationId) as { name: string; price: number }[] });
    }
  }
  if (bill.editOf) {
    const s = db.prepare("SELECT subtotal, discount FROM sales WHERE id = ?").get(bill.editOf) as { subtotal: number; discount: number };
    agreed.push({ ...s, customs: db.prepare("SELECT product_name AS name, sale_price AS price FROM sale_items WHERE sale_id = ?").all(bill.editOf) as { name: string; price: number }[] });
  }
  if (rules.maxDiscountPct !== null && bill.discount > 0) {
    // Up to the next whole rupee, so "5%" of an odd amount is never refused for a few paisa.
    const share = (part: number) => Math.ceil((bill.subtotal * part) / 100) * 100;
    const allowed = Math.max(share(rules.maxDiscountPct / 100), ...agreed.map((a) => (a.subtotal > 0 ? share(a.discount / a.subtotal) : 0)));
    if (bill.discount > allowed) return `Cashier ${rules.maxDiscountPct}% tak discount de sakta hai. Is se zyada ke liye Owner ka password chahiye.`;
  }
  if (!rules.customItems && bill.customs.some((c) => !agreed.some((a) => a.customs.some((x) => x.name === c.name && x.price === c.price)))) {
    return "Bahar ki cheez bill karne ke liye Owner ka password chahiye.";
  }
  return null;
}

function summarize(db: DB, saleId: number) {
  const s = db.prepare("SELECT id, bill_no, total, paid_amount, change_given, credit_amount FROM sales WHERE id = ?").get(saleId) as {
    id: number; bill_no: string; total: number; paid_amount: number; change_given: number; credit_amount: number;
  };
  return { saleId: s.id, billNo: s.bill_no, total: s.total, paid: s.paid_amount, change: s.change_given, credit: s.credit_amount };
}

export type SaleItemView = {
  mix_note?: string | null;
  id: number; product_id: number; product_name: string; unit: string; quantity: number; sale_price: number;
  line_total: number; cost_price?: number; profit?: number;
};

export type SaleView = {
  id: number; bill_no: string; created_at: string; local_date: string; user_name: string;
  customer_id: number; customer_name: string; customer_phone: string | null; is_walkin: number;
  subtotal: number; discount: number; total: number; paid_amount: number; change_given: number;
  credit_amount: number; credit_paid: number; due_date: string | null; status: string; section: Section;
  cancel_reason: string | null; cancelled_at: string | null; cancelled_by_name: string | null;
  items: SaleItemView[]; payments: { method: string; amount: number }[];
  profit?: number;                 // profit on the bill as sold (after discount, before any return)
  /** Goods the customer brought back (value they paid for them) and the sale left after that. */
  returned: number; netTotal: number;
  /** Owner/cashier with cost view: cost of goods brought back, profit and margin on what is really sold now. */
  returnedCost?: number; profitAfterReturns?: number; marginAfterReturns?: number | null;
  /** Bill edits: the old bill this one replaced, and the new bill that replaced this one. */
  edited_from: number | null; editedFromNo?: string | null; replacedBy?: { id: number; bill_no: string } | null;
};

export function getSale(db: DB, actor: Actor, id: number): SaleView | null {
  assertCan(actor.role, "sale.view");
  const s = db.prepare(
    `SELECT s.*, u.name AS user_name, c.name AS customer_name, c.phone AS customer_phone, c.is_walkin,
            cu.name AS cancelled_by_name
     FROM sales s JOIN users u ON u.id = s.user_id JOIN customers c ON c.id = s.customer_id
     LEFT JOIN users cu ON cu.id = s.cancelled_by WHERE s.id = ?`,
  ).get(id) as Omit<SaleView, "items" | "payments"> | undefined;
  if (!s) return null;
  const showCost = can(actor.role, "product.view_cost");
  const rawItems = db.prepare("SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id").all(id) as (SaleItemView & { cost_price: number })[];
  const items = rawItems.map((i) => {
    const base: SaleItemView = {
      id: i.id, product_id: i.product_id, product_name: i.product_name, unit: i.unit, quantity: i.quantity,
      sale_price: i.sale_price, line_total: i.line_total, mix_note: i.mix_note ?? null,
    };
    if (showCost) {
      base.cost_price = i.cost_price;
      base.profit = i.line_total - Math.round(i.cost_price * i.quantity);
    }
    return base;
  });
  const payments = db.prepare("SELECT method, amount FROM payments WHERE sale_id = ? AND kind = 'sale'").all(id) as { method: string; amount: number }[];
  const ret = db.prepare("SELECT COALESCE(SUM(total),0) AS v, COALESCE(SUM(cost_total),0) AS c FROM customer_returns WHERE sale_id = ?").get(id) as { v: number; c: number };
  const view: SaleView = { ...s, items, payments, returned: ret.v, netTotal: s.total - ret.v };
  view.editedFromNo = s.edited_from ? (db.prepare("SELECT bill_no FROM sales WHERE id = ?").get(s.edited_from) as { bill_no: string } | undefined)?.bill_no ?? null : null;
  view.replacedBy = (db.prepare("SELECT id, bill_no FROM sales WHERE edited_from = ?").get(s.id) as { id: number; bill_no: string } | undefined) ?? null;
  if (showCost) {
    view.profit = items.reduce((a, i) => a + (i.profit ?? 0), 0) - s.discount;
    // Goods brought back: their sale value and their cost both come out, so the profit is only on what was kept.
    view.returnedCost = ret.c;
    view.profitAfterReturns = view.profit - (ret.v - ret.c);
    view.marginAfterReturns = view.netTotal > 0 ? Math.round((view.profitAfterReturns / view.netTotal) * 1000) / 10 : null;
  }
  return view;
}

/** One money or record event on a bill, for the bill page's "payment history" and "edit / cancel record". */
export type SaleHistoryRow = {
  at: string; kind: "sale_payment" | "khata_payment" | "return_cut" | "edited_into" | "edited_from" | "edit_chain" | "cancelled";
  amount: number; method: string | null; by: string | null; note: string | null; ref: string | null; refId: number | null;
};

/**
 * Everything that happened to a bill after the counter, oldest first: money taken at the counter, later khata
 * payments applied to this bill, udhaar cut by a return, the edit that made or replaced it, and its cancellation.
 */
export function saleHistory(db: DB, actor: Actor, saleId: number): SaleHistoryRow[] {
  assertCan(actor.role, "sale.view");
  const s = db.prepare(
    `SELECT s.id, s.created_at, s.edited_from, s.status, s.cancel_reason, s.cancelled_at, u.name AS user_name, cu.name AS cancelled_by_name
     FROM sales s JOIN users u ON u.id = s.user_id LEFT JOIN users cu ON cu.id = s.cancelled_by WHERE s.id = ?`,
  ).get(saleId) as { id: number; created_at: string; edited_from: number | null; status: string; cancel_reason: string | null;
    cancelled_at: string | null; user_name: string; cancelled_by_name: string | null } | undefined;
  if (!s) return [];
  const rows: SaleHistoryRow[] = [];
  const counter = db.prepare(
    `SELECT p.created_at, p.method, p.amount, u.name AS by FROM payments p JOIN users u ON u.id = p.user_id
     WHERE p.sale_id = ? AND p.kind = 'sale' ORDER BY p.id`,
  ).all(saleId) as { created_at: string; method: string; amount: number; by: string }[];
  for (const p of counter) rows.push({ at: p.created_at, kind: "sale_payment", amount: p.amount, method: p.method, by: p.by, note: null, ref: null, refId: null });
  const khata = db.prepare(
    `SELECT p.created_at, p.method, a.amount, p.notes, u.name AS by FROM payment_allocations a
     JOIN payments p ON p.id = a.payment_id JOIN users u ON u.id = p.user_id WHERE a.sale_id = ? ORDER BY p.id`,
  ).all(saleId) as { created_at: string; method: string; amount: number; notes: string | null; by: string }[];
  for (const p of khata) rows.push({ at: p.created_at, kind: "khata_payment", amount: p.amount, method: p.method, by: p.by, note: p.notes, ref: null, refId: null });
  const rets = db.prepare(
    `SELECT r.id, r.return_no, r.created_at, r.udhaar_adjusted, u.name AS by FROM customer_returns r JOIN users u ON u.id = r.user_id
     WHERE r.sale_id = ? AND r.udhaar_adjusted > 0 ORDER BY r.id`,
  ).all(saleId) as { id: number; return_no: string; created_at: string; udhaar_adjusted: number; by: string }[];
  for (const r of rets) rows.push({ at: r.created_at, kind: "return_cut", amount: r.udhaar_adjusted, method: null, by: r.by, note: null, ref: r.return_no, refId: null });
  const editLog = (oldId: number) => db.prepare(
    `SELECT a.created_at, a.reason, u.name AS by FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.action = 'sale.edit' AND a.target = ? ORDER BY a.id DESC LIMIT 1`,
  ).get(`sale:${oldId}`) as { created_at: string; reason: string | null; by: string | null } | undefined;
  if (s.edited_from) {
    const old = db.prepare("SELECT bill_no FROM sales WHERE id = ?").get(s.edited_from) as { bill_no: string } | undefined;
    const log = editLog(s.edited_from);
    rows.push({ at: log?.created_at ?? s.created_at, kind: "edited_from", amount: 0, method: null, by: log?.by ?? s.user_name, note: log?.reason ?? null, ref: old?.bill_no ?? null, refId: s.edited_from });
  }
  const next = db.prepare("SELECT id, bill_no FROM sales WHERE edited_from = ?").get(saleId) as { id: number; bill_no: string } | undefined;
  if (next) {
    const log = editLog(saleId);
    rows.push({ at: log?.created_at ?? s.cancelled_at ?? s.created_at, kind: "edited_into", amount: 0, method: null, by: log?.by ?? s.cancelled_by_name, note: log?.reason ?? null, ref: next.bill_no, refId: next.id });
  }
  // The rest of the edit chain (earlier and later edits of the same bill), so the original bill and every edit are
  // visible from any bill in the chain.
  const prevOf = db.prepare("SELECT edited_from FROM sales WHERE id = ?");
  const nextOf = db.prepare("SELECT id FROM sales WHERE edited_from = ?");
  const billNo = db.prepare("SELECT bill_no FROM sales WHERE id = ?");
  const hop = (oldId: number, newId: number) => {
    const log = editLog(oldId);
    const o = billNo.get(oldId) as { bill_no: string } | undefined;
    const n = billNo.get(newId) as { bill_no: string } | undefined;
    rows.push({ at: log?.created_at ?? "", kind: "edit_chain", amount: 0, method: null, by: log?.by ?? null, note: log?.reason ?? null,
      ref: `${o?.bill_no ?? ""} → ${n?.bill_no ?? ""}`, refId: newId });
  };
  const seen = new Set<number>([saleId]);
  for (let cur = s.edited_from; cur && !seen.has(cur);) {
    seen.add(cur);
    const p = (prevOf.get(cur) as { edited_from: number | null } | undefined)?.edited_from ?? null;
    if (p) hop(p, cur);
    cur = p;
  }
  for (let cur = next?.id; cur && !seen.has(cur);) {
    seen.add(cur);
    const n = (nextOf.get(cur) as { id: number } | undefined)?.id;
    if (n) hop(cur, n);
    cur = n;
  }
  // An edit cancels the old bill with reason "Edit: …"; that cancel is already shown as the edit, so skip it.
  if (s.status === "cancelled" && !next) {
    rows.push({ at: s.cancelled_at ?? s.created_at, kind: "cancelled", amount: 0, method: null, by: s.cancelled_by_name, note: s.cancel_reason, ref: null, refId: null });
  }
  return rows.sort((a, b) => a.at.localeCompare(b.at)).map((r) => ({ ...r }));
}

export type SaleListRow = {
  id: number; bill_no: string; created_at: string; customer_name: string; subtotal: number; discount: number;
  total: number; credit_amount: number; status: string; section: Section;
  paid_amount: number; credit_paid: number; due_date: string | null; customer_phone: string | null; user_name: string;
  replaced: number; // 1 when this (cancelled) bill was edited into a new bill
};

/** Filters for the bills list; the report totals link here so the bills behind a number can be seen (new SRS FR-36). */
export type SaleListFilter = {
  q?: string; from?: string; to?: string;
  section?: Section; status?: "completed" | "cancelled";
  udhaar?: boolean; discount?: boolean; userId?: number; productId?: number;
  /** How the bill was paid: paid in full, part paid (rest on khata), all udhaar, or anything still to collect. */
  pay?: "paid" | "partial" | "credit" | "due";
};

export const SALE_LIST_LIMIT = 2000;

export function listSales(db: DB, actor: Actor, opts: SaleListFilter = {}): SaleListRow[] {
  assertCan(actor.role, "sale.view");
  const where: string[] = [];
  const params: (string | number)[] = [];
  // A Cashier's list shows the bills they made. Searching by bill no / customer / phone still finds any bill,
  // so a customer's return or a reprint works whoever made the bill.
  if (!can(actor.role, "sale.view_all") && !opts.q?.trim()) opts = { ...opts, userId: actor.id };
  if (opts.from) { where.push("s.local_date >= ?"); params.push(opts.from); }
  if (opts.to) { where.push("s.local_date <= ?"); params.push(opts.to); }
  if (opts.section) { where.push("s.section = ?"); params.push(opts.section); }
  if (opts.status) { where.push("s.status = ?"); params.push(opts.status); }
  if (opts.udhaar) where.push("s.credit_amount > 0");
  if (opts.discount) where.push("s.discount > 0");
  if (opts.pay === "paid") where.push("s.credit_amount = 0");
  if (opts.pay === "partial") where.push("s.credit_amount > 0 AND s.paid_amount > 0");
  if (opts.pay === "credit") where.push("s.credit_amount > 0 AND s.paid_amount = 0");
  if (opts.pay === "due") where.push("s.status = 'completed' AND s.credit_amount > s.credit_paid");
  if (opts.userId) { where.push("s.user_id = ?"); params.push(opts.userId); }
  if (opts.productId) { where.push("EXISTS (SELECT 1 FROM sale_items i WHERE i.sale_id = s.id AND i.product_id = ?)"); params.push(opts.productId); }
  if (opts.q?.trim()) {
    where.push("(s.bill_no LIKE ? OR c.name LIKE ? OR c.phone LIKE ?)");
    const q = `%${opts.q.trim()}%`;
    params.push(q, q, q);
  }
  return db.prepare(
    `SELECT s.id, s.bill_no, s.created_at, c.name AS customer_name, c.phone AS customer_phone, s.subtotal, s.discount, s.total,
            s.credit_amount, s.status, s.section, s.paid_amount, s.credit_paid, s.due_date, u.name AS user_name,
            EXISTS (SELECT 1 FROM sales n WHERE n.edited_from = s.id) AS replaced
     FROM sales s JOIN customers c ON c.id = s.customer_id JOIN users u ON u.id = s.user_id
     ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY s.id DESC LIMIT ${SALE_LIST_LIMIT}`,
  ).all(...params) as SaleListRow[];
}

/**
 * Owner cancels a saved bill. The bill is never deleted: it is marked cancelled with a reason,
 * stock is put back once, and money taken at sale time is recorded as refunded.
 */
export function cancelSale(db: DB, actor: Actor, saleId: number, reason: string) {
  assertCan(actor.role, "sale.cancel");
  if (!reason?.trim()) throw new UserError("Bill cancel karne ki wajah likhna zaroori hai.");
  voidSale(db, actor, saleId, reason);
}

/** Marks a bill cancelled, puts stock back and reverses its money. Callers check the permission and the reason. */
function voidSale(db: DB, actor: Actor, saleId: number, reason: string) {
  db.transaction(() => {
    const s = db.prepare("SELECT * FROM sales WHERE id = ?").get(saleId) as
      { id: number; bill_no: string; status: string; credit_paid: number; customer_id: number } | undefined;
    if (!s) throw new UserError("Bill nahi mila.");
    if (s.status === "cancelled") throw new UserError("Yeh bill pehle hi cancel ho chuka hai.");
    if (s.credit_paid > 0) {
      throw new UserError("Is bill ke udhaar ki kuch raqam wapis aa chuki hai. Pehle us payment ko theek karein.");
    }
    if (db.prepare("SELECT 1 FROM customer_returns WHERE sale_id = ?").get(saleId)) {
      throw new UserError("Is bill par wapsi ho chuki hai, is liye ye cancel nahi ho sakta.");
    }
    const now = nowIso();
    const today = localDate();
    const r = db.prepare(
      "UPDATE sales SET status='cancelled', pdf_saved=0, cancel_reason=?, cancelled_by=?, cancelled_at=? WHERE id=? AND status='completed'",
    ).run(reason.trim(), actor.id, now, saleId);
    if (r.changes !== 1) throw new UserError("Bill cancel nahi ho saka.");
    assertDayOpen(db, today);

    const items = db.prepare(
      "SELECT i.product_id, i.quantity FROM sale_items i JOIN products p ON p.id = i.product_id WHERE i.sale_id = ? AND p.is_custom = 0",
    ).all(saleId) as { product_id: number; quantity: number }[];
    for (const it of items) {
      const p = db.prepare("SELECT quantity FROM products WHERE id = ?").get(it.product_id) as { quantity: number };
      const balance = round3(p.quantity + it.quantity);
      db.prepare("UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?").run(balance, now, it.product_id);
      db.prepare(
        `INSERT INTO stock_movements(product_id, created_at, type, qty_change, balance_after, reference, reason, user_id)
         VALUES (?,?, 'sale_cancel', ?, ?, ?, ?, ?)`,
      ).run(it.product_id, now, it.quantity, balance, s.bill_no, reason.trim(), actor.id);
    }
    const pays = db.prepare("SELECT method, amount FROM payments WHERE sale_id = ? AND kind = 'sale'").all(saleId) as { method: string; amount: number }[];
    for (const p of pays) {
      db.prepare(
        `INSERT INTO payments(created_at, local_date, kind, direction, method, amount, sale_id, customer_id, user_id, notes)
         VALUES (?,?, 'sale_reversal', 'out', ?, ?, ?, ?, ?, ?)`,
      ).run(now, today, p.method, p.amount, saleId, s.customer_id, actor.id, `Refund for cancelled bill ${s.bill_no}`);
    }
    audit(db, { userId: actor.id, action: "sale.cancel", target: `sale:${saleId}`, reason: reason.trim(), before: { status: "completed" }, after: { status: "cancelled" } });
  })();
}


/** What the New Bill screen needs to open a saved bill for editing (Owner or Cashier, with a reason). */
export function saleForEdit(db: DB, actor: Actor, saleId: number, today = localDate()) {
  assertCan(actor.role, "sale.edit");
  const s = db.prepare("SELECT * FROM sales WHERE id = ?").get(saleId) as
    { id: number; bill_no: string; status: string; section: string; customer_id: number; discount: number; due_date: string | null; credit_paid: number } | undefined;
  if (!s) throw new UserError("Bill nahi mila.");
  if (s.status !== "completed") throw new UserError("Cancel hua bill edit nahi ho sakta.");
  if (s.credit_paid > 0) throw new UserError("Is bill ke udhaar ki kuch raqam wapis aa chuki hai. Pehle us payment ko theek karein.");
  if (db.prepare("SELECT 1 FROM customer_returns WHERE sale_id = ?").get(saleId)) throw new UserError("Is bill par wapsi ho chuki hai, is liye ye edit nahi ho sakta.");
  const walkIn = walkInCustomerId(db);
  const items = db.prepare(
    `SELECT i.product_id, i.product_name, i.unit, i.quantity, i.sale_price, i.cost_price, i.mix_note, p.is_custom
     FROM sale_items i JOIN products p ON p.id = i.product_id WHERE i.sale_id = ? ORDER BY i.id`,
  ).all(saleId) as {
    product_id: number; product_name: string; unit: string; quantity: number; sale_price: number; cost_price: number; mix_note: string | null; is_custom: number;
  }[];
  const payments = db.prepare("SELECT method, SUM(amount) AS amount FROM payments WHERE sale_id = ? AND kind = 'sale' GROUP BY method").all(saleId) as
    { method: PaymentMethod; amount: number }[];
  const left = s.due_date ? daysBetween(today, s.due_date) : 15;
  return {
    id: s.id, billNo: s.bill_no, section: parseSection(s.section, "A"),
    customerId: s.customer_id === walkIn ? null : s.customer_id, discount: s.discount,
    dueDays: Math.min(365, Math.max(1, left)),
    lines: items.map((i) => ({
      productId: i.product_id, qty: i.quantity, price: i.sale_price, mixNote: i.mix_note,
      custom: i.is_custom ? { name: i.product_name, unit: i.unit, price: i.sale_price, cost: i.cost_price } : null,
    })),
    payments: payments.map((p) => ({ method: p.method, amount: p.amount })), // plain objects for the browser
  };
}

/** A bill edit needs a real written reason, not a blank or one or two characters. */
export const EDIT_REASON_MIN = 3;

/**
 * Owner or Cashier edits a saved bill (owner's requests, 15 and 16 Dec 2026). A written reason is mandatory; who
 * edited and when are recorded automatically (audit log + the old bill's cancelled_by / cancelled_at). Nothing is overwritten: in one step the old bill is
 * cancelled (stock back, its money reversed, reason kept) and a new bill is saved with the corrected items and payment,
 * linked to the old one. Items that stay keep their old price. Stock, khata and reports all follow the normal rules.
 */
export function editSale(db: DB, actor: Actor, saleId: number, input: SaleInput, reason: string, approvedBy: Actor | null = null): SaleResult {
  assertCan(actor.role, "sale.edit");
  if (typeof reason !== "string" || reason.trim().length < EDIT_REASON_MIN) throw new UserError("Bill edit karne ki wajah likhna zaroori hai.");
  const dup = db.prepare("SELECT id FROM sales WHERE client_txn_id = ?").get(input.clientTxnId) as { id: number } | undefined;
  if (dup) return { ...summarize(db, dup.id), duplicate: true };
  return db.transaction(() => {
    const old = db.prepare("SELECT bill_no, section FROM sales WHERE id = ?").get(saleId) as { bill_no: string; section: string } | undefined;
    if (!old) throw new UserError("Bill nahi mila.");
    voidSale(db, actor, saleId, `Edit: ${reason.trim()}`);
    const r = completeSale(db, actor, { ...input, section: parseSection(old.section, "A"), quotationId: null, offline: null, editOf: saleId }, approvedBy);
    db.prepare("UPDATE sales SET edited_from = ? WHERE id = ?").run(saleId, r.saleId);
    audit(db, { userId: actor.id, action: "sale.edit", target: `sale:${saleId}`, reason: reason.trim(), before: { billNo: old.bill_no }, after: { billNo: r.billNo, saleId: r.saleId } });
    return r;
  })();
}

export type BelowZeroRow = {
  saleId: number; billNo: string; created_at: string; user_name: string; reason: string | null;
  productId: number; productName: string; requested: number; available: number; stockNow: number;
};

/**
 * Bills made below zero stock (after the warning, with a reason), newest first, so the Owner can count and fix the
 * stock later (owner's decision, 16 Dec 2026). stockNow < 0 means the item still needs a stock correction.
 */
export function belowZeroSales(db: DB, actor: Actor, limit = 100): BelowZeroRow[] {
  assertCan(actor.role, "stock.adjust");
  const rows = db.prepare(
    `SELECT a.created_at, a.reason, a.after, a.target, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.action IN ('sale.negative_stock', 'sale.offline_negative_stock') ORDER BY a.id DESC LIMIT ?`,
  ).all(limit) as { created_at: string; reason: string | null; after: string | null; target: string; user_name: string | null }[];
  const out: BelowZeroRow[] = [];
  for (const r of rows) {
    const saleId = Number(r.target.replace("sale:", ""));
    const sale = db.prepare("SELECT bill_no FROM sales WHERE id = ?").get(saleId) as { bill_no: string } | undefined;
    let short: { name: string; available: number; requested: number }[] = [];
    try { short = JSON.parse(r.after ?? "[]"); } catch { short = []; }
    for (const sh of short) {
      const item = db.prepare(
        "SELECT i.product_id, p.quantity FROM sale_items i JOIN products p ON p.id = i.product_id WHERE i.sale_id = ? AND (p.name = ? OR i.product_name = ?) LIMIT 1",
      ).get(saleId, sh.name, sh.name) as { product_id: number; quantity: number } | undefined;
      out.push({
        saleId, billNo: sale?.bill_no ?? "", created_at: r.created_at, user_name: r.user_name ?? "", reason: r.reason,
        productId: item?.product_id ?? 0, productName: sh.name, requested: sh.requested, available: sh.available, stockNow: item?.quantity ?? 0,
      });
    }
  }
  return out;
}
