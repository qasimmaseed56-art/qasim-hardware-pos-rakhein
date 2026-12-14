import type { DB } from "../db";
import { audit } from "../db";
import { assertCan } from "../permissions";
import { addDays, localDate, nowIso } from "../time";
import { type Actor, UserError } from "./actor";
import { type ProductRow, type VisibleProduct, visibleProduct } from "./products";

// New SRS section 4 (Paints): shades, tinting formulas, expiry, paint low stock and shade sales.

/** One shade (brand + code + name) with all its pack sizes (PT-01). */
export type Shade = {
  key: string; brand: string; shade_code: string; shade_name: string; shade_color: string | null;
  finish: string | null; paint_type: string | null; packs: VisibleProduct[]; total_qty: number;
};

export function shadeKey(p: { brand: string | null; shade_code: string | null; shade_name: string | null }) {
  return [p.brand ?? "", p.shade_code ?? "", p.shade_name ?? ""].map((s) => s.trim().toLowerCase()).join("|");
}

/** Paint products that have a shade, grouped into shades. Accessories (no shade) are left out. */
export function listShades(db: DB, actor: Actor): Shade[] {
  assertCan(actor.role, "product.view");
  const rows = db.prepare(
    `SELECT * FROM products WHERE section='paint' AND active=1
       AND (COALESCE(shade_code,'') <> '' OR COALESCE(shade_name,'') <> '')
     ORDER BY brand, shade_name, shade_code, sale_price`,
  ).all() as ProductRow[];
  const map = new Map<string, Shade>();
  for (const p of rows) {
    const key = shadeKey(p);
    let s = map.get(key);
    if (!s) {
      s = { key, brand: p.brand ?? "", shade_code: p.shade_code ?? "", shade_name: p.shade_name ?? "", shade_color: p.shade_color,
        finish: p.finish, paint_type: p.paint_type, packs: [], total_qty: 0 };
      map.set(key, s);
    }
    if (!s.shade_color && p.shade_color) s.shade_color = p.shade_color;
    s.packs.push(visibleProduct(p, actor));
    s.total_qty += p.quantity;
  }
  return [...map.values()];
}

export function getShade(db: DB, actor: Actor, key: string): Shade | null {
  return listShades(db, actor).find((s) => s.key === key) ?? null;
}

// ---------- tinting formulas (PT-03) ----------
export type Formula = {
  id: number; brand: string; shade_code: string; shade_name: string; pack_size: string;
  base: string | null; formula: string; notes: string | null; updated_at: string; user_name: string;
};

export type FormulaInput = { brand?: string; shadeCode?: string; shadeName?: string; packSize?: string; base?: string; formula: string; notes?: string };

/** Saves a formula. The same brand + shade + pack size is updated, not duplicated. */
export function saveFormula(db: DB, actor: Actor, input: FormulaInput): number {
  assertCan(actor.role, "product.manage");
  const brand = input.brand?.trim() ?? "";
  const code = input.shadeCode?.trim() ?? "";
  const name = input.shadeName?.trim() ?? "";
  const pack = input.packSize?.trim() ?? "";
  if (!code && !name) throw new UserError("Shade ka code ya naam likhein.");
  if (!input.formula?.trim()) throw new UserError("Formula likhna zaroori hai.");
  return db.transaction(() => {
    const old = db.prepare("SELECT * FROM paint_formulas WHERE brand=? AND shade_code=? AND shade_name=? AND pack_size=?")
      .get(brand, code, name, pack) as Record<string, unknown> | undefined;
    const values = [input.base?.trim() || null, input.formula.trim(), input.notes?.trim() || null, nowIso(), actor.id];
    let id: number;
    if (old) {
      id = Number(old.id);
      db.prepare("UPDATE paint_formulas SET base=?, formula=?, notes=?, updated_at=?, user_id=? WHERE id=?").run(...values, id);
    } else {
      id = Number(db.prepare(
        "INSERT INTO paint_formulas(brand, shade_code, shade_name, pack_size, base, formula, notes, updated_at, user_id) VALUES (?,?,?,?,?,?,?,?,?)",
      ).run(brand, code, name, pack, ...values).lastInsertRowid);
    }
    audit(db, { userId: actor.id, action: old ? "formula.update" : "formula.add", target: `formula:${id}`,
      before: old ? { formula: old.formula, base: old.base, notes: old.notes } : undefined,
      after: { brand, shade_code: code, shade_name: name, pack_size: pack, formula: input.formula.trim(), base: input.base, notes: input.notes } });
    return id;
  })();
}

export function deleteFormula(db: DB, actor: Actor, id: number) {
  assertCan(actor.role, "product.manage");
  db.transaction(() => {
    const old = db.prepare("SELECT * FROM paint_formulas WHERE id=?").get(id);
    if (!old) throw new UserError("Formula nahi mila.");
    db.prepare("DELETE FROM paint_formulas WHERE id=?").run(id);
    audit(db, { userId: actor.id, action: "formula.delete", target: `formula:${id}`, before: old });
  })();
}

export function listFormulas(db: DB, actor: Actor): Formula[] {
  assertCan(actor.role, "product.view");
  return db.prepare(
    `SELECT f.*, u.name AS user_name FROM paint_formulas f JOIN users u ON u.id = f.user_id
     ORDER BY f.brand, f.shade_name, f.shade_code, f.pack_size`,
  ).all() as Formula[];
}

/**
 * Best saved formula for a paint product: same brand + shade, and the same pack size if there is one,
 * otherwise the formula saved without a pack size. Matching ignores case and extra spaces.
 */
export function formulaFor(formulas: Formula[], p: { brand: string | null; shade_code: string | null; shade_name: string | null; size: string | null }): Formula | null {
  const n = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
  const same = formulas.filter((f) =>
    n(f.brand) === n(p.brand) &&
    ((n(f.shade_code) && n(f.shade_code) === n(p.shade_code)) || (!n(f.shade_code) && n(f.shade_name) === n(p.shade_name))),
  );
  return same.find((f) => n(f.pack_size) && n(f.pack_size) === n(p.size)) ?? same.find((f) => !n(f.pack_size)) ?? null;
}

// ---------- expiry (PT-06) and low stock (PT-05) ----------
export const EXPIRY_WARN_DAYS = 60;

/** Paint tins in stock that are past expiry or expire within EXPIRY_WARN_DAYS days. */
export function expiringPaints(db: DB, actor: Actor, today = localDate()) {
  assertCan(actor.role, "product.view");
  const limit = addDays(today, EXPIRY_WARN_DAYS);
  const rows = db.prepare(
    `SELECT * FROM products WHERE section='paint' AND active=1 AND expiry_date IS NOT NULL AND expiry_date <> ''
       AND expiry_date <= ? AND quantity > 0 ORDER BY expiry_date, name`,
  ).all(limit) as ProductRow[];
  return rows.map((p) => ({ ...visibleProduct(p, actor), expired: (p.expiry_date ?? "") < today }));
}

export function lowStockPaints(db: DB, actor: Actor) {
  assertCan(actor.role, "product.view");
  const rows = db.prepare(
    "SELECT * FROM products WHERE section='paint' AND active=1 AND quantity <= reorder_level ORDER BY quantity - reorder_level, name",
  ).all() as ProductRow[];
  return rows.map((p) => visibleProduct(p, actor));
}

// ---------- shade sales report (PT-08) ----------
export type ShadeSale = { brand: string; shade_code: string; shade_name: string; shade_color: string | null; qty: number; amount: number; bills: number };
export type PackSale = { size: string; qty: number; amount: number };

/** Most sold shades and pack sizes in a date range (active paint bills, after returns). */
export function shadeSales(db: DB, actor: Actor, from: string, to: string): { shades: ShadeSale[]; packs: PackSale[] } {
  assertCan(actor.role, "report.basic");
  // Returned quantity per sale line, so returned tins are not counted as sold.
  const lines = db.prepare(
    `SELECT p.brand, p.shade_code, p.shade_name, p.shade_color, p.size, si.sale_id,
            si.quantity - COALESCE((SELECT SUM(ri.quantity) FROM customer_return_items ri WHERE ri.sale_item_id = si.id), 0) AS qty,
            si.line_total, si.quantity AS sold_qty
     FROM sale_items si JOIN sales s ON s.id = si.sale_id JOIN products p ON p.id = si.product_id
     WHERE s.status='completed' AND s.section='paint' AND s.local_date BETWEEN ? AND ?
       AND (COALESCE(p.shade_code,'') <> '' OR COALESCE(p.shade_name,'') <> '')`,
  ).all(from, to) as { brand: string | null; shade_code: string | null; shade_name: string | null; shade_color: string | null; size: string | null; sale_id: number; qty: number; line_total: number; sold_qty: number }[];
  const shades = new Map<string, ShadeSale & { billSet: Set<number> }>();
  const packs = new Map<string, PackSale>();
  for (const l of lines) {
    if (l.qty <= 0) continue;
    const key = shadeKey(l);
    let s = shades.get(key);
    if (!s) {
      s = { brand: l.brand ?? "", shade_code: l.shade_code ?? "", shade_name: l.shade_name ?? "", shade_color: l.shade_color, qty: 0, amount: 0, bills: 0, billSet: new Set() };
      shades.set(key, s);
    }
    s.qty += l.qty;
    s.billSet.add(l.sale_id);
    // Amount: line total (before bill discount), reduced in proportion to any returned quantity.
    const amount = l.sold_qty > 0 ? Math.round(l.line_total * (l.qty / l.sold_qty)) : l.line_total;
    s.amount += amount;
    const size = l.size?.trim() || "—";
    const pk = packs.get(size) ?? { size, qty: 0, amount: 0 };
    pk.qty += l.qty; pk.amount += amount;
    packs.set(size, pk);
  }
  const out = [...shades.values()].map(({ billSet, ...s }) => ({ ...s, bills: billSet.size }));
  out.sort((a, b) => b.qty - a.qty || b.amount - a.amount);
  return { shades: out, packs: [...packs.values()].sort((a, b) => b.qty - a.qty) };
}
