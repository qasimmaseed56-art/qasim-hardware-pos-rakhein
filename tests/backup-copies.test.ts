import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb, type DB } from "@/lib/db";
import type { Actor } from "@/lib/services/actor";
import { createBackup } from "@/lib/services/backup";
import {
  copyBeforeExit, isQuickCopyDue, KEEP_QUICK, listCopies, quickCopy, restoreCopy, runCopies, saveCopySettings, secondLateDays, secondState, syncSecond,
} from "@/lib/services/backup-copies";
import { createCustomer } from "@/lib/services/customers";
import { setup } from "./helpers";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qh-copies-"));
const pc = path.join(tmp, "backups"), usb = path.join(tmp, "usb", "Meezan");
process.env.BACKUP_DIR = pc;
// Windows does not delete a database that is still open.
afterAll(() => { getDb().close(); fs.rmSync(tmp, { recursive: true, force: true }); });
beforeEach(() => { for (const d of [pc, path.dirname(usb)]) fs.rmSync(d, { recursive: true, force: true }); });
const change = (db: DB, actor: Actor) => createCustomer(db, actor, { name: `C${Math.random()}` });
const hour = (n: number) => new Date(Date.now() + n * 3600_000);

describe("Quick copy", () => {
  it("is made only when something changed, at most every hour, and only the newest stay", () => {
    const { db, owner } = setup();
    expect(isQuickCopyDue(db)).toBe(true);
    expect(quickCopy(db)).toMatch(/^shop-quick-/);
    expect(quickCopy(db)).toBeNull();
    createBackup(db, owner, "manual"); // a backup is not a change of the shop's data
    expect(quickCopy(db)).toBeNull();
    expect(isQuickCopyDue(db)).toBe(false);
    expect(isQuickCopyDue(db, hour(1.01))).toBe(true);
    for (let i = 1; i <= KEEP_QUICK + 2; i++) { change(db, owner); quickCopy(db, hour(i)); }
    expect(listCopies(db, owner, "pc")).toHaveLength(KEEP_QUICK);
    saveCopySettings(db, owner, { hourly: false, dir: "" });
    expect(isQuickCopyDue(db, hour(99))).toBe(false);
  });

  it("is made when the software is shut, also on the USB", () => {
    const { db, owner } = setup();
    saveCopySettings(db, owner, { hourly: true, dir: usb });
    copyBeforeExit(db);
    expect(fs.readdirSync(usb)).toEqual(fs.readdirSync(pc));
    fs.rmSync(path.dirname(usb), { recursive: true });
    change(db, owner);
    expect(() => copyBeforeExit(db)).not.toThrow();
  });
});

describe("Second folder", () => {
  it("is chosen by the Owner and must be a real folder of its own", () => {
    const { db, owner, cashier } = setup();
    expect(() => saveCopySettings(db, cashier, { hourly: true, dir: usb })).toThrow(/ijazat/);
    expect(() => saveCopySettings(db, owner, { hourly: true, dir: "usb" })).toThrow(/poora raasta/);
    expect(() => saveCopySettings(db, owner, { hourly: true, dir: pc })).toThrow(/alag/);
    expect(() => saveCopySettings(db, owner, { hourly: true, dir: path.join(pc, "x") })).toThrow(/alag/);
    fs.writeFileSync(path.join(tmp, "file"), "");
    expect(() => saveCopySettings(db, owner, { hourly: true, dir: path.join(tmp, "file", "x") })).toThrow(/save nahi/);
  });

  it("gets every backup, waits while the USB is away, and never touches other files", async () => {
    const { db, owner } = setup();
    saveCopySettings(db, owner, { hourly: true, dir: usb });
    fs.writeFileSync(path.join(usb, "my photo.jpg"), "x");
    createBackup(db, owner, "manual");
    await runCopies(db);
    expect(fs.readdirSync(usb).sort()).toEqual([...fs.readdirSync(pc), "my photo.jpg"].sort());
    expect(secondState(db)).toMatchObject({ error: null });
    expect(secondLateDays(db, hour(48))).toBeNull();

    // Away: a file stands where the folder was, so it cannot be made.
    fs.rmSync(path.dirname(usb), { recursive: true });
    fs.writeFileSync(path.dirname(usb), "");
    createBackup(db, owner, "manual");
    await runCopies(db);
    expect(secondState(db).error).toBeTruthy();
    expect(secondLateDays(db, hour(1))).toBeNull();
    expect(secondLateDays(db, hour(49))).toBe(2);

    fs.rmSync(path.dirname(usb));
    await runCopies(db);
    expect(secondState(db).error).toBeNull();
    expect(fs.readdirSync(usb).sort()).toEqual(fs.readdirSync(pc).sort());
  });

  it("can be restored on a new PC, only from the list and with the password", async () => {
    process.env.DATABASE_FILE = path.join(tmp, "live", "shop.db");
    const db = getDb();
    const owner: Actor = { id: 1, role: "owner", name: "Owner" };
    const id = change(db, owner);
    saveCopySettings(db, owner, { hourly: true, dir: usb });
    createBackup(db, owner, "manual");
    await syncSecond(db);
    fs.rmSync(pc, { recursive: true }); // the new PC has no backups of its own
    db.prepare("DELETE FROM customers WHERE id = ?").run(id);
    const [file] = listCopies(db, owner, "second");
    expect(file).toMatchObject({ quick: false, place: "second" });
    expect(() => restoreCopy(db, owner, { place: "second", name: "../../live/shop.db", password: "owner123" })).toThrow(/nahi mila/);
    await expect(restoreCopy(db, owner, { place: "second", name: file.name, password: "bad" })).rejects.toThrow(/Password/);
    await restoreCopy(db, owner, { place: "second", name: file.name, password: "owner123" });
    expect(getDb().prepare("SELECT 1 FROM customers WHERE id = ?").get(id)).toBeTruthy();
    expect(secondState(getDb()).dir).toBe(usb);
    expect(fs.existsSync(path.join(usb, file.name))).toBe(true);
  });
});
