import { describe, expect, it } from "vitest";
import { makeT } from "@/lib/i18n";
import { receiptPdf } from "@/lib/receipt-pdf";
import { receiptData } from "@/lib/services/receipt";
import { completeSale } from "@/lib/services/sales";
import { getShop, getShopLogo, saveShop } from "@/lib/services/shop-profile";
import { DEFAULT_SHOP, shopFull, shopTitle } from "@/lib/shop";
import { setup, txn } from "./helpers";

// A real 1×1 PNG.
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

describe("Shop details", () => {
  it("are the shop's own until the Owner changes them", () => {
    const { db } = setup();
    expect(getShop(db)).toEqual({ ...DEFAULT_SHOP, logo: null });
    expect(getShopLogo(db)).toBeNull();
    expect(shopTitle(getShop(db), makeT("ur")).name).toBe("میزان ہارڈویئر");
  });

  it("are saved tidy, by the Owner only, and written in the log without the picture", () => {
    const { db, owner, cashier } = setup();
    const input = { ...DEFAULT_SHOP, name: "  New   Shop ", sub: "", address: "Main Bazar", footer: "Shukriya!\n\n  7 din mein wapsi  \n", color: "#0B7A4B", menu: "#ffffff", logo: PNG };
    expect(() => saveShop(db, cashier, input)).toThrow();
    saveShop(db, owner, input);
    const s = getShop(db);
    expect(s).toMatchObject({ name: "New Shop", sub: "", address: "Main Bazar", footer: "Shukriya!\n7 din mein wapsi", color: "#0b7a4b", menu: "#ffffff" });
    expect(s.logo).toMatch(/^\/api\/shop-logo\?v=/);
    expect(shopFull(s)).toBe("New Shop");
    expect(shopTitle(s, makeT("ur")).name).toBe("New Shop");
    const log = db.prepare("SELECT after FROM audit_log WHERE action = 'settings.shop'").get() as { after: string };
    expect(JSON.parse(log.after)).toMatchObject({ name: "New Shop", logo: true });
  });

  it("keep the logo when only the text changes, and remove it when asked", () => {
    const { db, owner } = setup();
    saveShop(db, owner, { ...DEFAULT_SHOP, logo: PNG });
    saveShop(db, owner, { ...DEFAULT_SHOP, phone: "0300 1234567" });
    expect(getShopLogo(db)?.toString("base64")).toBe(PNG.split(",")[1]);
    saveShop(db, owner, { ...DEFAULT_SHOP, logo: null });
    expect(getShopLogo(db)).toBeNull();
  });

  it("refuse an empty name, a wrong colour and a file that is not a picture", () => {
    const { db, owner } = setup();
    expect(() => saveShop(db, owner, { ...DEFAULT_SHOP, name: " " })).toThrow(/naam/);
    expect(() => saveShop(db, owner, { ...DEFAULT_SHOP, color: "red;}" })).toThrow(/Rang/);
    expect(() => saveShop(db, owner, { ...DEFAULT_SHOP, logo: "data:image/svg+xml;base64,PHN2Zz4=" })).toThrow(/logo/);
    expect(() => saveShop(db, owner, { ...DEFAULT_SHOP, logo: "data:image/png;base64,PHN2Zz4=" })).toThrow(/logo/);
  });

  it("are on the receipt PDF; a damaged logo never stops the bill", async () => {
    const { db, owner, product } = setup();
    const id = product("P1", 60, 100, 10);
    saveShop(db, owner, { ...DEFAULT_SHOP, name: "New Shop", address: "Main Bazar", logo: PNG });
    const { saleId } = completeSale(db, owner, { clientTxnId: txn(), items: [{ productId: id, quantity: 1 }], discount: 0, customerId: null, payments: [{ method: "cash", amount: 100_00 }] });
    const data = receiptData(db, owner, saleId)!;
    expect(data.shop.name).toBe("New Shop");
    const plain = await receiptPdf(data, null), withLogo = await receiptPdf(data, getShopLogo(db));
    expect(withLogo.length).toBeGreaterThan(plain.length);
    expect((await receiptPdf(data, getShopLogo(db)!.subarray(0, 30))).subarray(0, 5).toString()).toBe("%PDF-");
  });
});
