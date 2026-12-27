import type { DB } from "../db";
import { audit } from "../db";
import { assertCan } from "../permissions";
import { nowIso } from "../time";
import { type Actor, UserError } from "./actor";
import { cleanCustom, type CustomItem } from "./custom";
import { parseSection, type Section } from "../sections";

// SRS FR-21: hold a bill and continue it later (e.g. the customer goes to bring more items).
// Nothing is sold and stock does not change until the bill is completed.

export type HeldBillData = {
  /** price: only when the Owner changed it on this bill. custom: an item that is not in the product list (productId 0). */
  lines: { productId: number; qty: number; mixNote?: string | null; price?: number; custom?: CustomItem }[]; discount: string; customerId: number | null; section?: Section;
};
export type HeldBill = { id: number; created_at: string; label: string; customer_name: string | null; items: number; data: HeldBillData };

const MAX_HELD = 30;

export function holdBill(db: DB, actor: Actor, input: { label?: string; data: HeldBillData }): number {
  assertCan(actor.role, "sale.create");
  const lines = (input.data?.lines ?? []).filter((l) => (l.custom || Number.isInteger(l.productId)) && Number.isFinite(l.qty) && l.qty > 0);
  if (!lines.length) throw new UserError("Bill mein koi item nahi hai.");
  const count = (db.prepare("SELECT COUNT(*) AS c FROM held_bills").get() as { c: number }).c;
  if (count >= MAX_HELD) throw new UserError("Bohat se bill hold par hain. Pehle purane hold bill poore ya khatam karein.");
  const customerId = input.data.customerId && Number.isInteger(input.data.customerId) ? input.data.customerId : null;
  if (customerId && !db.prepare("SELECT 1 FROM customers WHERE id = ?").get(customerId)) throw new UserError("Customer nahi mila.");
  const label = (input.label ?? "").trim().slice(0, 60);
  const section = parseSection(input.data.section, "A");
  const data: HeldBillData = {
    lines: lines.map((l) => (l.custom ? { productId: 0, qty: l.qty, custom: cleanCustom(l.custom) } : {
      productId: l.productId, qty: l.qty, ...(Number.isInteger(l.price) && l.price! >= 0 ? { price: l.price } : {}), ...(l.mixNote ? { mixNote: String(l.mixNote).slice(0, 500) } : {}),
    })),
    discount: String(input.data.discount ?? "").slice(0, 20), customerId, section,
  };
  const id = Number(db.prepare("INSERT INTO held_bills(created_at, user_id, label, customer_id, data) VALUES (?,?,?,?,?)")
    .run(nowIso(), actor.id, label, customerId, JSON.stringify(data)).lastInsertRowid);
  audit(db, { userId: actor.id, action: "sale.hold", target: `held_bill:${id}`, after: { items: lines.length, label } });
  return id;
}

export function listHeldBills(db: DB, actor: Actor, section?: Section): HeldBill[] {
  assertCan(actor.role, "sale.create");
  const rows = db.prepare(
    `SELECT h.id, h.created_at, h.label, h.data, c.name AS customer_name
     FROM held_bills h LEFT JOIN customers c ON c.id = h.customer_id AND c.is_walkin = 0 ORDER BY h.id`,
  ).all() as { id: number; created_at: string; label: string; data: string; customer_name: string | null }[];
  return rows.map((r) => {
    const data = JSON.parse(r.data) as HeldBillData;
    return { id: r.id, created_at: r.created_at, label: r.label, customer_name: r.customer_name, items: data.lines.length, data };
  }).filter((h) => !section || (h.data.section ?? "A") === section);
}

/** Takes a held bill back to the counter (it is removed from the hold list). */
export function resumeHeldBill(db: DB, actor: Actor, id: number): HeldBillData {
  assertCan(actor.role, "sale.create");
  return db.transaction(() => {
    const row = db.prepare("SELECT data FROM held_bills WHERE id = ?").get(id) as { data: string } | undefined;
    if (!row) throw new UserError("Hold bill nahi mila.");
    db.prepare("DELETE FROM held_bills WHERE id = ?").run(id);
    audit(db, { userId: actor.id, action: "sale.resume_hold", target: `held_bill:${id}` });
    return JSON.parse(row.data) as HeldBillData;
  })();
}

/** Throws away a held bill (customer did not come back). Nothing was sold, so nothing else changes. */
export function discardHeldBill(db: DB, actor: Actor, id: number) {
  assertCan(actor.role, "sale.create");
  const r = db.prepare("DELETE FROM held_bills WHERE id = ?").run(id);
  if (!r.changes) throw new UserError("Hold bill nahi mila.");
  audit(db, { userId: actor.id, action: "sale.discard_hold", target: `held_bill:${id}` });
}
