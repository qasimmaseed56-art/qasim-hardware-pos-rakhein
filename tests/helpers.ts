import { openDb, type DB } from "@/lib/db";
import type { Actor } from "@/lib/services/actor";
import { createProduct } from "@/lib/services/products";
import { createUser } from "@/lib/services/users";

export function setup() {
  const db: DB = openDb(":memory:");
  const owner: Actor = { id: 1, role: "owner", name: "Owner" };
  const cashierId = createUser(db, owner, { name: "Cashier", username: "cashier", password: "secret1", role: "cashier" });
  const cashier: Actor = { id: cashierId, role: "cashier", name: "Cashier" };
  const product = (code: string, cost: number, price: number, qty: number) =>
    createProduct(db, owner, {
      name: `Item ${code}`, code, category: "Test", unit: "piece",
      purchasePrice: cost * 100, salePrice: price * 100, reorderLevel: 2, openingQty: qty,
    });
  return { db, owner, cashier, product };
}

let n = 0;
export const txn = () => `test-txn-${Date.now()}-${++n}`;
