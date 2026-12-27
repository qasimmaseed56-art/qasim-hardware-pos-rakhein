// Makes a safe copy of the shop database (works while the app is running).
// Usage: npm run backup            -> backups/shop-YYYY-MM-DD_HHMM.db
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const src = process.env.DATABASE_FILE ?? path.join(process.cwd(), "data", "shop.db");
if (!fs.existsSync(src)) {
  console.error("Database nahi mila:", src);
  process.exit(1);
}
const dir = process.env.BACKUP_DIR ?? path.join(process.cwd(), "backups");
fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().slice(0, 16).replace("T", "_").replace(":", "");
const dest = path.join(dir, `shop-${stamp}.db`);
const db = new DatabaseSync(src);
db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
db.close();
// A backup never carries login sessions or the Google Drive sign-in (same rule as the Backup page).
const out = new DatabaseSync(dest);
out.exec("PRAGMA secure_delete = ON");
const tables = new Set(out.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => t.name));
if (tables.has("sessions")) out.exec("DELETE FROM sessions");
if (tables.has("app_settings")) {
  out.exec(`DELETE FROM app_settings WHERE key = 'drive_refresh_token'
    OR lower(key) LIKE '%token%' OR lower(key) LIKE '%secret%' OR lower(key) LIKE '%password%'`);
}
out.exec("VACUUM");
out.close();
console.log("Backup ban gaya:", dest);
