import type { DB } from "../db";
import { audit } from "../db";
import { assertCan } from "../permissions";
import { nowIso } from "../time";
import type { Actor } from "./actor";

// "Print straight away": the installed Windows version (windows/shop.mjs reads the same key) opens its window so that
// Print goes to the PC's default printer without the print window. On until the Owner turns it off.

const KEY = "direct_print";

export function directPrint(db: DB): boolean {
  return (db.prepare("SELECT value FROM app_settings WHERE key = ?").get(KEY) as { value: string } | undefined)?.value !== "0";
}

export function setDirectPrint(db: DB, actor: Actor, on: boolean) {
  assertCan(actor.role, "settings.manage");
  const before = directPrint(db);
  db.prepare("INSERT INTO app_settings(key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
    .run(KEY, on ? "1" : "0", nowIso());
  audit(db, { userId: actor.id, action: "settings.direct_print", before: { on: before }, after: { on } });
}
