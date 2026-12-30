import { describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import { openDb } from "@/lib/db";
import { ensureDefaultCashier } from "@/lib/seed";
import { cancelSale, completeSale, listSales } from "@/lib/services/sales";
import { addExpense } from "@/lib/services/expenses";
import { listProductsPage, lowStockCount, stockCounts } from "@/lib/services/products";
import { createCustomer, customerKhata, receiveCustomerPayment } from "@/lib/services/customers";
import { moneyMix, moneyMoves, myDay, salesByDay, topItems } from "@/lib/services/dashboard";
import { setUserPassword, setUserActive, usersWithDefaultPassword, verifyLogin } from "@/lib/services/users";
import { billText, waLink, waNumber } from "@/lib/share";
import { setup, txn } from "./helpers";

describe("owner and cashier logins (15 Dec 2026)", () => {
  it("makes one Cashier login with its own password, once per database", () => {
    const db = openDb(":memory:");
    ensureDefaultCashier(db);
    const row = db.prepare("SELECT id, role, password_hash FROM users WHERE username = 'cashier'").get() as { id: number; role: string; password_hash: string };
    expect(row.role).toBe("cashier");
    expect(bcrypt.compareSync("cashier123", row.password_hash)).toBe(true);
    expect(verifyLogin(db, "cashier", "owner123")).toBeNull();
    // Turned off by the Owner: not made again.
    setUserActive(db, { id: 1, role: "owner", name: "Owner" }, row.id, false);
    ensureDefaultCashier(db);
    expect((db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'cashier'").get() as { c: number }).c).toBe(1);
  });

  it("owner can set the cashier's password; the starting-password reminder then goes away", () => {
    const db = openDb(":memory:");
    ensureDefaultCashier(db);
    const owner = { id: 1, role: "owner" as const, name: "Owner" };
    const cashierId = (db.prepare("SELECT id FROM users WHERE username = 'cashier'").get() as { id: number }).id;
    expect(usersWithDefaultPassword(db, owner).map((u) => u.username).sort()).toEqual(["cashier", "owner"]);
    setUserPassword(db, owner, cashierId, "counter-2026");
    expect(verifyLogin(db, "cashier", "counter-2026")).toEqual({ id: cashierId });
    expect(usersWithDefaultPassword(db, owner).map((u) => u.username)).toEqual(["owner"]);
    expect(() => setUserPassword(db, { id: cashierId, role: "cashier", name: "C" }, 1, "hacked1")).toThrow(/ijazat/);
    expect(() => setUserPassword(db, owner, cashierId, "123")).toThrow(/6/);
  });
});

describe("part payment and the bills list", () => {
  it("5,000 bill with 2,500 paid: 2,500 goes to the khata, and the bill shows under Part paid / Still to collect", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("P1", 3000, 5000, 10);
    const cid = createCustomer(db, cashier, { name: "Ahmed", phone: "0300-1234567" });
    const part = completeSale(db, cashier, {
      clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: cid,
      payments: [{ method: "cash", amount: 250000 }], dueDays: 15,
    });
    expect(part.credit).toBe(250000);
    expect(customerKhata(db, owner, cid)!.customer.balance).toBe(250000);
    const full = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 500000 }] });
    const credit = completeSale(db, owner, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: cid, payments: [], dueDays: 7 });

    const ids = (pay: "paid" | "partial" | "credit" | "due") => listSales(db, owner, { pay }).map((r) => r.id).sort();
    expect(ids("paid")).toEqual([full.saleId]);
    expect(ids("partial")).toEqual([part.saleId]);
    expect(ids("credit")).toEqual([credit.saleId]);
    expect(ids("due")).toEqual([part.saleId, credit.saleId].sort());
    const row = listSales(db, owner, {}).find((r) => r.id === part.saleId)!;
    expect(row.paid_amount).toBe(250000);
    expect(row.customer_phone).toBe("0300-1234567");
    expect(listSales(db, owner, { userId: cashier.id }).map((r) => r.id).sort()).toEqual([part.saleId, full.saleId].sort());
  });
});

describe("dashboard charts", () => {
  it("cashier sees only their own day; owner gets 14 days with profit, top items and money mix", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("D1", 600, 1000, 50);
    const cid = createCustomer(db, owner, { name: "Bilal", phone: "03001112223" });
    completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 2 }], discount: 0, customerId: cid, payments: [{ method: "cash", amount: 100000 }], dueDays: 7 });
    completeSale(db, owner, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "easypaisa", amount: 100000 }] });

    const me = myDay(db, cashier);
    expect(me.bills).toBe(1);
    expect(me.sales).toBe(200000);
    expect(me.udhaar).toBe(100000);
    expect(me.received).toBe(100000);
    expect(me.byHour.reduce((a, h) => a + h.sales, 0)).toBe(200000);

    const days = salesByDay(db, owner, 14);
    expect(days).toHaveLength(14);
    expect(days[13].sales).toBe(300000);
    expect(days[13].profit).toBe(120000);
    expect(salesByDay(db, cashier, 14)[13].profit).toBe(120000);
    expect(topItems(db, owner, 7, 5)[0]).toMatchObject({ id: pid, amount: 300000, qty: 3 });
    expect(Object.fromEntries(moneyMix(db, owner, 7).map((m) => [m.key, m.amount]))).toEqual({ cash: 100000, easypaisa: 100000, udhaar: 100000 });
  });
});

describe("sending a bill", () => {
  it("turns Pakistani numbers into WhatsApp numbers and writes the bill text", () => {
    expect(waNumber("0300-1234567")).toBe("923001234567");
    expect(waNumber("+92 300 1234567")).toBe("923001234567");
    expect(waNumber("3001234567")).toBe("923001234567");
    expect(waNumber("0300")).toBeNull();
    expect(waLink("hi", null)).toBe("https://wa.me/?text=hi");
    const t = billText({ bill_no: "B-1", date: "15 Dec", customer_name: "Ali", total: 500000, discount: 0, paid: 250000, remaining: 250000, due_date: "2026-12-30",
      items: [{ name: "Tap", qty: 1, unit: "piece", total: 500000 }] }, "New Shop");
    expect(t).toContain("*New Shop*");
    expect(t).toContain("Total: Rs 5,000");
    expect(t).toContain("Ada kiye: Rs 2,500");
    expect(t).toContain("Baqi (udhaar): Rs 2,500");
    expect(t).toContain("Tap × 1 piece");
  });
});

describe("Cashier sees every login's bills (owner's decision, 16 Dec 2026)", () => {
  it("has exactly the Cashier list, the Owner has everything, and the Cashier sees every login's bills", async () => {
    const { can, OWNER_ONLY, PERMISSIONS } = await import("@/lib/permissions");
    expect([...OWNER_ONLY].sort()).toEqual([
      "activity.view", "backup.manage", "day_close.reopen", "expense.review", "label.create", "product.import", "product.manage",
      "purchase.manage", "sale.approve", "sale.cancel", "sale.change_price", "settings.manage", "stock.adjust", "total_mall.view", "user.manage",
    ]);
    for (const p of PERMISSIONS) {
      expect(can("owner", p)).toBe(true);
      expect(can("cashier", p)).toBe(!OWNER_ONLY.includes(p));
    }
    const { db, owner, cashier, product } = setup();
    const pid = product("C1", 100, 200, 10);
    const mine = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 20000 }] });
    const owners = completeSale(db, owner, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 20000 }] });
    expect(listSales(db, cashier, {}).map((r) => r.id).sort()).toEqual([mine.saleId, owners.saleId].sort());
    expect(listSales(db, cashier, { q: owners.billNo }).map((r) => r.id)).toEqual([owners.saleId]);
    expect(listSales(db, owner, {}).map((r) => r.id).sort()).toEqual([mine.saleId, owners.saleId].sort());
  });
});

describe("Edit bill (owner's request, 15 Dec 2026)", () => {
  it("replaces the bill: old one cancelled and linked, stock and khata corrected, old prices kept", async () => {
    const { editSale, getSale, saleForEdit } = await import("@/lib/services/sales");
    const { db, owner, cashier, product } = setup();
    const a = product("E1", 300, 500, 10);
    const b = product("E2", 100, 200, 10);
    const cid = createCustomer(db, owner, { name: "Ali", phone: "03001234567" });
    const old = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: a, quantity: 2 }], discount: 0, customerId: cid, payments: [{ method: "cash", amount: 50000 }], dueDays: 10 });
    expect(customerKhata(db, owner, cid)!.customer.balance).toBe(50000);
    // Price goes up after the sale: the item already on the bill keeps Rs 500.
    db.prepare("UPDATE products SET sale_price = 60000 WHERE id = ?").run(a);

    expect(saleForEdit(db, owner, old.saleId)).toMatchObject({ billNo: old.billNo, customerId: cid, lines: [{ productId: a, qty: 2, price: 50000 }], payments: [{ method: "cash", amount: 50000 }] });
    expect(saleForEdit(db, cashier, old.saleId).billNo).toBe(old.billNo); // Cashier may edit too, with a reason
    expect(() => editSale(db, owner, old.saleId, { clientTxnId: txn(), items: [], discount: 0, customerId: cid, payments: [] }, "")).toThrow(/wajah/);

    const r = editSale(db, owner, old.saleId, {
      clientTxnId: txn(), items: [{ productId: a, quantity: 1 }, { productId: b, quantity: 3 }], discount: 0, customerId: cid,
      payments: [{ method: "cash", amount: 50000 }], dueDays: 10,
    }, "customer took 1 less tap, 3 elbows more");
    expect(r.total).toBe(50000 + 3 * 20000);
    expect(r.credit).toBe(60000);
    const oldView = getSale(db, owner, old.saleId)!;
    expect(oldView.status).toBe("cancelled");
    expect(oldView.cancel_reason).toMatch(/^Edit: /);
    expect(oldView.replacedBy!.id).toBe(r.saleId);
    expect(getSale(db, owner, r.saleId)!.editedFromNo).toBe(old.billNo);
    expect((db.prepare("SELECT quantity FROM products WHERE id = ?").get(a) as { quantity: number }).quantity).toBe(9);
    expect((db.prepare("SELECT quantity FROM products WHERE id = ?").get(b) as { quantity: number }).quantity).toBe(7);
    expect(customerKhata(db, owner, cid)!.customer.balance).toBe(60000);
    expect(listSales(db, owner, {}).find((s) => s.id === old.saleId)!.replaced).toBe(1);
    // Cannot edit it twice.
    expect(() => editSale(db, owner, old.saleId, { clientTxnId: txn(), items: [{ productId: a, quantity: 1 }], discount: 0, customerId: cid, payments: [{ method: "cash", amount: 50000 }] }, "again")).toThrow(/pehle hi/);
  });
});

describe("Bill page history (owner's request, 16 Dec 2026)", () => {
  it("lists counter money, later khata payments, and the edit record with its reason", async () => {
    const { editSale, saleHistory } = await import("@/lib/services/sales");
    const { receiveCustomerPayment } = await import("@/lib/services/customers");
    const { db, owner, cashier, product } = setup();
    const a = product("H1", 300, 500, 10);
    const cid = createCustomer(db, owner, { name: "Bilal", phone: "03001112233" });
    const s1 = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: a, quantity: 2 }], discount: 0, customerId: cid, payments: [{ method: "cash", amount: 30000 }], dueDays: 7 });
    receiveCustomerPayment(db, cashier, { customerId: cid, amount: 20000, method: "easypaisa", notes: "part" });
    const h = saleHistory(db, cashier, s1.saleId);
    expect(h.map((x) => [x.kind, x.amount, x.method])).toEqual([["sale_payment", 30000, "cash"], ["khata_payment", 20000, "easypaisa"]]);
    expect(h[1].note).toBe("part");

    const s2 = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: a, quantity: 1 }], discount: 0, customerId: cid, payments: [{ method: "cash", amount: 50000 }] });
    const r = editSale(db, owner, s2.saleId, { clientTxnId: txn(), items: [{ productId: a, quantity: 2 }], discount: 0, customerId: cid, payments: [{ method: "cash", amount: 100000 }] }, "one more");
    const oldRec = saleHistory(db, owner, s2.saleId).filter((x) => x.kind !== "sale_payment");
    expect(oldRec).toMatchObject([{ kind: "edited_into", refId: r.saleId, note: "one more", by: "Owner" }]);
    expect(saleHistory(db, owner, r.saleId).find((x) => x.kind === "edited_from")).toMatchObject({ refId: s2.saleId, note: "one more" });
  });
});

describe("Today's money and the stock numbers", () => {
  it("lists what came in, went out and was given on udhaar; a split payment is one line", () => {
    const { db, owner, cashier, product } = setup();
    const id = product("M1", 60, 100, 50);
    const cust = createCustomer(db, owner, { name: "Ali", phone: "03001234567" });
    const sell = (payments: { method: "cash" | "easypaisa"; amount: number }[], customerId: number | null = null) =>
      completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: id, quantity: 5 }], discount: 0, customerId, payments });
    sell([{ method: "cash", amount: 200_00 }, { method: "easypaisa", amount: 300_00 }]);
    const due = sell([{ method: "cash", amount: 100_00 }], cust);
    receiveCustomerPayment(db, cashier, { customerId: cust, amount: 150_00, method: "cash" });
    addExpense(db, owner, { category: "tea", amount: 40_00, method: "cash", note: "chai" });
    const rows = moneyMoves(db, owner);
    const sum = (dir: string) => rows.filter((r) => r.dir === dir).reduce((a, r) => a + r.amount, 0);
    expect(rows).toHaveLength(5);
    expect([sum("in"), sum("out"), sum("due")]).toEqual([750_00, 40_00, 400_00]);
    expect(rows.find((r) => r.amount === 500_00)).toMatchObject({ kind: "bill", method: null });
    expect(rows.find((r) => r.dir === "due")).toMatchObject({ who: "Ali", id: due.saleId });
    // A Cashier does not see the Owner's expenses here either.
    expect(moneyMoves(db, cashier).some((r) => r.kind === "expense")).toBe(false);
    // A cancelled bill: its udhaar is gone and its cash went back.
    const wrong = sell([{ method: "cash", amount: 50_00 }], cust);
    cancelSale(db, owner, wrong.saleId, "ghalat");
    const after = moneyMoves(db, owner);
    expect(after.filter((r) => r.dir === "due")).toHaveLength(1);
    expect(after.some((r) => r.kind === "refund" && r.dir === "out")).toBe(true);
  });

  it("counts low and finished products, and lists only the finished ones", () => {
    const { db, owner, product } = setup();
    const before = stockCounts(db, owner);
    product("S1", 60, 100, 50); product("S2", 60, 100, 2); product("S3", 60, 100, 0);
    const now = stockCounts(db, owner);
    expect([now.all - before.all, now.low - before.low, now.out - before.out]).toEqual([3, 2, 1]);
    expect(lowStockCount(db)).toBe(now.low);
    expect(listProductsPage(db, owner, { outOnly: true }).total).toBe(now.out);
  });
});
