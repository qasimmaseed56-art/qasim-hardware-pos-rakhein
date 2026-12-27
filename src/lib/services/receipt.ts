import type { DB } from "../db";
import type { Actor } from "./actor";
import type { ShopView } from "../shop";
import { getShop } from "./shop-profile";
import { getSale, type SaleView } from "./sales";

/**
 * What a receipt shows, on paper and in the PDF: only what the customer may see, never purchase cost or profit.
 * `balance` is the customer's total remaining udhaar on all bills right now (SRS FR-20); 0 for a walk-in customer.
 */
export function receiptData(db: DB, actor: Actor, saleId: number): { sale: SaleView; balance: number; shop: ShopView } | null {
  const found = getSale(db, actor, saleId);
  if (!found) return null;
  const sale: SaleView = {
    ...found, profit: undefined, returnedCost: undefined, profitAfterReturns: undefined, marginAfterReturns: undefined,
    items: found.items.map((i) => ({ ...i, cost_price: undefined, profit: undefined })),
  };
  const balance = sale.is_walkin ? 0 : (db.prepare(
    "SELECT COALESCE(SUM(credit_amount - credit_paid), 0) AS b FROM sales WHERE customer_id = ? AND status = 'completed'",
  ).get(sale.customer_id) as { b: number }).b;
  return { sale, balance, shop: getShop(db) };
}
