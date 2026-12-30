import fs from "node:fs";
import path from "node:path";
import { audit, type DB } from "../db";
import { assertCan } from "../permissions";
import { localDate, localTime, nowIso } from "../time";
import { type Actor, UserError } from "./actor";
import { backupDir, type BackupCheck, getSetting, restoreBackup, scrubBackupFile, setSetting } from "./backup";

// Two extra safety nets beside the daily backup (services/backup.ts):
//   1. a quick copy of the database every hour, and when the day is closed or the software is shut, but only when
//      something was written since the last one;
//   2. every backup and quick copy is also put in a second folder: a USB, another disk, a shared folder.
// Quick copies are plain files with their time in the name. They are not in the backups table and not sent to Drive.

export const KEEP_QUICK = 24;
/** Newest full backups kept in the second folder. */
export const KEEP_SECOND = 60;
const HOUR = 60 * 60_000;

const QUICK = /^shop-quick-\d{4}-\d{2}-\d{2}_\d{6}b*\.db$/;
const FULL_DB = /^shop-\d{4}-\d{2}-\d{2}_\d{4,6}b*\.db$/;
const FULL_XLSX = /^meezan-hardware-\d{4}-\d{2}-\d{2}_\d{4,6}b*\.xlsx$/;
/** The date and time in a file name: newest first is simply the largest. */
const stampOf = (name: string) => name.replace(/^\D+/, "");

// ---------- settings ----------
export type CopySettings = { hourly: boolean; dir: string };

export function copySettings(db: DB): CopySettings {
  return { hourly: getSetting(db, "backup_hourly") !== "0", dir: getSetting(db, "backup_second_dir") ?? "" };
}

export function saveCopySettings(db: DB, actor: Actor, input: CopySettings) {
  assertCan(actor.role, "backup.manage");
  const dir = input.dir.trim();
  if (dir) {
    if (!path.isAbsolute(dir)) throw new UserError("Folder ka poora raasta likhein, maslan E:\\Backup");
    const rel = path.relative(path.resolve(backupDir()), path.resolve(dir));
    if (!rel || (!rel.startsWith("..") && !path.isAbsolute(rel))) throw new UserError("Doosri jagah pehli jagah se alag honi chahiye, maslan USB.");
    try {
      fs.mkdirSync(dir, { recursive: true });
      const probe = path.join(dir, `.meezan-test-${process.pid}`);
      fs.writeFileSync(probe, "ok");
      fs.rmSync(probe);
    } catch { throw new UserError("Is folder mein file save nahi ho sakti. Folder ka raasta check karein."); }
  }
  const before = copySettings(db);
  setSetting(db, "backup_hourly", input.hourly ? "1" : "0");
  setSetting(db, "backup_second_dir", dir || null);
  if (dir !== before.dir) for (const k of ["backup_second_ok", "backup_second_error"]) setSetting(db, k, null);
  audit(db, { userId: actor.id, action: "backup.copies", before, after: copySettings(db) });
}

/** Disks other than the one the software is on, so the Owner can pick the USB instead of typing its path (Windows only). */
export function otherDrives(): string[] {
  if (process.platform !== "win32") return [];
  const own = path.parse(process.cwd()).root.toUpperCase();
  return [..."DEFGHIJKLMNOPQRSTUVWXYZ"].map((l) => `${l}:\\`).filter((d) => d !== own && fs.existsSync(d));
}

// ---------- quick copy ----------
/** Changes whenever a bill, payment, stock line or anything in the log is written. Making a backup itself does not count. */
function fingerprint(db: DB): string {
  const last = (sql: string) => (db.prepare(sql).get() as { id: number } | undefined)?.id ?? 0;
  return [
    last("SELECT id FROM audit_log WHERE action NOT LIKE 'backup.%' ORDER BY id DESC LIMIT 1"),
    last("SELECT id FROM sales ORDER BY id DESC LIMIT 1"),
    last("SELECT id FROM stock_movements ORDER BY id DESC LIMIT 1"),
  ].join("-");
}

/** Makes a quick copy now if something changed since the last one. Returns the file name, or null when nothing was new. */
export function quickCopy(db: DB, now = new Date()): string | null {
  const print = fingerprint(db);
  if (print === getSetting(db, "backup_quick_print")) return null;
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  let stamp = `${localDate(now)}_${localTime(now).replace(":", "")}${String(now.getSeconds()).padStart(2, "0")}`;
  while (fs.existsSync(path.join(dir, `shop-quick-${stamp}.db`))) stamp += "b";
  const name = `shop-quick-${stamp}.db`;
  const file = path.join(dir, name);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  scrubBackupFile(file);
  setSetting(db, "backup_quick_print", print);
  setSetting(db, "backup_quick_at", now.toISOString());
  prune(dir, QUICK, KEEP_QUICK);
  return name;
}

export function isQuickCopyDue(db: DB, now = new Date()): boolean {
  if (!copySettings(db).hourly) return false;
  const last = getSetting(db, "backup_quick_at");
  // A clock that was set back must not stop the copies.
  return !last || Math.abs(now.getTime() - Date.parse(last)) >= HOUR;
}

/** Keeps the newest files of our own naming; anything else in the folder is never touched. */
function prune(dir: string, pattern: RegExp, keep: number) {
  const names = fs.readdirSync(dir).filter((f) => pattern.test(f)).sort((a, b) => (stampOf(a) < stampOf(b) ? 1 : -1));
  for (const f of names.slice(keep)) fs.rmSync(path.join(dir, f), { force: true });
}

// ---------- second folder ----------
export type SecondState = { dir: string; okAt: string | null; error: "away" | "full" | "other" | null };

export function secondState(db: DB): SecondState {
  return { dir: copySettings(db).dir, okAt: getSetting(db, "backup_second_ok"), error: getSetting(db, "backup_second_error") as SecondState["error"] };
}

/** The backups that belong in the second folder: the newest full ones (database and Excel) and all quick copies. */
function wanted(): string[] {
  if (!fs.existsSync(backupDir())) return [];
  const all = fs.readdirSync(backupDir()).sort((a, b) => (stampOf(a) < stampOf(b) ? 1 : -1));
  return [...all.filter((f) => FULL_DB.test(f)).slice(0, KEEP_SECOND), ...all.filter((f) => FULL_XLSX.test(f)).slice(0, KEEP_SECOND),
    ...all.filter((f) => QUICK.test(f)).slice(0, KEEP_QUICK)];
}

let running: Promise<SecondState> | null = null;

/** Puts what is missing in the second folder. When the USB is away nothing is lost: it is all copied once it is back. */
export function syncSecond(db: DB): Promise<SecondState> {
  running ??= sync(db).finally(() => { running = null; });
  return running;
}

async function sync(db: DB): Promise<SecondState> {
  const { dir } = copySettings(db);
  if (!dir) return secondState(db);
  let error: SecondState["error"] = null;
  try {
    await fs.promises.mkdir(dir, { recursive: true });
    for (const name of wanted()) {
      const from = path.join(backupDir(), name), to = path.join(dir, name);
      const size = (await fs.promises.stat(from)).size;
      if ((await fs.promises.stat(to).catch(() => null))?.size === size) continue;
      // Written under another name first, so a USB pulled out half way never leaves a broken file that looks good.
      const part = `${to}.part`;
      await fs.promises.copyFile(from, part);
      await fs.promises.rename(part, to);
    }
    prune(dir, FULL_DB, KEEP_SECOND);
    prune(dir, FULL_XLSX, KEEP_SECOND);
    prune(dir, QUICK, KEEP_QUICK);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    error = code === "ENOSPC" ? "full" : ["ENOENT", "ENODEV", "ENXIO", "EIO", "UNKNOWN"].includes(code ?? "") ? "away" : "other";
  }
  // The folder may have been changed in Settings while the files were being copied.
  if (copySettings(db).dir === dir) {
    if (!error) setSetting(db, "backup_second_ok", nowIso());
    if (error !== secondState(db).error) setSetting(db, "backup_second_error", error);
  }
  return secondState(db);
}

/** Whole days since the second folder last had everything; null when none is chosen or all is well today. */
export function secondLateDays(db: DB, now = new Date()): number | null {
  const s = secondState(db);
  if (!s.dir || !s.error) return null;
  const days = s.okAt ? Math.floor((now.getTime() - Date.parse(s.okAt)) / (24 * HOUR)) : 1;
  return days >= 1 ? days : null;
}

// ---------- when ----------
let lastSynced = "";

/** Called every minute by the server. */
export async function runCopies(db: DB, now = new Date()) {
  if (isQuickCopyDue(db, now)) quickCopy(db, now);
  // With nothing new, the USB is only looked at every ten minutes.
  const s = secondState(db);
  const key = `${s.dir}|${wanted().join()}`;
  if (key === lastSynced && !s.error && s.okAt && Math.abs(now.getTime() - Date.parse(s.okAt)) < HOUR / 6) return;
  if (!(await syncSecond(db)).error) lastSynced = key;
}

/** The software is being shut: one last copy, without waiting for anything (Windows gives only a few seconds). */
export function copyBeforeExit(db: DB) {
  if (!copySettings(db).hourly) return;
  const name = quickCopy(db);
  const { dir } = copySettings(db);
  if (name && dir && fs.existsSync(dir)) fs.copyFileSync(path.join(backupDir(), name), path.join(dir, name));
}

// ---------- finding and restoring ----------
export type CopyPlace = "pc" | "second";
export type CopyFile = { place: CopyPlace; name: string; quick: boolean; size: number; at: string };

const folderOf = (db: DB, place: CopyPlace) => (place === "pc" ? backupDir() : copySettings(db).dir);

/** Quick copies on this PC, and every backup in the second folder (also ones made by another PC, e.g. after a new PC). */
export function listCopies(db: DB, actor: Actor, place: CopyPlace): CopyFile[] {
  assertCan(actor.role, "backup.manage");
  const dir = folderOf(db, place);
  if (!dir || !fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => QUICK.test(f) || (place === "second" && FULL_DB.test(f)))
    .sort((a, b) => (stampOf(a) < stampOf(b) ? 1 : -1))
    .map((name) => {
      const m = /(\d{4}-\d{2}-\d{2})_(\d{2})(\d{2})/.exec(name)!;
      return { place, name, quick: QUICK.test(name), size: fs.statSync(path.join(dir, name)).size, at: new Date(`${m[1]}T${m[2]}:${m[3]}:00+05:00`).toISOString() };
    });
}

export function restoreCopy(db: DB, actor: Actor, input: { place: CopyPlace; name: string; password: string }): Promise<{ safetyBackup: string; check: BackupCheck }> {
  assertCan(actor.role, "backup.manage");
  // Only a file that is in the list can be chosen; a path is never taken from the request.
  const found = listCopies(db, actor, input.place === "second" ? "second" : "pc").find((c) => c.name === input.name);
  if (!found) throw new UserError("Backup nahi mila.");
  return restoreBackup(db, actor, { password: input.password }, fetch, { file: path.join(folderOf(db, found.place), found.name), label: found.name });
}
