import type { DB } from "@/lib/db";
import type { PickProduct } from "./ItemPicker";

/** Active products with purchase cost, for Owner-only purchase screens. */
export function pickProducts(db: DB): PickProduct[] {
  return (db.prepare("SELECT id, name, code, unit, purchase_price AS cost, sale_price AS sale, quantity AS qty FROM products WHERE active = 1 ORDER BY name").all() as PickProduct[])
    .map((p) => ({ ...p }));
}
