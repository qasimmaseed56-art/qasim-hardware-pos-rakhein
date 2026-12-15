import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "@/lib/db";
import { completeSale, getSale } from "@/lib/services/sales";
import { createProduct, getProduct, listProducts, updateProduct } from "@/lib/services/products";
import { createCustomer, customerKhata, receiveCustomerPayment } from "@/lib/services/customers";
import { holdBill, listHeldBills, resumeHeldBill } from "@/lib/services/held";
import { exchange, returnableItems, createReturn } from "@/lib/services/returns";
import { addExpense } from "@/lib/services/expenses";
import { cashBySection, expectedCash, salesSummary } from "@/lib/services/reports";
import {
  deleteFormula, expiringPaints, formulaFor, listFormulas, listShades, lowStockPaints, saveFormula, shadeSales,
} from "@/lib/services/paints";
import { rankProducts } from "@/lib/search";
import { addDays, localDate } from "@/lib/time";
import { setup, txn } from "./helpers";

const today = () => localDate();

function withPaints() {
  const s = setup();
  const paint = (code: string, shade: { name: string; code: string; color?: string }, size: string, cost: number, price: number, qty: number, extra: Record<string, string> = {}) =>
    createProduct(s.db, s.owner, {
      name: `Test Paint ${shade.name} ${size}`, code, brand: "TestBrand", size, category: "Paint", unit: "piece",
      purchasePrice: cost * 100, salePrice: price * 100, reorderLevel: 2, openingQty: qty, section: "paint",
      paint: { paintType: "wall paint", shadeName: shade.name, shadeCode: shade.code, shadeColor: shade.color ?? "#FFFFFF", finish: "matt", ...extra },
    });
  return { ...s, paint };
}

describe("Paints section: products (new SRS sections 2, 4, 5)", () => {
  it("moves old paint-category products to the Paints section once, when upgrading", () => {
    const dir = mkdtempSync(join(tmpdir(), "qh-"));
    try {
      const file = join(dir, "old.db");
      let db = openDb(file);
      const owner = { id: 1, role: "owner" as const, name: "Owner" };
      const id = createProduct(db, owner, { name: "Old Paint", code: "OLD-P", category: "Paints & Colours", unit: "piece", purchasePrice: 100, salePrice: 200, reorderLevel: 0, openingQty: 1 });
      const pipe = createProduct(db, owner, { name: "Old Pipe", code: "OLD-X", category: "Pipes", unit: "piece", purchasePrice: 100, salePrice: 200, reorderLevel: 0, openingQty: 1 });
      // Make it look like a database from before step 3.
      db.exec("DROP INDEX IF EXISTS idx_products_section; ALTER TABLE products DROP COLUMN section");
      db.close();
      db = openDb(file);
      expect(getProduct(db, owner, id)!.section).toBe("paint");
      expect(getProduct(db, owner, pipe)!.section).toBe("A");
      // Later moves by the owner are kept (the migration runs only once).
      db.prepare("UPDATE products SET section='A' WHERE id=?").run(id);
      db.close();
      db = openDb(file);
      expect(getProduct(db, owner, id)!.section).toBe("A");
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("keeps paint details only for Paints products and checks colour and expiry", () => {
    const { db, owner, paint, product } = withPaints();
    const id = paint("TP-1", { name: "Ivory", code: "1001", color: "#F3EAD2" }, "1 litre", 900, 1150, 5, { expiryDate: "2027-01-31", batchNo: "B12" });
    const p = getProduct(db, owner, id)!;
    expect(p).toMatchObject({ section: "paint", shade_name: "Ivory", shade_code: "1001", shade_color: "#f3ead2", batch_no: "B12", expiry_date: "2027-01-31" });
    const a = product("HW-1", 10, 20, 5);
    expect(getProduct(db, owner, a)).toMatchObject({ section: "A", shade_name: null });
    const base = { name: "X", code: "TP-X", category: "Paint", unit: "piece", purchasePrice: 1, salePrice: 2, reorderLevel: 0, openingQty: 0, section: "paint" as const };
    expect(() => createProduct(db, owner, { ...base, paint: { shadeColor: "red" } })).toThrow("Rang ka code sahi nahi hai.");
    expect(() => createProduct(db, owner, { ...base, paint: { expiryDate: "31-01-2027" } })).toThrow("Expiry date sahi nahi hai.");
    expect(() => createProduct(db, owner, { ...base, section: "B" as "A" })).toThrow("Section sahi nahi hai.");
    // Moving a product to Section A clears its paint details.
    updateProduct(db, owner, id, { name: p.name, code: p.code, category: p.category, unit: p.unit, purchasePrice: 90000, salePrice: 115000, reorderLevel: 2, section: "A", paint: { shadeName: "Ivory" } });
    expect(getProduct(db, owner, id)).toMatchObject({ section: "A", shade_name: null, expiry_date: null });
    expect(listProducts(db, owner, { section: "paint" }).some((x) => x.id === id)).toBe(false);
  });

  it("groups pack sizes into one shade and finds a shade by its code", () => {
    const { db, owner, paint } = withPaints();
    paint("TP-1", { name: "Ivory", code: "1001" }, "1 litre", 900, 1150, 5);
    paint("TP-4", { name: "Ivory", code: "1001" }, "4 litre", 3300, 4100, 3);
    paint("TP-B", { name: "Sky Blue", code: "2104" }, "4 litre", 3400, 4250, 1);
    const shades = listShades(db, owner).filter((s) => s.brand === "TestBrand");
    expect(shades).toHaveLength(2);
    const ivory = shades.find((s) => s.shade_code === "1001")!;
    expect(ivory.packs.map((p) => p.size)).toEqual(["1 litre", "4 litre"]);
    expect(ivory.total_qty).toBe(8);
    // Cashier never gets the purchase price through the shade list.
    expect(listShades(db, { id: 2, role: "cashier", name: "C" })[0].packs[0].purchase_price).toBeUndefined();
    const found = rankProducts(listProducts(db, owner, { section: "paint" }), "2104", 10);
    expect(found[0].shade_code).toBe("2104");
    expect(rankProducts(listProducts(db, owner, { section: "paint" }), "sky blue", 10).every((p) => p.shade_name === "Sky Blue")).toBe(true);
  });

  it("lists paint expiring within 60 days and paint low stock", () => {
    const { db, owner, paint } = withPaints();
    paint("TP-E1", { name: "Old", code: "9001" }, "1 litre", 1, 2, 3, { expiryDate: addDays(today(), -1) });
    paint("TP-E2", { name: "Soon", code: "9002" }, "1 litre", 1, 2, 3, { expiryDate: addDays(today(), 30) });
    paint("TP-E3", { name: "Later", code: "9003" }, "1 litre", 1, 2, 3, { expiryDate: addDays(today(), 200) });
    paint("TP-E4", { name: "Empty", code: "9004" }, "1 litre", 1, 2, 0, { expiryDate: addDays(today(), 5) });
    const exp = expiringPaints(db, owner).map((p) => [p.code, p.expired]);
    expect(exp).toEqual([["TP-E1", true], ["TP-E2", false]]);
    const low = lowStockPaints(db, owner).map((p) => p.code);
    expect(low).toContain("TP-E4");
    expect(low).not.toContain("TP-E3"); // 3 > reorder level 2
  });
});

describe("Paints section: billing", () => {
  it("never mixes sections on one bill", () => {
    const { db, cashier, paint, product } = withPaints();
    const p = paint("TP-1", { name: "Ivory", code: "1001" }, "1 litre", 900, 1150, 5);
    const a = product("HW-1", 10, 20, 5);
    const pay = (amt: number) => [{ method: "cash" as const, amount: amt }];
    expect(() => completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: p, quantity: 1 }], discount: 0, customerId: null, payments: pay(115000) }))
      .toThrow(/Paints ka item hai\. Ye Paints bill mein banayein/);
    expect(() => completeSale(db, cashier, { clientTxnId: txn(), section: "paint", items: [{ productId: a, quantity: 1 }], discount: 0, customerId: null, payments: pay(2000) }))
      .toThrow(/Hardware \/ Sanitary ka item hai/);
    expect(() => completeSale(db, cashier, { clientTxnId: txn(), section: "paint", items: [{ productId: a, quantity: 1 }, { productId: p, quantity: 1 }], discount: 0, customerId: null, payments: pay(117000) }))
      .toThrow();
  });

  it("puts the shade on the bill line and keeps the mixing note", () => {
    const { db, cashier, paint } = withPaints();
    const p = paint("TP-1", { name: "Ivory", code: "1001" }, "4 litre", 3300, 4100, 5);
    const s = completeSale(db, cashier, {
      clientTxnId: txn(), section: "paint", items: [{ productId: p, quantity: 2, mixNote: "  White base + Red 10 ml  " }],
      discount: 0, customerId: null, payments: [{ method: "cash", amount: 820000 }],
    });
    const sale = getSale(db, cashier, s.saleId)!;
    expect(sale.section).toBe("paint");
    expect(sale.items[0].product_name).toContain("Ivory 1001");
    expect(sale.items[0].mix_note).toBe("White base + Red 10 ml");
  });

  it("holds bills per section and keeps the mixing note when resumed", () => {
    const { db, cashier, paint, product } = withPaints();
    const p = paint("TP-1", { name: "Ivory", code: "1001" }, "4 litre", 3300, 4100, 5);
    const a = product("HW-1", 10, 20, 5);
    const hp = holdBill(db, cashier, { label: "paint", data: { lines: [{ productId: p, qty: 1, mixNote: "Red 5 ml" }], discount: "", customerId: null, section: "paint" } });
    holdBill(db, cashier, { label: "hw", data: { lines: [{ productId: a, qty: 1 }], discount: "", customerId: null } });
    expect(listHeldBills(db, cashier, "paint").map((h) => h.label)).toEqual(["paint"]);
    expect(listHeldBills(db, cashier, "A").map((h) => h.label)).toEqual(["hw"]);
    expect(resumeHeldBill(db, cashier, hp)).toMatchObject({ section: "paint", lines: [{ productId: p, qty: 1, mixNote: "Red 5 ml" }] });
  });

  it("exchange stays in the original bill's section", () => {
    const { db, cashier, paint } = withPaints();
    const p1 = paint("TP-1", { name: "Ivory", code: "1001" }, "1 litre", 900, 1150, 5);
    const p4 = paint("TP-4", { name: "Ivory", code: "1001" }, "4 litre", 3300, 4100, 5);
    const s = completeSale(db, cashier, { clientTxnId: txn(), section: "paint", items: [{ productId: p1, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 115000 }] });
    const item = returnableItems(db, cashier, s.saleId).items[0];
    const r = exchange(db, cashier, {
      ret: { saleId: s.saleId, items: [{ saleItemId: item.id, quantity: 1 }], reason: "Bara dabba chahiye" },
      sale: { clientTxnId: txn(), items: [{ productId: p4, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 410000 }] },
    });
    expect(getSale(db, cashier, r.sale.saleId)!.section).toBe("paint");
  });
});

describe("Paints section: formulas (PT-03)", () => {
  it("saves, updates (no duplicate), finds the best match and deletes", () => {
    const { db, owner, cashier } = withPaints();
    const id = saveFormula(db, owner, { brand: "TestBrand", shadeCode: "1001", shadeName: "Ivory", formula: "Yellow 2 ml" });
    const id4 = saveFormula(db, owner, { brand: "TestBrand", shadeCode: "1001", shadeName: "Ivory", packSize: "4 litre", formula: "Yellow 8 ml" });
    expect(saveFormula(db, owner, { brand: "TestBrand", shadeCode: "1001", shadeName: "Ivory", packSize: "4 litre", formula: "Yellow 9 ml" })).toBe(id4);
    const all = listFormulas(db, owner);
    expect(all).toHaveLength(2);
    const prod = { brand: "testbrand ", shade_code: "1001", shade_name: "Ivory", size: "4 Litre" };
    expect(formulaFor(all, prod)?.formula).toBe("Yellow 9 ml");
    expect(formulaFor(all, { ...prod, size: "1 litre" })?.id).toBe(id);
    expect(formulaFor(all, { ...prod, shade_code: "2104" })).toBeNull();
    expect(() => saveFormula(db, owner, { formula: "x" })).toThrow("Shade ka code ya naam likhein.");
    expect(() => saveFormula(db, owner, { shadeCode: "1", formula: " " })).toThrow("Formula likhna zaroori hai.");
    expect(() => saveFormula(db, cashier, { shadeCode: "1", formula: "x" })).toThrow(/ijazat/);
    deleteFormula(db, owner, id);
    expect(listFormulas(db, owner)).toHaveLength(1);
  });
});

describe("Paints section: reports, day close and khata", () => {
  it("reports each section separately, counts shades and splits the cash", () => {
    const { db, owner, cashier, paint, product } = withPaints();
    const p = paint("TP-1", { name: "Ivory", code: "1001" }, "1 litre", 900, 1150, 10);
    const a = product("HW-1", 100, 150, 10);
    const cust = createCustomer(db, cashier, { name: "Painter", phone: "0300" });
    // Paints: 3 tins, Rs 3450, Rs 1000 udhaar. Section A: 2 pieces, Rs 300 cash.
    const ps = completeSale(db, cashier, { clientTxnId: txn(), section: "paint", items: [{ productId: p, quantity: 3, mixNote: "Red 5 ml" }], discount: 0, customerId: cust, payments: [{ method: "cash", amount: 245000 }], dueDays: 7 });
    completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: a, quantity: 2 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 30000 }] });
    // Pay Rs 500 of the paint udhaar, then return 1 tin (Rs 1150: Rs 500 clears the udhaar, Rs 650 cash back).
    receiveCustomerPayment(db, cashier, { customerId: cust, amount: 50000, method: "cash" });
    const item = returnableItems(db, cashier, ps.saleId).items[0];
    expect(createReturn(db, cashier, { saleId: ps.saleId, items: [{ saleItemId: item.id, quantity: 1 }], reason: "x" })).toMatchObject({ udhaarAdjusted: 50000, refund: 65000 });
    addExpense(db, cashier, { category: "tea", amount: 10000 });

    const paintR = salesSummary(db, owner, today(), today(), "paint");
    const aR = salesSummary(db, owner, today(), today(), "A");
    const all = salesSummary(db, owner, today(), today());
    expect(paintR.netSales).toBe(345000);
    expect(aR.netSales).toBe(30000);
    expect(all.netSales).toBe(375000);
    expect(paintR.returns).toBe(115000);
    expect(aR.returns).toBe(0);
    expect(paintR.netProfit).toBeUndefined();
    expect(all.netProfit).toBeDefined();

    const sh = shadeSales(db, owner, today(), today());
    expect(sh.shades).toHaveLength(1);
    expect(sh.shades[0]).toMatchObject({ shade_code: "1001", qty: 2, amount: 230000, bills: 1 });
    expect(sh.packs).toEqual([{ size: "1 litre", qty: 2, amount: 230000 }]);

    const cash = cashBySection(db, today());
    expect(cash.paint.cash).toBe(245000 + 50000 - 65000);
    expect(cash.paint.sale).toBe(345000);
    expect(cash.A.cash).toBe(30000);
    expect(cash.sharedCash).toBe(-10000);
    expect(cash.totalCash).toBe(expectedCash(db, today()));

    const k = customerKhata(db, cashier, cust)!;
    expect(k.balancePaint).toBe(0);
    expect(k.balanceA).toBe(0);
    expect(k.paintMixes.map((m) => m.mix_note)).toEqual(["Red 5 ml"]);
  });
});

describe("Paints section: Excel/CSV import", () => {
  it("imports paint columns, guesses the section from the category and checks the values", async () => {
    const { importProducts, IMPORT_TEMPLATE } = await import("@/lib/services/importer");
    const { db, owner } = setup();
    const r = importProducts(db, owner, IMPORT_TEMPLATE);
    expect(r.imported).toBe(3);
    const ws = listProducts(db, owner, { section: "paint" }).find((p) => p.code === "WS-1001-4")!;
    expect(ws).toMatchObject({ shade_name: "Ivory", shade_code: "1001", shade_color: "#f3ead2", finish: "matt", expiry_date: "2027-06-30" });
    expect(listProducts(db, owner, { section: "A" }).some((p) => p.code === "PVC-125")).toBe(true);
    // Old files without the new columns still work; a "paint" category goes to Paints.
    const old = "code,name,category,unit,purchase_price,sale_price,quantity,reorder_level\nOLD-1,Old Enamel,Paint,piece,1,2,1,0\nOLD-2,Old Tap,Taps,piece,1,2,1,0\n";
    expect(importProducts(db, owner, old).imported).toBe(2);
    expect(getProduct(db, owner, listProducts(db, owner, { q: "OLD-1" })[0].id)!.section).toBe("paint");
    const bad = "code,name,category,unit,purchase_price,sale_price,quantity,reorder_level,section,shade_color,expiry_date\nX-1,X,Misc,piece,1,2,1,0,B,,\nX-2,X2,Paint,piece,1,2,1,0,paint,red,2027/01/01\n";
    const v = importProducts(db, owner, bad);
    expect(v.imported).toBe(0);
    expect(v.rows[0].errors).toContain('Section "B" sahi nahi hai');
    expect(v.rows[1].errors).toEqual(["Rang ka code sahi nahi hai", "Expiry date sahi nahi hai"]);
  });
});
