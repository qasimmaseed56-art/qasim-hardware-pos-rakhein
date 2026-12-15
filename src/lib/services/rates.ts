import type { DB } from "../db";

// New SRS FR-25: a separate rate for contractors, shopkeepers and regular customers, used on their bills automatically.
export const RATE_TYPES = ["contractor", "shopkeeper", "regular"] as const;
export type RateType = (typeof RATE_TYPES)[number];
export type Rates = Partial<Record<RateType, number>>;

export function isRateType(t: string | null | undefined): t is RateType {
  return !!t && (RATE_TYPES as readonly string[]).includes(t);
}

/** All special rates, per product. */
export function allRates(db: DB): Map<number, Rates> {
  const out = new Map<number, Rates>();
  for (const r of db.prepare("SELECT product_id, customer_type, price FROM product_rates").all() as { product_id: number; customer_type: RateType; price: number }[]) {
    const m = out.get(r.product_id) ?? {};
    m[r.customer_type] = r.price;
    out.set(r.product_id, m);
  }
  return out;
}

export function productRates(db: DB, productId: number): Rates {
  const out: Rates = {};
  for (const r of db.prepare("SELECT customer_type, price FROM product_rates WHERE product_id = ?").all(productId) as { customer_type: RateType; price: number }[]) {
    out[r.customer_type] = r.price;
  }
  return out;
}

/** Saves a product's special rates; an empty rate is removed (normal sale price is used). Call inside a transaction. */
export function writeRates(db: DB, productId: number, rates: Partial<Record<RateType, number | null>>, now: string) {
  for (const t of RATE_TYPES) {
    if (!(t in rates)) continue;
    const v = rates[t];
    if (v === null || v === undefined) db.prepare("DELETE FROM product_rates WHERE product_id = ? AND customer_type = ?").run(productId, t);
    else db.prepare(
      `INSERT INTO product_rates(product_id, customer_type, price, updated_at) VALUES (?,?,?,?)
       ON CONFLICT(product_id, customer_type) DO UPDATE SET price = excluded.price, updated_at = excluded.updated_at`,
    ).run(productId, t, v, now);
  }
}

/** The price this customer type pays for a product. */
export function rateFor(db: DB, productId: number, customerType: string | null | undefined, salePrice: number): number {
  if (!isRateType(customerType)) return salePrice;
  const r = db.prepare("SELECT price FROM product_rates WHERE product_id = ? AND customer_type = ?").get(productId, customerType) as { price: number } | undefined;
  return r?.price ?? salePrice;
}
