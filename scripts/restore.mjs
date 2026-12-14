// Puts a backup file back as the shop database, for when the app itself cannot start.
// Stop the app first. Usage: npm run restore -- backups/shop-2026-12-14_213000.db
// (When the app runs, use the Backup page instead: it also restores from Google Drive.)
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const src = process.argv[2];
if (!src || !fs.existsSync(src)) {
  console.error("Backup file ka path dein: npm run restore -- backups/shop-....db");
  process.exit(1);
}
const check = new DatabaseSync(src, { readOnly: true });
const ok = check.prepare("PRAGMA integrity_check").get().integrity_check;
const tables = new Set(check.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => t.name));
const sales = tables.has("sales") ? check.prepare("SELECT COUNT(*) AS n FROM sales").get().n : 0;
check.close();
if (ok !== "ok" || !["users", "products", "sales", "customers"].every((t) => tables.has(t))) {
  console.error("Ye dukaan ka sahi backup file nahi hai:", src);
  process.exit(1);
}
const dest = process.env.DATABASE_FILE ?? path.join(process.cwd(), "data", "shop.db");
fs.mkdirSync(path.dirname(dest), { recursive: true });
if (fs.existsSync(dest)) {
  // Safety copy of the current data first.
  const dir = process.env.BACKUP_DIR ?? path.join(process.cwd(), "backups");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace("T", "_").replace(/:/g, "");
  const safety = path.join(dir, `before-restore-${stamp}.db`);
  const cur = new DatabaseSync(dest);
  cur.exec(`VACUUM INTO '${safety.replace(/'/g, "''")}'`);
  cur.close();
  console.log("Pehle ka data yahan save kiya:", safety);
}
for (const ext of ["-wal", "-shm", "-journal"]) fs.rmSync(dest + ext, { force: true });
fs.copyFileSync(src, dest);
console.log(`Restore ho gaya (${sales} bills). Ab app chalayein aur backup wale password se login karein.`);
