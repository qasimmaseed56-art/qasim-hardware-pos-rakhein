import type { DB } from "../db";
import { audit } from "../db";
import { assertCan, can } from "../permissions";
import { nowIso } from "../time";
import { type Actor, UserError } from "./actor";

// Barcode labels (owner's decision, 16 Dec 2026): the Cashier may only reprint a label exactly as it was last printed.
// A new label (first label of a product, a changed barcode, or a changed price) is printed by the Owner only.
// Every print is saved in label_prints.

export type LabelProduct = {
  id: number; name: string; code: string; price: number;
  /** The last label printed for this product, or null if none was ever printed. */
  last: { code: string; price: number | null } | null;
};

export type LabelPrintRow = {
  id: number; created_at: string; user_name: string; product_name: string; code: string; price: number | null; copies: number; kind: "new" | "reprint";
};

export const LABEL_NEW_OWNER_ONLY = "Naya label (pehli dafa, naya barcode ya nayi qeemat) sirf Owner bana sakta hai. Cashier sirf pehle wala label dobara print kar sakta hai.";

const labelCode = (p: { barcode: string | null; code: string }) => p.barcode || p.code;

export function labelProducts(db: DB, actor: Actor): LabelProduct[] {
  assertCan(actor.role, "label.print");
  const rows = db.prepare(
    `SELECT p.id, p.name, p.code, p.barcode, p.sale_price,
            (SELECT l.code FROM label_prints l WHERE l.product_id = p.id ORDER BY l.id DESC LIMIT 1) AS last_code,
            (SELECT l.price FROM label_prints l WHERE l.product_id = p.id ORDER BY l.id DESC LIMIT 1) AS last_price,
            EXISTS (SELECT 1 FROM label_prints l WHERE l.product_id = p.id) AS printed
     FROM products p WHERE p.active = 1 ORDER BY p.name`,
  ).all() as { id: number; name: string; code: string; barcode: string | null; sale_price: number; last_code: string | null; last_price: number | null; printed: number }[];
  return rows.map((r) => ({
    id: r.id, name: r.name, code: labelCode(r), price: r.sale_price,
    last: r.printed ? { code: r.last_code!, price: r.last_price } : null,
  }));
}

/**
 * Whether printing this product's label now would be a reprint: the same code as the last label, and (when the price
 * is printed) the same price. A product never printed before always needs a new label.
 */
function isReprint(last: { code: string; price: number | null } | undefined, code: string, price: number | null) {
  if (!last) return false;
  if (last.code !== code) return false;
  return price === null || last.price === price;
}

/** Records a print run before the browser prints it. Throws (prints nothing) if any label is not allowed. */
export function recordLabelPrint(db: DB, actor: Actor, input: { items: { productId: number; copies: number }[]; showPrice: boolean }) {
  assertCan(actor.role, "label.print");
  const items = (input.items ?? []).filter((i) => i.copies > 0);
  if (!items.length) throw new UserError("Koi label nahi chuna.");
  const mayCreate = can(actor.role, "label.create");
  return db.transaction(() => {
    const now = nowIso();
    const out: { productId: number; kind: "new" | "reprint" }[] = [];
    for (const it of items) {
      if (!Number.isInteger(it.copies) || it.copies > 500) throw new UserError("Labels ki tadaad sahi nahi hai.");
      const p = db.prepare("SELECT id, name, code, barcode, sale_price, active FROM products WHERE id = ?").get(it.productId) as
        { id: number; name: string; code: string; barcode: string | null; sale_price: number; active: number } | undefined;
      if (!p || !p.active) throw new UserError("Product nahi mila.");
      const code = labelCode(p);
      const price = input.showPrice ? p.sale_price : null;
      const last = db.prepare("SELECT code, price FROM label_prints WHERE product_id = ? ORDER BY id DESC LIMIT 1").get(p.id) as
        { code: string; price: number | null } | undefined;
      const kind = isReprint(last, code, price) ? "reprint" : "new";
      if (kind === "new" && !mayCreate) {
        throw new UserError(LABEL_NEW_OWNER_ONLY, "LABEL_NEW_OWNER_ONLY", { productId: p.id, name: p.name });
      }
      // A reprint without the price keeps the last printed price, so the "last label" stays the same label.
      const keepPrice = kind === "reprint" && price === null ? last!.price : price;
      db.prepare("INSERT INTO label_prints(created_at, user_id, product_id, code, price, copies, kind) VALUES (?,?,?,?,?,?,?)")
        .run(now, actor.id, p.id, code, keepPrice, it.copies, kind);
      out.push({ productId: p.id, kind });
    }
    audit(db, { userId: actor.id, action: "label.print", after: { showPrice: input.showPrice, items } });
    return out;
  })();
}

export function listLabelPrints(db: DB, actor: Actor, limit = 30): LabelPrintRow[] {
  assertCan(actor.role, "label.print");
  return db.prepare(
    `SELECT l.id, l.created_at, u.name AS user_name, p.name AS product_name, l.code, l.price, l.copies, l.kind
     FROM label_prints l JOIN users u ON u.id = l.user_id JOIN products p ON p.id = l.product_id ORDER BY l.id DESC LIMIT ?`,
  ).all(limit) as LabelPrintRow[];
}
