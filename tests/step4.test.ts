import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getDb, openDb, type DB } from "@/lib/db";
import { completeSale } from "@/lib/services/sales";
import { createCustomer } from "@/lib/services/customers";
import { createProduct } from "@/lib/services/products";
import { createUser } from "@/lib/services/users";
import type { Actor } from "@/lib/services/actor";
import { shopExcel, shopSheets } from "@/lib/services/excel";
import {
  backupSettings, checkBackupFile, createBackup, disconnectDrive, driveState, isBackupDue, KEEP_LOCAL, listBackups,
  restoreBackup, runScheduledWork, saveBackupSettings, saveDriveConnection, uploadPending,
} from "@/lib/services/backup";
import { buildXlsx } from "@/lib/xlsx";
import { setup, txn } from "./helpers";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qh-backup-"));
process.env.BACKUP_DIR = path.join(tmp, "backups");
process.env.GOOGLE_CLIENT_ID = "test-client";
process.env.GOOGLE_CLIENT_SECRET = "test-secret";
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
beforeEach(() => {
  fs.rmSync(process.env.BACKUP_DIR!, { recursive: true, force: true });
});

/** Reads the files out of a ZIP (enough to check our .xlsx). */
function unzip(buf: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extra = buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const lName = buf.readUInt16LE(local + 26), lExtra = buf.readUInt16LE(local + 28);
    const data = buf.subarray(local + 30 + lName + lExtra, local + 30 + lName + lExtra + compSize);
    const crc = buf.readUInt32LE(p + 16);
    const raw = zlib.inflateRawSync(data);
    expect(zlib.crc32(raw) >>> 0).toBe(crc);
    out.set(name, raw.toString("utf8"));
    p += 46 + nameLen + extra;
  }
  return out;
}

function shopWithData() {
  const s = setup();
  const pid = s.product("X1", 100, 150, 10);
  const paint = createProduct(s.db, s.owner, {
    name: "Ivory 4L", code: "P-4", brand: "B", size: "4 litre", category: "Paint", unit: "piece", purchasePrice: 300000, salePrice: 410000,
    reorderLevel: 1, openingQty: 3, section: "paint", paint: { shadeName: "Ivory", shadeCode: "1001", shadeColor: "#f3ead2" },
  });
  const cust = createCustomer(s.db, s.cashier, { name: "Ali Udhaar", phone: "0300" });
  completeSale(s.db, s.cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 2 }], discount: 0, customerId: cust, payments: [{ method: "cash", amount: 10000 }], dueDays: 7 });
  completeSale(s.db, s.cashier, { clientTxnId: txn(), section: "paint", items: [{ productId: paint, quantity: 1 }], discount: 10000, customerId: null, payments: [{ method: "cash", amount: 400000 }] });
  return { ...s, pid, paint, cust };
}

describe("Excel sheets (new SRS 6.1)", () => {
  it("writes a valid .xlsx with the nine sheets and the shop's data, in rupees", () => {
    const { db, owner, cashier } = shopWithData();
    const sheets = shopSheets(db);
    expect(sheets.map((s) => s.name)).toEqual([
      "Stock - Hardware & Sanitary", "Stock - Electric", "Stock - Paints", "Sales", "Purchases", "Customers & Udhaar", "Suppliers & Payables", "Expenses", "Day Closing",
    ]);
    expect(sheets[2].rows.find((r) => r[0] === "P-4")).toEqual(expect.arrayContaining(["Ivory", "1001", "#f3ead2", 2, 3000, 4100]));
    expect(sheets[0].rows.some((r) => r[0] === "P-4")).toBe(false);
    const sale = sheets[3].rows.find((r) => r[2] === "Paints")!;
    expect(sale.slice(5, 8)).toEqual([4100, 100, 4000]);
    expect(sheets[5].rows.find((r) => r[0] === "Ali Udhaar")!.slice(4, 8)).toEqual([200, 200, 0, 0]);

    const files = unzip(shopExcel(db, owner));
    expect(files.get("xl/workbook.xml")).toContain('name="Customers &amp; Udhaar"');
    expect(files.get("xl/worksheets/sheet3.xml")).toContain("Ivory 4L");
    expect([...files.keys()]).toEqual(expect.arrayContaining(["[Content_Types].xml", "_rels/.rels", "xl/styles.xml", "xl/worksheets/sheet9.xml"]));
    // DT-08: only the Owner downloads the full sheets.
    expect(() => shopExcel(db, cashier)).toThrow(/ijazat/);
  });

  it("escapes text and keeps Urdu", () => {
    const files = unzip(buildXlsx([{ name: "A/B:C", header: ["x"], rows: [["<b> & \"q\""], ["علی"], [12.5]] }]));
    const sheet = files.get("xl/worksheets/sheet1.xml")!;
    expect(sheet).toContain("&lt;b&gt; &amp; &quot;q&quot;");
    expect(sheet).toContain("علی");
    expect(sheet).toContain("<v>12.5</v>");
    expect(files.get("xl/workbook.xml")).toContain('name="A-B-C"');
  });
});

describe("Backup on this PC (DT-02, DT-03)", () => {
  it("saves the database copy and the Excel with the date, and the copy is a complete shop database", () => {
    const { db, owner, cashier } = shopWithData();
    const b = createBackup(db, owner, "manual");
    expect(b.db_file).toMatch(/^shop-\d{4}-\d{2}-\d{2}_\d{6}\.db$/);
    expect(b.drive_status).toBe("off");
    const check = checkBackupFile(path.join(process.env.BACKUP_DIR!, b.db_file));
    expect(check).toMatchObject({ sales: 2, lastBill: "MH-000002" });
    expect(fs.existsSync(path.join(process.env.BACKUP_DIR!, b.xlsx_file))).toBe(true);
    const b2 = createBackup(db, owner, "manual");
    expect(b2.db_file).not.toBe(b.db_file);
    expect(listBackups(db, owner).map((r) => [r.id, r.on_this_pc])).toEqual([[b2.id, true], [b.id, true]]);
    expect(() => createBackup(db, cashier)).toThrow(/ijazat/);
    expect(() => listBackups(db, cashier)).toThrow(/ijazat/);
  });

  it("refuses files that are not a shop backup", () => {
    const bad = path.join(tmp, "bad.db");
    fs.writeFileSync(bad, "hello");
    expect(() => checkBackupFile(bad)).toThrow("Ye dukaan ka backup file nahi hai.");
    const other = path.join(tmp, "other.db");
    fs.rmSync(other, { force: true });
    const o = openDb(other); o.exec("DROP TABLE sale_items; DROP TABLE payment_allocations; DROP TABLE payments"); o.close();
    expect(() => checkBackupFile(other)).toThrow("Ye dukaan ka backup file nahi hai.");
  });
});

describe("Daily automatic backup (DT-01)", () => {
  it("is due once a day after the owner's time", () => {
    const { db, owner, cashier } = setup();
    expect(backupSettings(db)).toEqual({ auto: true, time: "21:30" });
    saveBackupSettings(db, owner, { auto: true, time: "20:00" });
    expect(() => saveBackupSettings(db, owner, { auto: true, time: "25:00" })).toThrow("Backup ka waqt sahi nahi hai.");
    expect(() => saveBackupSettings(db, cashier, { auto: true, time: "20:00" })).toThrow(/ijazat/);
    // 19:59 and 20:00 in Pakistan (UTC+5)
    expect(isBackupDue(db, new Date("2026-12-14T14:59:00Z"))).toBe(false);
    expect(isBackupDue(db, new Date("2026-12-14T15:00:00Z"))).toBe(true);
    db.prepare("INSERT INTO backups(created_at, local_date, kind, db_file, xlsx_file) VALUES (?,?,?,?,?)").run("x", "2026-12-14", "auto", "a", "b");
    expect(isBackupDue(db, new Date("2026-12-14T16:00:00Z"))).toBe(false);
    expect(isBackupDue(db, new Date("2026-12-15T15:30:00Z"))).toBe(true);
    saveBackupSettings(db, owner, { auto: false, time: "20:00" });
    expect(isBackupDue(db, new Date("2026-12-15T15:30:00Z"))).toBe(false);
  });
});

// ---------- a pretend Google Drive ----------
function fakeDrive(opts: { offline?: boolean; badToken?: boolean } = {}) {
  const files = new Map<string, { name: string; parents: string[]; mimeType?: string; data?: Buffer }>();
  const calls: string[] = [];
  let n = 0;
  const json = (v: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(v), { status: 200, headers: { "Content-Type": "application/json" }, ...init });
  const f = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    calls.push(`${init.method ?? "GET"} ${url.pathname}`);
    if (opts.offline) throw new TypeError("fetch failed");
    if (url.hostname === "oauth2.googleapis.com") {
      return opts.badToken ? json({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, { status: 400 }) : json({ access_token: "AT", expires_in: 3600 });
    }
    expect((init.headers as Record<string, string>)?.Authorization ?? (url.pathname.startsWith("/session") ? "Bearer AT" : "")).toBe("Bearer AT");
    if (url.pathname === "/drive/v3/files" && (init.method ?? "GET") === "GET") {
      const q = url.searchParams.get("q") ?? "";
      const inFolder = q.match(/'([^']+)' in parents/)?.[1];
      const list = [...files.entries()].filter(([, v]) => inFolder ? v.parents.includes(inFolder) : q.includes(`name = '${v.name}'`) && v.mimeType?.includes("folder"));
      return json({ files: list.map(([id, v]) => ({ id, name: v.name, size: String(v.data?.length ?? 0) })) });
    }
    if (url.pathname === "/drive/v3/files" && init.method === "POST") {
      const meta = JSON.parse(String(init.body));
      const id = `F${++n}`;
      files.set(id, { name: meta.name, parents: [], mimeType: meta.mimeType });
      return json({ id });
    }
    if (url.pathname === "/upload/drive/v3/files" && init.method === "POST") {
      const meta = JSON.parse(String(init.body));
      const id = `F${++n}`;
      files.set(id, { name: meta.name, parents: meta.parents });
      return new Response(null, { status: 200, headers: { Location: `https://www.googleapis.com/session/${id}` } });
    }
    if (url.pathname.startsWith("/session/") && init.method === "PUT") {
      const id = url.pathname.split("/").pop()!;
      files.get(id)!.data = Buffer.from(init.body as Uint8Array);
      return json({ id });
    }
    const m = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/);
    if (m && files.has(m[1])) {
      if (url.searchParams.get("alt") === "media") return new Response(new Uint8Array(files.get(m[1])!.data!));
      return json({ id: m[1], trashed: false });
    }
    return json({ error: { message: "not found" } }, { status: 404 });
  }) as typeof fetch;
  return { f, files, calls };
}

describe("Google Drive (DT-04, DT-05, DT-07)", () => {
  it("sends waiting backups into one app folder, and waits when there is no internet", async () => {
    const { db, owner } = shopWithData();
    const first = createBackup(db, owner); // made before Drive was connected
    saveDriveConnection(db, owner, "RT", "owner@example.com");
    expect(driveState(db)).toMatchObject({ configured: true, connected: true, email: "owner@example.com" });
    const b = createBackup(db, owner);
    expect(b.drive_status).toBe("pending");

    const off = fakeDrive({ offline: true });
    expect(await uploadPending(db, off.f)).toMatchObject({ uploaded: 0, error: "No internet" });
    expect(driveState(db).error).toBe("No internet");
    expect(listBackups(db, owner).every((r) => r.drive_status === "pending")).toBe(true);

    const drive = fakeDrive();
    expect(await uploadPending(db, drive.f)).toMatchObject({ uploaded: 2, failed: 0 });
    expect(driveState(db).error).toBeNull();
    const folder = [...drive.files.entries()].find(([, v]) => v.name === "Meezan Hardware and Paint Store Backup")!;
    const inFolder = [...drive.files.values()].filter((v) => v.parents.includes(folder[0])).map((v) => v.name).sort();
    expect(inFolder).toEqual([first.db_file, b.db_file, first.xlsx_file, b.xlsx_file].sort());
    expect(listBackups(db, owner).every((r) => r.drive_status === "uploaded" && r.uploaded_at)).toBe(true);
    // Nothing left: no calls at all next time.
    const again = fakeDrive();
    await uploadPending(db, again.f);
    expect(again.calls.filter((c) => c.includes("upload"))).toEqual([]);

    disconnectDrive(db, owner);
    expect(createBackup(db, owner).drive_status).toBe("off");
  });

  it("keeps using the backup folder made under the old shop name", async () => {
    const { Drive, OLD_DRIVE_FOLDER_NAME } = await import("@/lib/gdrive");
    const drive = fakeDrive();
    drive.files.set("OLD1", { name: OLD_DRIVE_FOLDER_NAME, parents: [], mimeType: "application/vnd.google-apps.folder" });
    const client = new Drive(drive.f, { clientId: "test-client", clientSecret: "test-secret" }, "RT");
    expect(await client.ensureFolder(null)).toBe("OLD1");
    const fresh = fakeDrive();
    const id = await new Drive(fresh.f, { clientId: "test-client", clientSecret: "test-secret" }, "RT").ensureFolder(null);
    expect(fresh.files.get(id)!.name).toBe("Meezan Hardware and Paint Store Backup");
  });

  it("asks to connect again when Google access was removed", async () => {
    const { db, owner } = setup();
    saveDriveConnection(db, owner, "RT", null);
    createBackup(db, owner);
    const r = await uploadPending(db, fakeDrive({ badToken: true }).f);
    expect(r.uploaded).toBe(0);
    expect(driveState(db).error).toMatch(/^auth: invalid_grant/);
  });

  it("keeps only the newest backups on the PC once they are on Drive", async () => {
    const { db, owner } = setup();
    saveDriveConnection(db, owner, "RT", null);
    const ids: number[] = [];
    for (let i = 0; i < KEEP_LOCAL + 2; i++) ids.push(createBackup(db, owner).id);
    await uploadPending(db, fakeDrive().f);
    const rows = listBackups(db, owner, 100);
    expect(rows.filter((r) => r.on_this_pc)).toHaveLength(KEEP_LOCAL);
    expect(rows.filter((r) => !r.on_this_pc).map((r) => r.id).sort()).toEqual(ids.slice(0, 2));
  });

  it("the timer makes the daily backup and sends it", async () => {
    const { db, owner } = setup();
    saveDriveConnection(db, owner, "RT", null);
    saveBackupSettings(db, owner, { auto: true, time: "00:00" });
    const drive = fakeDrive();
    await runScheduledWork(db, drive.f);
    await runScheduledWork(db, drive.f);
    const rows = listBackups(db, owner);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "auto", drive_status: "uploaded", user_id: null });
  });
});

describe("Restore (DT-04)", () => {
  it("brings back a backup (from this PC or from Drive) after the password, keeping a safety copy", async () => {
    process.env.DATABASE_FILE = path.join(tmp, "live", "shop.db");
    let db: DB = getDb();
    const owner: Actor = { id: 1, role: "owner", name: "Owner" };
    const cashierId = createUser(db, owner, { name: "C", username: "c1", password: "secret1", role: "cashier" });
    const pid = createProduct(db, owner, { name: "Tap", code: "T1", category: "T", unit: "piece", purchasePrice: 100, salePrice: 200, reorderLevel: 0, openingQty: 10 });
    const sell = () => completeSale(db, owner, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 200 }] });
    sell();
    const b = createBackup(db, owner);
    sell(); sell();
    db.prepare("INSERT INTO sessions(token, user_id, expires_at) VALUES ('t', 1, '2099-01-01')").run();
    const password = process.env.OWNER_PASSWORD ?? "owner123";

    await expect(restoreBackup(db, owner, { backupId: b.id, password: "wrong" })).rejects.toThrow("Password ghalat hai.");
    await expect(restoreBackup(db, { id: cashierId, role: "cashier", name: "C" }, { backupId: b.id, password: "secret1" })).rejects.toThrow(/ijazat/);

    const r = await restoreBackup(db, owner, { backupId: b.id, password });
    expect(r.check.sales).toBe(1);
    db = getDb();
    expect((db.prepare("SELECT COUNT(*) AS n FROM sales").get() as { n: number }).n).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS n FROM sessions").get() as { n: number }).n).toBe(0);
    expect((db.prepare("SELECT quantity FROM products WHERE id = ?").get(pid) as { quantity: number }).quantity).toBe(9);
    // The safety copy has the 3 bills and is listed, so the restore can be undone.
    const safety = listBackups(db, owner).find((x) => x.kind === "before_restore")!;
    // The backup list belongs to this PC: the restored backup itself is still listed.
    expect(listBackups(db, owner).map((x) => x.kind)).toEqual(["before_restore", "manual"]);
    expect(safety.on_this_pc).toBe(true);
    expect(checkBackupFile(path.join(process.env.BACKUP_DIR!, safety.db_file)).sales).toBe(3);
    expect((db.prepare("SELECT reason FROM audit_log WHERE action='backup.restore'").get() as { reason: string }).reason).toBe("Restored by Owner");

    // Undo through Google Drive: upload the safety copy, then restore it from Drive. Settings stay through a restore.
    saveDriveConnection(db, owner, "RT", null);
    saveBackupSettings(db, owner, { auto: true, time: "22:15" });
    const drive = fakeDrive();
    await uploadPending(db, drive.f);
    const onDrive = [...drive.files.entries()].find(([, v]) => v.name === safety.db_file)![0];
    await restoreBackup(db, owner, { driveFileId: onDrive, password }, drive.f);
    db = getDb();
    expect((db.prepare("SELECT COUNT(*) AS n FROM sales").get() as { n: number }).n).toBe(3);
    expect(backupSettings(db).time).toBe("22:15");
    expect(driveState(db).connected).toBe(true);
    expect(listBackups(db, owner).filter((x) => x.kind === "before_restore")).toHaveLength(2);
    expect(fs.readdirSync(process.env.BACKUP_DIR!).some((f) => f.startsWith("from-drive-"))).toBe(false);
    db.close();
    delete process.env.DATABASE_FILE;
  });
});
