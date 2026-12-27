import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setSetting } from "@/lib/services/backup";
import { pdfSettings, savePdfSettings, saveWaitingPdfs, waitingPdfs } from "@/lib/services/bill-pdf";
import { receiptData } from "@/lib/services/receipt";
import { receiptPdf } from "@/lib/receipt-pdf";
import { cancelSale, completeSale, editSale, getSale } from "@/lib/services/sales";
import { setup, txn } from "./helpers";

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "bill-pdf-")); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const shop = () => {
  const s = setup();
  setSetting(s.db, "bill_pdf_dir", dir);
  const id = s.product("P1", 60, 100, 50);
  const sell = (quantity = 1) => completeSale(s.db, s.cashier, {
    clientTxnId: txn(), items: [{ productId: id, quantity }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 100_000_00 }],
  });
  const fileOf = (saleId: number) => {
    const b = getSale(s.db, s.owner, saleId)!;
    return path.join(dir, b.local_date.slice(0, 7), `${b.bill_no}.pdf`);
  };
  return { ...s, id, sell, fileOf };
};
const isPdf = (file: string) => fs.readFileSync(file).subarray(0, 5).toString() === "%PDF-";

describe("PDF of every bill", () => {
  it("is saved in the folder of its month, once", async () => {
    const { db, sell, fileOf } = shop();
    const a = sell(), b = sell(2);
    expect(waitingPdfs(db)).toBe(2);
    await Promise.all([saveWaitingPdfs(db), saveWaitingPdfs(db)]);
    expect(waitingPdfs(db)).toBe(0);
    expect(isPdf(fileOf(a.saleId)) && isPdf(fileOf(b.saleId))).toBe(true);
    expect(fs.readdirSync(path.dirname(fileOf(a.saleId)))).toHaveLength(2);
  });

  it("is written again when the bill is cancelled or corrected", async () => {
    const { db, owner, id, sell, fileOf } = shop();
    const a = sell(), b = sell();
    await saveWaitingPdfs(db);
    const before = fs.readFileSync(fileOf(a.saleId)).length;
    cancelSale(db, owner, a.saleId, "ghalat bill");
    const c = editSale(db, owner, b.saleId, { clientTxnId: txn(), items: [{ productId: id, quantity: 3 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 1000_00 }] }, "quantity");
    expect(waitingPdfs(db)).toBe(3);
    await saveWaitingPdfs(db);
    expect(waitingPdfs(db)).toBe(0);
    expect(fs.readFileSync(fileOf(a.saleId)).length).not.toBe(before);
    expect(isPdf(fileOf(c.saleId))).toBe(true);
  });

  it("waits while the folder is away and is saved when it is back", async () => {
    const { db, sell, fileOf } = shop();
    const a = sell();
    const usb = path.join(dir, "usb");
    fs.writeFileSync(usb, "not a folder");
    setSetting(db, "bill_pdf_dir", usb);
    await expect(saveWaitingPdfs(db)).rejects.toThrow();
    expect(waitingPdfs(db)).toBe(1);
    setSetting(db, "bill_pdf_dir", dir);
    await saveWaitingPdfs(db);
    expect(isPdf(fileOf(a.saleId))).toBe(true);
  });

  it("can be turned off by the Owner only, and the folder is checked", async () => {
    const { db, owner, cashier, sell } = shop();
    expect(() => savePdfSettings(db, cashier, { auto: false, dir })).toThrow();
    expect(() => savePdfSettings(db, owner, { auto: true, dir: "Bills" })).toThrow(/poora raasta/);
    const file = path.join(dir, "x");
    fs.writeFileSync(file, "");
    expect(() => savePdfSettings(db, owner, { auto: true, dir: path.join(file, "y") })).toThrow(/save nahi/);
    savePdfSettings(db, owner, { auto: false, dir });
    expect(pdfSettings(db)).toEqual({ auto: false, dir });
    sell();
    await saveWaitingPdfs(db);
    expect(waitingPdfs(db)).toBe(1);
  });

  it("holds no cost or profit, and long or Urdu names do not break it", async () => {
    const { db, owner, sell } = shop();
    const data = receiptData(db, owner, sell().saleId)!;
    expect(JSON.stringify(data)).not.toMatch(/"(cost_price|profit|returnedCost|profitAfterReturns|marginAfterReturns)"/);
    data.sale.customer_name = "علی محمد Ali (Shop 5)";
    data.sale.items[0].product_name = "X".repeat(200) + " پائپ ½ inch — 20° 工具 \u{1F527}";
    expect((await receiptPdf(data, null)).subarray(0, 5).toString()).toBe("%PDF-");
  });
});
