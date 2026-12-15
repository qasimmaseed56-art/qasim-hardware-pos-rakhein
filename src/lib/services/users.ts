import bcrypt from "bcryptjs";
import type { DB } from "../db";
import { audit } from "../db";
import { assertCan, type Role } from "../permissions";
import { nowIso } from "../time";
import { type Actor, UserError } from "./actor";

export type UserRow = { id: number; name: string; username: string; role: Role; active: number; language: string; created_at: string };

export function listUsers(db: DB, actor: Actor): UserRow[] {
  assertCan(actor.role, "user.manage");
  return db.prepare("SELECT id, name, username, role, active, language, created_at FROM users ORDER BY id").all() as UserRow[];
}

export function createUser(db: DB, actor: Actor, input: { name: string; username: string; password: string; role: Role }) {
  assertCan(actor.role, "user.manage");
  if (!input.name?.trim() || !input.username?.trim()) throw new UserError("Naam aur username zaroori hain.");
  if (!["owner", "cashier"].includes(input.role)) throw new UserError("Role sahi nahi hai.");
  if ((input.password ?? "").length < 6) throw new UserError("Password kam az kam 6 huroof ka ho.");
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
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(bcrypt.hashSync(next, 10), actor.id);
  audit(db, { userId: actor.id, action: "user.change_password", target: `user:${actor.id}` });
}

export function verifyLogin(db: DB, username: string, password: string): { id: number } | null {
  const name = username.trim();
  const u = db.prepare("SELECT id, password_hash, active FROM users WHERE username = ?").get(name) as
    { id: number; password_hash: string; active: number } | undefined;
  let ok = false;
  if (!u || !u.active) bcrypt.compareSync(password, "$2b$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv");
  else ok = bcrypt.compareSync(password, u.password_hash);
  // SRS US-01: every login try is recorded (the password itself is never saved).
  db.prepare("INSERT INTO login_attempts(created_at, username, user_id, success) VALUES (?,?,?,?)")
    .run(nowIso(), name.slice(0, 60), u?.id ?? null, ok ? 1 : 0);
  return ok && u ? { id: u.id } : null;
}

/** Checks the password of the user who is already logged in (used to unlock the screen). */
export function checkOwnPassword(db: DB, actor: Actor, password: string): boolean {
  const u = db.prepare("SELECT password_hash FROM users WHERE id = ? AND active = 1").get(actor.id) as { password_hash: string } | undefined;
  const ok = !!u && bcrypt.compareSync(password, u.password_hash);
  if (!ok) {
    db.prepare("INSERT INTO login_attempts(created_at, username, user_id, success) VALUES (?,?,?,0)")
      .run(nowIso(), `(unlock) ${actor.name}`.slice(0, 60), actor.id);
  }
  return ok;
}

export type LoginAttempt = { id: number; created_at: string; username: string; success: number };

/** Recent wrong-password attempts, newest first. Owner only. */
export function listFailedLogins(db: DB, actor: Actor, limit = 30): LoginAttempt[] {
  assertCan(actor.role, "user.manage");
  return db.prepare("SELECT id, created_at, username, success FROM login_attempts WHERE success = 0 ORDER BY id DESC LIMIT ?")
    .all(limit) as LoginAttempt[];
}

/** Owner sets a new password for another login (e.g. the Cashier forgot it). The person is logged out everywhere. */
export function setUserPassword(db: DB, actor: Actor, userId: number, next: string) {
  assertCan(actor.role, "user.manage");
  if ((next ?? "").length < 6) throw new UserError("Naya password kam az kam 6 huroof ka ho.");
  const target = db.prepare("SELECT id FROM users WHERE id = ?").get(userId);
  if (!target) throw new UserError("User nahi mila.");
  db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(bcrypt.hashSync(next, 10), userId);
  if (userId !== actor.id) db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  audit(db, { userId: actor.id, action: "user.set_password", target: `user:${userId}` });
}

/** Active logins that still use the starting password (owner123 / cashier123), so the Owner can be reminded. */
export function usersWithDefaultPassword(db: DB, actor: Actor): { id: number; name: string; username: string; role: Role }[] {
  assertCan(actor.role, "user.manage");
  const rows = db.prepare("SELECT id, name, username, role, password_hash FROM users WHERE active = 1").all() as
    { id: number; name: string; username: string; role: Role; password_hash: string }[];
  const defaults = ["owner123", "cashier123"];
  return rows.filter((u) => defaults.some((p) => bcrypt.compareSync(p, u.password_hash)))
    .map(({ id, name, username, role }) => ({ id, name, username, role }));
}
