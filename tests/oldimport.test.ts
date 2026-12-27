import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { completeSale } from "@/lib/services/sales";
import { customerKhata, createCustomer } from "@/lib/services/customers";
import { getSupplier } from "@/lib/services/purchases";
import { listBackups } from "@/lib/services/backup";
import { CLEARED_TABLES, KEPT_TABLES, importOldBackup, loadOldBackup, parseOldBackup } from "@/lib/services/oldimport";
import { setup, txn } from "./helpers";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qh-oldimport-"));
process.env.BACKUP_DIR = path.join(tmp, "backups");
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

// A small file in the old store software's format (same shape as its real backups).
const oldFile = () => ({
  v: 1, lastBackup: "2026-12-10",
  set: { shop: "Test Paint Store", phone: "0300 1111111", prefix: "INV-", foot: "Thank you", terms: "Wholesale rates", tag: "Paints",
    branches: [{ name: "Branch 1", addr: "Islamabad" }] },
  cats: ["Tinters", "Oxide Colours"], units: ["dozen", "piece", "liter", "dabbi"],
  products: [
    { id: 10, name: "Tinter Red", sku: "", barcode: "", cat: "Tinters", brand: "Blue Bird", unit: "piece", cost: 378, price: 390, stock: 25, min: 5, sup: 1 },
    { id: 11, name: "Yellow Oxide 200 g", sku: "YO-200", barcode: "123", cat: "Oxide Colours", brand: "", unit: "dozen", cost: 1523.42, price: 1650, stock: 3, min: 2 },
    { id: 12, name: "Thinner", sku: "", barcode: "", cat: "Tinters", brand: "", unit: "liter", cost: 3087.92, price: 3300, stock: 0, min: 1 },
  ],
  customers: [
    { id: 50, name: "KPK Paints", phone: "", addr: "", type: "wholesale", open: 0 },
    { id: 51, name: "Manzar", phone: "", addr: "", type: "retail", open: 0 },
  ],
  suppliers: [{ id: 1, name: "Blue Bird Oxide", phone: "", addr: "Ledger code CL-1", open: 0 }],
  sales: [
    { id: 100, no: 1, date: "2026-11-18", cust: 99, kind: "inv", items: [{ pid: 10, name: "Tinter Red", qty: 2, price: 390, cost: 378 }], disc: 0, tax: 0, charge: 0, total: 780, paid: 780, method: "credit", status: "cancelled" },
    { id: 101, no: 2, date: "2026-11-18", cust: 50, kind: "inv", items: [{ pid: 10, name: "Tinter Red", qty: 10, price: 390, cost: 378 }, { pid: 77, name: "Spray Paint White", qty: 2, price: 285, cost: 270 }],
      disc: 0, tax: 0, charge: 100, total: 4570, paid: 1000, method: "split", status: "ok", prevExtra: 5000 },
    { id: 104, no: 3, date: "2026-11-19", cust: 50, kind: "inv", items: [{ pid: 11, name: "Yellow Oxide 200 g", qty: 1, price: 1650, cost: 1523.42 }], disc: 0, tax: 0, charge: 0, total: 1650, paid: 0, method: "credit", status: "ok" },
    { id: 106, no: 1, date: "2026-11-22", cust: 0, kind: "bill", items: [{ pid: 11, name: "Yellow Oxide 200 g", qty: 2, price: 1650, cost: 1523.42 }], disc: 200, tax: 0, charge: 0, total: 3100, paid: 3100, method: "cash", status: "ok" },
  ],
  payments: [
    { id: 102, cust: 99, date: "2026-11-18", amt: 700, m: "cash" },
    { id: 103, cust: 50, date: "2026-11-19", amt: 6000, m: "easypaisa" },
  ],
  returns: [{ id: 105, no: 1, date: "2026-11-20", cust: 50, sale: 104, items: [{ pid: 11, name: "Yellow Oxide 200 g", qty: 1, price: 1650, cost: 1523.42 }], total: 1650, cogs: 1523.42, refund: 0, note: "" }],
  purchases: [
    { id: 200, date: "2026-07-20", sup: 1, invNo: "ARL-1", ledgerNo: "CL-1", detail: "Invoice", items: [], total: 100000.5, paid: 0, status: "Invoice only" },
    { id: 201, date: "2026-11-24", sup: 1, invNo: "ARL-2", ledgerNo: "CL-1", detail: "Bilty 443", items: [{ pid: 12, name: "Thinner", qty: 2, cost: 3087.92 }], total: 6175.84, paid: 0, status: "Received" },
  ],
  spay: [
    { id: 300, sup: 1, date: "2026-07-25", amt: 50000, m: "bank", note: "INP-1", pur: null, adj: false },
    { id: 301, sup: 1, date: "2026-10-19", amt: 1000.25, m: "bank", note: "Credit memo", pur: null, adj: true },
  ],
  expenses: [], closes: [], hold: [], log: [],
});

describe("import from the old store software's backup", () => {
  it("refuses other files", () => {
    expect(() => parseOldBackup("not json")).toThrow(/backup file nahi/);
    expect(() => parseOldBackup(JSON.stringify({ products: [] }))).toThrow(/backup file nahi/);
  });

  it("clears the current shop data and puts in products, khata, bills, returns and supplier balances", () => {
    const { db, owner, product } = setup();
    const old = product("OLD-1", 100, 150, 10);
    const cust = createCustomer(db, owner, { name: "Demo", phone: "0300-1" });
    completeSale(db, owner, { clientTxnId: txn(), items: [{ productId: old, quantity: 1 }], discount: 0, customerId: cust, payments: [{ method: "cash", amount: 15000 }] });

    const r = loadOldBackup(db, owner, parseOldBackup(JSON.stringify(oldFile())));

    // Old data is gone; logins stay.
    expect(db.prepare("SELECT COUNT(*) AS c FROM products WHERE code = 'OLD-1'").get()).toEqual({ c: 0 });
    expect(db.prepare("SELECT COUNT(*) AS c FROM customers WHERE name = 'Demo'").get()).toEqual({ c: 0 });
    expect((db.prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number }).c).toBe(2);

    // Products: stock and prices as in the old software (paisa), in the Paints section.
    const p = db.prepare("SELECT * FROM products WHERE name = 'Yellow Oxide 200 g'").get() as Record<string, unknown>;
    expect(p).toMatchObject({ code: "YO-200", barcode: "123", purchase_price: 152342, sale_price: 165000, quantity: 3, reorder_level: 2, section: "paint", active: 1, unit: "dozen" });
    expect(db.prepare("SELECT code, unit FROM products WHERE name = 'Thinner'").get()).toEqual({ code: "M-12", unit: "litre" });
    // A product deleted in the old software but on an old bill is kept, hidden from sale.
    expect(db.prepare("SELECT active, quantity FROM products WHERE name = 'Spray Paint White'").get()).toEqual({ active: 0, quantity: 0 });
    expect((db.prepare("SELECT name FROM categories ORDER BY name").all() as { name: string }[]).map((c) => c.name)).toEqual(["Other", "Oxide Colours", "Tinters"]);

    // Bills keep their number, date and total; delivery charges are a line.
    const inv2 = db.prepare("SELECT * FROM sales WHERE bill_no = 'INV-000002'").get() as Record<string, number | string>;
    expect(inv2).toMatchObject({ local_date: "2026-11-18", total: 457000, paid_amount: 100000, credit_amount: 357000, section: "paint" });
    expect(db.prepare("SELECT status FROM sales WHERE bill_no = 'INV-000001'").get()).toEqual({ status: "cancelled" });
    expect(db.prepare("SELECT total, discount FROM sales WHERE bill_no = 'B-000001'").get()).toEqual({ total: 310000, discount: 20000 });

    // KPK: previous balance 5,000 + bill 3,570 + bill 1,650 − payment 6,000 − return 1,650 = 2,570.
    const kpk = r.customerBalances.find((c) => c.name === "KPK Paints")!;
    expect(kpk.balance).toBe(257000);
    const kpkId = (db.prepare("SELECT id FROM customers WHERE name = 'KPK Paints'").get() as { id: number }).id;
    const khata = customerKhata(db, owner, kpkId, "2026-12-16")!;
    expect(khata.customer.balance).toBe(257000);
    expect(khata.customer.customer_type).toBe("shopkeeper");
    // The previous balance is udhaar only, not a sale.
    expect(db.prepare("SELECT total, credit_amount FROM sales WHERE bill_no = 'BAQAYA-INV-000002'").get()).toEqual({ total: 0, credit_amount: 500000 });
    expect(r.customerBalances.find((c) => c.name === "Manzar")!.balance).toBe(0);

    // Supplier: invoices − payments and adjustments.
    const supId = (db.prepare("SELECT id FROM suppliers").get() as { id: number }).id;
    expect(getSupplier(db, owner, supId)!.payable).toBe(10000050 + 617584 - 5000000 - 100025);
    expect((db.prepare("SELECT COUNT(*) AS c FROM purchase_items").get() as { c: number }).c).toBe(1);

    // A payment of a customer the old software had deleted is reported, not lost silently.
    expect(r.skipped.some((s) => s.includes("700"))).toBe(true);
    // Shop details are saved; new numbers continue after the imported ones.
    expect(db.prepare("SELECT value FROM app_settings WHERE key = 'shop_name'").get()).toEqual({ value: "Test Paint Store" });
    expect(db.prepare("SELECT value FROM counters WHERE name = 'purchase'").get()).toEqual({ value: 2 });

    // New bills work after the import.
    const tinter = (db.prepare("SELECT id FROM products WHERE name = 'Tinter Red'").get() as { id: number }).id;
    const sale = completeSale(db, owner, { clientTxnId: txn(), section: "paint", items: [{ productId: tinter, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 39000 }] });
    expect(sale.billNo).toBe("MH-000001");
  });

  it("every shop data table is cleared or deliberately kept", () => {
    const { db } = setup();
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
    const known = new Set<string>([...CLEARED_TABLES, ...KEPT_TABLES]);
    expect(tables.filter((t) => !known.has(t))).toEqual([]);
  });

  it("asks the Owner's password, is Owner only, and makes a safety backup first", () => {
    const { db, owner, cashier } = setup();
    const fileText = JSON.stringify(oldFile());
    expect(() => importOldBackup(db, owner, { fileText, password: "wrong" })).toThrow(/Password ghalat/);
    expect(() => importOldBackup(db, cashier, { fileText, password: "secret1" })).toThrow();
    const r = importOldBackup(db, owner, { fileText, password: "owner123" });
    expect(r.safetyBackup).toMatch(/^shop-.*\.db$/);
    expect(listBackups(db, owner)[0].kind).toBe("before_restore");
    expect(r.products).toBe(3);
  });
});
