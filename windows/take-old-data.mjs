// Brings the shop's data from the older folder version (START.bat) to the installed one. The installer runs it:
//   node take-old-data.mjs <old folder> <new folder>
// The old folder is only read, so nothing is lost if anything goes wrong; a note is left there so that START.bat no longer
// opens the old copy by mistake. Data already in the new place is never replaced.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const [from, to] = process.argv.slice(2).map((p) => path.resolve(p));
const source = path.join(from, "data", "shop.db");
const target = path.join(to, "data", "shop.db");
if (!fs.existsSync(source)) { console.error("no data/shop.db in", from); process.exit(2); }
if (fs.existsSync(target)) { console.error("the new place already has data"); process.exit(3); }
fs.mkdirSync(path.dirname(target), { recursive: true });

// A clean, complete copy even if the old software is still open; checked before it gets its real name.
const part = `${target}.part`;
fs.rmSync(part, { force: true });
const db = new DatabaseSync(source);
db.exec("PRAGMA busy_timeout = 10000");
db.exec(`VACUUM INTO '${part.replace(/'/g, "''")}'`);
const count = (d) => ["sales", "products", "customers", "payments"].map((t) => d.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n).join();
const copy = new DatabaseSync(part, { readOnly: true });
const good = copy.prepare("PRAGMA integrity_check").get().integrity_check === "ok" && count(copy) === count(db);
copy.close();
db.close();
if (!good) { fs.rmSync(part, { force: true }); console.error("the copy is not complete"); process.exit(4); }

for (const dir of ["backups", "bill-pdf"]) {
  if (fs.existsSync(path.join(from, dir))) fs.cpSync(path.join(from, dir), path.join(to, dir), { recursive: true, force: false });
}
if (fs.existsSync(path.join(from, ".env.local")) && !fs.existsSync(path.join(to, ".env.local"))) fs.copyFileSync(path.join(from, ".env.local"), path.join(to, ".env.local"));
fs.renameSync(part, target);
try { fs.writeFileSync(path.join(from, "data", "MOVED.txt"), `${to}\r\n`); } catch { /* a read-only old folder is fine */ }
console.log("data taken from", from);
