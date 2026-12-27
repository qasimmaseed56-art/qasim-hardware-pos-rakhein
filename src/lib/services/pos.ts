import type { DB } from "../db";
import { assertCan, can } from "../permissions";
import { type PreparedItem, prepareProducts, rankPrepared } from "../search";
import type { Section } from "../sections";
import type { Actor } from "./actor";
import type { ProductRow } from "./products";
import { formulaFor, listFormulas } from "./paints";
import type { RateType } from "./rates";

/**
 * Product search for the New Sale (POS) screen, done on the server.
 *
 * The shop can have up to 10,000 products, so the browser never gets the whole list. It asks for:
 * - one page of search results (name, code, barcode, brand, size, shade) — `searchPosProducts`
 * - the exact product for a scanned / typed code or barcode — `lookupPosProduct`
 * - the products already on a bill (edit, quotation, held bill) — `posProductsByIds`
 */

/** A product as the New Sale screen needs it. */
export type PosProduct = {
  id: number; name: string; code: string; barcode: string | null; brand?: string | null; size?: string | null;
  unit: string; price: number; qty: number;
  category: string; photo: string | null;
  cost?: number;   // purchase price, only sent when the profit panel may be shown
  // Paints section only (new SRS section 4)
  shadeName?: string | null; shadeCode?: string | null; shadeColor?: string | null; finish?: string | null;
  formula?: string | null;  // saved tinting formula for this shade/pack, used to prefill the mixing note
  rates?: Partial<Record<RateType, number>>; // FR-25 special rates
};

/** Results per search page (the screen shows the first 8 as suggestions and the rest as cards). */
export const POS_PAGE_SIZE = 60;
/** Products shown before anything is typed. */
export const POS_BROWSE_SIZE = 40;
const MAX_IDS = 500;

type SearchRow = Pick<ProductRow, "id" | "name" | "code" | "barcode" | "brand" | "size" | "shade_name" | "shade_code" | "finish">;

/** Turns full product rows into what the screen needs: special rates, paint formula and (only if allowed) purchase price. */
function toPos(db: DB, actor: Actor, section: Section, rows: ProductRow[]): PosProduct[] {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const rates = new Map<number, Partial<Record<RateType, number>>>();
  const marks = ids.map(() => "?").join(",");
  for (const r of db.prepare(`SELECT product_id, customer_type, price FROM product_rates WHERE product_id IN (${marks})`).all(...ids) as { product_id: number; customer_type: RateType; price: number }[]) {
    const m = rates.get(r.product_id) ?? {};
    m[r.customer_type] = r.price;
    rates.set(r.product_id, m);
  }
  const formulas = section === "paint" ? listFormulas(db, actor) : [];
  // Purchase price goes to the browser only for the bill's profit panel, and only when the role may see it.
  const showCost = can(actor.role, "sale.view_bill_profit");
  return rows.map((p) => ({
    id: p.id, name: p.name, code: p.code, barcode: p.barcode, brand: p.brand, size: p.size, unit: p.unit, price: p.sale_price,
    qty: p.quantity, category: p.category, photo: p.photo_url,
    ...(rates.has(p.id) ? { rates: rates.get(p.id) } : {}),
    ...(section === "paint" ? {
      shadeName: p.shade_name, shadeCode: p.shade_code, shadeColor: p.shade_color, finish: p.finish,
      formula: formulaFor(formulas, p)?.formula ?? null,
    } : {}),
    ...(showCost ? { cost: p.purchase_price } : {}),
  }));
}

/** Full rows for these ids, in the order given. */
function rowsByIds(db: DB, section: Section, ids: number[]): ProductRow[] {
  if (!ids.length) return [];
  const rows = db.prepare(
    `SELECT * FROM products WHERE active = 1 AND section = ? AND id IN (${ids.map(() => "?").join(",")})`,
  ).all(section, ...ids) as ProductRow[];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)).filter((r): r is ProductRow => !!r);
}

/**
 * The section's search text, normalised once and kept in memory. It is built again after any change to the
 * database: `total_changes()` counts every write on the app's connection and `data_version` changes when
 * another connection (a script, a restore) writes. Checking both costs well under a millisecond.
 */
const indexCache = new WeakMap<DB, Map<Section, { key: string; items: PreparedItem<SearchRow>[] }>>();
function searchIndex(db: DB, section: Section): PreparedItem<SearchRow>[] {
  const changes = (db.prepare("SELECT total_changes() AS n").get() as { n: number }).n;
  const version = (db.prepare("PRAGMA data_version").get() as { data_version: number }).data_version;
  const key = `${changes}:${version}`;
  let perDb = indexCache.get(db);
  if (!perDb) { perDb = new Map(); indexCache.set(db, perDb); }
  const hit = perDb.get(section);
  if (hit?.key === key) return hit.items;
  const rows = db.prepare(
    "SELECT id, name, code, barcode, brand, size, shade_name, shade_code, finish FROM products WHERE active = 1 AND section = ? ORDER BY name",
  ).all(section) as SearchRow[];
  const items = prepareProducts(rows);
  perDb.set(section, { key, items });
  return items;
}

export type PosSearchResult = { items: PosProduct[]; total: number; offset: number; hasMore: boolean };

/**
 * One page of products for the New Sale screen.
 * Empty search: products by name, of one category when it is chosen. A typed search always looks in the whole
 * section, so an item is found whatever category is chosen. It uses the same forgiving match as every other search box
 * (case, word order and punctuation do not matter; exact code / barcode / shade code first).
 * Only the few text columns are read for matching; full rows are read just for the page that is sent.
 */
export function searchPosProducts(
  db: DB, actor: Actor,
  opts: { section: Section; q?: string; category?: string | null; offset?: number; limit?: number },
): PosSearchResult {
  assertCan(actor.role, "sale.create");
  const q = (opts.q ?? "").trim().slice(0, 100);
  const offset = Math.max(0, Math.floor(opts.offset ?? 0));
  const limit = Math.min(POS_PAGE_SIZE, Math.max(1, Math.floor(opts.limit ?? (q ? POS_PAGE_SIZE : POS_BROWSE_SIZE))));
  if (!q) {
    const where = `active = 1 AND section = ?${opts.category ? " AND category = ?" : ""}`;
    const params = opts.category ? [opts.section, opts.category] : [opts.section];
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM products WHERE ${where}`).get(...params) as { n: number }).n;
    const rows = db.prepare(`SELECT * FROM products WHERE ${where} ORDER BY name LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as ProductRow[];
    return { items: toPos(db, actor, opts.section, rows), total, offset, hasMore: offset + rows.length < total };
  }
  const ranked = rankPrepared(searchIndex(db, opts.section), q, Number.MAX_SAFE_INTEGER);
  const page = ranked.slice(offset, offset + limit).map((r) => r.id);
  return {
    items: toPos(db, actor, opts.section, rowsByIds(db, opts.section, page)),
    total: ranked.length, offset, hasMore: offset + page.length < ranked.length,
  };
}

/** The section's categories for the New Sale screen, the ones with most products first. */
export function posCategories(db: DB, actor: Actor, section: Section): string[] {
  assertCan(actor.role, "sale.create");
  return (db.prepare(
    "SELECT category FROM products WHERE active = 1 AND section = ? AND category <> '' GROUP BY category ORDER BY COUNT(*) DESC, category",
  ).all(section) as { category: string }[]).map((r) => r.category);
}

/**
 * The exact product for a scanned or typed code / barcode (any case), using the indexes.
 * In Paints, an exact shade code with only one pack size counts too.
 */
export function lookupPosProduct(db: DB, actor: Actor, section: Section, code: string): PosProduct | null {
  assertCan(actor.role, "sale.create");
  const c = code.trim();
  if (!c || c.length > 100) return null;
  let row = db.prepare("SELECT * FROM products WHERE active = 1 AND section = ? AND code = ? LIMIT 1").get(section, c) as ProductRow | undefined
    ?? db.prepare("SELECT * FROM products WHERE active = 1 AND section = ? AND lower(barcode) = lower(?) LIMIT 1").get(section, c) as ProductRow | undefined;
  if (!row && section === "paint") {
    const shades = db.prepare("SELECT * FROM products WHERE active = 1 AND section = 'paint' AND lower(shade_code) = lower(?) LIMIT 2").all(c) as ProductRow[];
    if (shades.length === 1) row = shades[0];
  }
  return row ? toPos(db, actor, section, [row])[0] : null;
}

/** The products already on a bill (being edited, made from a quotation, or a held bill), for this section. */
export function posProductsByIds(db: DB, actor: Actor, section: Section, ids: number[]): PosProduct[] {
  assertCan(actor.role, "sale.create");
  const clean = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX_IDS);
  return toPos(db, actor, section, rowsByIds(db, section, clean));
}
