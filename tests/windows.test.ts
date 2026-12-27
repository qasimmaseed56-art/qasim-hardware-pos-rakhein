import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { directPrint, setDirectPrint } from "@/lib/services/print-settings";
import { setup } from "./helpers";

function folders() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "meezan-win-"));
  const from = path.join(base, "old shop"), to = path.join(base, "new");
  fs.mkdirSync(path.join(from, "data"), { recursive: true });
  fs.mkdirSync(to);
  return { from, to };
}
const take = (from: string, to: string) => spawnSync(process.execPath, ["--no-warnings", "windows/take-old-data.mjs", from, to]).status;
const bills = (file: string) => {
  const db = new DatabaseSync(file, { readOnly: true });
  try { return (db.prepare("SELECT COUNT(*) AS c FROM sales").get() as { c: number }).c; } finally { db.close(); }
};

describe("Windows installer", () => {
  it("brings the old folder's data along, also what is not yet in the main file, and leaves the old folder whole", () => {
    const { from, to } = folders();
    const file = path.join(from, "data", "shop.db");
    const db = new DatabaseSync(file);
    db.exec("PRAGMA journal_mode = WAL; CREATE TABLE products(id INTEGER); CREATE TABLE customers(id INTEGER); CREATE TABLE payments(id INTEGER); CREATE TABLE sales(id INTEGER); INSERT INTO sales VALUES (1),(2)");
    // The old software is still open: the bills are only in shop.db-wal.
    expect(take(from, to)).toBe(0);
    db.close();
    expect(bills(path.join(to, "data", "shop.db"))).toBe(2);
    expect(bills(file)).toBe(2);
    expect(fs.existsSync(path.join(from, "data", "MOVED.txt"))).toBe(true);
  });

  it("never writes over data that is already there, and says no to a folder without data", () => {
    const { from, to } = folders();
    expect(take(from, to)).not.toBe(0);
    fs.mkdirSync(path.join(to, "data"), { recursive: true });
    fs.writeFileSync(path.join(to, "data", "shop.db"), "new shop");
    new DatabaseSync(path.join(from, "data", "shop.db")).close();
    expect(take(from, to)).not.toBe(0);
    expect(fs.readFileSync(path.join(to, "data", "shop.db"), "utf8")).toBe("new shop");
  });

  it("prints straight away until the Owner turns it off", () => {
    const { db, owner, cashier } = setup();
    expect(directPrint(db)).toBe(true);
    expect(() => setDirectPrint(db, cashier, false)).toThrow();
    setDirectPrint(db, owner, false);
    expect(directPrint(db)).toBe(false);
  });
});
