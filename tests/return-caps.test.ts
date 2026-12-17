import { describe, expect, it } from "vitest";
import { completeSale } from "@/lib/services/sales";
import { getProduct } from "@/lib/services/products";
import { createCustomer } from "@/lib/services/customers";
import { createReturn, exchange, listReturnsForSale, returnableItems } from "@/lib/services/returns";
import {
  createPurchase, createSupplier, getSupplier, paySupplier, supplierLedger, supplierRefund, supplierReturn, totalPayables, totalReceivables,
} from "@/lib/services/purchases";
import { expectedCash } from "@/lib/services/reports";
import { localDate } from "@/lib/time";
import { setup, txn } from "./helpers";

// Bug 1: the same bill line sent twice in one return must not be returned twice.
describe("customer return: duplicate lines and repeated returns", () => {
  function udhaarBill() {
    const t = setup();
    const pid = t.product("DR", 100, 150, 10);
    const cust = createCustomer(t.db, t.cashier, { name: "Aslam", phone: "0300" });
    // 3 x Rs 150 = Rs 450, all on udhaar.
    const s = completeSale(t.db, t.cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 3 }], discount: 0, customerId: cust, payments: [], dueDays: 7 });
    const item = returnableItems(t.db, t.cashier, s.saleId).items[0];
    const credit = () => t.db.prepare("SELECT credit_amount - credit_paid AS left FROM sales WHERE id = ?").get(s.saleId) as { left: number };
    return { ...t, pid, s, item, credit };
  }

  it("rejects duplicate lines that together exceed what was sold, and changes nothing", () => {
    const { db, owner, cashier, pid, s, item, credit } = udhaarBill();
    expect(getProduct(db, owner, pid)!.quantity).toBe(7);
    expect(() => createReturn(db, cashier, {
      saleId: s.saleId, reason: "x",
      items: [{ saleItemId: item.id, quantity: 2 }, { saleItemId: item.id, quantity: 2 }],
    })).toThrow(/zyada se zyada 3/);
    expect(getProduct(db, owner, pid)!.quantity).toBe(7);
    expect(credit().left).toBe(45000);
    expect(returnableItems(db, cashier, s.saleId).items[0].returnable).toBe(3);
  });

  it("merges duplicate lines within the limit into one line: stock and udhaar move once", () => {
    const { db, owner, cashier, pid, s, item, credit } = udhaarBill();
    const r = createReturn(db, cashier, {
      saleId: s.saleId, reason: "x",
      items: [{ saleItemId: item.id, quantity: 1 }, { saleItemId: item.id, quantity: 1 }],
    });
    expect(r).toMatchObject({ total: 30000, udhaarAdjusted: 30000, refund: 0 });
    expect(getProduct(db, owner, pid)!.quantity).toBe(9);
    expect(credit().left).toBe(15000);
    const rows = db.prepare("SELECT quantity, line_total FROM customer_return_items WHERE return_id = ?").all(r.returnId);
    expect(rows).toEqual([{ quantity: 2, line_total: 30000 }]);
    // Only 1 left now, even when split over two duplicate lines.
    expect(() => createReturn(db, cashier, {
      saleId: s.saleId, reason: "x",
      items: [{ saleItemId: item.id, quantity: 1 }, { saleItemId: item.id, quantity: 1 }],
    })).toThrow(/zyada se zyada 1/);
  });

  it("caps returns across several requests: total never exceeds sold quantity", () => {
    const { db, owner, cashier, pid, s, item, credit } = udhaarBill();
    createReturn(db, cashier, { saleId: s.saleId, reason: "a", items: [{ saleItemId: item.id, quantity: 1 }] });
    createReturn(db, cashier, { saleId: s.saleId, reason: "b", items: [{ saleItemId: item.id, quantity: 1 }, { saleItemId: item.id, quantity: 1 }] });
    expect(() => createReturn(db, cashier, { saleId: s.saleId, reason: "c", items: [{ saleItemId: item.id, quantity: 1 }] })).toThrow(/zyada se zyada 0/);
    expect(getProduct(db, owner, pid)!.quantity).toBe(10);
    expect(credit().left).toBe(0);
    const sum = db.prepare("SELECT SUM(quantity) AS q, SUM(line_total) AS v FROM customer_return_items").get() as { q: number; v: number };
    expect(sum).toEqual({ q: 3, v: 45000 });
  });

  it("duplicate lines on a cash bill refund only once", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("DC", 100, 150, 10);
    const s = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 2 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 30000 }] });
    const item = returnableItems(db, cashier, s.saleId).items[0];
    expect(() => createReturn(db, cashier, { saleId: s.saleId, reason: "x", items: [{ saleItemId: item.id, quantity: 2 }, { saleItemId: item.id, quantity: 2 }] })).toThrow();
    const r = createReturn(db, cashier, { saleId: s.saleId, reason: "x", items: [{ saleItemId: item.id, quantity: 1 }, { saleItemId: item.id, quantity: 1 }] });
    expect(r.refund).toBe(30000);
    expect(expectedCash(db, localDate())).toBe(0);
    expect(getProduct(db, owner, pid)!.quantity).toBe(10);
  });

  it("exchange with duplicate return lines is rejected as a whole (no new bill either)", () => {
    const { db, owner, cashier, pid, s, item } = udhaarBill();
    const before = (db.prepare("SELECT COUNT(*) AS n FROM sales").get() as { n: number }).n;
    expect(() => exchange(db, cashier, {
      ret: { saleId: s.saleId, reason: "x", items: [{ saleItemId: item.id, quantity: 3 }, { saleItemId: item.id, quantity: 1 }] },
      sale: { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 15000 }] },
    })).toThrow(/zyada se zyada 3/);
    expect((db.prepare("SELECT COUNT(*) AS n FROM sales").get() as { n: number }).n).toBe(before);
    expect(getProduct(db, owner, pid)!.quantity).toBe(7);
  });
});

// Bug 2: a supplier return is capped by what was bought from that supplier, and payable never goes negative.
describe("supplier return: capped by purchases, payable never below zero, credit when already paid", () => {
  function bought() {
    const t = setup();
    const pid = t.product("SR", 100, 150, 20); // 20 already in stock from opening, not from any supplier
    const sid = createSupplier(t.db, t.owner, { name: "Pipe Co" });
    const other = createSupplier(t.db, t.owner, { name: "Other Co" });
    createPurchase(t.db, t.owner, { supplierId: sid, items: [{ productId: pid, quantity: 5, unitCost: 10000 }], receiveNow: true });
    return { ...t, pid, sid, other };
  }

  it("cannot return goods never bought from this supplier", () => {
    const { db, owner, pid, other } = bought();
    expect(() => supplierReturn(db, owner, { supplierId: other, items: [{ productId: pid, quantity: 1, unitCost: 10000 }], reason: "x" }))
      .toThrow(/khareeda hi nahi/);
    expect(getSupplier(db, owner, other)!.payable).toBe(0);
    expect(getProduct(db, owner, pid)!.quantity).toBe(25);
  });

  it("rejects duplicate lines in one request that add up to more than was bought", () => {
    const { db, owner, pid, sid } = bought();
    expect(() => supplierReturn(db, owner, {
      supplierId: sid, reason: "x",
      items: [{ productId: pid, quantity: 3, unitCost: 10000 }, { productId: pid, quantity: 3, unitCost: 10000 }],
    })).toThrow(/sirf 5/);
    expect(getSupplier(db, owner, sid)!.payable).toBe(50000);
    expect(getProduct(db, owner, pid)!.quantity).toBe(25);
    // Duplicates within the limit are fine.
    supplierReturn(db, owner, { supplierId: sid, reason: "x", items: [{ productId: pid, quantity: 2, unitCost: 10000 }, { productId: pid, quantity: 2, unitCost: 10000 }] });
    expect(getSupplier(db, owner, sid)!.payable).toBe(10000);
  });

  it("caps returns across several requests", () => {
    const { db, owner, pid, sid } = bought();
    supplierReturn(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 2, unitCost: 10000 }], reason: "a" });
    supplierReturn(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 3, unitCost: 10000 }], reason: "b" });
    expect(getSupplier(db, owner, sid)!.payable).toBe(0);
    expect(() => supplierReturn(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 1, unitCost: 10000 }], reason: "c" }))
      .toThrow(/sara pehle hi wapis/);
    expect(getSupplier(db, owner, sid)!.payable).toBe(0);
    expect(getProduct(db, owner, pid)!.quantity).toBe(20);
  });

  it("caps the value: a higher unit cost than bought is rejected", () => {
    const { db, owner, pid, sid } = bought();
    expect(() => supplierReturn(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 1, unitCost: 1000000 }], reason: "x" }))
      .toThrow(/khareed se zyada/);
    expect(getSupplier(db, owner, sid)!.payable).toBe(50000);
  });

  it("return after full payment: payable stops at zero and the rest becomes 'Supplier se lena hai'", () => {
    const { db, owner, pid, sid } = bought();
    paySupplier(db, owner, { supplierId: sid, amount: 50000, method: "cash" }); // fully paid
    const r = supplierReturn(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 2, unitCost: 10000 }], reason: "kharab maal" });
    expect(r).toMatchObject({ total: 20000, payable: 0, receivable: 20000 });
    const s = getSupplier(db, owner, sid)!;
    expect(s.payable).toBe(0);           // never negative
    expect(s.receivable).toBe(20000);    // shown separately
    expect(getProduct(db, owner, pid)!.quantity).toBe(23);
    expect(totalPayables(db, owner)).toBe(0);
    expect(totalReceivables(db, owner)).toBe(20000);
    // Nothing to pay while the supplier owes the shop.
    expect(() => paySupplier(db, owner, { supplierId: sid, amount: 100, method: "cash" })).toThrow(/zyada/);
    expect(supplierLedger(db, owner, sid).at(-1)!.balance).toBe(-20000);
  });

  it("partly paid: the return first clears what is owed, only the rest becomes credit", () => {
    const { db, owner, pid, sid } = bought();
    paySupplier(db, owner, { supplierId: sid, amount: 40000, method: "cash" });
    supplierReturn(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 2, unitCost: 10000 }], reason: "x" });
    expect(getSupplier(db, owner, sid)).toMatchObject({ payable: 0, receivable: 10000 });
  });

  it("the credit is used up by the next purchase", () => {
    const { db, owner, pid, sid } = bought();
    paySupplier(db, owner, { supplierId: sid, amount: 50000, method: "bank" });
    supplierReturn(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 3, unitCost: 10000 }], reason: "x" });
    expect(getSupplier(db, owner, sid)!.receivable).toBe(30000);
    // Next purchase Rs 200: Rs 300 credit covers it, Rs 100 still to get.
    createPurchase(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 2, unitCost: 10000 }], receiveNow: true });
    expect(getSupplier(db, owner, sid)).toMatchObject({ payable: 0, receivable: 10000 });
    // Next purchase Rs 500: the last Rs 100 credit is used, Rs 400 to pay; paying more than that is refused.
    createPurchase(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 5, unitCost: 10000 }], receiveNow: true, payment: { method: "cash", amount: 40000 } });
    expect(getSupplier(db, owner, sid)).toMatchObject({ payable: 0, receivable: 0 });
    const audit = db.prepare("SELECT after FROM audit_log WHERE action = 'purchase.receive' ORDER BY id").all() as { after: string }[];
    expect(audit.map((a) => JSON.parse(a.after).creditUsed)).toEqual([0, 20000, 10000]);
  });

  it("the supplier can pay the credit back; cash goes into the drawer and the refund is capped", () => {
    const { db, owner, pid, sid, other } = bought();
    paySupplier(db, owner, { supplierId: sid, amount: 50000, method: "cash" });
    supplierReturn(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 2, unitCost: 10000 }], reason: "x" });
    expect(() => supplierRefund(db, owner, { supplierId: sid, amount: 30000, method: "cash" })).toThrow(/zyada/);
    expect(() => supplierRefund(db, owner, { supplierId: other, amount: 100, method: "cash" })).toThrow(/kuch lena nahi/);
    const cashBefore = expectedCash(db, localDate());
    expect(supplierRefund(db, owner, { supplierId: sid, amount: 15000, method: "cash", notes: "naqad" }).remaining).toBe(5000);
    expect(expectedCash(db, localDate())).toBe(cashBefore + 15000);
    expect(getSupplier(db, owner, sid)).toMatchObject({ payable: 0, receivable: 5000, total_refunds: 15000 });
    supplierRefund(db, owner, { supplierId: sid, amount: 5000, method: "bank" });
    expect(expectedCash(db, localDate())).toBe(cashBefore + 15000); // bank refund is not drawer cash
    expect(getSupplier(db, owner, sid)).toMatchObject({ payable: 0, receivable: 0 });
    expect(supplierLedger(db, owner, sid).map((l) => [l.kind, l.balance])).toEqual([
      ["purchase", 50000], ["payment", 0], ["return", -20000], ["refund", -5000], ["refund", 0],
    ]);
  });

  it("cashier cannot record a supplier refund", () => {
    const { db, owner, cashier, pid, sid } = bought();
    paySupplier(db, owner, { supplierId: sid, amount: 50000, method: "cash" });
    supplierReturn(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 1, unitCost: 10000 }], reason: "x" });
    expect(() => supplierRefund(db, cashier, { supplierId: sid, amount: 100, method: "cash" })).toThrow();
  });

  it("purchases from two suppliers are capped separately", () => {
    const { db, owner, pid, sid, other } = bought();
    createPurchase(db, owner, { supplierId: other, items: [{ productId: pid, quantity: 2, unitCost: 9000 }], receiveNow: true });
    expect(() => supplierReturn(db, owner, { supplierId: other, items: [{ productId: pid, quantity: 3, unitCost: 9000 }], reason: "x" })).toThrow(/sirf 2/);
    supplierReturn(db, owner, { supplierId: other, items: [{ productId: pid, quantity: 2, unitCost: 9000 }], reason: "x" });
    supplierReturn(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 5, unitCost: 10000 }], reason: "x" });
    expect(getSupplier(db, owner, other)!.payable).toBe(0);
    expect(getSupplier(db, owner, sid)!.payable).toBe(0);
  });
});

// Owner's questions (16 Dec 2026): reason required, who and when recorded, exchange moves stock once each way.
describe("return records and exchange stock", () => {
  it("a reason is required for customer and supplier returns", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("RQ", 100, 150, 10);
    const s = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 15000 }] });
    const item = returnableItems(db, cashier, s.saleId).items[0];
    expect(() => createReturn(db, cashier, { saleId: s.saleId, items: [{ saleItemId: item.id, quantity: 1 }], reason: "   " })).toThrow(/wajah/);
    const sid = createSupplier(db, owner, { name: "S" });
    createPurchase(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 1, unitCost: 10000 }], receiveNow: true });
    expect(() => supplierReturn(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 1, unitCost: 10000 }], reason: "" })).toThrow(/wajah/);
  });

  it("a cashier's return saves who did it and when, in the return, the stock movement and the audit log", () => {
    const { db, cashier, product } = setup();
    const pid = product("WH", 100, 150, 10);
    const s = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 2 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 30000 }] });
    const item = returnableItems(db, cashier, s.saleId).items[0];
    const r = createReturn(db, cashier, { saleId: s.saleId, items: [{ saleItemId: item.id, quantity: 1 }], reason: "toota hua" });
    const row = db.prepare("SELECT user_id, created_at, local_date, reason FROM customer_returns WHERE id = ?").get(r.returnId) as { user_id: number; created_at: string; local_date: string; reason: string };
    expect(row).toMatchObject({ user_id: cashier.id, local_date: localDate(), reason: "toota hua" });
    expect(Number.isNaN(Date.parse(row.created_at))).toBe(false);
    const mv = db.prepare("SELECT user_id, created_at FROM stock_movements WHERE type = 'customer_return'").get() as { user_id: number; created_at: string };
    expect(mv).toEqual({ user_id: cashier.id, created_at: row.created_at });
    const log = db.prepare("SELECT user_id, created_at, reason FROM audit_log WHERE action = 'sale.return'").get() as { user_id: number; created_at: string; reason: string };
    expect(log).toMatchObject({ user_id: cashier.id, reason: "toota hua" });
    expect(listReturnsForSale(db, cashier, s.saleId)[0]).toMatchObject({ user_name: "Cashier", created_at: row.created_at });
  });

  it("exchange: old item comes back once, new item goes out once", () => {
    const { db, owner, cashier, product } = setup();
    const oldP = product("EX1", 100, 150, 10);
    const newP = product("EX2", 200, 300, 10);
    const s = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: oldP, quantity: 2 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 30000 }] });
    const item = returnableItems(db, cashier, s.saleId).items[0];
    const before = (db.prepare("SELECT COUNT(*) AS n FROM stock_movements").get() as { n: number }).n;
    exchange(db, cashier, {
      ret: { saleId: s.saleId, items: [{ saleItemId: item.id, quantity: 1 }], reason: "size" },
      sale: { clientTxnId: txn(), items: [{ productId: newP, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 30000 }] },
    });
    expect(getProduct(db, owner, oldP)!.quantity).toBe(9);   // 10 − 2 sold + 1 back
    expect(getProduct(db, owner, newP)!.quantity).toBe(9);   // 10 − 1 out
    const moves = db.prepare("SELECT product_id, type, qty_change FROM stock_movements ORDER BY id").all().slice(before);
    expect(moves).toEqual([
      { product_id: oldP, type: "customer_return", qty_change: 1 },
      { product_id: newP, type: "sale", qty_change: -1 },
    ]);
  });
});

// Owner follow-up: after a return the bill and the reports show profit only on what was really kept.
describe("profit and margin after a customer return", () => {
  it("bill MH example: 3 pipes Rs 1,200, 2 returned -> sale Rs 400, profit Rs 80, margin 20%", async () => {
    const { getSale } = await import("@/lib/services/sales");
    const { salesSummary } = await import("@/lib/services/reports");
    const { db, owner, cashier, product } = setup();
    const pid = product("PV", 320, 400, 10);
    const cust = createCustomer(db, cashier, { name: "Ali", phone: "0300" });
    const s = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 3 }], discount: 0, customerId: cust, payments: [{ method: "cash", amount: 40000 }], dueDays: 7 });
    const before = getSale(db, owner, s.saleId)!;
    expect(before).toMatchObject({ profit: 24000, profitAfterReturns: 24000, returned: 0, netTotal: 120000, marginAfterReturns: 20 });
    const item = returnableItems(db, cashier, s.saleId).items[0];
    createReturn(db, cashier, { saleId: s.saleId, items: [{ saleItemId: item.id, quantity: 2 }], reason: "x" });
    const after = getSale(db, cashier, s.saleId)!;
    expect(after).toMatchObject({ total: 120000, returned: 80000, netTotal: 40000, returnedCost: 64000, profit: 24000, profitAfterReturns: 8000, marginAfterReturns: 20 });
    const r = salesSummary(db, owner, localDate(), localDate());
    expect(r).toMatchObject({ netSales: 120000, returns: 80000, salesAfterReturns: 40000, profit: 8000, marginPct: 20 });
    expect(r.daily[0].profit).toBe(8000);
  });

  it("all goods returned: sale and profit go to zero, no margin", async () => {
    const { getSale } = await import("@/lib/services/sales");
    const { db, cashier, product } = setup();
    const pid = product("PZ", 100, 150, 10);
    const s = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 2 }], discount: 1000, customerId: null, payments: [{ method: "cash", amount: 29000 }] });
    const item = returnableItems(db, cashier, s.saleId).items[0];
    createReturn(db, cashier, { saleId: s.saleId, items: [{ saleItemId: item.id, quantity: 2 }], reason: "x" });
    expect(getSale(db, cashier, s.saleId)).toMatchObject({ netTotal: 0, profitAfterReturns: 0, marginAfterReturns: null });
  });
});
