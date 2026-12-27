import type { DB } from "../db";
import { audit, nextCounter } from "../db";
import { lineTotal } from "../money";
import { assertCan, can } from "../permissions";
import { addDays, localDate, nowIso } from "../time";
import { type Actor, UserError } from "./actor";
import { round3, type ProductRow } from "./products";
import { rateFor } from "./rates";
import { cleanCustom, customProduct, type CustomItem } from "./custom";
import type { SaleItemInput } from "./sales";
import { isSection, parseSection, wrongSectionMessage, type Section } from "../sections";

// New SRS FR-22: a quotation (estimate) is a price list for a customer. Stock does not change.
// It can be printed, and turned into a bill in one click; the bill keeps the quoted prices.

export type QuotationInput = {
  section?: Section;
  customerId?: number | null;
  customerName?: string;
  customerPhone?: string;
  items: SaleItemInput[];
  discount?: number;
  validDays?: number;
  notes?: string;
};

export type QuotationRow = {
  id: number; quote_no: string; created_at: string; local_date: string; valid_until: string; section: Section;
  customer_id: number | null; customer_name: string | null; customer_phone: string | null; subtotal: number; discount: number; total: number;
  notes: string | null; status: "open" | "converted" | "cancelled"; sale_id: number | null; user_id: number;
  user_name: string; bill_no: string | null; expired: boolean; items_count: number;
};
export type QuotationItem = { id: number; product_id: number; product_name: string; unit: string; quantity: number; price: number; line_total: number; mix_note: string | null };

export function createQuotation(db: DB, actor: Actor, input: QuotationInput): { id: number; quoteNo: string; total: number } {
  assertCan(actor.role, "sale.create");
  if (!input.items?.length) throw new UserError("Bill mein koi item nahi hai.");
  const section = input.section ?? "A";
  if (!isSection(section)) throw new UserError("Section sahi nahi hai.");
  const discount = input.discount ?? 0;
  if (!Number.isInteger(discount) || discount < 0) throw new UserError("Discount sahi nahi hai.");
  const validDays = input.validDays ?? 7;
  if (!Number.isInteger(validDays) || validDays < 1 || validDays > 90) throw new UserError("Quotation kitne din chalegi, sahi likhein.");

  return db.transaction(() => {
    let customerType: string | null = null;
    let customerId: number | null = null;
    if (input.customerId) {
      const c = db.prepare("SELECT id, is_walkin, customer_type FROM customers WHERE id = ?").get(input.customerId) as
        { id: number; is_walkin: number; customer_type: string | null } | undefined;
      if (!c) throw new UserError("Customer nahi mila.");
      if (!c.is_walkin) { customerId = c.id; customerType = c.customer_type; }
    }
    const merged = new Map<number, { qty: number; note: string | null; price?: number }>();
    const customs: { item: Required<CustomItem>; qty: number }[] = [];
    for (const it of input.items) {
      if (!(it.quantity > 0) || !Number.isFinite(it.quantity)) throw new UserError("Quantity sahi nahi hai.");
      if (it.custom) { customs.push({ item: cleanCustom(it.custom), qty: round3(it.quantity) }); continue; }
      if (it.price != null && (!Number.isInteger(it.price) || it.price < 0)) throw new UserError("Qeemat sahi nahi hai.");
      const m = merged.get(it.productId);
      const note = typeof it.mixNote === "string" && it.mixNote.trim() ? it.mixNote.trim().slice(0, 500) : null;
      merged.set(it.productId, { qty: round3((m?.qty ?? 0) + it.quantity), note: m?.note ?? note, price: it.price ?? m?.price });
    }
    const lines: { p: ProductRow; qty: number; price: number; total: number; note: string | null; cost?: number | null }[] = [...merged].map(([productId, { qty, note, price: newPrice }]) => {
      const p = db.prepare("SELECT * FROM products WHERE id = ?").get(productId) as ProductRow | undefined;
      if (!p || !p.active) throw new UserError("Bill mein aik product ab available nahi hai.");
      if ((p.section ?? "A") !== section) {
        throw new UserError(wrongSectionMessage(p.name, parseSection(p.section, "A")));
      }
      let price = rateFor(db, p.id, customerType, p.sale_price);
      if (newPrice !== undefined && can(actor.role, "sale.change_price")) price = newPrice;
      return { p, qty, price, total: lineTotal(price, qty), note };
    });
    for (const c of customs) {
      lines.push({ p: { ...customProduct(db, section), name: c.item.name, unit: c.item.unit }, qty: c.qty, price: c.item.price, total: lineTotal(c.item.price, c.qty), note: null, cost: c.item.cost });
    }
    const subtotal = lines.reduce((s, l) => s + l.total, 0);
    if (discount > subtotal) throw new UserError("Discount bill se zyada nahi ho sakta.");
    const quoteNo = "QT-" + String(nextCounter(db, "quotation")).padStart(6, "0");
    const today = localDate();
    const id = Number(db.prepare(
      `INSERT INTO quotations(quote_no, created_at, local_date, valid_until, section, customer_id, customer_name, customer_phone, subtotal, discount, total, notes, user_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(quoteNo, nowIso(), today, addDays(today, validDays), section, customerId,
      customerId ? null : input.customerName?.trim().slice(0, 80) || null, customerId ? null : input.customerPhone?.trim().slice(0, 30) || null,
      subtotal, discount, subtotal - discount, input.notes?.trim().slice(0, 500) || null, actor.id).lastInsertRowid);
    const ins = db.prepare(
      "INSERT INTO quotation_items(quotation_id, product_id, product_name, unit, quantity, price, line_total, mix_note, cost_price) VALUES (?,?,?,?,?,?,?,?,?)",
    );
    for (const l of lines) ins.run(id, l.p.id, l.p.name, l.p.unit, l.qty, l.price, l.total, l.note, l.cost ?? null);
    audit(db, { userId: actor.id, action: "quotation.create", target: `quotation:${id}`, after: { quoteNo, total: subtotal - discount } });
    return { id, quoteNo, total: subtotal - discount };
  })();
}

const SELECT = `SELECT q.*, u.name AS user_name, s.bill_no, COALESCE(c.name, q.customer_name) AS customer_name, COALESCE(c.phone, q.customer_phone) AS customer_phone,
  (SELECT COUNT(*) FROM quotation_items i WHERE i.quotation_id = q.id) AS items_count
  FROM quotations q JOIN users u ON u.id = q.user_id LEFT JOIN sales s ON s.id = q.sale_id LEFT JOIN customers c ON c.id = q.customer_id`;

const withExpired = (r: Omit<QuotationRow, "expired">): QuotationRow => ({ ...r, expired: r.status === "open" && r.valid_until < localDate() });

export function listQuotations(db: DB, actor: Actor, opts: { status?: string; q?: string } = {}): QuotationRow[] {
  assertCan(actor.role, "sale.view");
  const where: string[] = [];
  const args: string[] = [];
  if (opts.status) { where.push("q.status = ?"); args.push(opts.status); }
  if (opts.q?.trim()) { where.push("(q.quote_no LIKE ? OR COALESCE(c.name, q.customer_name, '') LIKE ? OR COALESCE(c.phone, q.customer_phone, '') LIKE ?)"); const l = `%${opts.q.trim()}%`; args.push(l, l, l); }
  const rows = db.prepare(`${SELECT} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY q.id DESC LIMIT 300`).all(...args) as Omit<QuotationRow, "expired">[];
  return rows.map(withExpired);
}

export function getQuotation(db: DB, actor: Actor, id: number): (QuotationRow & { items: QuotationItem[] }) | null {
  assertCan(actor.role, "sale.view");
  const q = db.prepare(`${SELECT} WHERE q.id = ?`).get(id) as Omit<QuotationRow, "expired"> | undefined;
  if (!q) return null;
  const items = db.prepare("SELECT id, product_id, product_name, unit, quantity, price, line_total, mix_note FROM quotation_items WHERE quotation_id = ? ORDER BY id").all(id) as QuotationItem[];
  return { ...withExpired(q), items };
}

export function cancelQuotation(db: DB, actor: Actor, id: number) {
  assertCan(actor.role, "sale.create");
  const r = db.prepare("UPDATE quotations SET status = 'cancelled' WHERE id = ? AND status = 'open'").run(id);
  if (!r.changes) throw new UserError("Ye quotation pehle hi bill ban chuki hai ya cancel hai.");
  audit(db, { userId: actor.id, action: "quotation.cancel", target: `quotation:${id}` });
}

/** What the New Bill screen needs to turn an open quotation into a bill. */
export function quotationForBill(db: DB, actor: Actor, id: number) {
  assertCan(actor.role, "sale.create");
  const q = getQuotation(db, actor, id);
  const customs = new Map((db.prepare(
    "SELECT i.id, i.cost_price FROM quotation_items i JOIN products p ON p.id = i.product_id WHERE i.quotation_id = ? AND p.is_custom = 1",
  ).all(id) as { id: number; cost_price: number | null }[]).map((r) => [r.id, r.cost_price]));
  if (!q) throw new UserError("Quotation nahi mili.");
  if (q.status !== "open") throw new UserError("Ye quotation pehle hi bill ban chuki hai ya cancel hai.");
  return {
    id: q.id, quoteNo: q.quote_no, section: q.section, customerId: q.customer_id, discount: q.discount, expired: q.expired,
    lines: q.items.map((i) => ({ productId: i.product_id, qty: i.quantity, price: i.price, mixNote: i.mix_note,
      custom: customs.has(i.id) ? { name: i.product_name, unit: i.unit, price: i.price, cost: customs.get(i.id) ?? null } : null })),
  };
}
