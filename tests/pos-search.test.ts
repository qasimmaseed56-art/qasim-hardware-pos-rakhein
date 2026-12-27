import { describe, expect, it } from "vitest";
import { completeSale, getSale } from "@/lib/services/sales";
import { createProduct, getProduct, listProductsPage, PRODUCT_PAGE_SIZE, setProductActive, updateProduct } from "@/lib/services/products";
import { createReturn, exchange, returnableItems } from "@/lib/services/returns";
import { listShades } from "@/lib/services/paints";
import { lookupPosProduct, POS_BROWSE_SIZE, POS_PAGE_SIZE, posCategories, posProductsByIds, searchPosProducts } from "@/lib/services/pos";
import type { DB } from "@/lib/db";
import { setup, txn } from "./helpers";

/** Adds `n` Hardware products quickly: "Seed Item 00001" … with code SEED-00001 and barcode 8960000000001 …, 10 in stock. */
function seedMany(db: DB, n: number) {
  const now = new Date().toISOString();
  const ins = db.prepare(
    `INSERT INTO products(name, code, barcode, category, unit, purchase_price, sale_price, quantity, reorder_level, section, created_at, updated_at)
     VALUES (?, ?, ?, 'Seed', 'piece', 10000, 15000, 10, 1, 'A', ?, ?)`,
  );
  db.transaction(() => {
    for (let i = 1; i <= n; i++) {
      const k = String(i).padStart(5, "0");
      ins.run(`Seed Item ${k}`, `SEED-${k}`, `896${String(i).padStart(10, "0")}`, now, now);
    }
  })();
}

describe("New Sale finds every product, not only the first 2,000 (Prompt 3)", () => {
  it("a product beyond 2,000 can be searched, scanned by code and barcode, and added to a bill", () => {
    const { db, owner, cashier } = setup();
    seedMany(db, 2500);
    // The last product by name and by id: far beyond the old 2,000 limit.
    const late = db.prepare("SELECT id, code, barcode FROM products WHERE code = 'SEED-02400'").get() as { id: number; code: string; barcode: string };
    const byName = (db.prepare("SELECT id FROM products WHERE active = 1 AND section = 'A' ORDER BY name").all() as { id: number }[]).map((r) => r.id);
    expect(byName.indexOf(late.id)).toBeGreaterThanOrEqual(2000);

    // Search by name (any case / word order), by part of the code and by barcode.
    for (const q of ["seed item 02400", "02400 seed", "SEED-02400", "seed02400", late.barcode]) {
      const r = searchPosProducts(db, cashier, { section: "A", q });
      expect(r.items[0]?.id, q).toBe(late.id);
    }

    // Scanner / typed exact code or barcode → that exact product.
    expect(lookupPosProduct(db, cashier, "A", "SEED-02400")?.id).toBe(late.id);
    expect(lookupPosProduct(db, cashier, "A", "seed-02400")?.id).toBe(late.id);
    expect(lookupPosProduct(db, cashier, "A", late.barcode)?.id).toBe(late.id);
    expect(lookupPosProduct(db, cashier, "A", "  " + late.barcode + " ")?.id).toBe(late.id);
    expect(lookupPosProduct(db, cashier, "A", "NO-SUCH-CODE")).toBeNull();
    // Another section's bill does not get it.
    expect(lookupPosProduct(db, cashier, "electric", late.barcode)).toBeNull();

    // Added to a bill and sold.
    const p = lookupPosProduct(db, cashier, "A", late.barcode)!;
    expect(p.price).toBe(15000);
    const sale = completeSale(db, cashier, {
      clientTxnId: txn(), section: "A", items: [{ productId: p.id, quantity: 2 }], discount: 0, customerId: null,
      payments: [{ method: "cash", amount: 30000 }],
    });
    expect(getSale(db, owner, sale.saleId)!.items[0].product_id).toBe(late.id);
    expect(getProduct(db, owner, late.id)!.quantity).toBe(8);
    // A held / edited bill can get the product back by id.
    expect(posProductsByIds(db, cashier, "A", [late.id]).map((x) => x.id)).toEqual([late.id]);
  });

  it("never sends the whole list: one page at a time, with more pages on request", () => {
    const { db, cashier } = setup();
    seedMany(db, 2500);
    const browse = searchPosProducts(db, cashier, { section: "A" });
    expect(browse.items.length).toBe(POS_BROWSE_SIZE);
    expect(browse.total).toBeGreaterThanOrEqual(2500);
    expect(browse.hasMore).toBe(true);

    const first = searchPosProducts(db, cashier, { section: "A", q: "seed item" });
    expect(first.items.length).toBe(POS_PAGE_SIZE);
    expect(first.total).toBe(2500);
    // Asking for more than a page still gives one page.
    expect(searchPosProducts(db, cashier, { section: "A", q: "seed item", limit: 10_000 }).items.length).toBe(POS_PAGE_SIZE);
    // Walking the pages reaches the last product without repeats.
    const seen = new Set<number>();
    for (let offset = 0; offset < first.total; offset += POS_PAGE_SIZE) {
      for (const p of searchPosProducts(db, cashier, { section: "A", q: "seed item", offset }).items) seen.add(p.id);
    }
    expect(seen.size).toBe(2500);
  });

  it("exact code / barcode comes first, and special rates and paint shades still work", () => {
    const { db, owner, cashier } = setup();
    seedMany(db, 2100);
    const id = createProduct(db, owner, {
      name: "Zz Brass Tap", code: "TAP-1", barcode: "SEED-0205", category: "Sanitary", unit: "piece",
      purchasePrice: 50000, salePrice: 70000, reorderLevel: 1, openingQty: 3, rates: { contractor: 65000 },
    });
    // "SEED-0205" is this product's barcode and the start of ten other codes: the exact barcode wins.
    expect(searchPosProducts(db, cashier, { section: "A", q: "SEED-0205" }).items[0].id).toBe(id);
    expect(lookupPosProduct(db, cashier, "A", "tap-1")?.rates).toEqual({ contractor: 65000 });

    const paint = createProduct(db, owner, {
      name: "Weather Coat 4L", code: "WC-4", category: "Paint", unit: "piece", section: "paint",
      purchasePrice: 100000, salePrice: 120000, reorderLevel: 1, openingQty: 2,
      paint: { shadeName: "Sky Blue", shadeCode: "SB-77", shadeColor: "#88ccff" },
    });
    expect(lookupPosProduct(db, cashier, "paint", "sb-77")?.id).toBe(paint);
    expect(searchPosProducts(db, cashier, { section: "paint", q: "sky blue" }).items[0]).toMatchObject({ id: paint, shadeColor: "#88ccff" });
  });

  it("a new, renamed or switched-off product shows up (or not) in the very next search", () => {
    const { db, owner, cashier } = setup();
    seedMany(db, 2100);
    expect(searchPosProducts(db, cashier, { section: "A", q: "golden hinge" }).total).toBe(0);
    const id = createProduct(db, owner, {
      name: "Golden Hinge 4in", code: "GH-4", category: "Hardware", unit: "piece",
      purchasePrice: 1000, salePrice: 1500, reorderLevel: 1, openingQty: 5,
    });
    expect(searchPosProducts(db, cashier, { section: "A", q: "golden hinge" }).items[0].id).toBe(id);
    updateProduct(db, owner, id, {
      name: "Silver Hinge 4in", code: "GH-4", category: "Hardware", unit: "piece",
      purchasePrice: 1000, salePrice: 1500, reorderLevel: 1,
    });
    expect(searchPosProducts(db, cashier, { section: "A", q: "golden hinge" }).total).toBe(0);
    expect(searchPosProducts(db, cashier, { section: "A", q: "silver hinge" }).items[0].id).toBe(id);
    setProductActive(db, owner, id, false);
    expect(searchPosProducts(db, cashier, { section: "A", q: "silver hinge" }).total).toBe(0);
    expect(lookupPosProduct(db, cashier, "A", "GH-4")).toBeNull();
  });

  it("stays fast with 10,000 products", () => {
    const { db, cashier } = setup();
    seedMany(db, 10_000);
    const late = db.prepare("SELECT id, barcode FROM products WHERE code = 'SEED-09876'").get() as { id: number; barcode: string };
    const time = (fn: () => void) => { const t = performance.now(); fn(); return performance.now() - t; };
    // First search after a change reads and prepares the list; the next searches use it.
    const first = time(() => searchPosProducts(db, cashier, { section: "A", q: "warm up" }));
    const search = time(() => expect(searchPosProducts(db, cashier, { section: "A", q: "item 09876" }).items[0].id).toBe(late.id));
    const scan = time(() => expect(lookupPosProduct(db, cashier, "A", late.barcode)?.id).toBe(late.id));
    // Generous limits so a slow test machine does not fail; typical numbers are in the PR notes.
    expect(first).toBeLessThan(1000);
    expect(search).toBeLessThan(500);
    expect(scan).toBeLessThan(50);
    console.log(`10,000 products: first search ${first.toFixed(1)} ms, next search ${search.toFixed(1)} ms, barcode scan ${scan.toFixed(2)} ms`);
  });

  it("Products screen: pages of 100 reach every product, and search finds one beyond 2,000", () => {
    const { db, owner, cashier } = setup();
    seedMany(db, 2500);
    const late = db.prepare("SELECT id FROM products WHERE code = 'SEED-02400'").get() as { id: number };
    const first = listProductsPage(db, cashier, {});
    expect(first.items.length).toBe(PRODUCT_PAGE_SIZE);
    expect(first.total).toBeGreaterThanOrEqual(2500);
    // Walking all pages lists every product once.
    const seen = new Set<number>();
    for (let page = 1; page <= first.pages; page++) for (const p of listProductsPage(db, owner, { page }).items) seen.add(p.id);
    expect(seen.size).toBe(first.total);
    expect(seen.has(late.id)).toBe(true);
    // Search by name, code and barcode, with the section filter too.
    for (const q of ["seed item 02400", "SEED-02400", "8960000002400"]) {
      expect(listProductsPage(db, cashier, { q, section: "A" }).items[0].id, q).toBe(late.id);
    }
    // A page past the end shows the last page.
    expect(listProductsPage(db, owner, { page: 9999 }).page).toBe(first.pages);
  });

  it("Paints screen: shades and accessories beyond 2,000 are listed and searchable", () => {
    const { db, owner } = setup();
    const now = new Date().toISOString();
    const ins = db.prepare(
      `INSERT INTO products(name, code, category, unit, purchase_price, sale_price, quantity, reorder_level, section, shade_name, shade_code, created_at, updated_at)
       VALUES (?, ?, 'Paint', 'piece', 100, 200, 5, 1, 'paint', ?, ?, ?, ?)`,
    );
    db.transaction(() => {
      for (let i = 1; i <= 2200; i++) {
        const k = String(i).padStart(5, "0");
        ins.run(`Shade Tin ${k}`, `ST-${k}`, `Shade ${k}`, `SC-${k}`, now, now);
        ins.run(`Brush ${k}`, `BR-${k}`, null, null, now, now);
      }
    })();
    expect(listShades(db, owner).some((s) => s.shade_code === "SC-02150")).toBe(true);
    const acc = listProductsPage(db, owner, { section: "paint", withoutShade: true, q: "brush 02150" });
    expect(acc.items.map((p) => p.code)).toEqual(["BR-02150"]);
    expect(listProductsPage(db, owner, { section: "paint", withoutShade: true }).total).toBe(2200);
  });

  it("Return screen: a product beyond 2,000 is returned, and one can be given in exchange", () => {
    const { db, owner, cashier } = setup();
    seedMany(db, 2500);
    const a = lookupPosProduct(db, cashier, "A", "SEED-02400")!;
    const b = lookupPosProduct(db, cashier, "A", "8960000002450")!;
    const sale = completeSale(db, cashier, {
      clientTxnId: txn(), section: "A", items: [{ productId: a.id, quantity: 2 }], discount: 0, customerId: null,
      payments: [{ method: "cash", amount: 30000 }],
    });
    const line = returnableItems(db, cashier, sale.saleId).items[0];
    createReturn(db, cashier, { saleId: sale.saleId, reason: "kharab", items: [{ saleItemId: line.id, quantity: 1 }] });
    expect(getProduct(db, owner, a.id)!.quantity).toBe(9);
    // Exchange: the exchange search (same server search as New Sale) finds a product beyond 2,000.
    expect(searchPosProducts(db, cashier, { section: "A", q: "seed item 02450" }).items[0].id).toBe(b.id);
    exchange(db, cashier, {
      ret: { saleId: sale.saleId, reason: "badla", items: [{ saleItemId: line.id, quantity: 1 }] },
      sale: { clientTxnId: txn(), section: "A", items: [{ productId: b.id, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 15000 }] },
    });
    expect(getProduct(db, owner, a.id)!.quantity).toBe(10);
    expect(getProduct(db, owner, b.id)!.quantity).toBe(9);
  });
});

describe("Category buttons on New Sale", () => {
  it("lists the section's categories, biggest first, and shows one category page by page", () => {
    const { db, cashier } = setup();
    seedMany(db, POS_BROWSE_SIZE + 5);
    const cats = posCategories(db, cashier, "A");
    expect(cats[0]).toBe("Seed");
    expect(new Set(cats).size).toBe(cats.length);

    const first = searchPosProducts(db, cashier, { section: "A", category: "Seed" });
    expect(first).toMatchObject({ total: POS_BROWSE_SIZE + 5, hasMore: true });
    const rest = searchPosProducts(db, cashier, { section: "A", category: "Seed", offset: first.items.length });
    expect(rest.items).toHaveLength(5);
    expect([...first.items, ...rest.items].every((p) => p.category === "Seed")).toBe(true);
  });

  it("a typed search finds an item of another category, and other sections' categories are not listed", () => {
    const { db, cashier } = setup();
    seedMany(db, 3);
    expect(searchPosProducts(db, cashier, { section: "A", q: "SEED-00002", category: "Something else" }).items[0]?.code).toBe("SEED-00002");
    expect(posCategories(db, cashier, "paint")).not.toContain("Seed");
  });
});
