import fs from "node:fs";
import path from "node:path";
import type { DB } from "../db";
import { audit } from "../db";
import { assertCan } from "../permissions";
import { receiptPdf } from "../receipt-pdf";
import { getSetting, setSetting } from "./backup";
import { type Actor, UserError } from "./actor";
import { getShopLogo } from "./shop-profile";
import { receiptData } from "./receipt";

// Every bill is saved by itself as a PDF on the shop PC: <folder>/2026-12/MH-000072.pdf.
// A bill waits with sales.pdf_saved = 0 until its file is written, so nothing is lost when the folder (e.g. a USB) is away:
// it is tried again every minute. A cancelled bill is written again, marked CANCELLED.

/** Where the PDFs go unless the Owner chose another folder in Settings. */
export function defaultPdfDir(): string {
  return process.env.BILL_PDF_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), "bill-pdf");
}

export type PdfSettings = { auto: boolean; dir: string };

export function pdfSettings(db: DB): PdfSettings {
  return { auto: getSetting(db, "bill_pdf_auto") !== "0", dir: getSetting(db, "bill_pdf_dir") ?? defaultPdfDir() };
}

export function savePdfSettings(db: DB, actor: Actor, input: PdfSettings) {
  assertCan(actor.role, "settings.manage");
  const dir = input.dir.trim();
  if (dir && !path.isAbsolute(dir)) throw new UserError("Folder ka poora raasta likhein, maslan D:\\Bills");
  if (dir && input.auto) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
    } catch { throw new UserError("Is folder mein file save nahi ho sakti. Folder ka raasta check karein."); }
  }
  const before = pdfSettings(db);
  setSetting(db, "bill_pdf_auto", input.auto ? "1" : "0");
  setSetting(db, "bill_pdf_dir", dir && dir !== defaultPdfDir() ? dir : null);
  audit(db, { userId: actor.id, action: "settings.bill_pdf", before, after: pdfSettings(db) });
}

/** Files are written by the shop PC itself, not by the person at the counter. */
const SYSTEM: Actor = { id: 0, role: "cashier", name: "Shop PC" };

export function waitingPdfs(db: DB): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM sales WHERE pdf_saved = 0").get() as { n: number }).n;
}

let running: Promise<void> | null = null;

/** Writes the PDFs that are still waiting, oldest first. One run at a time; a call during a run waits for a run of its own. */
export function saveWaitingPdfs(db: DB): Promise<void> {
  const next = (running ?? Promise.resolve()).catch(() => {}).then(() => writeAll(db));
  running = next;
  const done = () => { if (running === next) running = null; };
  next.then(done, done);
  return next;
}

async function writeAll(db: DB) {
  const { auto, dir } = pdfSettings(db);
  if (!auto) return;
  for (let last = 0; ;) {
    const s = db.prepare("SELECT id, bill_no, local_date, status FROM sales WHERE pdf_saved = 0 AND id > ? ORDER BY id LIMIT 1").get(last) as
      { id: number; bill_no: string; local_date: string; status: string } | undefined;
    if (!s) return;
    last = s.id;
    let pdf: Buffer;
    try {
      pdf = await receiptPdf(receiptData(db, SYSTEM, s.id)!, getShopLogo(db));
    } catch (e) {
      // One bill that cannot be drawn must not hold up the others; it keeps waiting.
      console.error("[bill pdf]", s.bill_no, e instanceof Error ? e.message : e);
      continue;
    }
    const folder = path.join(dir, s.local_date.slice(0, 7));
    await fs.promises.mkdir(folder, { recursive: true });
    const file = path.join(folder, `${s.bill_no.replace(/[^\w-]/g, "_")}.pdf`);
    // Written beside it first, so a power cut never leaves half a bill under the real name.
    await fs.promises.writeFile(`${file}.tmp`, pdf);
    await fs.promises.rename(`${file}.tmp`, file);
    // Only if it was not cancelled while the file was being written.
    db.prepare("UPDATE sales SET pdf_saved = 1 WHERE id = ? AND status = ?").run(s.id, s.status);
  }
}
