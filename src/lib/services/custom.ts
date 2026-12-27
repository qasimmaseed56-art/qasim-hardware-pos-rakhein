import type { DB } from "../db";
import { nowIso } from "../time";
import type { Section } from "../sections";
import { UserError } from "./actor";
import type { ProductRow } from "./products";

// Custom items ("Bahar ki cheez"): something sold that is not in the product list, e.g. brought from the next shop.
// It has a name and a price on the bill and never moves stock.

export type CustomItem = {
  name: string;
  unit: string;
  price: number;          // paisa
  /** What the shop paid for it. Unknown (null) counts as no profit, so reports never show profit that is only a guess. */
  cost?: number | null;
};

export const CUSTOM_NAME_MAX = 80;

/** Checks what the browser sent and returns a clean copy. */
export function cleanCustom(c: CustomItem): Required<CustomItem> {
  const name = typeof c?.name === "string" ? c.name.trim().replace(/\s+/g, " ").slice(0, CUSTOM_NAME_MAX) : "";
  if (name.length < 2) throw new UserError("Bahar ki cheez ka naam likhein.");
  if (!Number.isInteger(c.price) || c.price <= 0) throw new UserError("Bahar ki cheez ki qeemat likhein.");
  const cost = c.cost ?? null;
  if (cost !== null && (!Number.isInteger(cost) || cost < 0)) throw new UserError("Bahar ki cheez ki kharid qeemat sahi nahi hai.");
  const unit = typeof c.unit === "string" ? c.unit.trim().slice(0, 20) : "";
  return { name, unit: unit || "piece", price: c.price, cost };
}

/**
 * The hidden product that a section's custom lines point to (every bill line needs a product). It is not active, so it
 * is in no product list, search or stock total. Made the first time it is needed.
 */
export function customProduct(db: DB, section: Section): ProductRow {
  const find = () => db.prepare("SELECT * FROM products WHERE is_custom = 1 AND section = ? LIMIT 1").get(section) as ProductRow | undefined;
  const found = find();
  if (found) return found;
  const now = nowIso();
  db.prepare(
    `INSERT INTO products(name, code, category, unit, purchase_price, sale_price, quantity, reorder_level, active, is_custom, section, created_at, updated_at)
     VALUES ('Bahar ki cheezein (custom)', ?, 'Custom', 'piece', 0, 0, 0, 0, 0, 1, ?, ?, ?)`,
  ).run(`*CUSTOM-${section.toUpperCase()}`, section, now, now);
  return find()!;
}
