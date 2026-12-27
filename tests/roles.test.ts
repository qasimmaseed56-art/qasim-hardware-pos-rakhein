import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { can, CASHIER_PERMISSIONS, OWNER_ONLY, PERMISSIONS, type Permission } from "@/lib/permissions";
import { cancelSale, completeSale, editSale, getSale, saleForEdit, saleHistory } from "@/lib/services/sales";
import { adjustStock, createProduct, getProduct, listProducts, setProductActive, totalMall, updateProduct } from "@/lib/services/products";
import { importProducts, removeDummyData, validateImport } from "@/lib/services/importer";
import { createPurchase, createSupplier, paySupplier, receivePurchase, supplierReturn } from "@/lib/services/purchases";
import { createUser, listUsers, setUserActive, setUserPassword } from "@/lib/services/users";
import { createBackup, listBackups, restoreBackup, saveBackupSettings } from "@/lib/services/backup";
import { shopExcel } from "@/lib/services/excel";
import { closeDay, reopenDay, salesSummary } from "@/lib/services/reports";
import { deleteFormula, saveFormula } from "@/lib/services/paints";
import { createCustomer, receiveCustomerPayment } from "@/lib/services/customers";
import { createReturn } from "@/lib/services/returns";
import { slowStock } from "@/lib/services/insights";
import { dashboardData } from "@/lib/services/dashboard";
import { localDate } from "@/lib/time";
import { setup, txn } from "./helpers";

// FINAL ROLE DECISION (owner, 16 Dec 2026): only Admin/Owner and Cashier. Every rule is checked in the services
// (the server), so these tests call the services directly with a Cashier, exactly as a forged request would.

const DENIED = /ijazat/;
const cashSale = (productId: number, qty = 1, amount = 0) =>
  ({ clientTxnId: txn(), items: [{ productId, quantity: qty }], discount: 0, customerId: null, payments: [{ method: "cash" as const, amount }] });

describe("Permission matrix: only Owner and Cashier", () => {
  it("has two roles; the Owner has every permission, the Cashier exactly the final list", () => {
    for (const p of PERMISSIONS) expect(can("owner", p)).toBe(true);
    for (const p of PERMISSIONS) expect(can("cashier", p)).toBe(CASHIER_PERMISSIONS.includes(p));
    expect(can("manager" as never, "sale.create")).toBe(false);
    expect(can("storekeeper" as never, "sale.create")).toBe(false);
    expect(can("accountant" as never, "sale.create")).toBe(false);
    const ownerOnly: Permission[] = [
      "product.manage", "product.import", "stock.adjust", "purchase.manage", "total_mall.view",
      "settings.manage", "user.manage", "backup.manage", "day_close.reopen", "sale.cancel", "label.create", "expense.review",
      "sale.change_price", "sale.approve", "activity.view",
    ];
    expect([...OWNER_ONLY].sort()).toEqual([...ownerOnly].sort());
    const cashierCan: Permission[] = [
      "sale.create", "sale.edit", "sale.view", "sale.return", "khata.receive_payment", "day_close.create",
      "stock.browse", "product.view", "product.view_cost", "sale.view_bill_profit", "report.profit", "label.print", "expense.manage",
    ];
    for (const p of cashierCan) expect(can("cashier", p)).toBe(true);
  });
});

describe("Cashier CAN", () => {
  it("sees profit, purchase price and stock quantity", () => {
    const { db, cashier, product } = setup();
    const pid = product("V1", 300, 500, 10);
    const r = completeSale(db, cashier, cashSale(pid, 2, 100000));
    const view = getSale(db, cashier, r.saleId)!;
    expect(view.items[0].cost_price).toBe(30000);
    expect(view.items[0].profit).toBe(40000);
    expect(view.profit).toBe(40000);
    const p = getProduct(db, cashier, pid)!;
    expect(p.purchase_price).toBe(30000);
    expect(p.quantity).toBe(8);
    expect(listProducts(db, cashier, { q: "V1" })[0].purchase_price).toBe(30000);
    const today = localDate();
    expect(salesSummary(db, cashier, today, today).profit).toBe(40000);
  });

  it("takes every payment method and split payment, gives and receives udhaar, does returns and counts cash", () => {
    const { db, cashier, product } = setup();
    const pid = product("PAY", 100, 1000, 50);
    for (const method of ["cash", "easypaisa", "jazzcash", "card", "bank"] as const) {
      const r = completeSale(db, cashier, { ...cashSale(pid), payments: [{ method, amount: 100000 }] });
      expect(r.paid).toBe(100000);
    }
    const split = completeSale(db, cashier, { ...cashSale(pid, 2), payments: [{ method: "cash", amount: 100000 }, { method: "easypaisa", amount: 100000 }] });
    expect(split.paid).toBe(200000);
    const cid = createCustomer(db, cashier, { name: "Udhaar Wala", phone: "03001234567" });
    const credit = completeSale(db, cashier, { ...cashSale(pid), customerId: cid, payments: [], dueDays: 7 });
    expect(credit.credit).toBe(100000);
    receiveCustomerPayment(db, cashier, { customerId: cid, amount: 50000, method: "jazzcash" });
    const item = getSale(db, cashier, split.saleId)!.items[0];
    expect(createReturn(db, cashier, { saleId: split.saleId, items: [{ saleItemId: item.id, quantity: 1 }], reason: "not needed" }).returnNo).toBeTruthy();
    expect(() => closeDay(db, cashier, { countedCash: 0 })).not.toThrow(DENIED);
  });

  it("edits a saved bill only with a written reason; who and when are recorded; old bill and history stay visible", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("ED", 100, 500, 20);
    const first = completeSale(db, owner, cashSale(pid, 2, 100000));
    expect(saleForEdit(db, cashier, first.saleId).billNo).toBe(first.billNo);
    const input = () => ({ ...cashSale(pid, 1, 50000) });
    for (const bad of ["", "   ", "ab", undefined as unknown as string]) {
      expect(() => editSale(db, cashier, first.saleId, input(), bad)).toThrow(/wajah/);
    }
    expect(getSale(db, owner, first.saleId)!.status).toBe("completed"); // nothing changed without a reason
    const second = editSale(db, cashier, first.saleId, input(), "customer took one less");
    // Original bill is kept (cancelled, linked), never deleted.
    const old = getSale(db, cashier, first.saleId)!;
    expect(old.status).toBe("cancelled");
    expect(old.replacedBy!.id).toBe(second.saleId);
    expect(old.cancelled_by_name).toBe("Cashier");
    expect(old.cancelled_at).toBeTruthy();
    expect(old.items).toHaveLength(1);
    // The audit log records who edited, when and why.
    const log = db.prepare("SELECT user_id, created_at, reason FROM audit_log WHERE action = 'sale.edit' AND target = ?").get(`sale:${first.saleId}`) as
      { user_id: number; created_at: string; reason: string };
    expect(log).toMatchObject({ user_id: cashier.id, reason: "customer took one less" });
    expect(log.created_at).toBeTruthy();
    // A second edit: every bill in the chain shows the full edit history.
    const third = editSale(db, owner, second.saleId, input(), "price checked again");
    const fromLast = saleHistory(db, cashier, third.saleId).filter((h) => h.kind !== "sale_payment");
    expect(fromLast.map((h) => [h.kind, h.by, h.note])).toEqual([
      ["edit_chain", "Cashier", "customer took one less"],
      ["edited_from", "Owner", "price checked again"],
    ]);
    const fromFirst = saleHistory(db, cashier, first.saleId).filter((h) => h.kind !== "sale_payment");
    expect(fromFirst.map((h) => h.kind)).toEqual(["edited_into", "edit_chain"]);
  });
});

describe("Cashier CANNOT (blocked on the server)", () => {
  it("change purchase or sale price, or add / edit / deactivate / import products", () => {
    const { db, cashier, product } = setup();
    const pid = product("PR", 100, 200, 5);
    const input = { name: "Item PR", code: "PR", category: "Test", unit: "piece", purchasePrice: 1, salePrice: 1, reorderLevel: 0 };
    expect(() => updateProduct(db, cashier, pid, input)).toThrow(DENIED);
    expect(() => createProduct(db, cashier, { ...input, code: "NEW", openingQty: 1 })).toThrow(DENIED);
    expect(() => setProductActive(db, cashier, pid, false)).toThrow(DENIED);
    const csv = "code,name,category,unit,purchase_price,sale_price,quantity,reorder_level,barcode\nN1,New,Tools,piece,1,2,3,0,\n";
    expect(() => validateImport(db, cashier, csv)).toThrow(DENIED);
    expect(() => importProducts(db, cashier, csv)).toThrow(DENIED);
    expect(() => saveFormula(db, cashier, { shadeCode: "X1", formula: "1 drop" })).toThrow(DENIED);
    expect(() => deleteFormula(db, cashier, 1)).toThrow(DENIED);
    const p = getProduct(db, cashier, pid)!;
    expect([p.purchase_price, p.sale_price, p.active]).toEqual([10000, 20000, 1]);
  });

  it("change a price through a bill (prices always come from the database)", () => {
    const { db, cashier, product } = setup();
    const pid = product("BP", 100, 200, 5);
    const forged = { ...cashSale(pid, 1, 20000), items: [{ productId: pid, quantity: 1, price: 1, sale_price: 1 }] } as never;
    const r = completeSale(db, cashier, forged);
    expect(r.total).toBe(20000);
  });

  it("adjust stock", () => {
    const { db, cashier, product } = setup();
    const pid = product("ST", 100, 200, 5);
    expect(() => adjustStock(db, cashier, pid, 10, "found more")).toThrow(DENIED);
    expect(getProduct(db, cashier, pid)!.quantity).toBe(5);
  });

  it("do supplier purchases, receiving, returns or supplier payments", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("SP", 100, 200, 5);
    expect(() => createSupplier(db, cashier, { name: "Supplier" })).toThrow(DENIED);
    const sid = createSupplier(db, owner, { name: "Supplier" });
    const items = [{ productId: pid, quantity: 1, unitCost: 10000 }];
    expect(() => createPurchase(db, cashier, { supplierId: sid, items, receiveNow: true })).toThrow(DENIED);
    expect(() => receivePurchase(db, cashier, 1)).toThrow(DENIED);
    expect(() => paySupplier(db, cashier, { supplierId: sid, amount: 100, method: "cash" })).toThrow(DENIED);
    expect(() => supplierReturn(db, cashier, { supplierId: sid, items, reason: "bad" })).toThrow(DENIED);
    expect(dashboardData(db, cashier).payables).toBeNull();
  });

  it("see Total Mall (or stock value at purchase price)", () => {
    const { db, owner, cashier, product } = setup();
    product("TM", 100, 200, 5);
    expect(() => totalMall(db, cashier)).toThrow(DENIED);
    expect(totalMall(db, owner).total).toBe(50000);
    expect(slowStock(db, cashier, 30)[0].stock_value).toBeUndefined();
    expect(slowStock(db, owner, 30)[0].stock_value).toBe(50000);
  });

  it("access settings, users or backup", async () => {
    const { db, cashier } = setup();
    expect(() => removeDummyData(db, cashier)).toThrow(DENIED);
    expect(() => listUsers(db, cashier)).toThrow(DENIED);
    expect(() => createUser(db, cashier, { name: "X", username: "xx", password: "abcdef1", role: "owner" })).toThrow(DENIED);
    expect(() => setUserActive(db, cashier, 1, false)).toThrow(DENIED);
    expect(() => setUserPassword(db, cashier, 1, "abcdef1")).toThrow(DENIED);
    expect(() => createBackup(db, cashier)).toThrow(DENIED);
    expect(() => listBackups(db, cashier)).toThrow(DENIED);
    expect(() => saveBackupSettings(db, cashier, { auto: true, time: "22:00" })).toThrow(DENIED);
    expect(() => shopExcel(db, cashier)).toThrow(DENIED);
    await expect(restoreBackup(db, cashier, { backupId: 1, password: "x" })).rejects.toThrow(DENIED);
    expect(() => reopenDay(db, cashier, localDate(), "mistake")).toThrow(DENIED);
  });

  it("permanently delete (or even cancel) a bill or financial record", () => {
    const { db, cashier, product } = setup();
    const pid = product("DEL", 100, 200, 5);
    const r = completeSale(db, cashier, cashSale(pid, 1, 20000));
    expect(() => cancelSale(db, cashier, r.saleId, "remove it")).toThrow(DENIED);
    editSale(db, cashier, r.saleId, cashSale(pid, 2, 40000), "two pieces, not one");
    // After an edit the original bill, its items and its payments are all still in the database.
    expect(db.prepare("SELECT COUNT(*) AS n FROM sales WHERE id = ?").get(r.saleId)).toEqual({ n: 1 });
    expect((db.prepare("SELECT COUNT(*) AS n FROM sale_items WHERE sale_id = ?").get(r.saleId) as { n: number }).n).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS n FROM payments WHERE sale_id = ?").get(r.saleId) as { n: number }).n).toBeGreaterThan(0);
  });

  it("has no delete for bills, payments, expenses, purchases or khata anywhere in the server code", () => {
    const dir = path.join(__dirname, "..", "src");
    const files: string[] = [];
    const walk = (d: string) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) =>
      e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) && files.push(path.join(d, e.name)));
    walk(dir);
    const financial = /DELETE\s+FROM\s+(sales|sale_items|payments|payment_allocations|expenses|purchases|supplier_payments|customer_returns|day_closings|audit_log)\b/i;
    // The only exceptions: replacing all data from an old backup or a full restore (both Owner only, backup.manage).
    const allowed = new Set(["oldimport.ts", "backup.ts"]);
    const hits = files.filter((f) => !allowed.has(path.basename(f)) && financial.test(fs.readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});

describe("Owner-only screens are blocked on the server, not only hidden", () => {
  const page = (p: string) => fs.readFileSync(path.join(__dirname, "..", "src", "app", "(app)", p), "utf8");
  it.each([
    ["products/new/page.tsx", "product.manage"],
    ["products/import/page.tsx", "product.import"],
    ["purchases/page.tsx", "purchase.manage"],
    ["purchases/new/page.tsx", "purchase.manage"],
    ["purchases/[id]/page.tsx", "purchase.manage"],
    ["purchases/suppliers/[id]/page.tsx", "purchase.manage"],
    ["total-mall/page.tsx", "total_mall.view"],
    ["settings/page.tsx", "settings.manage"],
    ["backup/page.tsx", "backup.manage"],
    ["activity/page.tsx", "activity.view"],
  ] as const)("%s requires %s", (file, perm) => {
    expect(page(file)).toContain(`requireUser("${perm}")`);
    expect(can("cashier", perm)).toBe(false);
  });
});

describe("Follow-up decisions (owner, 16 Dec 2026)", () => {
  it("labels: the Owner prints a new label, the Cashier can only reprint it, and every print is recorded", async () => {
    const { labelProducts, listLabelPrints, recordLabelPrint } = await import("@/lib/services/labels");
    const { db, owner, cashier, product } = setup();
    const pid = product("LB", 100, 200, 5);
    const one = { items: [{ productId: pid, copies: 2 }], showPrice: true };
    // Never printed: a Cashier cannot make the first label.
    expect(() => recordLabelPrint(db, cashier, one)).toThrow(/sirf Owner/);
    expect(recordLabelPrint(db, owner, one)).toEqual([{ productId: pid, kind: "new" }]);
    expect(recordLabelPrint(db, cashier, one)).toEqual([{ productId: pid, kind: "reprint" }]);
    // Reprint without the price is still the same label.
    expect(recordLabelPrint(db, cashier, { ...one, showPrice: false })).toEqual([{ productId: pid, kind: "reprint" }]);
    // New price (or new barcode): a new label, Owner only.
    db.prepare("UPDATE products SET sale_price = 25000 WHERE id = ?").run(pid);
    expect(() => recordLabelPrint(db, cashier, one)).toThrow(/sirf Owner/);
    expect(recordLabelPrint(db, cashier, { ...one, showPrice: false })).toEqual([{ productId: pid, kind: "reprint" }]);
    db.prepare("UPDATE products SET barcode = '999' WHERE id = ?").run(pid);
    expect(() => recordLabelPrint(db, cashier, { ...one, showPrice: false })).toThrow(/sirf Owner/);
    expect(recordLabelPrint(db, owner, one)[0].kind).toBe("new");
    expect(recordLabelPrint(db, cashier, one)[0].kind).toBe("reprint");
    const log = listLabelPrints(db, cashier);
    expect(log.map((r) => [r.user_name, r.kind])).toEqual([
      ["Cashier", "reprint"], ["Owner", "new"], ["Cashier", "reprint"], ["Cashier", "reprint"], ["Cashier", "reprint"], ["Owner", "new"],
    ]);
    expect(labelProducts(db, cashier).find((p) => p.id === pid)!.last).toEqual({ code: "999", price: 25000 });
  });

  it("expenses: the Cashier must write a reason, and the Owner sees the Cashier's expenses separately", async () => {
    const { addExpense, cashierExpenses } = await import("@/lib/services/expenses");
    const { db, owner, cashier } = setup();
    expect(() => addExpense(db, cashier, { category: "tea", amount: 5000 })).toThrow(/wajah/);
    expect(() => addExpense(db, cashier, { category: "tea", amount: 5000, note: " " })).toThrow(/wajah/);
    addExpense(db, cashier, { category: "tea", amount: 5000, note: "tea for a big customer" });
    addExpense(db, owner, { category: "rent", amount: 100000 }); // the Owner's reason stays optional
    const today = localDate();
    const r = cashierExpenses(db, owner, today, today);
    expect(r.rows.map((e) => [e.user_name, e.note, e.amount])).toEqual([["Cashier", "tea for a big customer", 5000]]);
    expect(r.total).toBe(5000);
    expect(() => cashierExpenses(db, cashier, today, today)).toThrow(DENIED);
  });

  it("zero stock: a sale needs the warning and a reason, and the Owner sees it until the stock is fixed", async () => {
    const { belowZeroSales } = await import("@/lib/services/sales");
    const { db, owner, cashier, product } = setup();
    const pid = product("Z0", 100, 200, 1);
    const sale = (extra: object) => completeSale(db, cashier, { ...cashSale(pid, 3, 60000), ...extra });
    expect(() => sale({})).toThrow(/Stock kam hai/); // the warning
    expect(() => sale({ allowNegativeStock: true })).toThrow(/wajah/);
    expect(() => sale({ allowNegativeStock: true, negativeStockReason: "  " })).toThrow(/wajah/);
    const r = sale({ allowNegativeStock: true, negativeStockReason: "new carton not entered yet" });
    const list = belowZeroSales(db, owner);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ saleId: r.saleId, productId: pid, reason: "new carton not entered yet", user_name: "Cashier", stockNow: -2 });
    expect(dashboardData(db, owner).belowZero).toBe(1);
    expect(() => belowZeroSales(db, cashier)).toThrow(DENIED);
    expect(dashboardData(db, cashier).belowZero).toBeNull();
    adjustStock(db, owner, pid, 12, "carton counted");
    expect(belowZeroSales(db, owner)[0].stockNow).toBe(10);
    expect(dashboardData(db, owner).belowZero).toBe(0);
  });

  it("the Cashier cannot open Settings, Users or Backup, or reopen a closed day; the Owner can reopen", () => {
    const { db, owner, cashier } = setup();
    for (const p of ["settings.manage", "user.manage", "backup.manage", "day_close.reopen"] as const) {
      expect(can("cashier", p)).toBe(false);
      expect(can("owner", p)).toBe(true);
    }
    const today = localDate();
    closeDay(db, cashier, { countedCash: 0 });
    expect(() => reopenDay(db, cashier, today, "mistake")).toThrow(DENIED);
    reopenDay(db, owner, today, "mistake");
  });

  it("hides the AI Assistant menu for now", () => {
    const layout = fs.readFileSync(path.join(__dirname, "..", "src", "app", "(app)", "layout.tsx"), "utf8");
    expect(layout).not.toContain('href: "/ai"');
  });
});
