import bcrypt from "bcryptjs";
import type { DB } from "../db";
import { audit } from "../db";
import { assertCan, type Role } from "../permissions";
import { nowIso } from "../time";
import { type Actor, UserError } from "./actor";
import { DEFAULT_CASHIER, DEFAULT_OWNER } from "../seed";

/** The starting passwords the software ships with. A login using one must choose a new password before anything else. */
export const DEFAULT_PASSWORDS: readonly string[] = [DEFAULT_OWNER.password, DEFAULT_CASHIER.password];
const isDefaultPassword = (pw: string) => DEFAULT_PASSWORDS.includes(pw);
const NOT_DEFAULT = "Shuru wala (default) password dobara nahi rakh sakte. Koi naya password chunein.";

// Login lockout: after LOGIN_MAX_FAILS wrong passwords for one login within LOGIN_LOCK_MINUTES, that login is locked
// until LOGIN_LOCK_MINUTES after the first of those wrong tries. Every try (also a refused one while locked) is recorded.
export const LOGIN_MAX_FAILS = 5;
export const LOGIN_LOCK_MINUTES = 15;
export const LOGIN_LOCKED = "Bohat dafa ghalat password. Ye login {min} minute ke liye band hai.";

const APPROVAL_LOCKED = "Bohat dafa ghalat password. Kuch der baad koshish karein ya Owner apne login se bill banaye.";

export type UserRow = { id: number; name: string; username: string; role: Role; active: number; language: string; created_at: string; has_pin: number };

export function listUsers(db: DB, actor: Actor): UserRow[] {
  assertCan(actor.role, "user.manage");
  return db.prepare("SELECT id, name, username, role, active, language, created_at, pin_hash IS NOT NULL AS has_pin FROM users ORDER BY id").all() as UserRow[];
}

export function createUser(db: DB, actor: Actor, input: { name: string; username: string; password: string; role: Role }) {
  assertCan(actor.role, "user.manage");
  if (!input.name?.trim() || !input.username?.trim()) throw new UserError("Naam aur username zaroori hain.");
  if (!["owner", "cashier"].includes(input.role)) throw new UserError("Role sahi nahi hai.");
  if ((input.password ?? "").length < 6) throw new UserError("Password kam az kam 6 huroof ka ho.");
  if (isDefaultPassword(input.password)) throw new UserError(NOT_DEFAULT);
  if (db.prepare("SELECT 1 FROM users WHERE username = ?").get(input.username.trim())) throw new UserError("Yeh username pehle se maujood hai.");
  const id = Number(db.prepare(
    "INSERT INTO users(name, username, password_hash, role, created_at) VALUES (?,?,?,?,?)",
  ).run(input.name.trim(), input.username.trim(), bcrypt.hashSync(input.password, 10), input.role, nowIso()).lastInsertRowid);
  audit(db, { userId: actor.id, action: "user.create", target: `user:${id}`, after: { username: input.username, role: input.role } });
  return id;
}

export function setUserActive(db: DB, actor: Actor, userId: number, active: boolean) {
  assertCan(actor.role, "user.manage");
  if (userId === actor.id && !active) throw new UserError("Aap apna account band nahi kar sakte.");
  if (!active) {
    const target = db.prepare("SELECT role FROM users WHERE id = ?").get(userId) as { role: Role } | undefined;
    const owners = (db.prepare("SELECT COUNT(*) AS c FROM users WHERE role='owner' AND active=1").get() as { c: number }).c;
    if (target?.role === "owner" && owners <= 1) throw new UserError("Kam az kam aik Owner active rehna chahiye.");
  }
  db.prepare("UPDATE users SET active = ? WHERE id = ?").run(active ? 1 : 0, userId);
  if (!active) db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  audit(db, { userId: actor.id, action: active ? "user.activate" : "user.deactivate", target: `user:${userId}` });
}

export function changePassword(db: DB, actor: Actor, current: string, next: string) {
  const row = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(actor.id) as { password_hash: string };
  if (!bcrypt.compareSync(current, row.password_hash)) throw new UserError("Purana password ghalat hai.");
  if ((next ?? "").length < 6) throw new UserError("Naya password kam az kam 6 huroof ka ho.");
  if (isDefaultPassword(next)) throw new UserError(NOT_DEFAULT);
  if (next === current) throw new UserError("Naya password purane se mukhtalif ho.");
  db.prepare("UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?").run(bcrypt.hashSync(next, 10), actor.id);
  // Other devices logged in with the old password are logged out.
  db.prepare("DELETE FROM sessions WHERE user_id = ?").run(actor.id);
  audit(db, { userId: actor.id, action: "user.change_password", target: `user:${actor.id}` });
}

/** The right password was typed: a PIN that stopped after wrong tries (services/pin.ts) can be used again. */
const pinWorksAgain = (db: DB, userId: number) => db.prepare("UPDATE users SET pin_fails = 0 WHERE id = ? AND pin_fails > 0").run(userId);

export function verifyLogin(db: DB, username: string, password: string): { id: number } | null {
  const name = username.trim();
  const u = db.prepare("SELECT id, password_hash, active FROM users WHERE username = ?").get(name) as
    { id: number; password_hash: string; active: number } | undefined;
  const record = (ok: boolean, blocked: boolean) =>
    db.prepare("INSERT INTO login_attempts(created_at, username, user_id, success, blocked) VALUES (?,?,?,?,?)")
      .run(nowIso(), name.slice(0, 60), u?.id ?? null, ok ? 1 : 0, blocked ? 1 : 0);
  // Locked: the password is not even checked, but the try is still recorded.
  if (loginLockedUntil(db, name, u?.id ?? null)) {
    record(false, true);
    return null;
  }
  let ok = false;
  if (!u || !u.active) bcrypt.compareSync(password, "$2b$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv");
  else ok = bcrypt.compareSync(password, u.password_hash);
  // SRS US-01: every login try is recorded (the password itself is never saved).
  record(ok, false);
  // Still on a starting password (e.g. a database made before this check): must choose a new one first.
  if (ok && u && isDefaultPassword(password)) db.prepare("UPDATE users SET must_change_password = 1 WHERE id = ?").run(u.id);
  if (ok && u) pinWorksAgain(db, u.id);
  return ok && u ? { id: u.id } : null;
}

/**
 * When the login is locked after too many wrong passwords: the time it opens again (ISO), else null.
 * Counts wrong tries by this username (and, for a known login, also wrong screen-unlock tries) since the last
 * successful login or the Owner's password reset, within the last LOGIN_LOCK_MINUTES.
 */
export function loginLockedUntil(db: DB, username: string, userId: number | null, now = new Date()): string | null {
  const windowStart = new Date(now.getTime() - LOGIN_LOCK_MINUTES * 60_000).toISOString();
  const lastOk = (db.prepare(
    "SELECT MAX(created_at) AS t FROM login_attempts WHERE success = 1 AND (username = ? OR (? IS NOT NULL AND user_id = ?))",
  ).get(username, userId, userId) as { t: string | null }).t;
  const reset = userId == null ? null
    : (db.prepare("SELECT lock_reset_at AS t FROM users WHERE id = ?").get(userId) as { t: string | null } | undefined)?.t ?? null;
  const since = [windowStart, lastOk, reset].filter((x): x is string => !!x).sort().at(-1)!;
  const fails = db.prepare(
    `SELECT created_at FROM login_attempts WHERE success = 0 AND blocked = 0 AND created_at > ?
       AND (username = ? OR (? IS NOT NULL AND user_id = ?)) ORDER BY id DESC LIMIT ?`,
  ).all(since, username, userId, userId, LOGIN_MAX_FAILS) as { created_at: string }[];
  if (fails.length < LOGIN_MAX_FAILS) return null;
  const first = fails[fails.length - 1].created_at;
  return new Date(Date.parse(first) + LOGIN_LOCK_MINUTES * 60_000).toISOString();
}

/** Whether this login must choose a new password before using the software (starting accounts / starting password). */
export function mustChangePassword(db: DB, userId: number): boolean {
  return !!(db.prepare("SELECT must_change_password AS m FROM users WHERE id = ?").get(userId) as { m: number } | undefined)?.m;
}

/** Checks the password of the user who is already logged in (used to unlock the screen). */
export function checkOwnPassword(db: DB, actor: Actor, password: string): boolean {
  const u = db.prepare("SELECT username, password_hash FROM users WHERE id = ? AND active = 1").get(actor.id) as { username: string; password_hash: string } | undefined;
  // The same lockout as the login page: too many wrong tries and the password is not checked any more for a while.
  const locked = !!u && !!loginLockedUntil(db, u.username, actor.id);
  const ok = !!u && !locked && bcrypt.compareSync(password, u.password_hash);
  if (ok) pinWorksAgain(db, actor.id);
  else {
    db.prepare("INSERT INTO login_attempts(created_at, username, user_id, success, blocked) VALUES (?,?,?,0,?)")
      .run(nowIso(), `(unlock) ${actor.name}`.slice(0, 60), actor.id, locked ? 1 : 0);
  }
  return ok;
}

/**
 * An Owner approves something on a Cashier's screen by typing their own password there. Any active Owner's password
 * works. Wrong tries are recorded and locked like the login page, counted per Cashier, so the Owner's own login stays open.
 * Call it outside a transaction: a wrong try must stay recorded.
 */
export function ownerApproval(db: DB, actor: Actor, password: string): Actor {
  const key = `(approval) ${actor.id} ${actor.name}`.slice(0, 60);
  const record = (ok: boolean, blocked: boolean) =>
    db.prepare("INSERT INTO login_attempts(created_at, username, user_id, success, blocked) VALUES (?,?,NULL,?,?)")
      .run(nowIso(), key, ok ? 1 : 0, blocked ? 1 : 0);
  if (loginLockedUntil(db, key, null)) {
    record(false, true);
    throw new UserError(APPROVAL_LOCKED, "APPROVAL_WRONG");
  }
  // An Owner still on the starting password cannot approve: everybody knows that password.
  const owners = db.prepare("SELECT id, name, role, password_hash FROM users WHERE role = 'owner' AND active = 1 AND must_change_password = 0").all() as
    (Actor & { password_hash: string })[];
  const owner = isDefaultPassword(password) ? undefined : owners.find((o) => bcrypt.compareSync(password, o.password_hash));
  record(!!owner, false);
  if (!owner) throw new UserError("Owner ka password ghalat hai.", "APPROVAL_WRONG");
  return { id: owner.id, name: owner.name, role: owner.role };
}

export type LoginAttempt = { id: number; created_at: string; username: string; success: number; blocked: number };

/** Recent wrong-password attempts, newest first. Owner only. */
export function listFailedLogins(db: DB, actor: Actor, limit = 30): LoginAttempt[] {
  assertCan(actor.role, "user.manage");
  return db.prepare("SELECT id, created_at, username, success, blocked FROM login_attempts WHERE success = 0 ORDER BY id DESC LIMIT ?")
    .all(limit) as LoginAttempt[];
}

/** Owner sets a new password for another login (e.g. the Cashier forgot it). The person is logged out everywhere. */
export function setUserPassword(db: DB, actor: Actor, userId: number, next: string) {
  assertCan(actor.role, "user.manage");
  if ((next ?? "").length < 6) throw new UserError("Naya password kam az kam 6 huroof ka ho.");
  if (isDefaultPassword(next)) throw new UserError(NOT_DEFAULT);
  const target = db.prepare("SELECT id FROM users WHERE id = ?").get(userId);
  if (!target) throw new UserError("User nahi mila.");
  // The old PIN may be known to others too: the Owner gives a new one.
  // A new password from the Owner also opens a login that was locked after wrong passwords.
  db.prepare("UPDATE users SET password_hash = ?, must_change_password = 0, pin_hash = NULL, pin_fails = 0, lock_reset_at = ? WHERE id = ?").run(bcrypt.hashSync(next, 10), nowIso(), userId);
  if (userId !== actor.id) db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  audit(db, { userId: actor.id, action: "user.set_password", target: `user:${userId}` });
}

/** Active logins that still use a starting password (DEFAULT_PASSWORDS), so the Owner can be reminded. */
export function usersWithDefaultPassword(db: DB, actor: Actor): { id: number; name: string; username: string; role: Role }[] {
  assertCan(actor.role, "user.manage");
  const rows = db.prepare("SELECT id, name, username, role, password_hash FROM users WHERE active = 1").all() as
    { id: number; name: string; username: string; role: Role; password_hash: string }[];
  return rows.filter((u) => DEFAULT_PASSWORDS.some((p) => bcrypt.compareSync(p, u.password_hash)))
    .map(({ id, name, username, role }) => ({ id, name, username, role }));
}
