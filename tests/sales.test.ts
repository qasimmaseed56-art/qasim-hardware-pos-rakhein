import { describe, expect, it } from "vitest";
import { completeSale, cancelSale, getSale } from "@/lib/services/sales";
import { getProduct, adjustStock, totalMall } from "@/lib/services/products";
import { salesSummary } from "@/lib/services/reports";
import { localDate } from "@/lib/time";
import { setup, txn } from "./helpers";

describe("sale and profit (spec 13.1)", () => {
  it("cost 5000, price 6000, discount 300 → customer pays 5700, owner profit 700, cashier sees no cost", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("A1", 5000, 6000, 10);
    const r = completeSale(db, cashier, {
      clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 30000, customerId: null,
      payments: [{ method: "cash", amount: 570000 }],
    });
    expect(r.total).toBe(570000);
    expect(r.credit).toBe(0);

    const ownerView = getSale(db, owner, r.saleId)!;
    expect(ownerView.profit).toBe(70000);

    const cashierView = getSale(db, cashier, r.saleId)!;
    expect(cashierView.profit).toBeUndefined();
    expect(cashierView.items[0].cost_price).toBeUndefined();
    expect(getProduct(db, cashier, pid)!.purchase_price).toBeUndefined();

    const today = localDate();
    expect(salesSummary(db, owner, today, today).profit).toBe(70000);
    // Owner's decision (15 Dec 2026): the Cashier has no reports at all.
    expect(() => salesSummary(db, cashier, today, today)).toThrow(/ijazat/);
  });

  it("decreases stock by exactly the sold quantity and records a movement", () => {
    const { db, owner, product } = setup();
    const pid = product("A2", 10, 20, 10);
    completeSale(db, owner, { clientTxnId: txn(), items: [{ productId: pid, quantity: 3 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 6000 }] });
    expect(getProduct(db, owner, pid)!.quantity).toBe(7);
    const moves = db.prepare("SELECT type, qty_change, balance_after FROM stock_movements WHERE product_id = ? ORDER BY id").all(pid);
    expect(moves).toEqual([
      { type: "opening", qty_change: 10, balance_after: 10 },
      { type: "sale", qty_change: -3, balance_after: 7 },
    ]);
  });

  it("is idempotent: the same transaction id never creates two bills", () => {
    const { db, owner, product } = setup();
    const pid = product("A3", 10, 20, 10);
    const id = txn();
    const input = { clientTxnId: id, items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash" as const, amount: 2000 }] };
    const a = completeSale(db, owner, input);
    const b = completeSale(db, owner, input);
    expect(b.duplicate).toBe(true);
    expect(b.billNo).toBe(a.billNo);
    expect(getProduct(db, owner, pid)!.quantity).toBe(9);
  });

  it("blocks insufficient stock; only Owner can override", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("A4", 10, 20, 1);
    const input = { items: [{ productId: pid, quantity: 2 }], discount: 0, customerId: null, payments: [{ method: "cash" as const, amount: 4000 }] };
    expect(() => completeSale(db, cashier, { ...input, clientTxnId: txn() })).toThrow(/Stock kam hai/);
    expect(() => completeSale(db, cashier, { ...input, clientTxnId: txn(), allowNegativeStock: true })).toThrow(/ijazat/);
    completeSale(db, owner, { ...input, clientTxnId: txn(), allowNegativeStock: true });
    expect(getProduct(db, owner, pid)!.quantity).toBe(-1);
  });

  it("gives change from cash and records split payments", () => {
    const { db, owner, product } = setup();
    const pid = product("A5", 100, 1000, 5);
    const r = completeSale(db, owner, {
      clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null,
      payments: [{ method: "jazzcash", amount: 50000 }, { method: "cash", amount: 60000 }],
    });
    expect(r.change).toBe(10000);
    const pays = db.prepare("SELECT method, amount FROM payments WHERE sale_id = ? ORDER BY id").all(r.saleId);
    expect(pays).toEqual([{ method: "jazzcash", amount: 50000 }, { method: "cash", amount: 50000 }]);
  });

  it("walk-in customer cannot take udhaar", () => {
    const { db, owner, product } = setup();
    const pid = product("A6", 100, 1000, 5);
    expect(() => completeSale(db, owner, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: [] }))
      .toThrow(/customer chunna/);
  });

  it("Owner cancel needs a reason, restores stock once, and is audited; Cashier cannot cancel", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("A7", 10, 20, 10);
    const r = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 4 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 8000 }] });
    expect(() => cancelSale(db, cashier, r.saleId, "wrong item")).toThrow(/ijazat/);
    expect(() => cancelSale(db, owner, r.saleId, " ")).toThrow(/wajah/);
    cancelSale(db, owner, r.saleId, "wrong item");
    expect(getProduct(db, owner, pid)!.quantity).toBe(10);
    expect(() => cancelSale(db, owner, r.saleId, "again")).toThrow(/pehle hi/);
    expect(getProduct(db, owner, pid)!.quantity).toBe(10);
    const auditRow = db.prepare("SELECT reason FROM audit_log WHERE action = 'sale.cancel'").get() as { reason: string };
    expect(auditRow.reason).toBe("wrong item");
    const today = localDate();
    expect(salesSummary(db, owner, today, today).netSales).toBe(0);
    expect(salesSummary(db, owner, today, today).receivedByMethod.cash).toBe(0);
  });

  it("uses the cost saved at sale time even after the purchase price changes", () => {
    const { db, owner, product } = setup();
    const pid = product("A8", 50, 100, 10);
    const r = completeSale(db, owner, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 10000 }] });
    db.prepare("UPDATE products SET purchase_price = 9000 WHERE id = ?").run(pid);
    expect(getSale(db, owner, r.saleId)!.profit).toBe(5000);
  });
});

describe("stock and Total Mall", () => {
  it("Total Mall = sum(qty × purchase price), Owner only", () => {
    const { db, owner, cashier, product } = setup();
    product("P", 500, 600, 100);
    product("T", 800, 900, 50);
    expect(totalMall(db, owner).total).toBe(9000000); // Rs 90,000
    expect(() => totalMall(db, cashier)).toThrow(/ijazat/);
  });

  it("manual adjustment is Owner-only and needs a reason", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("ADJ", 1, 2, 5);
    expect(() => adjustStock(db, cashier, pid, 1, "found")).toThrow(/ijazat/);
    expect(() => adjustStock(db, owner, pid, 1, "")).toThrow(/wajah/);
    adjustStock(db, owner, pid, -2, "broken");
    expect(getProduct(db, owner, pid)!.quantity).toBe(3);
  });
});
