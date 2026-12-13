import { describe, expect, it } from "vitest";
import {
  cancelPurchaseOrder, createPurchase, createSupplier, getSupplier, paySupplier, receivePurchase, supplierLedger, supplierReturn,
} from "@/lib/services/purchases";
import { getProduct } from "@/lib/services/products";
import { expectedCash } from "@/lib/services/reports";
import { localDate } from "@/lib/time";
import { setup } from "./helpers";

describe("purchases and suppliers (spec 5.4)", () => {
  it("order → receive (GRN) increases stock, updates cost and supplier payable", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("PP", 500, 600, 10);
    const sid = createSupplier(db, owner, { name: "Master Pipes" });
    expect(() => createSupplier(db, cashier, { name: "x" })).toThrow(/ijazat/);

    const po = createPurchase(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 100, unitCost: 52000 }], receiveNow: false });
    expect(getProduct(db, owner, pid)!.quantity).toBe(10); // ordered only
    expect(getSupplier(db, owner, sid)!.payable).toBe(0);

    // Only 90 arrived
    receivePurchase(db, owner, po.id, { items: [{ productId: pid, quantity: 90, unitCost: 52000 }], payment: { method: "cash", amount: 1000000 } });
    const p = getProduct(db, owner, pid)!;
    expect(p.quantity).toBe(100);
    expect(p.purchase_price).toBe(52000);
    const s = getSupplier(db, owner, sid)!;
    expect(s.total_purchases).toBe(4680000);
    expect(s.payable).toBe(3680000);
    expect(() => receivePurchase(db, owner, po.id)).toThrow(/pehle hi/);
    expect(expectedCash(db, localDate())).toBe(-1000000);
  });

  it("payments cannot exceed payable; returns reduce stock and payable", () => {
    const { db, owner, product } = setup();
    const pid = product("TT", 100, 150, 0);
    const sid = createSupplier(db, owner, { name: "Tap Co" });
    createPurchase(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 10, unitCost: 10000 }], receiveNow: true });
    expect(getSupplier(db, owner, sid)!.payable).toBe(100000);
    expect(() => paySupplier(db, owner, { supplierId: sid, amount: 200000, method: "bank" })).toThrow(/zyada/);
    paySupplier(db, owner, { supplierId: sid, amount: 30000, method: "bank" });
    supplierReturn(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 2, unitCost: 10000 }], reason: "leaking" });
    expect(getProduct(db, owner, pid)!.quantity).toBe(8);
    expect(getSupplier(db, owner, sid)!.payable).toBe(50000);
    expect(() => supplierReturn(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 50, unitCost: 1 }], reason: "x" })).toThrow(/sirf/);
    expect(getProduct(db, owner, pid)!.quantity).toBe(8); // failed return changed nothing
    const ledger = supplierLedger(db, owner, sid);
    expect(ledger.map((l) => l.balance)).toEqual([100000, 70000, 50000]);
  });

  it("only un-received orders can be cancelled", () => {
    const { db, owner, product } = setup();
    const pid = product("CC", 1, 2, 0);
    const sid = createSupplier(db, owner, { name: "S" });
    const a = createPurchase(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 1, unitCost: 100 }], receiveNow: false });
    cancelPurchaseOrder(db, owner, a.id, "not needed");
    expect(() => receivePurchase(db, owner, a.id)).toThrow();
    const b = createPurchase(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 1, unitCost: 100 }], receiveNow: true });
    expect(() => cancelPurchaseOrder(db, owner, b.id, "x")).toThrow(/Sirf/);
  });
});
