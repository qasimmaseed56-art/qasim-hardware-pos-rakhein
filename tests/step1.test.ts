import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { migrate, openDb } from "@/lib/db";
import { createCustomer, listCustomers, updateCustomer } from "@/lib/services/customers";
import { discardHeldBill, holdBill, listHeldBills, resumeHeldBill } from "@/lib/services/held";
import { createProduct, getProduct, listProducts } from "@/lib/services/products";
import { importProducts } from "@/lib/services/importer";
import { checkOwnPassword, listFailedLogins, verifyLogin } from "@/lib/services/users";
import { setup } from "./helpers";

describe("upgrade of an existing shop database", () => {
  it("adds the new columns and units to a database from the older version, without losing data", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qh-"));
    const file = path.join(dir, "old.db");
    // Make an "old" database: products/customers without the new columns.
    const old = new DatabaseSync(file);
    old.exec(`CREATE TABLE units (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
      INSERT INTO units(name) VALUES ('piece');
      CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE COLLATE NOCASE, barcode TEXT UNIQUE,
        category TEXT NOT NULL, unit TEXT NOT NULL, purchase_price INTEGER NOT NULL, sale_price INTEGER NOT NULL,
        quantity REAL NOT NULL DEFAULT 0, reorder_level REAL NOT NULL DEFAULT 0, photo_url TEXT, active INTEGER NOT NULL DEFAULT 1,
        is_dummy INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      INSERT INTO products(name, code, category, unit, purchase_price, sale_price, quantity, created_at, updated_at)
        VALUES ('Old Tap','OLD-1','Taps','piece',100,200,5,'x','x');
      CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, notes TEXT,
        is_walkin INTEGER NOT NULL DEFAULT 0, is_dummy INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
      INSERT INTO customers(name, created_at) VALUES ('Ali','x');`);
    old.close();
    const db = openDb(file);
    const p = db.prepare("SELECT name, brand, size, quantity FROM products WHERE code='OLD-1'").get() as Record<string, unknown>;
    expect(p).toMatchObject({ name: "Old Tap", brand: null, size: null, quantity: 5 });
    const c = db.prepare("SELECT customer_type, address FROM customers WHERE name='Ali'").get() as Record<string, unknown>;
    expect(c).toMatchObject({ customer_type: "regular", address: null });
    const units = (db.prepare("SELECT name FROM units").all() as { name: string }[]).map((u) => u.name);
    for (const u of ["pair", "packet", "gram", "gallon", "piece"]) expect(units).toContain(u);
    migrate(db); // running again is harmless
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("login attempts (SRS US-01) and screen unlock (US-06)", () => {
  it("records wrong and right passwords; Settings lists only the wrong ones; never the password", () => {
    const { db, owner, cashier } = setup();
    expect(verifyLogin(db, "cashier", "wrong-pass")).toBeNull();
    expect(verifyLogin(db, "nobody", "x")).toBeNull();
    expect(verifyLogin(db, "cashier", "secret1")).toEqual({ id: cashier.id });
    const failed = listFailedLogins(db, owner);
    expect(failed.map((f) => f.username)).toEqual(["nobody", "cashier"]);
    const all = JSON.stringify(db.prepare("SELECT * FROM login_attempts").all());
    expect(all).not.toContain("wrong-pass");
    expect(() => listFailedLogins(db, cashier)).toThrow(/ijazat/);
  });

  it("unlock needs the logged-in user's own password, and a wrong try is recorded", () => {
    const { db, owner, cashier } = setup();
    expect(checkOwnPassword(db, cashier, "secret1")).toBe(true);
    expect(checkOwnPassword(db, cashier, "nope")).toBe(false);
    expect(listFailedLogins(db, owner)[0].username).toContain("(unlock)");
  });
});

describe("brand and size (SRS FR-04, FR-11)", () => {
  it("saves brand/size and finds products by them", () => {
    const { db, owner, cashier } = setup();
    const id = createProduct(db, owner, {
      name: "Gate Valve", code: "GV-1", brand: "Master", size: "3/4 inch", category: "Pipes", unit: "piece",
      purchasePrice: 50000, salePrice: 65000, reorderLevel: 1, openingQty: 3,
    });
    expect(getProduct(db, cashier, id)).toMatchObject({ brand: "Master", size: "3/4 inch" });
    expect(listProducts(db, cashier, { q: "master" }).map((p) => p.code)).toEqual(["GV-1"]);
    expect(listProducts(db, cashier, { q: "valve 3/4" }).map((p) => p.code)).toEqual(["GV-1"]);
  });

  it("imports brand/size columns, and older files without them still work", () => {
    const { db, owner } = setup();
    const withBrand = "code,name,category,unit,purchase_price,sale_price,quantity,reorder_level,barcode,brand,size\nW-1,Wire,Electric,meter,10,15,100,10,,Pakistan Cables,7/29\n";
    expect(importProducts(db, owner, withBrand).imported).toBe(1);
    expect(db.prepare("SELECT brand, size FROM products WHERE code='W-1'").get()).toMatchObject({ brand: "Pakistan Cables", size: "7/29" });
    const oldFile = "code,name,category,unit,purchase_price,sale_price,quantity,reorder_level\nN-1,Nails,Hardware,gram,1,2,500,100\n";
    expect(importProducts(db, owner, oldFile).imported).toBe(1);
  });
});

describe("customer type and address (SRS FR-24)", () => {
  it("creates and edits a contractor with an address; rejects an unknown type", () => {
    const { db, cashier } = setup();
    const id = createCustomer(db, cashier, { name: "Rashid Thekedar", phone: "03001112222", address: "Model Town", customerType: "contractor" });
    expect(listCustomers(db, cashier, { q: "model" })[0]).toMatchObject({ id, customer_type: "contractor", address: "Model Town" });
    updateCustomer(db, cashier, id, { name: "Rashid", phone: "03001112222", customerType: "shopkeeper", address: "Gulberg" });
    expect(listCustomers(db, cashier, { q: "Rashid" })[0]).toMatchObject({ customer_type: "shopkeeper", address: "Gulberg" });
    expect(() => createCustomer(db, cashier, { name: "X", customerType: "vip" })).toThrow(/type/);
  });
});

describe("hold bill (SRS FR-21)", () => {
  it("holds a bill without touching stock, lists it, and resumes it once", () => {
    const { db, cashier, product } = setup();
    const pid = product("H1", 100, 150, 10);
    const id = holdBill(db, cashier, { label: "Bilal", data: { lines: [{ productId: pid, qty: 2 }], discount: "20", customerId: null } });
    expect(getProduct(db, cashier, pid)!.quantity).toBe(10);
    expect(listHeldBills(db, cashier)).toMatchObject([{ id, label: "Bilal", items: 1 }]);
    expect(resumeHeldBill(db, cashier, id)).toEqual({ lines: [{ productId: pid, qty: 2 }], discount: "20", customerId: null, section: "A" });
    expect(listHeldBills(db, cashier)).toEqual([]);
    expect(() => resumeHeldBill(db, cashier, id)).toThrow(/nahi mila/);
  });

  it("refuses an empty bill and can discard a held bill", () => {
    const { db, cashier, product } = setup();
    expect(() => holdBill(db, cashier, { data: { lines: [], discount: "", customerId: null } })).toThrow(/item/);
    const pid = product("H2", 100, 150, 10);
    const id = holdBill(db, cashier, { data: { lines: [{ productId: pid, qty: 1 }], discount: "", customerId: null } });
    discardHeldBill(db, cashier, id);
    expect(listHeldBills(db, cashier)).toEqual([]);
  });
});
