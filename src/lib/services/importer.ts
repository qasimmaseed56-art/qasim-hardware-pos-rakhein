import type { Section } from "../sections";
import type { DB } from "../db";
import { audit } from "../db";
import { assertCan } from "../permissions";
import { toPaisa } from "../money";
import { nowIso } from "../time";
import type { Actor } from "./actor";

// Product import from CSV (save the Excel template as "CSV UTF-8" before uploading).
export const IMPORT_COLUMNS = ["code", "name", "category", "unit", "purchase_price", "sale_price", "quantity", "reorder_level", "barcode", "brand", "size",
  // section: hardware / electric / paint. If missing, a paint category goes to Paints and an electrical one to Electric.
  "section", "shade_name", "shade_code", "shade_color", "finish", "expiry_date"] as const;
// Columns that may be missing from an older file.
const OPTIONAL_COLUMNS = new Set<string>(["barcode", "brand", "size", "section", "shade_name", "shade_code", "shade_color", "finish", "expiry_date"]);
export const IMPORT_TEMPLATE =
  IMPORT_COLUMNS.join(",") + "\n" +
  "PVC-125,PVC Pipe 1.25 inch (10 ft),Pipes & Fittings,piece,780,950,40,10,,Beta,1.25 inch,A,,,,,\n" +
  "TAP-WAL,Wall Tap Chrome,Taps & Mixers,piece,700,950,20,5,8961234567890,Master,,A,,,,,\n" +
  "WS-1001-4,Weather Shield Ivory 4L,Paints,piece,3300,4100,6,2,,Demo Paints,4 litre,paint,Ivory,1001,#f3ead2,matt,2027-06-30\n";

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);
  return rows;
}

export type ImportRow = {
  line: number; code: string; name: string; category: string; unit: string;
  purchasePrice: number; salePrice: number; quantity: number; reorderLevel: number; barcode: string | null;
  brand: string | null; size: string | null;
  section: Section; shadeName: string | null; shadeCode: string | null; shadeColor: string | null; finish: string | null; expiryDate: string | null;
  errors: string[];
};

export function validateImport(db: DB, actor: Actor, csv: string): { rows: ImportRow[]; headerError?: string } {
  assertCan(actor.role, "product.import");
  const table = parseCsv(csv);
  if (!table.length) return { rows: [], headerError: "File khali hai." };
  const header = table[0].map((h) => h.trim().toLowerCase());
  const missing = IMPORT_COLUMNS.filter((c) => !OPTIONAL_COLUMNS.has(c) && !header.includes(c));
  if (missing.length) return { rows: [], headerError: "Yeh columns nahi mile: " + missing.join(", ") };
  const idx = (c: string) => header.indexOf(c);
  const units = new Set((db.prepare("SELECT name FROM units").all() as { name: string }[]).map((u) => u.name));
  const existingCode = db.prepare("SELECT 1 FROM products WHERE code = ?");
  const existingBarcode = db.prepare("SELECT 1 FROM products WHERE barcode = ?");
  const seenCodes = new Set<string>();

  const rows = table.slice(1).map((cells, i): ImportRow => {
    const get = (c: string) => (idx(c) >= 0 ? (cells[idx(c)] ?? "").trim() : "");
    const errors: string[] = [];
    const num = (c: string, label: string, money: boolean) => {
      const raw = get(c);
      if (raw === "") { errors.push(`${label} khali hai`); return 0; }
      const n = Number(raw.replace(/,/g, ""));
      if (!Number.isFinite(n) || n < 0) { errors.push(`${label} number nahi hai`); return 0; }
      return money ? toPaisa(n) : n;
    };
    const code = get("code");
    const r: ImportRow = {
      line: i + 2, code, name: get("name"), category: get("category"), unit: get("unit").toLowerCase(),
      purchasePrice: num("purchase_price", "Purchase price", true), salePrice: num("sale_price", "Sale price", true),
      quantity: num("quantity", "Quantity", false), reorderLevel: get("reorder_level") === "" ? 0 : num("reorder_level", "Reorder level", false),
      barcode: get("barcode") || null, brand: get("brand") || null, size: get("size") || null,
      section: "A", shadeName: null, shadeCode: null, shadeColor: null, finish: null, expiryDate: null, errors,
    };
    const sec = get("section").toLowerCase();
    if (sec === "paint" || sec === "paints") r.section = "paint";
    else if (["electric", "electrical", "bijli"].includes(sec)) r.section = "electric";
    else if (sec && !["a", "hardware", "sanitary"].includes(sec)) errors.push(`Section "${get("section")}" sahi nahi hai`);
    else if (!sec && r.category.toLowerCase().includes("paint")) r.section = "paint";
    else if (!sec && /electric|bijli|wire|cable|switch|light|bulb/.test(r.category.toLowerCase())) r.section = "electric";
    if (r.section === "paint") {
      r.shadeName = get("shade_name") || null; r.shadeCode = get("shade_code") || null; r.finish = get("finish") || null;
      r.shadeColor = get("shade_color").toLowerCase() || null; r.expiryDate = get("expiry_date") || null;
      if (r.shadeColor && !/^#[0-9a-f]{6}$/.test(r.shadeColor)) errors.push("Rang ka code sahi nahi hai");
      if (r.expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(r.expiryDate)) errors.push("Expiry date sahi nahi hai");
    }
    if (!code) errors.push("Code khali hai");
    if (!r.name) errors.push("Naam khali hai");
    if (!r.category) errors.push("Category khali hai");
    if (!units.has(r.unit)) errors.push(`Unit "${r.unit}" list mein nahi hai`);
    if (code && existingCode.get(code)) errors.push("Yeh code pehle se maujood hai (overwrite nahi hoga)");
    if (code && seenCodes.has(code.toLowerCase())) errors.push("Yeh code file mein dobara aaya hai");
    if (r.barcode && existingBarcode.get(r.barcode)) errors.push("Yeh barcode pehle se maujood hai");
    if (code) seenCodes.add(code.toLowerCase());
    return r;
  });
  return { rows };
}

/** Saves only the valid rows. Invalid rows and duplicates are skipped, never overwritten. */
export function importProducts(db: DB, actor: Actor, csv: string) {
  const { rows, headerError } = validateImport(db, actor, csv);
  if (headerError) return { imported: 0, skipped: 0, headerError, rows };
  const ok = rows.filter((r) => r.errors.length === 0);
  const now = nowIso();
  db.transaction(() => {
    for (const r of ok) {
      db.prepare("INSERT OR IGNORE INTO categories(name) VALUES (?)").run(r.category);
      const id = db.prepare(
        `INSERT INTO products(name, code, barcode, brand, size, category, unit, purchase_price, sale_price, quantity, reorder_level,
                              section, shade_name, shade_code, shade_color, finish, expiry_date, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(r.name, r.code, r.barcode, r.brand, r.size, r.category, r.unit, r.purchasePrice, r.salePrice, r.quantity, r.reorderLevel,
        r.section, r.shadeName, r.shadeCode, r.shadeColor, r.finish, r.expiryDate, now, now).lastInsertRowid;
      if (r.quantity > 0) {
        db.prepare(
          `INSERT INTO stock_movements(product_id, created_at, type, qty_change, balance_after, reason, user_id)
           VALUES (?,?, 'import', ?, ?, 'Excel/CSV import', ?)`,
        ).run(id, now, r.quantity, r.quantity, actor.id);
      }
    }
    audit(db, { userId: actor.id, action: "product.import", after: { imported: ok.length, skipped: rows.length - ok.length } });
  })();
  return { imported: ok.length, skipped: rows.length - ok.length, rows };
}

/** Removes the dummy demo data (products/customers) when they have no transactions. Owner only. */
export function removeDummyData(db: DB, actor: Actor) {
  assertCan(actor.role, "settings.manage");
  const usedProducts = (db.prepare(
    "SELECT COUNT(*) AS c FROM sale_items i JOIN products p ON p.id = i.product_id WHERE p.is_dummy = 1",
  ).get() as { c: number }).c;
  return db.transaction(() => {
    let products = 0;
    let customers = 0;
    if (usedProducts === 0) {
      db.prepare("DELETE FROM stock_movements WHERE product_id IN (SELECT id FROM products WHERE is_dummy = 1)").run();
      products = Number(db.prepare("DELETE FROM products WHERE is_dummy = 1").run().changes);
    } else {
      products = Number(db.prepare("UPDATE products SET active = 0 WHERE is_dummy = 1").run().changes);
    }
    customers = Number(db.prepare(
      "DELETE FROM customers WHERE is_dummy = 1 AND id NOT IN (SELECT customer_id FROM sales) AND id NOT IN (SELECT customer_id FROM payments WHERE customer_id IS NOT NULL)",
    ).run().changes);
    audit(db, { userId: actor.id, action: "dummy.remove", after: { products, customers, deactivatedOnly: usedProducts > 0 } });
    return { products, customers, deactivatedOnly: usedProducts > 0 };
  })();
}
