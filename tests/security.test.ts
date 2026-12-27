import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { openDb } from "@/lib/db";
import { DEFAULT_CASHIER, DEFAULT_OWNER, ensureDefaultCashier } from "@/lib/seed";
import { completeSale, getSale } from "@/lib/services/sales";
import { getShop, saveShop, SHOP_KEY } from "@/lib/services/shop-profile";
import { DEFAULT_SHOP } from "@/lib/shop";
import { createBackup, restoreBackup, saveDriveConnection } from "@/lib/services/backup";
import {
  changePassword, checkOwnPassword, createUser, listFailedLogins, LOGIN_LOCK_MINUTES, LOGIN_MAX_FAILS, loginLockedUntil,
  mustChangePassword, setUserPassword, verifyLogin,
} from "@/lib/services/users";
import { translateMessage } from "@/lib/messages";
import { setup, txn } from "./helpers";

// Security fixes (owner's request, 17 Dec 2026) and the Meezan Hardware bill numbers.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mh-security-"));
process.env.BACKUP_DIR = path.join(tmp, "backups");
process.env.GOOGLE_CLIENT_ID = "test-client";
process.env.GOOGLE_CLIENT_SECRET = "test-secret";
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
beforeEach(() => fs.rmSync(process.env.BACKUP_DIR!, { recursive: true, force: true }));

const attempts = (db: DatabaseSync) =>
  db.prepare("SELECT username, success, blocked FROM login_attempts ORDER BY id").all() as { username: string; success: number; blocked: number }[];

describe("1. Starting Owner / Cashier logins must choose a new password first", () => {
  it("the starting Owner and Cashier are marked; a login made by the Owner is not", () => {
    const db = openDb(":memory:");
    ensureDefaultCashier(db);
    const id = (u: string) => (db.prepare("SELECT id FROM users WHERE username = ?").get(u) as { id: number }).id;
    expect(mustChangePassword(db, id(DEFAULT_OWNER.username))).toBe(true);
    expect(mustChangePassword(db, id(DEFAULT_CASHIER.username))).toBe(true);
    const owner = { id: id(DEFAULT_OWNER.username), role: "owner" as const, name: "Owner" };
    const extra = createUser(db, owner, { name: "Second", username: "second", password: "own-choice-1", role: "cashier" });
    expect(mustChangePassword(db, extra)).toBe(false);
  });

  it("changing the password clears the mark, logs out other devices, and refuses the starting or same password", () => {
    const db = openDb(":memory:");
    const owner = { id: 1, role: "owner" as const, name: "Owner" };
    db.prepare("INSERT INTO sessions(token, user_id, expires_at) VALUES ('old-device', 1, '2999-01-01')").run();
    expect(() => changePassword(db, owner, DEFAULT_OWNER.password, DEFAULT_CASHIER.password)).toThrow(/default/);
    expect(() => changePassword(db, owner, DEFAULT_OWNER.password, DEFAULT_OWNER.password)).toThrow(/default/);
    expect(() => changePassword(db, owner, "wrong-one", "brand-new-9")).toThrow(/Purana password ghalat/);
    expect(mustChangePassword(db, 1)).toBe(true);
    changePassword(db, owner, DEFAULT_OWNER.password, "brand-new-9");
    expect(mustChangePassword(db, 1)).toBe(false);
    expect(db.prepare("SELECT COUNT(*) AS c FROM sessions").get()).toEqual({ c: 0 });
    expect(verifyLogin(db, DEFAULT_OWNER.username, "brand-new-9")).toEqual({ id: 1 });
  });

  it("an older database: logging in with a starting password marks the login again", () => {
    const db = openDb(":memory:");
    db.prepare("UPDATE users SET must_change_password = 0").run(); // as made before this version
    expect(verifyLogin(db, DEFAULT_OWNER.username, DEFAULT_OWNER.password)).toEqual({ id: 1 });
    expect(mustChangePassword(db, 1)).toBe(true);
  });

  it("the Owner cannot give anyone a starting password; a password from the Owner clears the mark", () => {
    const db = openDb(":memory:");
    ensureDefaultCashier(db);
    const owner = { id: 1, role: "owner" as const, name: "Owner" };
    const cashierId = (db.prepare("SELECT id FROM users WHERE role = 'cashier'").get() as { id: number }).id;
    expect(() => setUserPassword(db, owner, cashierId, DEFAULT_CASHIER.password)).toThrow(/default/);
    expect(() => createUser(db, owner, { name: "X", username: "x", password: DEFAULT_OWNER.password, role: "cashier" })).toThrow(/default/);
    setUserPassword(db, owner, cashierId, "counter-77");
    expect(mustChangePassword(db, cashierId)).toBe(false);
  });

  it("every page and server action goes through requireUser, which sends a marked login to the change-password page", () => {
    const auth = fs.readFileSync(path.join(process.cwd(), "src/lib/auth.ts"), "utf8");
    expect(auth).toMatch(/if \(user\.mustChangePassword\) redirect\("\/change-password"\)/);
    // File / API routes refuse a marked login instead.
    for (const f of ["src/app/api/_auth.ts", "src/app/api/reports/excel/route.ts"]) {
      const src = fs.readFileSync(path.join(process.cwd(), f), "utf8");
      expect(src).toContain("getReadyUser()");
      expect(src).not.toContain("getCurrentUser()");
    }
    const page = fs.readFileSync(path.join(process.cwd(), "src/app/change-password/page.tsx"), "utf8");
    expect(page).toContain("ChangePasswordForm");
  });
});

describe("2. Login lockout after repeated wrong passwords", () => {
  it(`${LOGIN_MAX_FAILS} wrong passwords lock the login; even the right password is refused; every try is recorded`, () => {
    const { db, cashier } = setup();
    for (let i = 0; i < LOGIN_MAX_FAILS; i++) expect(verifyLogin(db, "cashier", `wrong-${i}`)).toBeNull();
    expect(loginLockedUntil(db, "cashier", cashier.id)).not.toBeNull();
    expect(verifyLogin(db, "cashier", "secret1")).toBeNull();
    const rows = attempts(db);
    expect(rows).toHaveLength(LOGIN_MAX_FAILS + 1);
    expect(rows.at(-1)).toEqual({ username: "cashier", success: 0, blocked: 1 });
    expect(rows.slice(0, LOGIN_MAX_FAILS).every((r) => r.success === 0 && r.blocked === 0)).toBe(true);
    // The Owner sees them all, including the refused one.
    const owner = { id: 1, role: "owner" as const, name: "Owner" };
    expect(listFailedLogins(db, owner)).toHaveLength(LOGIN_MAX_FAILS + 1);
    expect(listFailedLogins(db, owner)[0].blocked).toBe(1);
    // The password itself is never saved.
    expect(JSON.stringify(db.prepare("SELECT * FROM login_attempts").all())).not.toContain("wrong-");
  });

  it(`the lock opens ${LOGIN_LOCK_MINUTES} minutes after the first of the wrong tries`, () => {
    const { db, cashier } = setup();
    for (let i = 0; i < LOGIN_MAX_FAILS; i++) verifyLogin(db, "cashier", "nope");
    const until = loginLockedUntil(db, "cashier", cashier.id)!;
    expect(loginLockedUntil(db, "cashier", cashier.id, new Date(Date.parse(until) + 1000))).toBeNull();
    // Move the wrong tries back in time: the right password works again.
    db.prepare("UPDATE login_attempts SET created_at = ?").run(new Date(Date.now() - (LOGIN_LOCK_MINUTES + 1) * 60_000).toISOString());
    expect(verifyLogin(db, "cashier", "secret1")).toEqual({ id: cashier.id });
  });

  it("a right password resets the count; fewer wrong tries do not lock", () => {
    const { db, cashier } = setup();
    for (let i = 0; i < LOGIN_MAX_FAILS - 1; i++) verifyLogin(db, "cashier", "nope");
    expect(verifyLogin(db, "cashier", "secret1")).toEqual({ id: cashier.id });
    for (let i = 0; i < LOGIN_MAX_FAILS - 1; i++) verifyLogin(db, "cashier", "nope");
    expect(loginLockedUntil(db, "cashier", cashier.id)).toBeNull();
    expect(verifyLogin(db, "cashier", "secret1")).toEqual({ id: cashier.id });
  });

  it("locks one login only; an unknown username is locked and recorded too", () => {
    const { db, owner, cashier } = setup();
    for (let i = 0; i < LOGIN_MAX_FAILS; i++) verifyLogin(db, "cashier", "nope");
    expect(loginLockedUntil(db, "owner", owner.id)).toBeNull();
    for (let i = 0; i < LOGIN_MAX_FAILS + 2; i++) verifyLogin(db, "ghost", "x");
    expect(loginLockedUntil(db, "ghost", null)).not.toBeNull();
    expect(attempts(db).filter((r) => r.username === "ghost").map((r) => r.blocked)).toEqual([0, 0, 0, 0, 0, 1, 1]);
    expect(cashier.id).toBeGreaterThan(0);
  });

  it("the Owner setting a new password opens a locked Cashier login", () => {
    const { db, owner, cashier } = setup();
    for (let i = 0; i < LOGIN_MAX_FAILS; i++) verifyLogin(db, "cashier", "nope");
    expect(verifyLogin(db, "cashier", "secret1")).toBeNull();
    setUserPassword(db, owner, cashier.id, "fresh-pass-2");
    expect(verifyLogin(db, "cashier", "fresh-pass-2")).toEqual({ id: cashier.id });
  });

  it("the screen unlock counts toward the same lock", () => {
    const { db, cashier } = setup();
    for (let i = 0; i < LOGIN_MAX_FAILS; i++) expect(checkOwnPassword(db, cashier, "nope")).toBe(false);
    expect(checkOwnPassword(db, cashier, "secret1")).toBe(false);
    expect(verifyLogin(db, "cashier", "secret1")).toBeNull();
    expect(attempts(db).filter((r) => r.blocked === 1)).toHaveLength(2);
  });

  it("the lock message is shown in English and Urdu too", () => {
    const msg = `Bohat dafa ghalat password. Ye login ${LOGIN_LOCK_MINUTES} minute ke liye band hai.`;
    expect(translateMessage(msg, "en")).toBe(`Too many wrong passwords. This login is locked for ${LOGIN_LOCK_MINUTES} minutes.`);
    expect(translateMessage(msg, "ur")).toContain(String(LOGIN_LOCK_MINUTES));
  });
});

describe("3. Backups never contain login sessions or Google Drive credentials", () => {
  const TOKEN = "1//refresh-token-SHOULD-NOT-LEAK";
  const SESSION = "session-token-SHOULD-NOT-LEAK";

  it("the Backup page's backup file has no sessions and no Drive refresh token, not even in free space", () => {
    const { db, owner } = setup();
    db.prepare("INSERT INTO sessions(token, user_id, expires_at) VALUES (?, 1, '2999-01-01')").run(SESSION);
    saveDriveConnection(db, owner, TOKEN, "shop@example.com");
    const b = createBackup(db, owner, "manual");
    const file = path.join(process.env.BACKUP_DIR!, b.db_file);
    const copy = new DatabaseSync(file, { readOnly: true });
    expect(copy.prepare("SELECT COUNT(*) AS c FROM sessions").get()).toEqual({ c: 0 });
    expect(copy.prepare("SELECT key FROM app_settings WHERE key LIKE '%token%'").all()).toEqual([]);
    copy.close();
    const raw = fs.readFileSync(file).toString("latin1");
    expect(raw).not.toContain(TOKEN);
    expect(raw).not.toContain(SESSION);
    // The shop's own live data keeps the Drive connection and the session.
    expect(db.prepare("SELECT value FROM app_settings WHERE key = 'drive_refresh_token'").get()).toEqual({ value: TOKEN });
    expect(db.prepare("SELECT COUNT(*) AS c FROM sessions").get()).toEqual({ c: 1 });
  });

  it("restoring such a backup keeps this PC's Drive connection", async () => {
    const dir = fs.mkdtempSync(path.join(tmp, "live-"));
    process.env.DATABASE_FILE = path.join(dir, "shop.db");
    try {
      const { getDb } = await import("@/lib/db");
      const db = getDb();
      const owner = { id: 1, role: "owner" as const, name: "Owner" };
      saveDriveConnection(db, owner, TOKEN, null);
      saveShop(db, owner, { ...DEFAULT_SHOP, name: "New Shop" });
      const b = createBackup(db, owner, "manual");
      // As on a new PC: no shop details written yet, so they come from the backup.
      db.prepare("DELETE FROM app_settings WHERE key = ?").run(SHOP_KEY);
      await restoreBackup(db, owner, { backupId: b.id, password: DEFAULT_OWNER.password });
      expect(getShop(getDb()).name).toBe("New Shop");
      expect(getDb().prepare("SELECT value FROM app_settings WHERE key = 'drive_refresh_token'").get()).toEqual({ value: TOKEN });
      getDb().close();
    } finally {
      delete process.env.DATABASE_FILE;
      (globalThis as { __shopDb?: unknown }).__shopDb = undefined;
    }
  });

  it("the command-line backup (npm run backup) leaves them out too", () => {
    const dir = fs.mkdtempSync(path.join(tmp, "cli-"));
    const dbFile = path.join(dir, "shop.db");
    const db = openDb(dbFile);
    db.prepare("INSERT INTO sessions(token, user_id, expires_at) VALUES (?, 1, '2999-01-01')").run(SESSION);
    db.prepare("INSERT INTO app_settings(key, value, updated_at) VALUES ('drive_refresh_token', ?, 'x')").run(TOKEN);
    db.close();
    const out = path.join(dir, "backups");
    execFileSync(process.execPath, [path.join(process.cwd(), "scripts/backup.mjs")], {
      env: { ...process.env, DATABASE_FILE: dbFile, BACKUP_DIR: out }, stdio: "pipe",
    });
    const [made] = fs.readdirSync(out);
    const raw = fs.readFileSync(path.join(out, made)).toString("latin1");
    expect(raw).not.toContain(TOKEN);
    expect(raw).not.toContain(SESSION);
    const copy = new DatabaseSync(path.join(out, made), { readOnly: true });
    expect(copy.prepare("SELECT COUNT(*) AS c FROM users").get()).toEqual({ c: 1 });
    copy.close();
  });
});

describe("Meezan Hardware bill numbers", () => {
  it("new bills start with MH; older QH bills keep their numbers and the count goes on", () => {
    const { db, owner, product } = setup();
    const pid = product("MH1", 100, 150, 10);
    const sell = () => completeSale(db, owner, {
      clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 15000 }],
    });
    const first = sell();
    // A bill made before the rename.
    db.prepare("UPDATE sales SET bill_no = 'QH-000001' WHERE id = ?").run(first.saleId);
    const next = sell();
    expect(getSale(db, owner, first.saleId)!.bill_no).toBe("QH-000001");
    expect(getSale(db, owner, next.saleId)!.bill_no).toBe("MH-000002");
  });

  it("no screen, receipt or message says Qasim Hardware any more", () => {
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(tsx?|mjs|js|css)$/.test(e.name) && /qasim hardware/i.test(fs.readFileSync(p, "utf8"))) hits.push(p);
      }
    };
    walk(path.join(process.cwd(), "src"));
    walk(path.join(process.cwd(), "public"));
    // Only the name of the old Google Drive folder, so a shop that already has it keeps using it.
    expect(hits.map((h) => path.relative(process.cwd(), h))).toEqual([path.join("src", "lib", "gdrive.ts")]);
  });
});
