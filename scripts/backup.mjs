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
console.log("Backup ban gaya:", dest);
