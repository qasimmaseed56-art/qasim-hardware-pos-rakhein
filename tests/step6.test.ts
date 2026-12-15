import { describe, expect, it } from "vitest";
import { cancelSale, completeSale, listSales } from "@/lib/services/sales";
import { createReturn, returnableItems } from "@/lib/services/returns";
import { addExpense } from "@/lib/services/expenses";
import { createCustomer } from "@/lib/services/customers";
import { bestSelling, cashierReport, expenseReport, reportSheets, reportExcel, slowStock } from "@/lib/services/insights";
import { addDays, localDate } from "@/lib/time";
import { setup, txn } from "./helpers";

const cash = (amount: number) => [{ method: "cash" as const, amount }];

function shop() {
  const s = setup();
  const a = s.product("BS-A", 60, 100, 100);   // sells most
  const b = s.product("BS-B", 300, 500, 100);  // sells less, more money
  const idle = s.product("BS-IDLE", 40, 70, 9); // never sold
  const sell = (actor = s.cashier, items: { productId: number; quantity: number }[], discount = 0, pay?: number) => {
    const total = items.reduce((t, i) => t + (i.productId === a ? 10000 : 50000) * i.quantity, 0) - discount;
    return completeSale(s.db, actor, { clientTxnId: txn(), items, discount, customerId: null, payments: cash(pay ?? total) });
  };
  return { ...s, a, b, idle, sell };
}

describe("Best selling (step 6)", () => {
  it("ranks by quantity after returns; profit only for the Owner", () => {
    const { db, owner, cashier, a, b, sell } = shop();
    const s1 = sell(cashier, [{ productId: a, quantity: 5 }, { productId: b, quantity: 1 }]);
    sell(cashier, [{ productId: a, quantity: 2 }]);
    const item = returnableItems(db, cashier, s1.saleId).items.find((i) => i.product_id === a)!;
    createReturn(db, cashier, { saleId: s1.saleId, items: [{ saleItemId: item.id, quantity: 1 }], reason: "test" });
    const today = localDate();
    const rows = bestSelling(db, owner, today, today);
    const ra = rows.find((r) => r.product_id === a)!;
    expect(rows[0].product_id).toBe(a);
    expect(ra.qty).toBe(6);
    expect(ra.returned).toBe(1);
    expect(ra.bills).toBe(2);
    expect(ra.amount).toBe(70000);
    expect(ra.profit).toBe(7 * 4000 - (10000 - 6000)); // 7 sold at Rs 40 profit, one came back
    expect(rows.find((r) => r.product_id === b)!.qty).toBe(1);
    expect(bestSelling(db, cashier, today, today).every((r) => r.profit === undefined)).toBe(true);
  });

  it("does not count cancelled bills", () => {
    const { db, owner, a, sell } = shop();
    const s = sell(owner, [{ productId: a, quantity: 3 }]);
    cancelSale(db, owner, s.saleId, "test");
    const today = localDate();
    expect(bestSelling(db, owner, today, today).find((r) => r.product_id === a)).toBeUndefined();
  });
});

describe("Slow stock (step 6)", () => {
  it("lists items with stock that have not sold in N days, never-sold first", () => {
    const { db, owner, cashier, a, b, idle, sell } = shop();
    const s = sell(cashier, [{ productId: b, quantity: 1 }]);
    db.prepare("UPDATE sales SET local_date = ? WHERE id = ?").run(addDays(localDate(), -100), s.saleId);
    sell(cashier, [{ productId: a, quantity: 1 }]);
    const rows = slowStock(db, owner, 60);
    const ids = rows.map((r) => r.id);
    expect(ids).toContain(idle);
    expect(ids).toContain(b);
    expect(ids).not.toContain(a);
    expect(rows.find((r) => r.id === b)!.days_idle).toBe(100);
    expect(rows.find((r) => r.id === idle)!.stock_value).toBe(9 * 4000);
    expect(ids.indexOf(idle)).toBeLessThan(ids.indexOf(b));
    expect(slowStock(db, owner, 180).map((r) => r.id)).not.toContain(b);
    expect(slowStock(db, cashier, 60).find((r) => r.id === idle)!.stock_value).toBeUndefined();
  });
});

describe("Work per login and expenses (step 6)", () => {
  it("adds up bills, discount, udhaar and cancelled per login; Owner only", () => {
    const { db, owner, cashier, a, sell } = shop();
    sell(cashier, [{ productId: a, quantity: 2 }], 1000);
    const c = sell(cashier, [{ productId: a, quantity: 1 }]);
    cancelSale(db, owner, c.saleId, "test");
    sell(owner, [{ productId: a, quantity: 1 }]);
    const today = localDate();
    const rows = cashierReport(db, owner, today, today);
    const rc = rows.find((r) => r.user_id === cashier.id)!;
    expect(rc).toMatchObject({ bills: 1, net_sales: 19000, discount: 1000, cancelled: 1 });
    expect(rows.find((r) => r.user_id === owner.id)!.bills).toBe(1);
    expect(() => cashierReport(db, cashier, today, today)).toThrow();
  });

  it("groups expenses by category, cancelled ones not counted", () => {
    const { db, cashier } = shop();
    addExpense(db, cashier, { category: "tea", amount: 5000 });
    addExpense(db, cashier, { category: "tea", amount: 3000 });
    addExpense(db, cashier, { category: "rent", amount: 100000 });
    const today = localDate();
    const r = expenseReport(db, cashier, today, today);
    expect(r.total).toBe(108000);
    expect(r.byCategory[0]).toMatchObject({ category: "rent", n: 1, amount: 100000 });
    expect(r.byCategory.find((c) => c.category === "tea")).toMatchObject({ n: 2, amount: 8000 });
  });
});

describe("Click a total to see its bills (step 6)", () => {
  it("filters bills by udhaar, discount, status, login, product and section", () => {
    const { db, owner, cashier, a, b, sell } = shop();
    const cust = createCustomer(db, owner, { name: "Filter Test", phone: "03001110000" });
    const s1 = sell(cashier, [{ productId: a, quantity: 1 }], 500);
    const s2 = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: b, quantity: 1 }], discount: 0, customerId: cust, payments: cash(0), dueDays: 5 });
    const s3 = sell(owner, [{ productId: a, quantity: 1 }]);
    cancelSale(db, owner, s3.saleId, "test");
    const today = localDate();
    const ids = (f: Parameters<typeof listSales>[2]) => listSales(db, owner, { from: today, to: today, ...f }).map((r) => r.id).sort();
    expect(ids({ udhaar: true })).toEqual([s2.saleId]);
    expect(ids({ discount: true })).toEqual([s1.saleId]);
    expect(ids({ status: "cancelled" })).toEqual([s3.saleId]);
    expect(ids({ userId: cashier.id })).toEqual([s1.saleId, s2.saleId].sort());
    expect(ids({ productId: b })).toEqual([s2.saleId]);
    expect(ids({ section: "paint" })).toEqual([]);
    expect(ids({ status: "completed", section: "A" })).toEqual([s1.saleId, s2.saleId].sort());
  });
});

describe("Report Excel download (step 6)", () => {
  it("has the report sheets; a cashier gets no cost, profit or per-login sheet", () => {
    const { db, owner, cashier, a, sell } = shop();
    sell(cashier, [{ productId: a, quantity: 2 }]);
    const today = localDate();
    const own = reportSheets(db, owner, today, today, undefined, 60);
    expect(own.map((s) => s.name)).toEqual(["Summary", "Day by day", "Best selling", "Slow stock 60 days", "Expenses", "Per login", "Paint shades"]);
    expect(own[2].header).toContain("Profit (Rs)");
    const best = own[2].rows.find((r) => r[1] === "BS-A")!;
    expect(best[4]).toBe(2);
    expect(best[7]).toBe(200);
    const cas = reportSheets(db, cashier, today, today, "A", 60);
    expect(cas.map((s) => s.name)).toEqual(["Summary", "Day by day", "Best selling", "Slow stock 60 days"]);
    expect(JSON.stringify(cas)).not.toMatch(/Profit|Cost of goods|Stock value/);
    const file = reportExcel(db, owner, today, today, undefined, 60);
    expect(file.subarray(0, 2).toString()).toBe("PK");
  });
});
