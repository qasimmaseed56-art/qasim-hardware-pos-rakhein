import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import type { DB } from "../db";
import { audit, replaceDatabaseFile } from "../db";
import { Drive, DriveError, googleConfig, type DriveFile, type Fetch } from "../gdrive";
import { assertCan } from "../permissions";
import { localDate, localTime, nowIso } from "../time";
import { buildXlsx } from "../xlsx";
import { CASHIER_RULES_KEY } from "./cashier-rules";
import { SHOP_KEY } from "./shop-profile";
import { type Actor, UserError } from "./actor";
import { shopSheets } from "./excel";
import { checkOwnPassword } from "./users";

// New SRS section 6.2: backup = the database file (full restore) + the Excel sheets (for viewing),
// kept with their date on the shop PC and sent to the owner's Google Drive.
//   DT-01 automatic once a day at the owner's time      DT-02 one-click backup and Excel download
//   DT-03 every backup kept with its date               DT-04 restore from a backup (also from Google Drive)
//   DT-05 no internet: billing goes on, the backup is sent when the internet returns

export type BackupKind = "manual" | "auto" | "before_restore";
export type BackupRow = {
  id: number; created_at: string; local_date: string; kind: BackupKind; db_file: string; xlsx_file: string;
  db_size: number; xlsx_size: number; drive_status: "off" | "pending" | "uploaded" | "failed";
  drive_db_id: string | null; drive_xlsx_id: string | null; drive_error: string | null; drive_attempts: number;
  uploaded_at: string | null; local_deleted: number; user_id: number | null;
};

/** How many backups stay on the shop PC once they are safely on Google Drive (older ones are only on Drive). */
export const KEEP_LOCAL = 30;
export const DEFAULT_BACKUP_TIME = "21:30";
const RETRY_MINUTES = 5;

export function backupDir(): string {
  return process.env.BACKUP_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), "backups");
}

// ---------- settings ----------
export function getSetting(db: DB, key: string): string | null {
  return (db.prepare("SELECT value FROM app_settings WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? null;
}

export function setSetting(db: DB, key: string, value: string | null) {
  if (value === null) db.prepare("DELETE FROM app_settings WHERE key = ?").run(key);
  else db.prepare("INSERT INTO app_settings(key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
    .run(key, value, nowIso());
}

export type BackupSettings = { auto: boolean; time: string };

export function backupSettings(db: DB): BackupSettings {
  return { auto: getSetting(db, "backup_auto") !== "0", time: getSetting(db, "backup_time") ?? DEFAULT_BACKUP_TIME };
}

export function saveBackupSettings(db: DB, actor: Actor, input: { auto: boolean; time: string }) {
  assertCan(actor.role, "backup.manage");
  const time = input.time.trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new UserError("Backup ka waqt sahi nahi hai.");
  const before = backupSettings(db);
  setSetting(db, "backup_auto", input.auto ? "1" : "0");
  setSetting(db, "backup_time", time);
  audit(db, { userId: actor.id, action: "backup.settings", before, after: { auto: input.auto, time } });
}

// ---------- Google Drive connection ----------
export type DriveState = { configured: boolean; connected: boolean; email: string | null; error: string | null; folderId: string | null };

export function driveState(db: DB): DriveState {
  return {
    configured: !!googleConfig(),
    connected: !!getSetting(db, "drive_refresh_token"),
    email: getSetting(db, "drive_email"),
    error: getSetting(db, "drive_error"),
    folderId: getSetting(db, "drive_folder_id"),
  };
}

export function saveDriveConnection(db: DB, actor: Actor, refreshToken: string, email: string | null) {
  assertCan(actor.role, "backup.manage");
  db.transaction(() => {
    setSetting(db, "drive_refresh_token", refreshToken);
    setSetting(db, "drive_email", email);
    setSetting(db, "drive_error", null);
    setSetting(db, "drive_last_try", null);
    // Backups made while Drive was off are sent now too.
    db.prepare("UPDATE backups SET drive_status='pending', drive_error=NULL WHERE drive_status IN ('off','failed') AND local_deleted = 0").run();
    audit(db, { userId: actor.id, action: "backup.drive_connect", after: { email } });
  })();
}

export function disconnectDrive(db: DB, actor: Actor) {
  assertCan(actor.role, "backup.manage");
  db.transaction(() => {
    const email = getSetting(db, "drive_email");
    for (const k of ["drive_refresh_token", "drive_email", "drive_error", "drive_last_try"]) setSetting(db, k, null);
    db.prepare("UPDATE backups SET drive_status='off' WHERE drive_status IN ('pending','failed')").run();
    audit(db, { userId: actor.id, action: "backup.drive_disconnect", before: { email } });
  })();
}

function driveClient(db: DB, f: Fetch): Drive | null {
  const cfg = googleConfig();
  const token = getSetting(db, "drive_refresh_token");
  return cfg && token ? new Drive(f, cfg, token) : null;
}

// ---------- making a backup ----------
/**
 * Settings that are credentials of this PC and never go into a backup (security, 17 Dec 2026).
 * Any setting whose name contains "token", "secret" or "password" is left out as well.
 */
export const SECRET_SETTING_KEYS = ["drive_refresh_token"] as const;

/**
 * Takes login sessions and Google Drive credentials out of a backup copy. `secure_delete` and VACUUM make sure
 * the removed values are not left behind in free space inside the file. Exported for the command-line backup too.
 */
export function scrubBackupFile(file: string) {
  const b = new DatabaseSync(file);
  try {
    b.exec("PRAGMA secure_delete = ON");
    const tables = new Set((b.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name));
    if (tables.has("sessions")) b.exec("DELETE FROM sessions");
    if (tables.has("app_settings")) {
      b.prepare(
        `DELETE FROM app_settings WHERE key IN (${SECRET_SETTING_KEYS.map(() => "?").join(",")})
           OR lower(key) LIKE '%token%' OR lower(key) LIKE '%secret%' OR lower(key) LIKE '%password%'`,
      ).run(...SECRET_SETTING_KEYS);
    }
    b.exec("VACUUM");
  } finally {
    b.close();
  }
}

function stampNow(d = new Date()) {
  return `${localDate(d)}_${localTime(d).replace(":", "")}${String(d.getSeconds()).padStart(2, "0")}`;
}

/**
 * Makes a backup now: a full copy of the database (safe while the shop is working) and the Excel sheets.
 * `actor` is null for the automatic daily backup.
 */
export function createBackup(db: DB, actor: Actor | null, kind: BackupKind = "manual"): BackupRow {
  if (actor) assertCan(actor.role, "backup.manage");
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  let stamp = stampNow();
  while (fs.existsSync(path.join(dir, `shop-${stamp}.db`))) stamp += "b";
  const dbFile = `shop-${stamp}.db`;
  const xlsxFile = `meezan-hardware-${stamp}.xlsx`;
  const dbPath = path.join(dir, dbFile);
  // VACUUM INTO writes a clean, consistent copy even while bills are being saved.
  db.exec(`VACUUM INTO '${dbPath.replace(/'/g, "''")}'`);
  // A backup never carries login sessions or the Google Drive sign-in (security, 17 Dec 2026).
  scrubBackupFile(dbPath);
  const xlsx = buildXlsx(shopSheets(db));
  fs.writeFileSync(path.join(dir, xlsxFile), xlsx);
  const status = driveState(db).connected ? "pending" : "off";
  const id = Number(db.prepare(
    `INSERT INTO backups(created_at, local_date, kind, db_file, xlsx_file, db_size, xlsx_size, drive_status, user_id)
     VALUES (?,?,?,?,?,?,?,?,?)`,
  ).run(nowIso(), localDate(), kind, dbFile, xlsxFile, fs.statSync(dbPath).size, xlsx.length, status, actor?.id ?? null).lastInsertRowid);
  audit(db, { userId: actor?.id ?? null, action: `backup.${kind}`, target: `backup:${id}`, after: { dbFile, xlsxFile } });
  return getBackup(db, id)!;
}

export function getBackup(db: DB, id: number): BackupRow | null {
  return (db.prepare("SELECT * FROM backups WHERE id = ?").get(id) as BackupRow | undefined) ?? null;
}

export type BackupListRow = BackupRow & { user_name: string | null; on_this_pc: boolean };

export function listBackups(db: DB, actor: Actor, limit = 60): BackupListRow[] {
  assertCan(actor.role, "backup.manage");
  const rows = db.prepare(
    "SELECT b.*, u.name AS user_name FROM backups b LEFT JOIN users u ON u.id = b.user_id ORDER BY b.id DESC LIMIT ?",
  ).all(limit) as (BackupRow & { user_name: string | null })[];
  return rows.map((r) => ({ ...r, on_this_pc: !r.local_deleted && fs.existsSync(path.join(backupDir(), r.db_file)) }));
}

/** Path of a backup's file on this PC, only if it is really there. File names come from the database, never from the request. */
export function backupFilePath(row: BackupRow, which: "db" | "xlsx"): string | null {
  const p = path.join(backupDir(), which === "db" ? row.db_file : row.xlsx_file);
  return !row.local_deleted && fs.existsSync(p) ? p : null;
}

// ---------- sending to Google Drive ----------
export type UploadResult = { uploaded: number; failed: number; waiting: number; error?: string };

const isNetworkProblem = (e: unknown) =>
  e instanceof TypeError || (e instanceof Error && /fetch failed|ENOTFOUND|ECONNRE|ETIMEDOUT|EAI_AGAIN|network/i.test(e.message + String((e as { cause?: unknown }).cause ?? "")));

/** Sends every waiting backup to Drive. Without internet it stops and tries again later (DT-05). */
export async function uploadPending(db: DB, f: Fetch = fetch): Promise<UploadResult> {
  const drive = driveClient(db, f);
  const result: UploadResult = { uploaded: 0, failed: 0, waiting: 0 };
  if (!drive) return result;
  setSetting(db, "drive_last_try", nowIso());
  const rows = db.prepare("SELECT * FROM backups WHERE drive_status = 'pending' ORDER BY id").all() as BackupRow[];
  if (!rows.length) return result;
  let folder: string;
  try {
    folder = await drive.ensureFolder(getSetting(db, "drive_folder_id"));
    setSetting(db, "drive_folder_id", folder);
  } catch (e) {
    const msg = noteDriveProblem(db, e);
    db.prepare("UPDATE backups SET drive_error=?, drive_attempts=drive_attempts+1 WHERE drive_status='pending'").run(msg);
    return { ...result, waiting: rows.length, error: msg };
  }
  for (const r of rows) {
    const dbPath = backupFilePath(r, "db");
    const xlsxPath = backupFilePath(r, "xlsx");
    if (!dbPath || !xlsxPath) {
      db.prepare("UPDATE backups SET drive_status='failed', drive_error=? WHERE id=?").run("Backup file is not on this PC", r.id);
      result.failed++;
      continue;
    }
    try {
      const dbId = r.drive_db_id ?? await drive.upload(folder, r.db_file, "application/x-sqlite3", fs.readFileSync(dbPath));
      db.prepare("UPDATE backups SET drive_db_id=? WHERE id=?").run(dbId, r.id);
      const xId = r.drive_xlsx_id ?? await drive.upload(folder, r.xlsx_file, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", fs.readFileSync(xlsxPath));
      db.prepare("UPDATE backups SET drive_xlsx_id=?, drive_status='uploaded', drive_error=NULL, uploaded_at=?, drive_attempts=drive_attempts+1 WHERE id=?")
        .run(xId, nowIso(), r.id);
      result.uploaded++;
    } catch (e) {
      const msg = noteDriveProblem(db, e);
      db.prepare("UPDATE backups SET drive_error=?, drive_attempts=drive_attempts+1 WHERE id=?").run(msg, r.id);
      result.waiting = rows.length - result.uploaded - result.failed;
      result.error = msg;
      break; // no internet or no access: try all of them again later
    }
  }
  if (!result.error) setSetting(db, "drive_error", null);
  pruneLocal(db);
  return result;
}

function noteDriveProblem(db: DB, e: unknown): string {
  const msg = isNetworkProblem(e) ? "No internet" : e instanceof Error ? e.message.slice(0, 300) : String(e);
  if (e instanceof DriveError && e.authProblem) setSetting(db, "drive_error", `auth: ${msg}`);
  else setSetting(db, "drive_error", msg);
  return msg;
}

/** Keeps the newest KEEP_LOCAL backups on the PC; older ones are deleted here only when they are safely on Drive. */
export function pruneLocal(db: DB) {
  const old = db.prepare(
    `SELECT * FROM backups WHERE local_deleted = 0 AND drive_status = 'uploaded' AND id NOT IN (SELECT id FROM backups ORDER BY id DESC LIMIT ?)`,
  ).all(KEEP_LOCAL) as BackupRow[];
  for (const r of old) {
    for (const f of [r.db_file, r.xlsx_file]) fs.rmSync(path.join(backupDir(), f), { force: true });
    db.prepare("UPDATE backups SET local_deleted = 1 WHERE id = ?").run(r.id);
  }
}

export async function listDriveBackups(db: DB, actor: Actor, f: Fetch = fetch): Promise<DriveFile[]> {
  assertCan(actor.role, "backup.manage");
  const drive = driveClient(db, f);
  if (!drive) throw new UserError("Google Drive jura hua nahi hai.");
  try {
    const folder = await drive.ensureFolder(getSetting(db, "drive_folder_id"));
    setSetting(db, "drive_folder_id", folder);
    return (await drive.list(folder)).filter((x) => x.name.endsWith(".db"));
  } catch (e) {
    throw new UserError(isNetworkProblem(e) ? "Internet nahi hai. Baad mein koshish karein." : `Google Drive: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// ---------- automatic daily backup (DT-01) ----------
export function isBackupDue(db: DB, now = new Date()): boolean {
  const s = backupSettings(db);
  if (!s.auto || localTime(now) < s.time) return false;
  return !db.prepare("SELECT 1 FROM backups WHERE kind = 'auto' AND local_date = ?").get(localDate(now));
}

const g = globalThis as unknown as { __qhBackupBusy?: boolean };

/** Called every minute by the server: makes the daily backup when it is time, and retries Drive uploads. */
export async function runScheduledWork(db: DB, f: Fetch = fetch, now = new Date()): Promise<void> {
  if (g.__qhBackupBusy) return;
  g.__qhBackupBusy = true;
  try {
    if (isBackupDue(db, now)) createBackup(db, null, "auto");
    if (!driveState(db).connected) return;
    // A new backup is sent at once; after a failure (e.g. no internet) it is tried again every few minutes.
    const fresh = db.prepare("SELECT 1 FROM backups WHERE drive_status = 'pending' AND drive_attempts = 0 LIMIT 1").get();
    const waiting = db.prepare("SELECT 1 FROM backups WHERE drive_status = 'pending' LIMIT 1").get();
    const last = getSetting(db, "drive_last_try");
    const rested = !last || now.getTime() - Date.parse(last) >= RETRY_MINUTES * 60_000;
    if (!fresh && !(waiting && rested)) return;
    await uploadPending(db, f);
  } finally {
    g.__qhBackupBusy = false;
  }
}

// ---------- restore (DT-04) ----------
export type BackupCheck = { products: number; sales: number; customers: number; lastBill: string | null; lastBillDate: string | null };

/** Opens a backup file read-only and checks it is a complete, undamaged shop database. */
export function checkBackupFile(file: string): BackupCheck {
  let src: DatabaseSync | null = null;
  try {
    src = new DatabaseSync(file, { readOnly: true });
    const ok = (src.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check;
    if (ok !== "ok") throw new UserError("Backup file kharab hai.");
    const tables = new Set((src.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name));
    for (const t of ["users", "products", "sales", "customers", "payments"]) if (!tables.has(t)) throw new UserError("Ye dukaan ka backup file nahi hai.");
    const owner = src.prepare("SELECT 1 FROM users WHERE role = 'owner' AND active = 1").get();
    if (!owner) throw new UserError("Backup mein koi Owner login nahi hai.");
    const n = (sql: string) => (src!.prepare(sql).get() as { n: number }).n;
    const last = src.prepare("SELECT bill_no, local_date FROM sales ORDER BY id DESC LIMIT 1").get() as { bill_no: string; local_date: string } | undefined;
    return {
      products: n("SELECT COUNT(*) AS n FROM products"), sales: n("SELECT COUNT(*) AS n FROM sales"), customers: n("SELECT COUNT(*) AS n FROM customers"),
      lastBill: last?.bill_no ?? null, lastBillDate: last?.local_date ?? null,
    };
  } catch (e) {
    if (e instanceof UserError) throw e;
    throw new UserError("Ye dukaan ka backup file nahi hai.");
  } finally {
    try { src?.close(); } catch { /* ignore */ }
  }
}

/**
 * Puts a backup back as the shop's data. The Owner types their password; a safety backup of the current data
 * is made first, so a restore can itself be undone. Everyone has to log in again afterwards.
 */
export async function restoreBackup(
  db: DB, actor: Actor, input: { backupId?: number; driveFileId?: string; password: string }, f: Fetch = fetch,
  /** A backup file found by the server itself (services/backup-copies.ts). Never filled from the request. */
  copy?: { file: string; label: string },
): Promise<{ safetyBackup: string; check: BackupCheck }> {
  assertCan(actor.role, "backup.manage");
  if (!checkOwnPassword(db, actor, input.password ?? "")) throw new UserError("Password ghalat hai.");
  let file: string | null = null;
  let label: string;
  if (copy) {
    ({ file, label } = copy);
  } else if (input.backupId) {
    const row = getBackup(db, input.backupId);
    if (!row) throw new UserError("Backup nahi mila.");
    file = backupFilePath(row, "db");
    if (!file) throw new UserError("Ye backup is computer par nahi hai. Google Drive wali list se restore karein.");
    label = row.db_file;
  } else if (input.driveFileId) {
    const drive = driveClient(db, f);
    if (!drive) throw new UserError("Google Drive jura hua nahi hai.");
    const safeId = input.driveFileId.replace(/[^A-Za-z0-9_-]/g, "");
    if (!safeId) throw new UserError("Backup nahi mila.");
    let data: Buffer;
    try { data = await drive.download(safeId); } catch (e) {
      throw new UserError(isNetworkProblem(e) ? "Internet nahi hai. Baad mein koshish karein." : `Google Drive: ${e instanceof Error ? e.message : String(e)}`);
    }
    fs.mkdirSync(backupDir(), { recursive: true });
    file = path.join(backupDir(), `from-drive-${safeId}.db`);
    fs.writeFileSync(file, data);
    label = `Google Drive ${safeId}`;
  } else {
    throw new UserError("Backup chunein.");
  }
  const check = checkBackupFile(file);
  const safety = createBackup(db, actor, "before_restore");
  // The backup list and the backup / Google Drive settings belong to this PC, not to the shop data:
  // they are kept as they are now, so every backup (also the safety copy) can still be found and restored.
  const keepBackups = db.prepare("SELECT * FROM backups ORDER BY id").all() as BackupRow[];
  const keepSettings = db.prepare("SELECT key, value, updated_at FROM app_settings").all() as { key: string; value: string; updated_at: string }[];
  const restored = replaceDatabaseFile(file);
  // The shop's own details and its rules for the Cashier come from the backup when this PC has none (e.g. a new PC).
  const shopRules = restored.prepare("SELECT key, value, updated_at FROM app_settings WHERE key IN (?,?)").all(CASHIER_RULES_KEY, SHOP_KEY) as typeof keepSettings;
  keepSettings.push(...shopRules.filter((r) => !keepSettings.some((k) => k.key === r.key)));
  restored.transaction(() => {
    restored.exec("DELETE FROM backups; DELETE FROM app_settings; DELETE FROM sessions");
    const ins = restored.prepare(
      `INSERT INTO backups(id, created_at, local_date, kind, db_file, xlsx_file, db_size, xlsx_size, drive_status, drive_db_id, drive_xlsx_id,
                           drive_error, drive_attempts, uploaded_at, local_deleted, user_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)`,
    );
    for (const b of keepBackups) {
      ins.run(b.id, b.created_at, b.local_date, b.kind, b.db_file, b.xlsx_file, b.db_size, b.xlsx_size, b.drive_status, b.drive_db_id, b.drive_xlsx_id,
        b.drive_error, b.drive_attempts, b.uploaded_at, b.local_deleted);
    }
    const set = restored.prepare("INSERT INTO app_settings(key, value, updated_at) VALUES (?,?,?)");
    for (const k of keepSettings) set.run(k.key, k.value, k.updated_at);
  })();
  audit(restored, { userId: null, action: "backup.restore", reason: `Restored by ${actor.name}`, after: { from: label, safetyBackup: safety.db_file, ...check } });
  if (input.driveFileId) fs.rmSync(file, { force: true });
  return { safetyBackup: safety.db_file, check };
}
