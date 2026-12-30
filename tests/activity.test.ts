import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ACTIVITY } from "@/lib/activity";
import { audit } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { type ActivityFilter, listActivity } from "@/lib/services/activity";
import { getProductPhoto, setProductPhoto } from "@/lib/services/product-photo";
import { adjustStock, createProduct, getProduct, updateProduct } from "@/lib/services/products";
import { createSupplier, getSupplier, updateSupplier } from "@/lib/services/purchases";
import { cancelSale, completeSale, editSale } from "@/lib/services/sales";
import { addDays, localDate } from "@/lib/time";
import { setup, txn } from "./helpers";

const tr = makeT("en");
const JPEG = "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
const input = { name: "Item P", code: "P", category: "Test", unit: "piece", purchasePrice: 60_00, salePrice: 100_00, reorderLevel: 2 };

describe("Activity log", () => {
  it("has a name for every action the software writes", () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.tsx?$/.test(f.name)) files.push(p); } };
    walk(path.join(__dirname, "..", "src"));
    const found = new Set<string>();
    for (const f of files) {
      for (const m of fs.readFileSync(f, "utf8").matchAll(/audit\([^;]*?action:([^;]*?)(?:target:|reason:|after:|before:|\}\))/g)) {
        for (const a of m[1].matchAll(/"([a-z_]+\.[a-z_]+)"/g)) found.add(a[1]);
      }
    }
    expect(found.size).toBeGreaterThan(50);
    expect([...found].filter((a) => !ACTIVITY[a])).toEqual([]);
    for (const kind of ["auto", "manual", "before_restore"]) expect(ACTIVITY[`backup.${kind}`]).toBeTruthy();
  });

  it("is for the Owner only", () => {
    const { db, cashier } = setup();
    expect(() => listActivity(db, cashier, tr, {})).toThrow(/ijazat/);
  });

  it("shows who, what, the old and new value, and can be filtered", () => {
    const { db, owner, cashier, product } = setup();
    const id = product("P", 60, 100, 10);
    const sell = () => ({ clientTxnId: txn(), items: [{ productId: id, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash" as const, amount: 100_00 }] });
    const first = completeSale(db, cashier, sell());
    const edited = editSale(db, cashier, first.saleId, sell(), "customer changed");
    cancelSale(db, owner, edited.saleId, "wrong bill");
    updateProduct(db, owner, id, { ...input, salePrice: 120_00, brand: "Master" });
    adjustStock(db, owner, id, -2, "broken");
    const list = (f: ActivityFilter = {}) => listActivity(db, owner, tr, f).rows;

    // An edited bill is one "edited" line, not a second new bill.
    expect(list({ group: "bills" }).map((r) => r.action).sort()).toEqual(["sale.cancel", "sale.create", "sale.edit"]);
    const cancel = list().find((r) => r.action === "sale.cancel")!;
    expect(cancel).toMatchObject({ user: "Owner", reason: "wrong bill", target: { text: edited.billNo, href: `/bills/${edited.saleId}` } });
    const price = list().find((r) => r.action === "product.price_change")!;
    expect(price.details).toEqual(expect.arrayContaining([expect.stringMatching(/^Sale price: .*100.* → .*120/), "Brand: — → Master", expect.stringMatching(/^Name: Item P$|^/)]));
    expect(price.details).toHaveLength(2);
    expect(list().find((r) => r.action === "stock.adjust")).toMatchObject({ details: ["Stock: 10 → 8"], reason: "broken" });

    expect(list({ userId: cashier.id }).every((r) => r.user === "Cashier")).toBe(true);
    expect(list({ important: true }).some((r) => r.action === "sale.create")).toBe(false);
    expect(list({ target: `product:${id}` }).map((r) => r.action).sort()).toEqual(["product.create", "product.price_change", "stock.adjust"]);
  });

  it("uses the shop's day, not the UTC day", () => {
    const { db, owner } = setup();
    const today = localDate();
    db.prepare("DELETE FROM audit_log").run();
    // 1 AM in the shop is still yesterday in UTC.
    db.prepare("INSERT INTO audit_log(created_at, user_id, action) VALUES (?, 1, 'day.close')").run(new Date(`${today}T01:00:00+05:00`).toISOString());
    expect(listActivity(db, owner, tr, { from: today, to: today }).rows).toHaveLength(1);
    expect(listActivity(db, owner, tr, { from: addDays(today, -1), to: addDays(today, -1) }).rows).toHaveLength(0);
  });

  it("does not match a line from before an import to the record that got its number later", () => {
    const { db, owner, product } = setup();
    const id = product("NEW", 1, 2, 1);
    db.prepare("DELETE FROM audit_log").run();
    audit(db, { userId: 1, action: "product.deactivate", target: `product:${id}` });
    audit(db, { userId: 1, action: "import.old_backup" });
    audit(db, { userId: 1, action: "product.activate", target: `product:${id}` });
    const { rows } = listActivity(db, owner, tr, { group: "stock" });
    expect(rows.find((r) => r.action === "product.deactivate")!.target).toBeNull();
    expect(rows.find((r) => r.action === "product.activate")!.target?.text).toBe("Item NEW");
    expect(listActivity(db, owner, tr, { target: `product:${id}` }).rows).toHaveLength(1);
  });
});

describe("Supplier details", () => {
  it("can be corrected by the Owner, and the change is recorded", () => {
    const { db, owner, cashier } = setup();
    const id = createSupplier(db, owner, { name: "Ali Traders", phone: "1" });
    expect(() => updateSupplier(db, cashier, id, { name: "X" })).toThrow(/ijazat/);
    expect(() => updateSupplier(db, owner, id, { name: " " })).toThrow(/naam/);
    expect(() => updateSupplier(db, owner, 999, { name: "X" })).toThrow(/nahi mila/);
    updateSupplier(db, owner, id, { name: " Ali Traders ", phone: "0300 1234567", notes: "" });
    expect(getSupplier(db, owner, id)).toMatchObject({ name: "Ali Traders", phone: "0300 1234567", notes: null });
    expect(listActivity(db, owner, tr, { target: `supplier:${id}` }).rows[0].details).toEqual(["Phone: 1 → 0300 1234567"]);
  });
});

describe("Product photo", () => {
  it("is put in, kept when the product is edited, and removed, by the Owner only", () => {
    const { db, owner, cashier } = setup();
    const id = createProduct(db, owner, { ...input, openingQty: 1, photo: JPEG });
    const url = getProduct(db, owner, id)!.photo_url!;
    expect(url).toMatch(new RegExp(`^/api/product-photo/${id}\\?v=`));
    expect(getProductPhoto(db, cashier, id)!.length).toBe(7);
    updateProduct(db, owner, id, { ...input, name: "New name" });
    expect(getProduct(db, owner, id)!.photo_url).toBe(url);
    expect(() => setProductPhoto(db, cashier, id, null)).toThrow(/ijazat/);
    expect(() => setProductPhoto(db, owner, id, "data:image/svg+xml;base64,PHN2Zz4=")).toThrow(/tasveer/);
    setProductPhoto(db, owner, id, null);
    expect(getProduct(db, owner, id)!.photo_url).toBeNull();
    expect(getProductPhoto(db, owner, id)).toBeNull();
    // The log says that the photo changed, but never holds the picture itself.
    const log = db.prepare("SELECT GROUP_CONCAT(after) AS t FROM audit_log").get() as { t: string };
    expect(log.t).not.toContain("base64");
  });
});
