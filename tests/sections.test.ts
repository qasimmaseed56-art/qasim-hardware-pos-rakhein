import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "@/lib/db";
import { createProduct, getProduct, listProducts } from "@/lib/services/products";
import { completeSale, listSales } from "@/lib/services/sales";
import { createQuotation } from "@/lib/services/quotations";
import { cashBySection, salesSummary } from "@/lib/services/reports";
import { dashboardData } from "@/lib/services/dashboard";
import { importProducts } from "@/lib/services/importer";
import { translateMessage } from "@/lib/messages";
import { parseSection, wrongSectionMessage } from "@/lib/sections";
import { localDate } from "@/lib/time";
import { setup, txn } from "./helpers";

const cash = (amount: number) => [{ method: "cash" as const, amount }];

function shop() {
  const s = setup();
  const electric = (code: string, cost: number, price: number, qty: number, reorder = 2) =>
    createProduct(s.db, s.owner, {
      name: `Test Electric ${code}`, code, category: "Electrical", unit: "piece", section: "electric",
      purchasePrice: cost * 100, salePrice: price * 100, reorderLevel: reorder, openingQty: qty,
    });
  return { ...s, electric };
}

describe("Three sections: Hardware / Sanitary, Electric, Paints", () => {
  it("moves electrical products to the Electric section once, when upgrading", () => {
    const dir = mkdtempSync(join(tmpdir(), "qh-"));
    try {
      const file = join(dir, "old.db");
      let db = openDb(file);
      const owner = { id: 1, role: "owner" as const, name: "Owner" };
      const wire = createProduct(db, owner, { name: "Old Wire", code: "OLD-W", category: "Bijli ka saman", unit: "meter", purchasePrice: 100, salePrice: 200, reorderLevel: 0, openingQty: 1 });
      const tap = createProduct(db, owner, { name: "Old Tap", code: "OLD-T", category: "Taps", unit: "piece", purchasePrice: 100, salePrice: 200, reorderLevel: 0, openingQty: 1 });
      // Look like a database from before this change.
      db.exec("UPDATE products SET section = 'A'; DELETE FROM app_settings WHERE key = 'migr_electric_section'");
      db.close();
      db = openDb(file);
      expect(getProduct(db, owner, wire)!.section).toBe("electric");
      expect(getProduct(db, owner, tap)!.section).toBe("A");
      // The owner's later choice is kept: the move runs only once.
      db.prepare("UPDATE products SET section = 'A' WHERE id = ?").run(wire);
      db.close();
      db = openDb(file);
      expect(getProduct(db, owner, wire)!.section).toBe("A");
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("the dummy electrical items are in the Electric section", () => {
    const before = process.env.SEED_DUMMY_DATA;
    process.env.SEED_DUMMY_DATA = "true";
    const db = openDb(":memory:");
    process.env.SEED_DUMMY_DATA = before;
    const owner = { id: 1, role: "owner" as const, name: "Owner" };
    const items = listProducts(db, owner, { section: "electric" });
    expect(items.map((p) => p.code)).toEqual(expect.arrayContaining(["ELC-WIR", "ELC-SW1", "ELC-LED"]));
    expect(listProducts(db, owner, { section: "A" }).some((p) => p.code.startsWith("ELC-"))).toBe(false);
  });

  it("makes an Electric bill and never mixes sections", () => {
    const { db, cashier, product, electric } = shop();
    const e = electric("E1", 100, 150, 10);
    const h = product("H1", 10, 20, 10);
    const bill = completeSale(db, cashier, { clientTxnId: txn(), section: "electric", items: [{ productId: e, quantity: 2 }], discount: 0, customerId: null, payments: cash(30000) });
    expect(listSales(db, cashier, { section: "electric" }).map((r) => r.id)).toContain(bill.saleId);
    expect(() => completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: e, quantity: 1 }], discount: 0, customerId: null, payments: cash(15000) }))
      .toThrow('"Test Electric E1" Electric ka item hai. Ye Electric bill mein banayein.');
    expect(() => completeSale(db, cashier, { clientTxnId: txn(), section: "electric", items: [{ productId: h, quantity: 1 }], discount: 0, customerId: null, payments: cash(2000) }))
      .toThrow(/Hardware \/ Sanitary ka item hai/);
    expect(() => createQuotation(db, cashier, { section: "paint", items: [{ productId: e, quantity: 1 }] })).toThrow(/Electric ka item hai/);
    expect(() => completeSale(db, cashier, { clientTxnId: txn(), section: "garden" as "A", items: [{ productId: h, quantity: 1 }], discount: 0, customerId: null, payments: cash(2000) }))
      .toThrow("Section sahi nahi hai.");
  });

  it("reports, day closing and dashboard show each section on its own", () => {
    const { db, owner, cashier, product, electric } = shop();
    const e = electric("E2", 100, 150, 3, 5); // low stock
    const h = product("H2", 10, 20, 10);
    completeSale(db, cashier, { clientTxnId: txn(), section: "electric", items: [{ productId: e, quantity: 1 }], discount: 0, customerId: null, payments: cash(15000) });
    completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: h, quantity: 1 }], discount: 0, customerId: null, payments: cash(2000) });
    const today = localDate();
    expect(salesSummary(db, owner, today, today, "electric").netSales).toBe(15000);
    expect(salesSummary(db, owner, today, today, "electric").profit).toBe(5000);
    const c = cashBySection(db, today);
    expect(c.electric).toEqual({ cash: 15000, sale: 15000 });
    expect(c.totalCash).toBe(c.A.cash + c.electric.cash + c.paint.cash + c.sharedCash);
    const d = dashboardData(db, owner);
    expect(d.sales!.electric).toBe(15000);
    expect(d.sales!.total).toBe(d.sales!.A + d.sales!.electric + d.sales!.paint);
    expect(d.lowStock!.bySection.electric).toBeGreaterThanOrEqual(1);
  });

  it("CSV import puts electrical rows in Electric", () => {
    const { db, owner } = shop();
    const csv = [
      "code,name,category,unit,purchase_price,sale_price,quantity,reorder_level,section",
      "IMP-E1,Imported Switch,Switches,piece,40,60,10,2,",
      "IMP-E2,Imported Fan,Fans,piece,4000,5000,2,1,electric",
      "IMP-H1,Imported Hinge,Hardware,piece,40,60,10,2,hardware",
    ].join("\n");
    importProducts(db, owner, csv);
    const sec = (code: string) => listProducts(db, owner, { q: code })[0].section;
    expect(sec("IMP-E1")).toBe("electric");
    expect(sec("IMP-E2")).toBe("electric");
    expect(sec("IMP-H1")).toBe("A");
  });

  it("translates the wrong-section message and reads sections from URLs safely", () => {
    expect(translateMessage(wrongSectionMessage("LED", "electric"), "en")).toBe('"LED" belongs to Electric. Bill it in the Electric bill.');
    expect(parseSection("electric", "A")).toBe("electric");
    expect(parseSection("x", "A")).toBe("A");
    expect(parseSection(undefined, undefined)).toBeUndefined();
  });
});
