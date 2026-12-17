import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "./db";
import { can, type Permission, type Role } from "./permissions";
import type { Actor } from "./services/actor";

const COOKIE = "qh_session";
const SESSION_DAYS = 14;

export type CurrentUser = Actor & { username: string; language: string; mustChangePassword: boolean };

export async function createSession(userId: number) {
  const token = crypto.randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000);
  getDb().prepare("INSERT INTO sessions(token, user_id, expires_at) VALUES (?,?,?)").run(token, userId, expires.toISOString());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", path: "/", expires,
    // Turn on when the app is served over HTTPS (spec 10). Off by default so a shop PC on plain http://localhost works.
    secure: process.env.COOKIE_SECURE === "true",
  });
}

export async function destroySession() {
  const store = await cookies();
  const token = store.get(COOKIE)?.value;
  if (token) getDb().prepare("DELETE FROM sessions WHERE token = ?").run(token);
  store.delete(COOKIE);
}

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const row = getDb().prepare(
    `SELECT u.id, u.name, u.username, u.role, u.language, u.must_change_password, s.expires_at
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND u.active = 1`,
  ).get(token) as { id: number; name: string; username: string; role: Role; language: string; must_change_password: number; expires_at: string } | undefined;
  if (!row || row.expires_at < new Date().toISOString()) return null;
  return { id: row.id, name: row.name, username: row.username, role: row.role, language: row.language, mustChangePassword: !!row.must_change_password };
}

/**
 * A logged-in user who may use the software: not one that still has to choose a new password
 * (for file / API routes that answer 401 / 403 instead of redirecting).
 */
export async function getReadyUser(): Promise<CurrentUser | null> {
  const user = await getCurrentUser();
  return user && !user.mustChangePassword ? user : null;
}

/**
 * Use at the top of every page and server action. Redirects to login if needed, and to the
 * change-password page while the login still has to choose its own password (security, 17 Dec 2026).
 */
export async function requireUser(permission?: Permission): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  if (permission && !can(user.role, permission)) redirect("/?denied=1");
  return user;
}
