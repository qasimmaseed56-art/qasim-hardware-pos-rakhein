import type { DB } from "../db";
import { audit } from "../db";
import { assertCan, can } from "../permissions";
import { nowIso } from "../time";
import { type PhotoInput, writePhoto } from "./product-photo";
import { type Actor, UserError } from "./actor";
import { rankProducts } from "../search";
import { productRates, RATE_TYPES, type RateType, writeRates } from "./rates";
import { SECTIONS, type Section } from "../sections";

// Sections: A = Hardware & Sanitary, electric = Electric, paint = Paints (see ../sections.ts).
export { SECTIONS, type Section } from "../sections";
export const PAINT_TYPES = ["wall paint", "enamel", "primer", "distemper", "wood polish", "thinner", "accessory", "other"] as const;
export const PAINT_FINISHES = ["matt", "gloss", "semi-gloss", "satin"] as const;

/** Paint details (only for products in the Paints section). */
export type PaintFields = {
  paint_type: string | null; shade_name: string | null; shade_code: string | null; shade_color: string | null;
  finish: string | null; base: string | null; batch_no: string | null; expiry_date: string | null;
};

export type ProductRow = PaintFields & {
  section: Section;
  id: number; name: string; code: string; barcode: string | null; brand: string | null; size: string | null; category: string; unit: string;
  purchase_price: number; sale_price: number; quantity: number; reorder_level: number;
  photo_url: string | null; active: number; is_dummy: number; is_custom: number; created_at: string; updated_at: string;
};

/** Product as a given role may see it. Purchase price is removed for roles without product.view_cost. */
export type VisibleProduct = Omit<ProductRow, "purchase_price"> & { purchase_price?: number };

export function visibleProduct(p: ProductRow, actor: Actor): VisibleProduct {
  if (can(actor.role, "product.view_cost")) return p;
  const { purchase_price: _hidden, ...rest } = p;
  void _hidden;
  return rest;
}

export type ProductFilter = {
  q?: string; includeInactive?: boolean; lowOnly?: boolean; outOnly?: boolean; category?: string; section?: Section;
  /** Paints without a shade (brushes, rollers, thinner …). */
  withoutShade?: boolean;
};

function filterSql(opts: ProductFilter) {
  const where: string[] = ["is_custom = 0"]; // custom items are not products of the shop
  const params: (string | number)[] = [];
  if (!opts.includeInactive) where.push("active = 1");
  if (opts.lowOnly) where.push("quantity <= reorder_level");
  if (opts.outOnly) where.push("quantity <= 0");
  if (opts.category) { where.push("category = ?"); params.push(opts.category); }
  if (opts.section) { where.push("section = ?"); params.push(opts.section); }
  if (opts.withoutShade) where.push("COALESCE(shade_code,'') = '' AND COALESCE(shade_name,'') = ''");
  return { where: "WHERE " + where.join(" AND "), params };
}

/** Products at or below their reorder level, for the number in the menu. */
export function lowStockCount(db: DB): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM products WHERE is_custom = 0 AND active = 1 AND quantity <= reorder_level").get() as { n: number }).n;
}

/** How many products there are, are low, and are finished (stock screen; one section or all). */
export function stockCounts(db: DB, actor: Actor, section?: Section): { all: number; low: number; out: number } {
  assertCan(actor.role, "stock.browse");
  const { where, params } = filterSql({ section });
  return db.prepare(`SELECT COUNT(*) AS "all", COALESCE(SUM(quantity <= reorder_level),0) AS low, COALESCE(SUM(quantity <= 0),0) AS out FROM products ${where}`)
    .get(...params) as { all: number; low: number; out: number };
}

/** Every matching product (no limit). Screens that list products use `listProductsPage`. */
export function listProducts(db: DB, actor: Actor, opts: ProductFilter = {}): VisibleProduct[] {
  assertCan(actor.role, "product.view");
  const { where, params } = filterSql(opts);
  let rows = db.prepare(`SELECT * FROM products ${where} ORDER BY name`).all(...params) as ProductRow[];
  // Text search is done here (not in SQL) so it forgives case, word order and punctuation.
  if (opts.q?.trim()) rows = rankProducts(rows, opts.q, rows.length);
  return rows.map((p) => visibleProduct(p, actor));
}

export const PRODUCT_PAGE_SIZE = 100;
export type ProductPage = { items: VisibleProduct[]; total: number; page: number; pages: number; pageSize: number };

/**
 * One page of products (the shop can have 10,000). Without a search: by name, straight from SQL.
 * With a search: only the text columns are read and matched, then full rows for this page.
 */
export function listProductsPage(db: DB, actor: Actor, opts: ProductFilter & { page?: number; pageSize?: number } = {}): ProductPage {
  assertCan(actor.role, "product.view");
  const pageSize = Math.min(500, Math.max(1, Math.floor(opts.pageSize ?? PRODUCT_PAGE_SIZE)));
  const { where, params } = filterSql(opts);
  let ids: number[];
  let total: number;
  let page = Math.max(1, Math.floor(opts.page ?? 1) || 1);
  if (opts.q?.trim()) {
    const light = db.prepare(
      `SELECT id, name, code, barcode, brand, size, shade_name, shade_code, finish FROM products ${where} ORDER BY name`,
    ).all(...params) as Pick<ProductRow, "id" | "name" | "code" | "barcode" | "brand" | "size" | "shade_name" | "shade_code" | "finish">[];
    const ranked = rankProducts(light, opts.q, light.length);
    total = ranked.length;
    page = Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
    ids = ranked.slice((page - 1) * pageSize, page * pageSize).map((r) => r.id);
  } else {
    total = (db.prepare(`SELECT COUNT(*) AS n FROM products ${where}`).get(...params) as { n: number }).n;
    page = Math.min(page, Math.max(1, Math.ceil(total / pageSize)));
    ids = (db.prepare(`SELECT id FROM products ${where} ORDER BY name LIMIT ? OFFSET ?`).all(...params, pageSize, (page - 1) * pageSize) as { id: number }[]).map((r) => r.id);
  }
  const rows = ids.length
    ? db.prepare(`SELECT * FROM products WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids) as ProductRow[]
    : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    items: ids.map((id) => byId.get(id)!).filter(Boolean).map((p) => visibleProduct(p, actor)),
    total, page, pages: Math.max(1, Math.ceil(total / pageSize)), pageSize,
  };
}

export function getProduct(db: DB, actor: Actor, id: number): VisibleProduct | null {
  assertCan(actor.role, "product.view");
  const p = db.prepare("SELECT * FROM products WHERE id = ?").get(id) as ProductRow | undefined;
  return p ? visibleProduct(p, actor) : null;
}

export type ProductInput = {
  name: string; code: string; barcode?: string | null; brand?: string | null; size?: string | null; category: string; unit: string;
  purchasePrice: number; salePrice: number; reorderLevel: number; photoUrl?: string | null;
  /** A picture from the computer or phone (services/product-photo.ts). */
  photo?: PhotoInput;
  section?: Section;
  /** FR-25: special rates for contractor / shopkeeper / regular customers (paisa). null = remove; missing = unchanged. */
  rates?: Partial<Record<RateType, number | null>>;
  paint?: Partial<{ paintType: string; shadeName: string; shadeCode: string; shadeColor: string; finish: string; base: string; batchNo: string; expiryDate: string }>;
};

/** Cleans paint details. Non-paint products never keep paint details. */
function paintValues(input: ProductInput): (string | null)[] {
  const section = input.section ?? "A";
  const t = (v?: string) => (section === "paint" && v?.trim() ? v.trim() : null);
  const p = input.paint ?? {};
  return [t(p.paintType), t(p.shadeName), t(p.shadeCode), t(p.shadeColor)?.toLowerCase() ?? null, t(p.finish), t(p.base), t(p.batchNo), t(p.expiryDate)];
}

function validateProductInput(db: DB, input: ProductInput) {
  if (!input.name?.trim()) throw new UserError("Product ka naam zaroori hai.");
  if (!input.code?.trim()) throw new UserError("Product code zaroori hai.");
  if (!input.category?.trim()) throw new UserError("Category zaroori hai.");
  if (!input.unit?.trim()) throw new UserError("Unit zaroori hai.");
  const unitOk = db.prepare("SELECT 1 FROM units WHERE name = ?").get(input.unit);
  if (!unitOk) throw new UserError(`Unit "${input.unit}" list mein nahi hai.`);
  for (const [label, v] of [["Purchase price", input.purchasePrice], ["Sale price", input.salePrice]] as const) {
    if (!Number.isInteger(v) || v < 0) throw new UserError(`${label} sahi nahi hai.`);
  }
  if (!(input.reorderLevel >= 0)) throw new UserError("Reorder level sahi nahi hai.");
  for (const t of RATE_TYPES) {
    const v = input.rates?.[t];
    if (v !== undefined && v !== null && (!Number.isInteger(v) || v < 0)) throw new UserError("Khaas rate sahi nahi hai.");
  }
  const section = input.section ?? "A";
  if (!SECTIONS.includes(section)) throw new UserError("Section sahi nahi hai.");
  const p = input.paint ?? {};
  if (section === "paint") {
    if (p.shadeColor?.trim() && !/^#[0-9a-fA-F]{6}$/.test(p.shadeColor.trim())) throw new UserError("Rang ka code sahi nahi hai.");
    if (p.expiryDate?.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(p.expiryDate.trim())) throw new UserError("Expiry date sahi nahi hai.");
  }
}

export function createProduct(db: DB, actor: Actor, input: ProductInput & { openingQty: number }): number {
  assertCan(actor.role, "product.manage");
  validateProductInput(db, input);
  if (!(input.openingQty >= 0)) throw new UserError("Opening stock sahi nahi hai.");
  const exists = db.prepare("SELECT id FROM products WHERE code = ?").get(input.code.trim());
  if (exists) throw new UserError(`Code "${input.code}" pehle se maujood hai.`);
  const now = nowIso();
  return db.transaction(() => {
    db.prepare("INSERT OR IGNORE INTO categories(name) VALUES (?)").run(input.category.trim());
    const r = db.prepare(
      `INSERT INTO products(name, code, barcode, brand, size, category, unit, purchase_price, sale_price, quantity, reorder_level, photo_url,
                            section, paint_type, shade_name, shade_code, shade_color, finish, base, batch_no, expiry_date, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      input.name.trim(), input.code.trim(), input.barcode?.trim() || null, input.brand?.trim() || null, input.size?.trim() || null,
      input.category.trim(), input.unit,
      input.purchasePrice, input.salePrice, input.openingQty, input.reorderLevel, input.photoUrl?.trim() || null,
      input.section ?? "A", ...paintValues(input), now, now,
    );
    const id = Number(r.lastInsertRowid);
    if (input.rates) writeRates(db, id, input.rates, now);
    if (input.photo) writePhoto(db, id, input.photo);
    if (input.openingQty > 0) {
      db.prepare(
        `INSERT INTO stock_movements(product_id, created_at, type, qty_change, balance_after, reason, user_id)
         VALUES (?,?, 'opening', ?, ?, 'Opening stock', ?)`,
      ).run(id, now, input.openingQty, input.openingQty, actor.id);
    }
    audit(db, { userId: actor.id, action: "product.create", target: `product:${id}`, after: { ...input, photo: !!(input.photo || input.photoUrl) } });
    return id;
  })();
}

const LOGGED = ["barcode", "brand", "size", "category", "unit", "reorder_level", "shade_name", "shade_code", "base", "batch_no", "expiry_date"] as const;

export function updateProduct(db: DB, actor: Actor, id: number, input: ProductInput) {
  assertCan(actor.role, "product.manage");
  validateProductInput(db, input);
  const before = db.prepare("SELECT * FROM products WHERE id = ?").get(id) as ProductRow | undefined;
  if (!before) throw new UserError("Product nahi mila.");
  const dup = db.prepare("SELECT id FROM products WHERE code = ? AND id <> ?").get(input.code.trim(), id);
  if (dup) throw new UserError(`Code "${input.code}" kisi aur product ka hai.`);
  db.transaction(() => {
    db.prepare("INSERT OR IGNORE INTO categories(name) VALUES (?)").run(input.category.trim());
    db.prepare(
      `UPDATE products SET name=?, code=?, barcode=?, brand=?, size=?, category=?, unit=?, purchase_price=?, sale_price=?, reorder_level=?, photo_url=?,
         section=?, paint_type=?, shade_name=?, shade_code=?, shade_color=?, finish=?, base=?, batch_no=?, expiry_date=?, updated_at=?
       WHERE id=?`,
    ).run(
      input.name.trim(), input.code.trim(), input.barcode?.trim() || null, input.brand?.trim() || null, input.size?.trim() || null,
      input.category.trim(), input.unit,
      input.purchasePrice, input.salePrice, input.reorderLevel, input.photoUrl === undefined ? before.photo_url : input.photoUrl?.trim() || null,
      input.section ?? before.section ?? "A", ...paintValues({ ...input, section: input.section ?? before.section }), nowIso(), id,
    );
    if (input.photo !== undefined) writePhoto(db, id, input.photo);
    const oldRates = productRates(db, id);
    if (input.rates) writeRates(db, id, input.rates, nowIso());
    const newRates = productRates(db, id);
    const ratesChanged = RATE_TYPES.some((t) => oldRates[t] !== newRates[t]);
    const priceChanged = before.purchase_price !== input.purchasePrice || before.sale_price !== input.salePrice || ratesChanged;
    if (input.section && input.section !== before.section) {
      audit(db, { userId: actor.id, action: "product.section_change", target: `product:${id}`, before: { section: before.section }, after: { section: input.section } });
    }
    // The log keeps every detail that changed, not only the prices.
    const after = db.prepare("SELECT * FROM products WHERE id = ?").get(id) as ProductRow;
    const changed = LOGGED.filter((k) => before[k] !== after[k]);
    const pick = (p: ProductRow) => Object.fromEntries(changed.map((k) => [k, p[k]]));
    const photo = (p: ProductRow) => (before.photo_url !== after.photo_url ? { photo: !!p.photo_url } : {});
    audit(db, {
      userId: actor.id, action: priceChanged ? "product.price_change" : "product.update", target: `product:${id}`,
      before: { ...pick(before), ...photo(before), name: before.name, code: before.code, purchase_price: before.purchase_price, sale_price: before.sale_price, ...(ratesChanged ? { rates: oldRates } : {}) },
      after: { ...pick(after), ...photo(after), name: input.name, code: input.code, purchase_price: input.purchasePrice, sale_price: input.salePrice, ...(ratesChanged ? { rates: newRates } : {}) },
    });
  })();
}

export function setProductActive(db: DB, actor: Actor, id: number, active: boolean) {
  assertCan(actor.role, "product.manage");
  const r = db.prepare("UPDATE products SET active = ?, updated_at = ? WHERE id = ?").run(active ? 1 : 0, nowIso(), id);
  if (!r.changes) throw new UserError("Product nahi mila.");
  audit(db, { userId: actor.id, action: active ? "product.activate" : "product.deactivate", target: `product:${id}` });
}

/** Owner-only manual stock correction. delta can be positive or negative. */
export function adjustStock(db: DB, actor: Actor, productId: number, delta: number, reason: string) {
  assertCan(actor.role, "stock.adjust");
  if (!reason?.trim()) throw new UserError("Stock tabdeeli ki wajah likhna zaroori hai.");
  if (!Number.isFinite(delta) || delta === 0) throw new UserError("Quantity sahi nahi hai.");
  db.transaction(() => {
    const p = db.prepare("SELECT quantity FROM products WHERE id = ?").get(productId) as { quantity: number } | undefined;
    if (!p) throw new UserError("Product nahi mila.");
    const balance = round3(p.quantity + delta);
    if (balance < 0) throw new UserError("Stock minus mein nahi ja sakta.");
    db.prepare("UPDATE products SET quantity = ?, updated_at = ? WHERE id = ?").run(balance, nowIso(), productId);
    db.prepare(
      `INSERT INTO stock_movements(product_id, created_at, type, qty_change, balance_after, reason, user_id)
       VALUES (?,?, 'adjustment', ?, ?, ?, ?)`,
    ).run(productId, nowIso(), delta, balance, reason.trim(), actor.id);
    audit(db, { userId: actor.id, action: "stock.adjust", target: `product:${productId}`, reason, before: p.quantity, after: balance });
  })();
}

export type StockMovement = {
  id: number; created_at: string; type: string; qty_change: number; balance_after: number;
  reference: string | null; reason: string | null; user_name: string | null;
};

export function stockHistory(db: DB, actor: Actor, productId: number): StockMovement[] {
  assertCan(actor.role, "product.view");
  return db.prepare(
    `SELECT m.id, m.created_at, m.type, m.qty_change, m.balance_after, m.reference, m.reason, u.name AS user_name
     FROM stock_movements m LEFT JOIN users u ON u.id = m.user_id
     WHERE m.product_id = ? ORDER BY m.id DESC LIMIT 500`,
  ).all(productId) as StockMovement[];
}

/** Total Mall = sum(current quantity x saved purchase price) for active products with stock. Owner only. */
export function totalMall(db: DB, actor: Actor) {
  assertCan(actor.role, "total_mall.view");
  const byCategory = db.prepare(
    `SELECT category, COUNT(*) AS products, SUM(quantity) AS qty, CAST(ROUND(SUM(quantity * purchase_price)) AS INTEGER) AS value
     FROM products WHERE active = 1 AND quantity > 0 GROUP BY category ORDER BY value DESC`,
  ).all() as { category: string; products: number; qty: number; value: number }[];
  const total = byCategory.reduce((s, r) => s + r.value, 0);
  return { total, byCategory };
}

export function listCategories(db: DB): string[] {
  return (db.prepare("SELECT name FROM categories ORDER BY name").all() as { name: string }[]).map((r) => r.name);
}

export function listUnits(db: DB): string[] {
  return (db.prepare("SELECT name FROM units ORDER BY id").all() as { name: string }[]).map((r) => r.name);
}

export function round3(n: number) {
  return Math.round(n * 1000) / 1000;
}
