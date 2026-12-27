import { describe, expect, it } from "vitest";
import { discountPaisa } from "@/lib/money";
import { cancelSale, completeSale, editSale, getSale, saleForEdit, type SaleInput } from "@/lib/services/sales";
import { getCashierRules, setCashierRules } from "@/lib/services/cashier-rules";
import { getProduct, listProducts, setProductActive } from "@/lib/services/products";
import { searchPosProducts } from "@/lib/services/pos";
import { createQuotation, quotationForBill } from "@/lib/services/quotations";
import { createReturn, returnableItems } from "@/lib/services/returns";
import { holdBill, resumeHeldBill } from "@/lib/services/held";
import { LOGIN_MAX_FAILS, ownerApproval, setUserPassword, verifyLogin } from "@/lib/services/users";
import type { DB } from "@/lib/db";
import { setup, txn } from "./helpers";

const bill = (items: SaleInput["items"], extra: Partial<SaleInput> = {}): SaleInput => ({
  clientTxnId: txn(), items, discount: 0, customerId: null, payments: [{ method: "cash", amount: 100_000_00 }], ...extra,
});
const custom = (price: number, cost: number | null = null) => ({ productId: 0, quantity: 2, custom: { name: "Special valve", unit: "piece", price: price * 100, cost: cost === null ? null : cost * 100 } });
const audits = (db: DB, action: string) => db.prepare("SELECT * FROM audit_log WHERE action = ?").all(action) as { user_id: number; after: string; reason: string }[];

describe("Discount in rupees or percent", () => {
  it("reads both, rounds a percent to whole rupees", () => {
    expect(discountPaisa("50", 1000_00)).toBe(50_00);
    expect(discountPaisa("5%", 1000_00)).toBe(50_00);
    expect(discountPaisa("2.5%", 1235_00)).toBe(31_00);
    expect(discountPaisa("", 1000_00)).toBe(0);
    expect(discountPaisa("%", 1000_00)).toBe(0);
    expect(discountPaisa("abc", 1000_00)).toBe(0);
  });
});

describe("The Owner changes a price on one bill", () => {
  it("is used on the bill, recorded, and the product keeps its own price", () => {
    const { db, owner, product } = setup();
    const id = product("P1", 60, 100, 10);
    const r = completeSale(db, owner, bill([{ productId: id, quantity: 3, price: 80_00 }]));
    expect(r.total).toBe(240_00);
    expect(getSale(db, owner, r.saleId)!.profit).toBe(60_00);
    expect(getProduct(db, owner, id)!.sale_price).toBe(100_00);
    expect(JSON.parse(audits(db, "sale.change_price")[0].after)).toEqual([{ name: "Item P1", from: 100_00, to: 80_00 }]);
  });
  it("stays when a Cashier corrects that bill, and works on a quotation", () => {
    const { db, owner, cashier, product } = setup();
    const id = product("P1", 60, 100, 10);
    const r = completeSale(db, owner, bill([{ productId: id, quantity: 3, price: 80_00 }]));
    expect(editSale(db, cashier, r.saleId, bill([{ productId: id, quantity: 2 }]), "ghalat quantity").total).toBe(160_00);
    const q = createQuotation(db, owner, { items: [{ productId: id, quantity: 1, price: 70_00 }] });
    expect(q.total).toBe(70_00);
    expect(completeSale(db, cashier, bill([{ productId: id, quantity: 1 }], { quotationId: q.id })).total).toBe(70_00);
    expect(createQuotation(db, cashier, { items: [{ productId: id, quantity: 1, price: 70_00 }] }).total).toBe(100_00);
  });
  it("refuses a price that is not a whole number of paisa or is below zero", () => {
    const { db, owner, product } = setup();
    const id = product("P1", 60, 100, 10);
    for (const price of [-1, 1.5, NaN]) expect(() => completeSale(db, owner, bill([{ productId: id, quantity: 1, price }]))).toThrow("Qeemat sahi nahi");
  });
});

describe("Custom item (not in the product list)", () => {
  it("is billed by name and price, moves no stock and is in no product list", () => {
    const { db, owner, cashier, product } = setup();
    const id = product("P1", 60, 100, 10);
    const r = completeSale(db, cashier, bill([{ productId: id, quantity: 1 }, custom(150, 100), custom(40)]));
    expect(r.total).toBe(480_00);
    const s = getSale(db, owner, r.saleId)!;
    expect(s.items.map((i) => [i.product_name, i.quantity, i.sale_price])).toEqual([["Item P1", 1, 100_00], ["Special valve", 2, 150_00], ["Special valve", 2, 40_00]]);
    expect(s.profit).toBe(40_00 + 100_00); // unknown purchase price: no profit is claimed
    expect(getProduct(db, owner, id)!.quantity).toBe(9);
    expect(listProducts(db, owner, { includeInactive: true }).some((p) => p.is_custom)).toBe(false);
    expect(searchPosProducts(db, cashier, { section: "A", q: "custom" }).items.some((p) => p.code.startsWith("*"))).toBe(false);
    expect((db.prepare("SELECT COUNT(*) AS n FROM stock_movements m JOIN products p ON p.id = m.product_id WHERE p.is_custom = 1").get() as { n: number }).n).toBe(0);
  });
  it("can be returned, cancelled and edited without touching stock", () => {
    const { db, owner } = setup();
    const stock = () => (db.prepare("SELECT quantity FROM products WHERE is_custom = 1").get() as { quantity: number }).quantity;
    const a = completeSale(db, owner, bill([custom(150)]));
    const line = returnableItems(db, owner, a.saleId).items[0];
    expect(createReturn(db, owner, { saleId: a.saleId, items: [{ saleItemId: line.id, quantity: 1 }], reason: "size ghalat" }).total).toBe(150_00);
    const b = completeSale(db, owner, bill([custom(150, 90)]));
    const e = saleForEdit(db, owner, b.saleId);
    expect(e.lines[0].custom).toEqual({ name: "Special valve", unit: "piece", price: 150_00, cost: 90_00 });
    const c = editSale(db, owner, b.saleId, bill([{ productId: 0, quantity: 1, custom: e.lines[0].custom }]), "ek hi tha");
    expect(c.total).toBe(150_00);
    cancelSale(db, owner, c.saleId, "test");
    expect(stock()).toBe(0);
  });
  it("goes through hold and a quotation", () => {
    const { db, owner, cashier } = setup();
    const id = holdBill(db, cashier, { data: { lines: [{ productId: 0, qty: 2, custom: custom(150, 100).custom }], discount: "5%", customerId: null } });
    const held = resumeHeldBill(db, cashier, id);
    expect(held).toMatchObject({ discount: "5%", lines: [{ qty: 2, custom: { name: "Special valve", price: 150_00, cost: 100_00 } }] });
    const q = createQuotation(db, owner, { items: [custom(150, 100)] });
    const back = quotationForBill(db, cashier, q.id);
    expect(back.lines[0].custom).toMatchObject({ name: "Special valve", price: 150_00, cost: 100_00 });
    expect(completeSale(db, cashier, bill([{ productId: 0, quantity: 2, custom: back.lines[0].custom }], { quotationId: q.id })).total).toBe(300_00);
  });
  it("needs a name and a price, and its hidden product cannot be billed directly", () => {
    const { db, owner } = setup();
    const item = (c: object) => bill([{ productId: 0, quantity: 1, custom: { name: "Valve", unit: "piece", price: 100, ...c } }]);
    expect(() => completeSale(db, owner, item({ name: " " }))).toThrow("naam likhein");
    expect(() => completeSale(db, owner, item({ price: 0 }))).toThrow("qeemat likhein");
    expect(() => completeSale(db, owner, item({ cost: -5 }))).toThrow("kharid qeemat");
    completeSale(db, owner, item({}));
    const hidden = (db.prepare("SELECT id FROM products WHERE is_custom = 1").get() as { id: number }).id;
    setProductActive(db, owner, hidden, true);
    expect(() => completeSale(db, owner, bill([{ productId: hidden, quantity: 1 }]))).toThrow("available nahi");
  });
});

describe("The Cashier's limits and the Owner's approval", () => {
  const limited = () => {
    const s = setup();
    setCashierRules(s.db, s.owner, { maxDiscountPct: 5, customItems: false });
    return { ...s, id: s.product("P1", 60, 100, 100) };
  };
  it("has no limit until the Owner sets one; only the Owner can", () => {
    const { db, cashier, product } = setup();
    const id = product("P1", 60, 100, 10);
    expect(getCashierRules(db)).toEqual({ maxDiscountPct: null, customItems: true });
    expect(completeSale(db, cashier, bill([{ productId: id, quantity: 1 }], { discount: 50_00 })).total).toBe(50_00);
    expect(() => setCashierRules(db, cashier, { maxDiscountPct: 90, customItems: true })).toThrow();
  });
  it("lets a Cashier go up to the limit; more needs the Owner, who is recorded", () => {
    const { db, owner, cashier, id } = limited();
    const items = [{ productId: id, quantity: 10 }];
    expect(completeSale(db, cashier, bill(items, { discount: 50_00 })).total).toBe(950_00);
    expect(() => completeSale(db, cashier, bill(items, { discount: 51_00 }))).toThrow("Owner ka password");
    expect(() => completeSale(db, cashier, bill([custom(100)]))).toThrow("Owner ka password");
    expect(completeSale(db, owner, bill(items, { discount: 300_00 })).total).toBe(700_00);
    completeSale(db, cashier, bill(items, { discount: 200_00 }), owner);
    expect(audits(db, "sale.owner_approved")).toHaveLength(1);
    expect(audits(db, "sale.owner_approved")[0].user_id).toBe(owner.id);
  });
  it("keeps what the Owner already agreed to: their quotation, and a saved bill being corrected", () => {
    const { db, owner, cashier, id } = limited();
    const items = [{ productId: id, quantity: 10 }];
    const q = createQuotation(db, owner, { items: [...items, custom(100)], discount: 240_00 }); // 20 % of 1,200
    const quoted = bill([...items, custom(100)], { discount: 240_00, quotationId: q.id });
    const r = completeSale(db, cashier, quoted);
    expect(r.total).toBe(960_00);
    expect(() => editSale(db, cashier, r.saleId, bill(items, { discount: 240_00 }), "valve nahi liya")).toThrow("Owner ka password");
    expect(editSale(db, cashier, r.saleId, bill(items, { discount: 200_00 }), "valve nahi liya").total).toBe(800_00);
    // A Cashier's own quotation does not lift the limit.
    const own = createQuotation(db, cashier, { items, discount: 500_00 });
    expect(() => completeSale(db, cashier, bill(items, { discount: 500_00, quotationId: own.id }))).toThrow("Owner ka password");
  });
  it("keeps a bill that was already made offline, but puts it on record", () => {
    const { db, cashier, id } = limited();
    completeSale(db, cashier, bill([{ productId: id, quantity: 10 }], { discount: 100_00, offline: { createdAt: new Date().toISOString(), prices: {} } }));
    expect(audits(db, "sale.offline_beyond_limit")).toHaveLength(1);
  });
  it("accepts any Owner's own password, locks after wrong tries and leaves the Owner's login open", () => {
    const { db, owner, cashier } = setup();
    expect(() => ownerApproval(db, cashier, "owner123")).toThrow("password ghalat"); // the starting password never approves
    setUserPassword(db, owner, owner.id, "Meezan-77");
    expect(ownerApproval(db, cashier, "Meezan-77").id).toBe(owner.id);
    expect(() => ownerApproval(db, cashier, "secret1")).toThrow("password ghalat"); // the Cashier's own password
    for (let i = 1; i < LOGIN_MAX_FAILS; i++) expect(() => ownerApproval(db, cashier, "x")).toThrow();
    expect(() => ownerApproval(db, cashier, "Meezan-77")).toThrow("Bohat dafa");
    expect(verifyLogin(db, "owner", "Meezan-77")).not.toBeNull();
  });
});
