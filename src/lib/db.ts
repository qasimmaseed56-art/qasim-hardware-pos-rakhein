import { DatabaseSync } from "node:sqlite";
import { ELECTRIC_CATEGORY_SQL } from "./sections";
import fs from "node:fs";
import path from "node:path";
import { SCHEMA_SQL } from "./schema";
import { DEFAULT_UNITS, ensureDefaultCashier, seedIfEmpty } from "./seed";

/**
 * SQLite database using Node's built-in `node:sqlite` module.
 * No native package to compile, so `npm install` works the same on Windows, Linux and macOS.
 */
export class ShopDb extends DatabaseSync {
  private depth = 0;

  /** Wrap `fn` so it runs inside one transaction: everything is saved, or nothing is. Can be nested. */
  transaction<T>(fn: () => T): () => T {
    return () => {
      const sp = `sp_${this.depth}`;
      this.exec(this.depth === 0 ? "BEGIN IMMEDIATE" : `SAVEPOINT ${sp}`);
      this.depth++;
      try {
        const result = fn();
        this.depth--;
        this.exec(this.depth === 0 ? "COMMIT" : `RELEASE ${sp}`);
        return result;
      } catch (e) {
        this.depth--;
        this.exec(this.depth === 0 ? "ROLLBACK" : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
        throw e;
      }
    };
  }
}

export type DB = ShopDb;

/** Create (or open) a database and make sure the schema and starter data exist. */
export function openDb(file: string): DB {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new ShopDb(file);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec(SCHEMA_SQL);
  migrate(db);
  seedIfEmpty(db);
  return db;
}

/**
 * Small, safe upgrades for databases made by an older version. Each step only ADDS
 * (a column or a list entry), so running it again or on a new database changes nothing.
 */
export function migrate(db: DB) {
  const addColumn = (table: string, column: string, type: string) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  };
  // SRS FR-04: brand and size on every product.
  addColumn("products", "brand", "TEXT");
  addColumn("products", "size", "TEXT");
  // SRS FR-24: customer address and type.
  addColumn("customers", "address", "TEXT");
  addColumn("customers", "customer_type", "TEXT NOT NULL DEFAULT 'regular'");
  // SRS WF-03: a closed day can be reopened by the Owner with a reason.
  addColumn("day_closings", "reopened_at", "TEXT");
  addColumn("day_closings", "reopened_by", "INTEGER REFERENCES users(id)");
  addColumn("day_closings", "reopen_reason", "TEXT");
  // New SRS section 2 + 5: sections (A = Hardware & Sanitary, paint = Paints; electric added below) and paint details.
  const hadSection = (db.prepare("PRAGMA table_info(products)").all() as { name: string }[]).some((c) => c.name === "section");
  addColumn("products", "section", "TEXT NOT NULL DEFAULT 'A'");
  if (!hadSection) {
    // One time, when upgrading: products already in a paint category move to the Paints section.
    db.exec("UPDATE products SET section = 'paint' WHERE lower(category) LIKE '%paint%'");
  }
  // Owner's decision (15 Dec 2026): Electric becomes its own section. Once, electrical products move there.
  const moved = db.prepare("SELECT value FROM app_settings WHERE key = 'migr_electric_section'").get();
  if (!moved) {
    db.exec(`UPDATE products SET section = 'electric' WHERE section = 'A' AND ${ELECTRIC_CATEGORY_SQL}`);
    db.prepare("INSERT INTO app_settings(key, value, updated_at) VALUES ('migr_electric_section', '1', ?)").run(new Date().toISOString());
  }
  addColumn("products", "paint_type", "TEXT");    // wall paint, enamel, primer, distemper, wood polish, thinner, accessory
  addColumn("products", "shade_name", "TEXT");
  addColumn("products", "shade_code", "TEXT");
  addColumn("products", "shade_color", "TEXT");   // #rrggbb for the colour box next to the shade
  addColumn("products", "finish", "TEXT");        // matt, gloss, semi-gloss, satin
  addColumn("products", "base", "TEXT");          // base / tinter used for mixing
  addColumn("products", "batch_no", "TEXT");
  addColumn("products", "expiry_date", "TEXT");   // YYYY-MM-DD
  addColumn("sales", "section", "TEXT NOT NULL DEFAULT 'A'");
  addColumn("sale_items", "mix_note", "TEXT");    // custom-mixed shade: formula and quantity (SRS PT-04)
  // New SRS FR-22 / FR-12: a bill made from a quotation; transport cost on a purchase.
  addColumn("sales", "quotation_id", "INTEGER REFERENCES quotations(id)");
  // Owner's request (15 Dec 2026): an edited bill is a new bill that replaces the old (cancelled) one.
  addColumn("sales", "edited_from", "INTEGER REFERENCES sales(id)");
  addColumn("purchases", "transport_cost", "INTEGER NOT NULL DEFAULT 0");
  addColumn("purchases", "transport_paid_by", "TEXT");     // 'supplier' (on the supplier's bill) or 'shop' (paid separately)
  addColumn("purchases", "transport_method", "TEXT");      // how the shop paid it (cash, bank ...)
  addColumn("purchase_items", "landed_cost", "INTEGER");  // unit cost + transport share (what the product's cost became)
  // Items that are not in the product list ("Bahar ki cheez"): see services/custom.ts.
  addColumn("products", "is_custom", "INTEGER NOT NULL DEFAULT 0");
  // PDF of every bill (services/bill-pdf.ts): 0 = still to be written. Bills made before this version count as done.
  addColumn("sales", "pdf_saved", "INTEGER NOT NULL DEFAULT 1");
  addColumn("quotation_items", "cost_price", "INTEGER");   // only for custom items; null = not known
  // Security (17 Dec 2026): starting logins must choose their own password; wrong passwords lock a login for a while.
  addColumn("users", "must_change_password", "INTEGER NOT NULL DEFAULT 0");
  addColumn("users", "lock_reset_at", "TEXT");            // the Owner set a new password: older wrong tries no longer count
  addColumn("login_attempts", "blocked", "INTEGER NOT NULL DEFAULT 0"); // tried while the login was locked
  addColumn("users", "pin_hash", "TEXT");                 // 4-digit PIN for the counter (services/pin.ts)
  addColumn("users", "pin_fails", "INTEGER NOT NULL DEFAULT 0");
  db.exec("CREATE INDEX IF NOT EXISTS idx_login_attempts_user ON login_attempts(username, created_at)");
  db.exec("CREATE INDEX IF NOT EXISTS idx_products_section ON products(section)");
  // New Sale searches on the server (up to 10,000 products): a scanned barcode / shade code is found by index.
  db.exec("CREATE INDEX IF NOT EXISTS idx_products_barcode_lower ON products(lower(barcode))");
  db.exec("CREATE INDEX IF NOT EXISTS idx_products_shade_code_lower ON products(lower(shade_code))");
  // SRS FR-05: units used in this trade (existing shops get the new ones too).
  const insUnit = db.prepare("INSERT OR IGNORE INTO units(name) VALUES (?)");
  DEFAULT_UNITS.forEach((u) => insUnit.run(u));
}

const globalForDb = globalThis as unknown as { __shopDb?: DB };

/** Where the shop database file lives (DATABASE_FILE, default ./data/shop.db). */
export function dbFilePath(): string {
  return process.env.DATABASE_FILE ?? path.join(/* turbopackIgnore: true */ process.cwd(), "data", "shop.db");
}

/** The app's shared database connection. Location can be changed with DATABASE_FILE. */
export function getDb(): DB {
  if (!globalForDb.__shopDb) {
    globalForDb.__shopDb = openDb(dbFilePath());
    // The shop's own database also gets its separate Cashier login (tests use openDb and make their own users).
    ensureDefaultCashier(globalForDb.__shopDb);
  }
  return globalForDb.__shopDb;
}

/**
 * Restore (new SRS DT-04): closes the open connection, puts `source` in place of the shop database
 * and opens it again (new tables/columns are added on open). The caller checks the file and makes a safety copy first.
 */
export function replaceDatabaseFile(source: string): DB {
  const file = dbFilePath();
  if (path.resolve(source) === path.resolve(file)) throw new Error("Restore file is the live database");
  const tmp = `${file}.restoring`;
  fs.copyFileSync(source, tmp);
  const old = globalForDb.__shopDb;
  globalForDb.__shopDb = undefined;
  if (old) { try { old.close(); } catch { /* already closed */ } }
  for (const ext of ["-wal", "-shm", "-journal"]) fs.rmSync(file + ext, { force: true });
  fs.renameSync(tmp, file);
  return getDb();
}

/** Next sequential number for a named counter (used for bill numbers). Call inside a transaction. */
export function nextCounter(db: DB, name: string): number {
  db.prepare("INSERT INTO counters(name, value) VALUES (?, 0) ON CONFLICT(name) DO NOTHING").run(name);
  db.prepare("UPDATE counters SET value = value + 1 WHERE name = ?").run(name);
  return (db.prepare("SELECT value FROM counters WHERE name = ?").get(name) as { value: number }).value;
}

export function audit(
  db: DB,
  entry: { userId: number | null; action: string; target?: string; reason?: string; before?: unknown; after?: unknown },
) {
  db.prepare(
    "INSERT INTO audit_log(created_at, user_id, action, target, reason, before, after) VALUES (?,?,?,?,?,?,?)",
  ).run(
    new Date().toISOString(),
    entry.userId,
    entry.action,
    entry.target ?? null,
    entry.reason ?? null,
    entry.before === undefined ? null : JSON.stringify(entry.before),
    entry.after === undefined ? null : JSON.stringify(entry.after),
  );
}
