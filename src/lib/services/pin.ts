import bcrypt from "bcryptjs";
import { audit, type DB } from "../db";
import { assertCan, type Role } from "../permissions";
import { nowIso } from "../time";
import { type Actor, UserError } from "./actor";
import { checkOwnPassword } from "./users";

// A 4-digit PIN instead of the password, for the login screen and the screen lock at the counter. The Owner gives it.
// Four digits are easy to guess, so after PIN_MAX_FAILS wrong tries the PIN stops working until that login has used its
// password again; waiting does not help. A login that must still choose its own password cannot use a PIN, and the Owner's
// approval on a Cashier's screen always needs the password.

export const PIN_MAX_FAILS = 5;
export const PIN_WRONG = "PIN ghalat hai.";
export const PIN_STOPPED = "Bohat dafa ghalat PIN. Ab password se login karein.";
const PIN = /^\d{4}$/;

/** 0000, 1234, 9876 and the like: the first ones anybody tries. */
function tooEasy(pin: string) {
  const step = [1, 2, 3].map((i) => Number(pin[i]) - Number(pin[i - 1]));
  return step.every((s) => s === step[0]) && Math.abs(step[0]) <= 1;
}

/** Gives a login a PIN, or takes it away (null). The Owner types their own password, so an open screen is not enough. */
export function setPin(db: DB, actor: Actor, userId: number, pin: string | null, password: string) {
  assertCan(actor.role, "user.manage");
  if (pin !== null && !PIN.test(pin)) throw new UserError("PIN 4 hindson ka likhein.");
  if (pin !== null && tooEasy(pin)) throw new UserError("Ye PIN bohat aasan hai. Koi aur chunein.");
  if (!db.prepare("SELECT 1 FROM users WHERE id = ?").get(userId)) throw new UserError("User nahi mila.");
  if (!checkOwnPassword(db, actor, password)) throw new UserError("Password ghalat hai.");
  db.prepare("UPDATE users SET pin_hash = ?, pin_fails = 0 WHERE id = ?").run(pin === null ? null : bcrypt.hashSync(pin, 10), userId);
  audit(db, { userId: actor.id, action: pin === null ? "user.remove_pin" : "user.set_pin", target: `user:${userId}` });
}

/** Checks a PIN. Every try is recorded beside the password tries, but never locks the password. */
export function checkPin(db: DB, userId: number, pin: string): { ok: true; id: number } | { ok: false; stopped: boolean } {
  const u = db.prepare("SELECT id, name, pin_hash, pin_fails FROM users WHERE id = ? AND active = 1 AND must_change_password = 0").get(userId) as
    { id: number; name: string; pin_hash: string | null; pin_fails: number } | undefined;
  if (!u?.pin_hash) return { ok: false, stopped: false };
  const stopped = u.pin_fails >= PIN_MAX_FAILS;
  const ok = !stopped && PIN.test(pin) && bcrypt.compareSync(pin, u.pin_hash);
  db.prepare("INSERT INTO login_attempts(created_at, username, user_id, success, blocked) VALUES (?,?,NULL,?,?)")
    .run(nowIso(), `(pin) ${u.name}`.slice(0, 60), ok ? 1 : 0, stopped ? 1 : 0);
  if (stopped) return { ok: false, stopped };
  db.prepare("UPDATE users SET pin_fails = ? WHERE id = ?").run(ok ? 0 : u.pin_fails + 1, u.id);
  return ok ? { ok, id: u.id } : { ok, stopped: u.pin_fails + 1 >= PIN_MAX_FAILS };
}

export type LoginChoice = { id: number; name: string; username: string; role: Role; pin: boolean };

/**
 * Who can be picked on the login screen: the first login of each role, and every login that has a PIN.
 * `pin` is false while the PIN has stopped working.
 */
export function loginChoices(db: DB): LoginChoice[] {
  const rows = db.prepare(
    "SELECT id, name, username, role, pin_hash IS NOT NULL AND must_change_password = 0 AS has, pin_fails FROM users WHERE active = 1 ORDER BY role = 'cashier', id",
  ).all() as { id: number; name: string; username: string; role: Role; has: number; pin_fails: number }[];
  return rows
    .filter((r) => r.has || rows.find((x) => x.role === r.role) === r)
    .map((r) => ({ id: r.id, name: r.name, username: r.username, role: r.role, pin: !!r.has && r.pin_fails < PIN_MAX_FAILS }));
}

export function hasPin(db: DB, userId: number): boolean {
  return !!db.prepare("SELECT 1 FROM users WHERE id = ? AND pin_hash IS NOT NULL AND must_change_password = 0 AND pin_fails < ?").get(userId, PIN_MAX_FAILS);
}
