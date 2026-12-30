"use server";

import { parseSection } from "@/lib/sections";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { createSession, destroySession, getCurrentUser, requireUser } from "@/lib/auth";
import { translateMessage } from "@/lib/messages";
import { getDb } from "@/lib/db";
import { toPaisa } from "@/lib/money";
import { PermissionError } from "@/lib/permissions";
import { UserError } from "@/lib/services/actor";
import { completeSale, cancelSale, editSale, type SaleInput } from "@/lib/services/sales";
import { createCustomer, receiveCustomerPayment, setCustomerPhone, updateCustomer } from "@/lib/services/customers";
import { adjustStock, createProduct, setProductActive, updateProduct } from "@/lib/services/products";
import { importProducts, removeDummyData, validateImport } from "@/lib/services/importer";
import { closeDay, reopenDay } from "@/lib/services/reports";
import { createReturn, exchange, type ReturnInput } from "@/lib/services/returns";
import { addExpense, cancelExpense } from "@/lib/services/expenses";
import { recordLabelPrint } from "@/lib/services/labels";
import { deleteFormula, saveFormula } from "@/lib/services/paints";
import { cancelQuotation, createQuotation, type QuotationInput } from "@/lib/services/quotations";
import {
  createBackup, disconnectDrive, listDriveBackups, restoreBackup, saveBackupSettings, uploadPending, type UploadResult,
} from "@/lib/services/backup";
import { type CopyPlace, quickCopy, restoreCopy, saveCopySettings, type SecondState, syncSecond } from "@/lib/services/backup-copies";
import { checkPin, PIN_STOPPED, PIN_WRONG, setPin } from "@/lib/services/pin";
import { importOldBackup, parseOldBackup, previewOldBackup } from "@/lib/services/oldimport";
import {
  changePassword, checkOwnPassword, createUser, LOGIN_LOCK_MINUTES, LOGIN_LOCKED, loginLockedUntil, mustChangePassword, setUserActive,
  ownerApproval, setUserPassword, verifyLogin,
} from "@/lib/services/users";
import { setCashierRules } from "@/lib/services/cashier-rules";
import { setDirectPrint } from "@/lib/services/print-settings";
import { setProductPhoto } from "@/lib/services/product-photo";
import { saveShop, type ShopInput } from "@/lib/services/shop-profile";
import { savePdfSettings, saveWaitingPdfs } from "@/lib/services/bill-pdf";
import { discardHeldBill, holdBill, resumeHeldBill, type HeldBillData } from "@/lib/services/held";
import { lookupPosProduct, posProductsByIds, searchPosProducts } from "@/lib/services/pos";
import type { PaymentMethod } from "@/lib/services/sales";
import type { Role } from "@/lib/permissions";
import {
  cancelPurchaseOrder, createPurchase, createSupplier, paySupplier, receivePurchase, supplierRefund, supplierReturn, updateSupplier,
  type PurchaseInput, type PurchaseItemInput, type TransportInput,
} from "@/lib/services/purchases";

export type ActionResult<T = null> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string; details?: unknown };

async function run<T>(fn: () => T | Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    const lang = (await getCurrentUser())?.language ?? (await cookies()).get("qh_lang")?.value ?? "en";
    if (e instanceof UserError) return { ok: false, error: translateMessage(e.message, lang), code: e.code, details: e.details };
    if (e instanceof PermissionError) return { ok: false, error: translateMessage(e.message, lang), code: "FORBIDDEN" };
    throw e;
  }
}

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => Number(str(f, k) || "0");
const money = (f: FormData, k: string) => {
  const v = str(f, k);
  if (v === "" || !Number.isFinite(Number(v.replace(/,/g, "")))) throw new UserError("Raqam sahi likhein.");
  return toPaisa(v);
};

/** An optional money field: empty = null. */
const optMoney = (f: FormData, k: string) => (str(f, k) === "" ? null : money(f, k));

// ---------- auth ----------
export async function loginAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const db = getDb();
  const user = verifyLogin(db, str(form, "username"), String(form.get("password") ?? ""));
  if (!user) {
    const lang = (await cookies()).get("qh_lang")?.value ?? "en";
    const known = db.prepare("SELECT id FROM users WHERE username = ?").get(str(form, "username")) as { id: number } | undefined;
    const locked = loginLockedUntil(db, str(form, "username"), known?.id ?? null);
    const msg = locked ? LOGIN_LOCKED.replace("{min}", String(LOGIN_LOCK_MINUTES)) : "Username ya password ghalat hai.";
    return { ok: false, error: translateMessage(msg, lang), code: locked ? "LOCKED" : undefined };
  }
  await createSession(user.id);
  // Security (17 Dec 2026): a starting login must choose its own password first.
  redirect(mustChangePassword(db, user.id) ? "/change-password" : "/");
}

/** Login with the 4-digit PIN. A PIN never belongs to a login that must still choose its password (checkPin). */
export async function loginPinAction(userId: number, pin: string): Promise<ActionResult> {
  const r = checkPin(getDb(), Number(userId), String(pin ?? ""));
  if (!r.ok) return pinRefused(r.stopped, (await cookies()).get("qh_lang")?.value ?? "en");
  await createSession(r.id);
  redirect("/");
}

const pinRefused = (stopped: boolean, lang: string): ActionResult =>
  ({ ok: false, error: translateMessage(stopped ? PIN_STOPPED : PIN_WRONG, lang), code: stopped ? "PIN_STOPPED" : undefined });

/** Opens the idle screen lock with the logged-in user's own PIN. */
export async function unlockPinAction(pin: string): Promise<ActionResult> {
  const user = await requireUser();
  const r = checkPin(getDb(), user.id, String(pin ?? ""));
  return r.ok ? { ok: true, data: null } : pinRefused(r.stopped, user.language);
}

/** Opens the idle screen lock with the logged-in user's own password (SRS US-06). */
export async function unlockScreenAction(password: string): Promise<ActionResult> {
  const user = await requireUser();
  const ok = checkOwnPassword(getDb(), user, String(password ?? ""));
  return ok ? { ok: true, data: null } : { ok: false, error: translateMessage("Password ghalat hai.", user.language) };
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}

export async function setLanguageAction(lang: string) {
  const user = await requireUser();
  if (!["en", "roman", "ur"].includes(lang)) return;
  getDb().prepare("UPDATE users SET language = ? WHERE id = ?").run(lang, user.id);
  (await cookies()).set("qh_lang", lang, { path: "/", maxAge: 365 * 86400, sameSite: "lax" });
  revalidatePath("/", "layout");
}

// ---------- sales ----------
/** Writes the PDF of the bill that was just made or cancelled, after the answer went out, so the counter never waits for it. */
function savePdfsLater() {
  after(() => saveWaitingPdfs(getDb()).catch((e) => console.error("[bill pdf]", e instanceof Error ? e.message : e)));
}

/** `ownerPassword`: an Owner typed it on the Cashier's screen to approve this one bill (see cashier-rules.ts). */
export async function completeSaleAction(input: SaleInput, ownerPassword?: string) {
  const user = await requireUser();
  const r = await run(() => completeSale(getDb(), user, input, ownerPassword ? ownerApproval(getDb(), user, String(ownerPassword)) : null));
  if (r.ok) { savePdfsLater(); revalidatePath("/", "layout"); }
  return r;
}

/** Owner edits a saved bill: the old one is cancelled and a corrected new bill replaces it. */
export async function editSaleAction(saleId: number, input: SaleInput, reason: string, ownerPassword?: string) {
  const user = await requireUser();
  // editOf is set by the server only.
  const r = await run(() => editSale(getDb(), user, Number(saleId), { ...input, editOf: null }, String(reason ?? ""),
    ownerPassword ? ownerApproval(getDb(), user, String(ownerPassword)) : null));
  if (r.ok) { savePdfsLater(); revalidatePath("/", "layout"); }
  return r;
}

export async function cancelSaleAction(saleId: number, reason: string) {
  const user = await requireUser();
  const r = await run(() => cancelSale(getDb(), user, saleId, reason));
  if (r.ok) { savePdfsLater(); revalidatePath("/", "layout"); }
  return r;
}

// ---------- customers ----------
// ---------- New Sale product search (on the server, so 10,000 products never go to the browser) ----------
export async function searchPosProductsAction(input: { section: string; q?: string; category?: string | null; offset?: number }) {
  const user = await requireUser("sale.create");
  return run(() => searchPosProducts(getDb(), user, { section: parseSection(input.section, "A"), q: String(input.q ?? ""), category: input.category ? String(input.category) : null, offset: Number(input.offset ?? 0) }));
}

export async function lookupPosProductAction(section: string, code: string) {
  const user = await requireUser("sale.create");
  return run(() => lookupPosProduct(getDb(), user, parseSection(section, "A"), String(code ?? "")));
}

export async function posProductsByIdsAction(section: string, ids: number[]) {
  const user = await requireUser("sale.create");
  return run(() => posProductsByIds(getDb(), user, parseSection(section, "A"), Array.isArray(ids) ? ids.map(Number) : []));
}

// ---------- held bills (SRS FR-21) ----------
export async function holdBillAction(input: { label?: string; data: HeldBillData }) {
  const user = await requireUser();
  const r = await run(() => holdBill(getDb(), user, input));
  if (r.ok) revalidatePath("/sale");
  return r;
}

export async function resumeHeldBillAction(id: number) {
  const user = await requireUser();
  const r = await run(() => resumeHeldBill(getDb(), user, id));
  if (r.ok) revalidatePath("/sale");
  return r;
}

export async function discardHeldBillAction(id: number) {
  const user = await requireUser();
  const r = await run(() => discardHeldBill(getDb(), user, id));
  if (r.ok) revalidatePath("/sale");
  return r;
}

export async function createCustomerAction(input: { name: string; phone?: string; notes?: string; address?: string; customerType?: string }) {
  const user = await requireUser();
  const r = await run(() => createCustomer(getDb(), user, input));
  if (r.ok) revalidatePath("/customers");
  return r;
}

export async function updateCustomerAction(id: number, input: { name: string; phone?: string; notes?: string; address?: string; customerType?: string }) {
  const user = await requireUser();
  const r = await run(() => updateCustomer(getDb(), user, id, input));
  if (r.ok) revalidatePath("/customers", "layout");
  return r;
}

export async function setCustomerPhoneAction(id: number, phone: string) {
  const user = await requireUser();
  const r = await run(() => setCustomerPhone(getDb(), user, id, phone));
  if (r.ok) revalidatePath("/customers", "layout");
  return r;
}

export async function receivePaymentAction(_prev: ActionResult<{ remaining: number }> | null, form: FormData): Promise<ActionResult<{ remaining: number }>> {
  const user = await requireUser();
  const r = await run(() => {
    const res = receiveCustomerPayment(getDb(), user, {
      customerId: num(form, "customerId"), amount: money(form, "amount"),
      method: str(form, "method") as PaymentMethod, notes: str(form, "notes"),
    });
    return { remaining: res.remaining };
  });
  if (r.ok) revalidatePath("/customers", "layout");
  return r;
}

// ---------- products ----------
function productInput(form: FormData) {
  return {
    name: str(form, "name"), code: str(form, "code"), barcode: str(form, "barcode") || null,
    brand: str(form, "brand") || null, size: str(form, "size") || null,
    category: str(form, "category"), unit: str(form, "unit"),
    purchasePrice: money(form, "purchasePrice"), salePrice: money(form, "salePrice"),
    reorderLevel: num(form, "reorderLevel"), photo: str(form, "photo") || undefined,
    section: parseSection(str(form, "section"), "A"),
    rates: {
      contractor: optMoney(form, "rateContractor"), shopkeeper: optMoney(form, "rateShopkeeper"), regular: optMoney(form, "rateRegular"),
    },
    paint: {
      paintType: str(form, "paintType"), shadeName: str(form, "shadeName"), shadeCode: str(form, "shadeCode"), shadeColor: str(form, "shadeColor"),
      finish: str(form, "finish"), base: str(form, "base"), batchNo: str(form, "batchNo"), expiryDate: str(form, "expiryDate"),
    },
  };
}

export async function saveProductAction(_prev: ActionResult<number> | null, form: FormData): Promise<ActionResult<number>> {
  const user = await requireUser();
  const id = num(form, "id");
  const r = await run(() => {
    if (id) { updateProduct(getDb(), user, id, productInput(form)); return id; }
    return createProduct(getDb(), user, { ...productInput(form), openingQty: num(form, "openingQty") });
  });
  if (r.ok) {
    revalidatePath("/products", "layout");
    redirect(`/products/${r.data}`);
  }
  return r;
}

/** Only the photo, from the product's page. null removes it. */
export async function setProductPhotoAction(id: number, photo: string | null): Promise<ActionResult> {
  const user = await requireUser();
  const r = await run(() => { setProductPhoto(getDb(), user, id, photo); return null; });
  if (r.ok) revalidatePath("/products", "layout");
  return r;
}

export async function setProductActiveAction(id: number, active: boolean) {
  const user = await requireUser();
  const r = await run(() => setProductActive(getDb(), user, id, active));
  revalidatePath("/products", "layout");
  return r;
}

export async function adjustStockAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const r = await run(() => {
    const dir = str(form, "direction") === "remove" ? -1 : 1;
    adjustStock(getDb(), user, num(form, "productId"), dir * num(form, "quantity"), str(form, "reason"));
    return null;
  });
  if (r.ok) revalidatePath("/products", "layout");
  return r;
}

function translateImport<T extends { rows: { errors: string[] }[]; headerError?: string }>(r: T, lang: string): T {
  return {
    ...r,
    headerError: r.headerError && translateMessage(r.headerError, lang),
    rows: r.rows.map((row) => ({ ...row, errors: row.errors.map((e) => translateMessage(e, lang)) })),
  };
}

export async function previewImportAction(csv: string) {
  const user = await requireUser();
  return run(() => translateImport(validateImport(getDb(), user, csv), user.language));
}

export async function importProductsAction(csv: string) {
  const user = await requireUser();
  const r = await run(() => translateImport(importProducts(getDb(), user, csv), user.language));
  if (r.ok) revalidatePath("/products", "layout");
  return r;
}

// ---------- day closing ----------
/** A copy of the day's work as soon as the day is closed, also on the USB. After the answer, so nobody waits for it. */
function copyBackupLater() {
  after(async () => {
    try { quickCopy(getDb()); await syncSecond(getDb()); } catch (e) { console.error("[backup copy]", e instanceof Error ? e.message : e); }
  });
}

export async function closeDayAction(_prev: ActionResult<{ expected: number; difference: number }> | null, form: FormData) {
  const user = await requireUser();
  const r = await run(() => closeDay(getDb(), user, { countedCash: money(form, "counted"), notes: str(form, "notes") }));
  if (r.ok) { copyBackupLater(); revalidatePath("/day-close"); }
  return r;
}

export async function reopenDayAction(date: string, reason: string) {
  const user = await requireUser();
  const r = await run(() => reopenDay(getDb(), user, date, reason));
  if (r.ok) revalidatePath("/day-close");
  return r;
}

// ---------- customer return / exchange (SRS FR-28, FR-29) ----------
export async function returnAction(input: ReturnInput) {
  const user = await requireUser();
  const r = await run(() => createReturn(getDb(), user, input));
  if (r.ok) { revalidatePath("/bills", "layout"); revalidatePath("/customers", "layout"); revalidatePath("/products", "layout"); }
  return r;
}

export async function exchangeAction(input: { ret: ReturnInput; sale: SaleInput }) {
  const user = await requireUser();
  const r = await run(() => {
    const res = exchange(getDb(), user, input);
    return { returnNo: res.ret.returnNo, refund: res.ret.refund, udhaarAdjusted: res.ret.udhaarAdjusted, saleId: res.sale.saleId, billNo: res.sale.billNo };
  });
  if (r.ok) { savePdfsLater(); revalidatePath("/bills", "layout"); revalidatePath("/customers", "layout"); revalidatePath("/products", "layout"); }
  return r;
}

// ---------- expenses (SRS FR-30) ----------
export async function addExpenseAction(_prev: ActionResult<number> | null, form: FormData): Promise<ActionResult<number>> {
  const user = await requireUser();
  const r = await run(() => addExpense(getDb(), user, {
    category: str(form, "category"), amount: money(form, "amount"), method: str(form, "method"), note: str(form, "note"),
  }));
  if (r.ok) revalidatePath("/expenses");
  return r;
}

export async function cancelExpenseAction(id: number, reason: string) {
  const user = await requireUser();
  const r = await run(() => cancelExpense(getDb(), user, id, reason));
  if (r.ok) revalidatePath("/expenses");
  return r;
}

// ---------- barcode labels: every print is recorded; a Cashier may only reprint (owner's decision, 16 Dec 2026) ----------
export async function recordLabelPrintAction(input: { items: { productId: number; copies: number }[]; showPrice: boolean }) {
  const user = await requireUser();
  const r = await run(() => recordLabelPrint(getDb(), user, { items: input.items, showPrice: !!input.showPrice }));
  if (r.ok) revalidatePath("/labels");
  return r;
}

// ---------- quotations (new SRS FR-22) ----------
export async function createQuotationAction(input: QuotationInput) {
  const user = await requireUser();
  const r = await run(() => createQuotation(getDb(), user, input));
  if (r.ok) revalidatePath("/quotations");
  return r;
}

/** What a Cashier may do on a bill without the Owner (Settings). An empty limit = no limit. */
export async function setCashierRulesAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const user = await requireUser("settings.manage");
  const r = await run(() => {
    const pct = str(form, "maxDiscountPct").replace("%", "").trim();
    setCashierRules(getDb(), user, { maxDiscountPct: pct === "" ? null : Number(pct), customItems: form.get("customItems") === "on" });
    return null;
  });
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

/** Installed Windows version: print without the print window. */
export async function setDirectPrintAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const user = await requireUser("settings.manage");
  const r = await run(() => { setDirectPrint(getDb(), user, form.get("on") === "on"); return null; });
  if (r.ok) revalidatePath("/settings");
  return r;
}

/** Name, address, phone, logo, receipt footer and colour of the shop. */
export async function saveShopAction(input: ShopInput): Promise<ActionResult> {
  const user = await requireUser("settings.manage");
  const r = await run(() => { saveShop(getDb(), user, input); return null; });
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

/** Automatic PDF of every bill: on / off and the folder on the shop PC. */
export async function savePdfSettingsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const user = await requireUser("settings.manage");
  const r = await run(() => { savePdfSettings(getDb(), user, { auto: form.get("auto") === "on", dir: str(form, "dir") }); return null; });
  if (r.ok) { savePdfsLater(); revalidatePath("/settings"); }
  return r;
}

export async function cancelQuotationAction(id: number) {
  const user = await requireUser();
  const r = await run(() => cancelQuotation(getDb(), user, id));
  if (r.ok) revalidatePath("/quotations");
  return r;
}

// ---------- paints: tinting formulas (SRS PT-03) ----------
export async function saveFormulaAction(_prev: ActionResult<number> | null, form: FormData): Promise<ActionResult<number>> {
  const user = await requireUser();
  const r = await run(() => saveFormula(getDb(), user, {
    brand: str(form, "brand"), shadeCode: str(form, "shadeCode"), shadeName: str(form, "shadeName"), packSize: str(form, "packSize"),
    base: str(form, "base"), formula: str(form, "formula"), notes: str(form, "notes"),
  }));
  if (r.ok) { revalidatePath("/paints"); revalidatePath("/sale"); }
  return r;
}

export async function deleteFormulaAction(id: number) {
  const user = await requireUser();
  const r = await run(() => deleteFormula(getDb(), user, id));
  if (r.ok) { revalidatePath("/paints"); revalidatePath("/sale"); }
  return r;
}

// ---------- backup, Google Drive, restore (new SRS 6.2) ----------
export async function backupNowAction(): Promise<ActionResult<{ file: string; drive: UploadResult | null; second: SecondState }>> {
  const user = await requireUser();
  const r = await run(async () => {
    const db = getDb();
    const b = createBackup(db, user, "manual");
    const second = await syncSecond(db);
    // Sent to Drive straight away when there is internet; otherwise the timer tries again later.
    const drive = b.drive_status === "pending" ? await uploadPending(db) : null;
    return { file: b.db_file, drive, second };
  });
  revalidatePath("/backup");
  return r;
}

export async function sendBackupsNowAction(): Promise<ActionResult<UploadResult>> {
  const user = await requireUser("backup.manage");
  const r = await run(() => uploadPending(getDb()));
  revalidatePath("/backup");
  void user;
  return r;
}

export async function saveBackupSettingsAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const user = await requireUser();
  const r = await run(() => { saveBackupSettings(getDb(), user, { auto: form.get("auto") === "1", time: str(form, "time") }); return null; });
  if (r.ok) revalidatePath("/backup");
  return r;
}

/** The hourly copy and the second folder (USB). The first files are copied at once, so the Owner sees that it works. */
export async function saveCopySettingsAction(input: { hourly: boolean; dir: string }): Promise<ActionResult<SecondState>> {
  const user = await requireUser();
  const r = await run(() => { saveCopySettings(getDb(), user, { hourly: !!input.hourly, dir: String(input.dir ?? "") }); return syncSecond(getDb()); });
  if (r.ok) revalidatePath("/backup");
  return r;
}

export async function disconnectDriveAction() {
  const user = await requireUser();
  const r = await run(() => disconnectDrive(getDb(), user));
  revalidatePath("/backup");
  return r;
}

export async function listDriveBackupsAction() {
  const user = await requireUser();
  return run(() => listDriveBackups(getDb(), user));
}

/** After a restore everyone logs in again (the restored data has its own users and passwords). */
export async function restoreBackupAction(input: { backupId?: number; driveFileId?: string; copy?: { place: CopyPlace; name: string }; password: string }) {
  const user = await requireUser();
  const password = String(input.password ?? "");
  const r = await run(() => (input.copy
    ? restoreCopy(getDb(), user, { place: input.copy.place, name: String(input.copy.name), password })
    : restoreBackup(getDb(), user, { backupId: input.backupId, driveFileId: input.driveFileId, password })));
  if (r.ok) {
    (await cookies()).delete("qh_session");
    revalidatePath("/", "layout");
  }
  return r;
}

/** Owner's request (16 Dec 2026): bring in the old store software's backup file. Step 1 shows what is in it. */
export async function previewOldBackupAction(fileText: string) {
  await requireUser("backup.manage");
  return run(() => previewOldBackup(parseOldBackup(fileText)));
}

/** Step 2: password, safety backup, clear, import. Logins stay, so nobody has to log in again. */
export async function importOldBackupAction(input: { fileText: string; password: string }) {
  const user = await requireUser();
  const r = await run(() => importOldBackup(getDb(), user, input));
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

// ---------- settings / users ----------
export async function createUserAction(_prev: ActionResult<number> | null, form: FormData): Promise<ActionResult<number>> {
  const user = await requireUser();
  const r = await run(() => createUser(getDb(), user, {
    name: str(form, "name"), username: str(form, "username"), password: String(form.get("password") ?? ""),
    role: str(form, "role") as Role,
  }));
  if (r.ok) revalidatePath("/settings");
  return r;
}

export async function setUserActiveAction(userId: number, active: boolean) {
  const user = await requireUser();
  const r = await run(() => setUserActive(getDb(), user, userId, active));
  revalidatePath("/settings");
  return r;
}

/** Owner sets a new password for another login (e.g. the Cashier's). */
export async function setUserPasswordAction(userId: number, password: string) {
  const user = await requireUser();
  const r = await run(() => setUserPassword(getDb(), user, Number(userId), String(password ?? "")));
  revalidatePath("/", "layout");
  return r;
}

/** The Owner gives a login a PIN for the counter, or takes it away (null). */
export async function setPinAction(userId: number, pin: string | null, password: string): Promise<ActionResult> {
  const user = await requireUser("user.manage");
  const r = await run(() => { setPin(getDb(), user, Number(userId), pin === null ? null : String(pin), String(password ?? "")); return null; });
  revalidatePath("/", "layout");
  return r;
}

export async function changePasswordAction(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  // Also used on the forced change-password page, so it must not send that login back to the same page.
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const r = await run(() => {
    if (String(form.get("next")) !== String(form.get("confirm"))) throw new UserError("Naya password dono jagah aik jaisa likhein.");
    changePassword(getDb(), user, String(form.get("current") ?? ""), String(form.get("next") ?? ""));
    return null;
  });
  // The change logs out every session of this login; this device gets a fresh one.
  if (r.ok) await createSession(user.id);
  if (r.ok && user.mustChangePassword) redirect("/");
  return r;
}

export async function removeDummyDataAction() {
  const user = await requireUser();
  const r = await run(() => removeDummyData(getDb(), user));
  revalidatePath("/", "layout");
  return r;
}

// ---------- purchases & suppliers (Owner) ----------

export async function createSupplierAction(input: { name: string; phone?: string; notes?: string }) {
  const user = await requireUser();
  const r = await run(() => createSupplier(getDb(), user, input));
  if (r.ok) revalidatePath("/purchases", "layout");
  return r;
}

export async function updateSupplierAction(id: number, input: { name: string; phone?: string; notes?: string }): Promise<ActionResult> {
  const user = await requireUser();
  const r = await run(() => { updateSupplier(getDb(), user, id, input); return null; });
  if (r.ok) revalidatePath("/purchases", "layout");
  return r;
}

export async function createPurchaseAction(input: PurchaseInput) {
  const user = await requireUser();
  const r = await run(() => createPurchase(getDb(), user, input));
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

export async function receivePurchaseAction(purchaseId: number, opts: { items: PurchaseItemInput[]; invoiceNo?: string; payment?: { method: PaymentMethod; amount: number } | null; transport?: TransportInput | null }) {
  const user = await requireUser();
  const r = await run(() => receivePurchase(getDb(), user, purchaseId, opts));
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

export async function cancelPurchaseOrderAction(purchaseId: number, reason: string) {
  const user = await requireUser();
  const r = await run(() => cancelPurchaseOrder(getDb(), user, purchaseId, reason));
  if (r.ok) revalidatePath("/purchases", "layout");
  return r;
}

export async function paySupplierAction(_prev: ActionResult<{ remaining: number }> | null, form: FormData): Promise<ActionResult<{ remaining: number }>> {
  const user = await requireUser();
  const r = await run(() => {
    const res = paySupplier(getDb(), user, {
      supplierId: num(form, "supplierId"), amount: money(form, "amount"), method: str(form, "method") as PaymentMethod, notes: str(form, "notes"),
    });
    return { remaining: res.remaining };
  });
  if (r.ok) revalidatePath("/purchases", "layout");
  return r;
}

export async function supplierRefundAction(_prev: ActionResult<{ remaining: number }> | null, form: FormData): Promise<ActionResult<{ remaining: number }>> {
  const user = await requireUser();
  const r = await run(() => {
    const res = supplierRefund(getDb(), user, {
      supplierId: num(form, "supplierId"), amount: money(form, "amount"), method: str(form, "method") as PaymentMethod, notes: str(form, "notes"),
    });
    return { remaining: res.remaining };
  });
  if (r.ok) revalidatePath("/", "layout");
  return r;
}

export async function supplierReturnAction(input: { supplierId: number; items: PurchaseItemInput[]; reason: string }) {
  const user = await requireUser();
  const r = await run(() => supplierReturn(getDb(), user, input));
  if (r.ok) revalidatePath("/", "layout");
  return r;
}
