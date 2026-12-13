import { describe, expect, it } from "vitest";
import { completeSale, getSale } from "@/lib/services/sales";
import { getProduct } from "@/lib/services/products";
import { salesSummary } from "@/lib/services/reports";
import { addDays, localDate } from "@/lib/time";
import { setup, txn } from "./helpers";

describe("offline bill sync (spec 5.7, 6.3)", () => {
  it("syncs once with the offline time and price, even if retried", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("OF1", 100, 200, 5);
    db.prepare("UPDATE products SET sale_price = 25000 WHERE id = ?").run(pid); // price changed after the offline bill
    const yesterday = new Date(Date.now() - 86400000).toISOString();
    const input = {
      clientTxnId: txn(), items: [{ productId: pid, quantity: 2 }], discount: 0, customerId: null,
      payments: [{ method: "cash" as const, amount: 40000 }], offline: { createdAt: yesterday, prices: { [pid]: 20000 } },
    };
    const a = completeSale(db, cashier, input);
    const b = completeSale(db, cashier, input);
    expect(b.duplicate).toBe(true);
    expect(a.total).toBe(40000);
    expect(getProduct(db, owner, pid)!.quantity).toBe(3);
    const s = getSale(db, owner, a.saleId)!;
    expect(s.local_date).toBe(addDays(localDate(), -1));
    expect(salesSummary(db, owner, s.local_date, s.local_date).netSales).toBe(40000);
  });

  it("records the sale even when stock is now short, and audits it", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("OF2", 100, 200, 1);
    completeSale(db, cashier, {
      clientTxnId: txn(), items: [{ productId: pid, quantity: 3 }], discount: 0, customerId: null,
      payments: [{ method: "cash", amount: 60000 }], offline: { createdAt: new Date().toISOString(), prices: {} },
    });
    expect(getProduct(db, owner, pid)!.quantity).toBe(-2);
    expect(db.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE action = 'sale.offline_negative_stock'").get()).toEqual({ c: 1 });
  });

  it("rejects impossible offline times", () => {
    const { db, cashier, product } = setup();
    const pid = product("OF3", 1, 2, 5);
    expect(() => completeSale(db, cashier, {
      clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null,
      payments: [{ method: "cash", amount: 200 }], offline: { createdAt: "2001-01-01T00:00:00Z", prices: {} },
    })).toThrow(/waqt/);
  });
});
