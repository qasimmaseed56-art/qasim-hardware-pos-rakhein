import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { SCHEMA_SQL } from "./schema";
import { seedIfEmpty } from "./seed";

export type DB = Database.Database;

/** Create (or open) a database and make sure the schema and starter data exist. */
export function openDb(file: string): DB {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA_SQL);
  seedIfEmpty(db);
  return db;
}

const globalForDb = globalThis as unknown as { __shopDb?: DB };

/** The app's shared database connection. Location can be changed with DATABASE_FILE. */
export function getDb(): DB {
  if (!globalForDb.__shopDb) {
    const file = process.env.DATABASE_FILE ?? path.join(process.cwd(), "data", "shop.db");
    globalForDb.__shopDb = openDb(file);
  }
  return globalForDb.__shopDb;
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
