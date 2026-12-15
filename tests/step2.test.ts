import { describe, expect, it } from "vitest";
import { cancelSale, completeSale } from "@/lib/services/sales";
import { getProduct } from "@/lib/services/products";
import { createCustomer, customerKhata, receiveCustomerPayment } from "@/lib/services/customers";
import { createReturn, exchange, listReturnsForSale, returnableItems } from "@/lib/services/returns";
import { addExpense, cancelExpense, listExpenses } from "@/lib/services/expenses";
import { closeDay, daySummary, expectedCash, reopenDay, salesSummary } from "@/lib/services/reports";
import { localDate } from "@/lib/time";
import { setup, txn } from "./helpers";

const today = () => localDate();

describe("customer return (SRS FR-28)", () => {
  it("puts stock back, refunds cash and takes the return out of sale and profit", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("R1", 100, 150, 10);
    const s = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 4 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 60000 }] });
    const item = returnableItems(db, cashier, s.saleId).items[0];
    const r = createReturn(db, cashier, { saleId: s.saleId, items: [{ saleItemId: item.id, quantity: 1 }], reason: "Leak" });
    expect(r).toMatchObject({ total: 15000, udhaarAdjusted: 0, refund: 15000 });
    expect(r.returnNo).toMatch(/^RT-0+1$/);
    expect(getProduct(db, owner, pid)!.quantity).toBe(7);
    expect(expectedCash(db, today())).toBe(45000);
    const sum = salesSummary(db, owner, today(), today());
    expect(sum.returns).toBe(15000);
    expect(sum.profit).toBe(60000 - 15000 - (40000 - 10000)); // 15000
    expect(returnableItems(db, cashier, s.saleId).items[0].returnable).toBe(3);
  });

  it("shares the bill discount, never returns more than sold, and the last piece leaves no paisa behind", () => {
    const { db, cashier, product } = setup();
    const pid = product("R2", 10, 100, 10);
    // 3 x Rs 100 = 300, discount Rs 10 -> customer paid 290
    const s = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 3 }], discount: 1000, customerId: null, payments: [{ method: "cash", amount: 29000 }] });
    const id = returnableItems(db, cashier, s.saleId).items[0].id;
    const a = createReturn(db, cashier, { saleId: s.saleId, items: [{ saleItemId: id, quantity: 1 }], reason: "x" });
    const b = createReturn(db, cashier, { saleId: s.saleId, items: [{ saleItemId: id, quantity: 1 }], reason: "x" });
    expect(() => createReturn(db, cashier, { saleId: s.saleId, items: [{ saleItemId: id, quantity: 2 }], reason: "x" })).toThrow(/zyada se zyada 1/);
    const c = createReturn(db, cashier, { saleId: s.saleId, items: [{ saleItemId: id, quantity: 1 }], reason: "x" });
    expect(a.total + b.total + c.total).toBe(29000);
    expect(() => createReturn(db, cashier, { saleId: s.saleId, items: [{ saleItemId: id, quantity: 0.5 }], reason: "x" })).toThrow();
    expect(listReturnsForSale(db, cashier, s.saleId)).toHaveLength(3);
  });

  it("uses whole rupees per line and per piece, and the lines add up to the bill total", () => {
    const { db, cashier, product } = setup();
    const a = product("W1", 500, 900, 10);
    const b = product("W2", 15000, 21000, 10);
    // 2 x 900 + 1 x 21000 = 22800, discount 100 -> 22700
    const s = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: a, quantity: 2 }, { productId: b, quantity: 1 }], discount: 10000, customerId: null, payments: [{ method: "cash", amount: 2270000 }] });
    const items = returnableItems(db, cashier, s.saleId).items;
    expect(items.every((i) => i.lineValue % 100 === 0)).toBe(true);
    expect(items.reduce((x, i) => x + i.lineValue, 0)).toBe(2270000);
    const r1 = createReturn(db, cashier, { saleId: s.saleId, items: [{ saleItemId: items[0].id, quantity: 1 }], reason: "x" });
    expect(r1.total % 100).toBe(0);
    const r2 = createReturn(db, cashier, { saleId: s.saleId, items: [{ saleItemId: items[0].id, quantity: 1 }, { saleItemId: items[1].id, quantity: 1 }], reason: "x" });
    expect(r1.total + r2.total).toBe(2270000);
  });

  it("first reduces the bill's udhaar, then refunds the rest; shows in the khata statement", () => {
    const { db, cashier, product } = setup();
    const pid = product("R3", 100, 200, 10);
    const cust = createCustomer(db, cashier, { name: "Ali", phone: "03005550063" });
    // 3 x 200 = 600; paid 200 cash, 400 udhaar
    const s = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 3 }], discount: 0, customerId: cust, payments: [{ method: "cash", amount: 20000 }], dueDays: 7 });
    const id = returnableItems(db, cashier, s.saleId).items[0].id;
    const r1 = createReturn(db, cashier, { saleId: s.saleId, items: [{ saleItemId: id, quantity: 1 }], reason: "Wrong size" });
    expect(r1).toMatchObject({ total: 20000, udhaarAdjusted: 20000, refund: 0 });
    expect(customerKhata(db, cashier, cust)!.customer.balance).toBe(20000);
    const r2 = createReturn(db, cashier, { saleId: s.saleId, items: [{ saleItemId: id, quantity: 2 }], reason: "Not needed" });
    expect(r2).toMatchObject({ total: 40000, udhaarAdjusted: 20000, refund: 20000 });
    const k = customerKhata(db, cashier, cust)!;
    expect(k.customer.balance).toBe(0);
    expect(k.statement.filter((l) => l.kind === "return")).toHaveLength(2);
    expect(k.statement.at(-1)!.balance).toBe(0);
  });

  it("is not allowed on a cancelled bill, and a bill with a return cannot be cancelled", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("R4", 100, 200, 10);
    const a = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 20000 }] });
    cancelSale(db, owner, a.saleId, "mistake");
    const ia = returnableItems(db, cashier, a.saleId).items[0].id;
    expect(() => createReturn(db, cashier, { saleId: a.saleId, items: [{ saleItemId: ia, quantity: 1 }], reason: "x" })).toThrow(/Cancel/);
    const b = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 20000 }] });
    const ib = returnableItems(db, cashier, b.saleId).items[0].id;
    createReturn(db, cashier, { saleId: b.saleId, items: [{ saleItemId: ib, quantity: 1 }], reason: "x" });
    expect(() => cancelSale(db, owner, b.saleId, "x")).toThrow(/wapsi/);
    expect(() => createReturn(db, cashier, { saleId: b.saleId, items: [{ saleItemId: ib, quantity: 1 }], reason: "" })).toThrow(/wajah/);
  });
});

describe("exchange (SRS FR-29)", () => {
  it("returns one item and sells another in one step; the drawer moves only by the difference", () => {
    const { db, owner, cashier, product } = setup();
    const tap = product("E1", 500, 800, 5);
    const mixer = product("E2", 900, 1300, 5);
    const s = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: tap, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 80000 }] });
    const id = returnableItems(db, cashier, s.saleId).items[0].id;
    const r = exchange(db, cashier, {
      ret: { saleId: s.saleId, items: [{ saleItemId: id, quantity: 1 }], reason: "Exchange for mixer" },
      sale: { clientTxnId: txn(), items: [{ productId: mixer, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 130000 }] },
    });
    expect(r.ret.refund).toBe(80000);
    expect(r.sale.total).toBe(130000);
    expect(expectedCash(db, today())).toBe(80000 + 130000 - 80000); // 1300 in drawer = 800 + 500 difference
    expect(getProduct(db, owner, tap)!.quantity).toBe(5);
    expect(getProduct(db, owner, mixer)!.quantity).toBe(4);
    expect(listReturnsForSale(db, cashier, s.saleId)[0].exchange_bill_no).toBe(r.sale.billNo);
  });

  it("saves nothing when the new bill fails (e.g. not enough stock)", () => {
    const { db, owner, cashier, product } = setup();
    const tap = product("E3", 500, 800, 5);
    const rare = product("E4", 900, 1300, 0);
    const s = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: tap, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 80000 }] });
    const id = returnableItems(db, cashier, s.saleId).items[0].id;
    expect(() => exchange(db, cashier, {
      ret: { saleId: s.saleId, items: [{ saleItemId: id, quantity: 1 }], reason: "x" },
      sale: { clientTxnId: txn(), items: [{ productId: rare, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 130000 }] },
    })).toThrow(/Stock kam/);
    expect(listReturnsForSale(db, cashier, s.saleId)).toHaveLength(0);
    expect(getProduct(db, owner, tap)!.quantity).toBe(4);
  });
});

describe("expenses (SRS FR-30)", () => {
  it("adds expenses, takes cash ones out of the drawer and all of them out of profit; cancel keeps the record", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("X1", 100, 200, 10);
    completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 5 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 100000 }] });
    expect(() => addExpense(db, cashier, { category: "tea", amount: 15000 })).toThrow(/ijazat/);
    addExpense(db, owner, { category: "tea", amount: 15000 });
    addExpense(db, owner, { category: "electricity", amount: 300000, method: "bank" });
    const wrong = addExpense(db, owner, { category: "transport", amount: 5000 });
    expect(() => addExpense(db, owner, { category: "other", amount: 100 })).toThrow(/note/);
    expect(() => addExpense(db, owner, { category: "party", amount: 100 })).toThrow(/qisam/);
    cancelExpense(db, owner, wrong, "typed twice");
    expect(listExpenses(db, owner, today(), today())).toHaveLength(3);
    expect(expectedCash(db, today())).toBe(100000 - 15000);
    const sum = salesSummary(db, owner, today(), today());
    expect(sum.expenses).toBe(315000);
    expect(sum.profit).toBe(50000);
    expect(sum.netProfit).toBe(50000 - 315000);
    expect(sum.expensesByCategory).toEqual({ tea: 15000, electricity: 300000 });
  });
});

describe("day closing summary and lock (SRS WF-01..03)", () => {
  it("summarises the day, then locks it; the Owner can reopen with a reason", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("D1", 100, 200, 10);
    const cust = createCustomer(db, cashier, { name: "Bilal", phone: "03005550152" });
    completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 2 }], discount: 0, customerId: cust, payments: [{ method: "cash", amount: 10000 }], dueDays: 7 });
    receiveCustomerPayment(db, cashier, { customerId: cust, amount: 5000, method: "cash" });
    addExpense(db, owner, { category: "tea", amount: 2000 });
    const d = daySummary(db, today());
    expect(d).toMatchObject({ bills: 1, totalSale: 40000, udhaarGiven: 30000, oldUdhaarReceived: 5000, expenses: 2000, expected: 13000, closed: false });

    expect(() => closeDay(db, cashier, { countedCash: 13000 })).toThrow(/ijazat/);
    closeDay(db, owner, { countedCash: 13000 });
    expect(daySummary(db, today()).closed).toBe(true);
    expect(() => closeDay(db, owner, { countedCash: 1 })).toThrow(/pehle hi/);
    expect(() => completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 20000 }] })).toThrow(/closing/);
    expect(() => addExpense(db, owner, { category: "tea", amount: 100 })).toThrow(/closing/);
    expect(() => receiveCustomerPayment(db, cashier, { customerId: cust, amount: 100, method: "cash" })).toThrow(/closing/);

    expect(() => reopenDay(db, cashier, today(), "fix")).toThrow(/ijazat/);
    expect(() => reopenDay(db, owner, today(), "")).toThrow(/wajah/);
    reopenDay(db, owner, today(), "Forgot a bill");
    completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 20000 }] });
    closeDay(db, owner, { countedCash: 33000 });
    expect(daySummary(db, today()).closed).toBe(true);
  });

  it("an offline bill made before closing still syncs into the closed day", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("D2", 100, 200, 10);
    closeDay(db, owner, { countedCash: 0 });
    const r = completeSale(db, cashier, {
      clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null,
      payments: [{ method: "cash", amount: 20000 }], offline: { createdAt: new Date().toISOString(), prices: {} },
    });
    expect(r.duplicate).toBe(false);
  });
});
