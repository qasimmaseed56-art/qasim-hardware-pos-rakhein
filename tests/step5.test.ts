import { describe, expect, it } from "vitest";
import { completeSale, getSale } from "@/lib/services/sales";
import { createProduct, getProduct, updateProduct } from "@/lib/services/products";
import { createCustomer } from "@/lib/services/customers";
import { productRates } from "@/lib/services/rates";
import { cancelQuotation, createQuotation, getQuotation, listQuotations, quotationForBill } from "@/lib/services/quotations";
import { createPurchase, createSupplier, getPurchase, getSupplier, purchaseSummary, receivePurchase } from "@/lib/services/purchases";
import { expectedCash } from "@/lib/services/reports";
import { dashboardData } from "@/lib/services/dashboard";
import { landedCosts, suggestSalePrice } from "@/lib/money";
import { localDate } from "@/lib/time";
import { setup, txn } from "./helpers";

const cash = (amount: number) => [{ method: "cash" as const, amount }];

function withRates() {
  const s = setup();
  const pid = s.product("R1", 80, 100, 50); // cost Rs 80, sale Rs 100
  const p = getProduct(s.db, s.owner, pid)!;
  updateProduct(s.db, s.owner, pid, {
    name: p.name, code: p.code, category: p.category, unit: p.unit, purchasePrice: 8000, salePrice: 10000, reorderLevel: 2,
    rates: { contractor: 9000, shopkeeper: 9200 },
  });
  const contractor = createCustomer(s.db, s.owner, { name: "Test Contractor", customerType: "contractor" });
  const regular = createCustomer(s.db, s.owner, { name: "Test Regular", customerType: "regular" });
  return { ...s, pid, contractor, regular };
}

describe("Special rates for contractor / shopkeeper / regular (FR-25)", () => {
  it("saves rates on the product, empty removes one", () => {
    const { db, owner, pid } = withRates();
    expect(productRates(db, pid)).toEqual({ contractor: 9000, shopkeeper: 9200 });
    const p = getProduct(db, owner, pid)!;
    updateProduct(db, owner, pid, { name: p.name, code: p.code, category: p.category, unit: p.unit, purchasePrice: 8000, salePrice: 10000, reorderLevel: 2, rates: { shopkeeper: null } });
    expect(productRates(db, pid)).toEqual({ contractor: 9000 });
  });

  it("rejects a bad rate", () => {
    const { db, owner, pid } = withRates();
    const p = getProduct(db, owner, pid)!;
    expect(() => updateProduct(db, owner, pid, { name: p.name, code: p.code, category: p.category, unit: p.unit, purchasePrice: 8000, salePrice: 10000, reorderLevel: 2, rates: { contractor: -5 } }))
      .toThrow("Khaas rate sahi nahi hai.");
  });

  it("a contractor's bill uses the contractor rate; walk-in and a customer type without a rate pay the normal price", () => {
    const { db, cashier, pid, contractor, regular } = withRates();
    const a = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 2 }], discount: 0, customerId: contractor, payments: cash(18000) });
    expect(a.total).toBe(18000);
    const b = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: cash(10000) });
    expect(b.total).toBe(10000);
    const c = completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: regular, payments: cash(10000) });
    expect(c.total).toBe(10000);
  });
});

describe("Quotation (FR-22)", () => {
  it("creates a quotation at the customer's rate without touching stock", () => {
    const { db, cashier, owner, pid, contractor } = withRates();
    const q = createQuotation(db, cashier, { customerId: contractor, items: [{ productId: pid, quantity: 3 }], validDays: 7 });
    expect(q.quoteNo).toMatch(/^QT-\d{6}$/);
    expect(q.total).toBe(27000);
    expect(getProduct(db, owner, pid)!.quantity).toBe(50);
    const full = getQuotation(db, cashier, q.id)!;
    expect(full.status).toBe("open");
    expect(full.expired).toBe(false);
    expect(full.items[0].price).toBe(9000);
  });

  it("turns into a bill at the quoted price even after the price went up, and only once", () => {
    const { db, owner, cashier, pid } = withRates();
    const q = createQuotation(db, cashier, { customerName: "Walk-in Ali", items: [{ productId: pid, quantity: 2 }] });
    const p = getProduct(db, owner, pid)!;
    updateProduct(db, owner, pid, { name: p.name, code: p.code, category: p.category, unit: p.unit, purchasePrice: 8000, salePrice: 12000, reorderLevel: 2 });
    const forBill = quotationForBill(db, cashier, q.id);
    expect(forBill.lines[0].price).toBe(10000);
    const sale = completeSale(db, cashier, { clientTxnId: txn(), quotationId: q.id, items: [{ productId: pid, quantity: 2 }], discount: 0, customerId: null, payments: cash(20000) });
    expect(sale.total).toBe(20000);
    expect(getProduct(db, owner, pid)!.quantity).toBe(48);
    const after = getQuotation(db, cashier, q.id)!;
    expect(after.status).toBe("converted");
    expect(after.sale_id).toBe(sale.saleId);
    expect(getSale(db, cashier, sale.saleId)).toBeTruthy();
    expect(() => completeSale(db, cashier, { clientTxnId: txn(), quotationId: q.id, items: [{ productId: pid, quantity: 2 }], discount: 0, customerId: null, payments: cash(20000) }))
      .toThrow("Ye quotation pehle hi bill ban chuki hai ya cancel hai.");
    expect(() => quotationForBill(db, cashier, q.id)).toThrow("Ye quotation pehle hi bill ban chuki hai ya cancel hai.");
  });

  it("an item added to a quotation bill that was not quoted uses the normal price", () => {
    const { db, cashier, pid, product } = withRates();
    const other = product("R2", 10, 20, 10);
    const q = createQuotation(db, cashier, { items: [{ productId: pid, quantity: 1 }] });
    const sale = completeSale(db, cashier, { clientTxnId: txn(), quotationId: q.id, items: [{ productId: pid, quantity: 1 }, { productId: other, quantity: 1 }], discount: 0, customerId: null, payments: cash(12000) });
    expect(sale.total).toBe(12000);
  });

  it("can be cancelled, then cannot be billed; validity days are checked; missing quotation errors", () => {
    const { db, cashier, pid } = withRates();
    expect(() => createQuotation(db, cashier, { items: [{ productId: pid, quantity: 1 }], validDays: 0 })).toThrow("Quotation kitne din chalegi, sahi likhein.");
    expect(() => createQuotation(db, cashier, { items: [{ productId: pid, quantity: 1 }], validDays: 91 })).toThrow("Quotation kitne din chalegi, sahi likhein.");
    const q = createQuotation(db, cashier, { items: [{ productId: pid, quantity: 1 }] });
    cancelQuotation(db, cashier, q.id);
    expect(listQuotations(db, cashier, { status: "cancelled" }).map((r) => r.id)).toContain(q.id);
    expect(() => completeSale(db, cashier, { clientTxnId: txn(), quotationId: q.id, items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: cash(10000) }))
      .toThrow("Ye quotation pehle hi bill ban chuki hai ya cancel hai.");
    expect(() => quotationForBill(db, cashier, 99999)).toThrow("Quotation nahi mili.");
  });

  it("marks an old quotation as expired", () => {
    const { db, cashier, pid } = withRates();
    const q = createQuotation(db, cashier, { items: [{ productId: pid, quantity: 1 }], validDays: 1 });
    db.prepare("UPDATE quotations SET valid_until = '2000-01-01' WHERE id = ?").run(q.id);
    expect(getQuotation(db, cashier, q.id)!.expired).toBe(true);
    expect(quotationForBill(db, cashier, q.id).expired).toBe(true);
  });

  it("a paint item cannot go on a Section A quotation", () => {
    const { db, owner, cashier } = withRates();
    const paint = createProduct(db, owner, {
      name: "Test Paint", code: "TP1", category: "Paint", unit: "piece", purchasePrice: 100, salePrice: 200, reorderLevel: 0, openingQty: 5, section: "paint",
      paint: { paintType: "wall paint", shadeName: "White", shadeCode: "W1", shadeColor: "#FFFFFF", finish: "matt" },
    });
    expect(() => createQuotation(db, cashier, { items: [{ productId: paint, quantity: 1 }] })).toThrow(/Paints ka item hai/);
  });
});

describe("Purchase transport cost (FR-12) and sale price suggestion (FR-15)", () => {
  it("shares transport over lines by value, exactly", () => {
    // Rs 100 x 10 and Rs 50 x 20 = equal value; Rs 300 transport → Rs 150 each line → +15 and +7.50 per unit
    expect(landedCosts([{ unitCost: 10000, qty: 10 }, { unitCost: 5000, qty: 20 }], 30000)).toEqual([11500, 5750]);
    expect(landedCosts([{ unitCost: 10000, qty: 1 }], 0)).toEqual([10000]);
    // shares add up to the transport even when it does not divide evenly
    const lines = [{ unitCost: 333, qty: 3 }, { unitCost: 777, qty: 1 }, { unitCost: 100, qty: 7 }];
    const out = landedCosts(lines, 1001);
    const added = out.reduce((s, c, i) => s + (c - lines[i].unitCost) * lines[i].qty, 0);
    expect(Math.abs(added - 1001)).toBeLessThanOrEqual(lines.length * 1);
  });

  it("suggests a sale price that keeps the old margin, rounded to rupees", () => {
    expect(suggestSalePrice(8000, 10000, 8800)).toBe(11000);
    expect(suggestSalePrice(8000, 10000, 8000)).toBeNull();
    expect(suggestSalePrice(0, 10000, 8000)).toBeNull();
    expect(suggestSalePrice(3000, 4000, 3100)).toBe(4100); // 4133 → Rs 41
  });

  it("transport on the supplier's bill raises the payable and the landed cost; drawer cash unchanged", () => {
    const { db, owner, product } = setup();
    const pid = product("T1", 100, 130, 0);
    const sid = createSupplier(db, owner, { name: "Test Supplier T" });
    const before = expectedCash(db, localDate());
    const po = createPurchase(db, owner, {
      supplierId: sid, items: [{ productId: pid, quantity: 10, unitCost: 10000 }], receiveNow: true,
      transport: { amount: 5000, paidBy: "supplier" },
    });
    expect(getSupplier(db, owner, sid)!.payable).toBe(105000);
    expect(getProduct(db, owner, pid)!.purchase_price).toBe(10500);
    const p = getPurchase(db, owner, po.id)!;
    expect(p.total).toBe(105000);
    expect(p.transport_cost).toBe(5000);
    expect(p.transport_paid_by).toBe("supplier");
    expect(p.items[0].landed_cost).toBe(10500);
    expect(expectedCash(db, localDate())).toBe(before);
    const sum = purchaseSummary(db, owner, localDate(), localDate());
    expect(sum.transportBySupplier).toBe(5000);
    expect(sum.transportByShop).toBe(0);
  });

  it("transport the shop paid in cash comes out of the drawer, not the payable", () => {
    const { db, owner, product } = setup();
    const pid = product("T2", 100, 130, 0);
    const sid = createSupplier(db, owner, { name: "Test Supplier S" });
    const before = expectedCash(db, localDate());
    const po = createPurchase(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 10, unitCost: 10000 }], receiveNow: false });
    receivePurchase(db, owner, po.id, { items: [{ productId: pid, quantity: 10, unitCost: 10000 }], transport: { amount: 2000, paidBy: "shop", method: "cash" } });
    expect(getSupplier(db, owner, sid)!.payable).toBe(100000);
    expect(getProduct(db, owner, pid)!.purchase_price).toBe(10200);
    expect(expectedCash(db, localDate())).toBe(before - 2000);
    // paid from the bank: drawer unchanged
    const po2 = createPurchase(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 1, unitCost: 10000 }], receiveNow: true, transport: { amount: 500, paidBy: "shop", method: "bank" } });
    expect(getPurchase(db, owner, po2.id)!.transport_method).toBe("bank");
    expect(expectedCash(db, localDate())).toBe(before - 2000);
  });

  it("rejects bad transport and a bad new sale price", () => {
    const { db, owner, product } = setup();
    const pid = product("T3", 100, 130, 0);
    const sid = createSupplier(db, owner, { name: "Test Supplier X" });
    const base = { supplierId: sid, items: [{ productId: pid, quantity: 1, unitCost: 10000 }], receiveNow: true };
    expect(() => createPurchase(db, owner, { ...base, transport: { amount: -1, paidBy: "shop" } })).toThrow("Transport kharcha sahi nahi hai.");
    expect(() => createPurchase(db, owner, { ...base, transport: { amount: 100, paidBy: "nobody" as "shop" } })).toThrow("Transport kis ne diya, chunein.");
    expect(() => createPurchase(db, owner, { ...base, items: [{ productId: pid, quantity: 1, unitCost: 10000, newSalePrice: 0.5 }] })).toThrow("Nayi sale price sahi nahi hai.");
    expect(getProduct(db, owner, pid)!.quantity).toBe(0);
  });

  it("updates the sale price when a new one is given while receiving", () => {
    const { db, owner, product } = setup();
    const pid = product("T4", 100, 130, 0);
    const sid = createSupplier(db, owner, { name: "Test Supplier N" });
    createPurchase(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 5, unitCost: 11000, newSalePrice: 14500 }], receiveNow: true });
    const p = getProduct(db, owner, pid)!;
    expect(p.sale_price).toBe(14500);
    expect(p.purchase_price).toBe(11000);
    const log = db.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'product.price_change' AND target = ?").get(`product:${pid}`) as { n: number };
    expect(log.n).toBe(2);
  });
});

describe("Dashboard cards and alerts (FR-01..03)", () => {
  it("shows section sales, drawer cash, udhaar, low stock and payables to the Owner", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("D1", 50, 100, 1); // reorder level 2 → low
    const cust = createCustomer(db, owner, { name: "Test Udhaar", phone: "03005550211" });
    completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: cust, payments: cash(4000), dueDays: 0 });
    const sid = createSupplier(db, owner, { name: "Test Supplier D" });
    createPurchase(db, owner, { supplierId: sid, items: [{ productId: pid, quantity: 1, unitCost: 5000 }], receiveNow: true });
    const d = dashboardData(db, owner);
    expect(d.sales!.A).toBeGreaterThanOrEqual(10000);
    expect(d.sales!.total).toBe(d.sales!.A + d.sales!.paint);
    expect(d.cashInDrawer).toBe(expectedCash(db, localDate()));
    expect(d.udhaar!.pending).toBeGreaterThanOrEqual(6000);
    expect(d.udhaar!.overdueTop.some((c) => c.id === cust)).toBe(true);
    expect(d.lowStock!.top.some((p) => p.id === pid) || d.lowStock!.count > 5).toBe(true);
    expect(d.payables!.top.some((s) => s.id === sid)).toBe(true);
  });

  it("gives the Cashier the shop-wide cards, without supplier payables (final role rule, 16 Dec 2026)", () => {
    const { db, cashier } = setup();
    const d = dashboardData(db, cashier);
    expect(d.payables).toBeNull(); // supplier purchases / payments are Owner only
    expect(d.sales).not.toBeNull();
    expect(d.cashInDrawer).not.toBeNull();
    expect(d.lowStock).not.toBeNull();
    expect(d.udhaar).not.toBeNull();
  });
});

describe("Udhaar rules (owner's request, Dec 2026)", () => {
  it("needs a saved customer with a phone number; adding the phone makes it work", async () => {
    const { db, owner, cashier, product } = setup();
    const { setCustomerPhone } = await import("@/lib/services/customers");
    const pid = product("U1", 50, 100, 10);
    const sale = (customerId: number | null, dueDays = 3) =>
      completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId, payments: cash(0), dueDays });
    expect(() => sale(null)).toThrow("Udhaar ke liye customer chunna zaroori hai.");
    const noPhone = createCustomer(db, owner, { name: "No Phone" });
    expect(() => sale(noPhone)).toThrow("Udhaar ke liye customer ka phone number zaroori hai.");
    expect(() => setCustomerPhone(db, cashier, noPhone, "12")).toThrow("Phone number sahi likhein.");
    setCustomerPhone(db, cashier, noPhone, "0300-7654321");
    const r = sale(noPhone, 2);
    expect(r.credit).toBe(10000);
    const due = (db.prepare("SELECT due_date FROM sales WHERE id = ?").get(r.saleId) as { due_date: string }).due_date;
    const want = new Date(localDate() + "T00:00:00Z"); want.setUTCDate(want.getUTCDate() + 2);
    expect(due).toBe(want.toISOString().slice(0, 10));
  });

  it("accepts any pay-back days from 1 to 365", () => {
    const { db, owner, cashier, product } = setup();
    const pid = product("U2", 50, 100, 10);
    const c = createCustomer(db, owner, { name: "Days Test", phone: "03009998887" });
    const sale = (dueDays: number) =>
      completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: c, payments: cash(0), dueDays });
    expect(sale(1).credit).toBe(10000);
    expect(sale(45).credit).toBe(10000);
    expect(() => sale(400)).toThrow("Udhaar wapsi ke din 1 se 365 tak likhein.");
    expect(() => sale(2.5)).toThrow("Udhaar wapsi ke din 1 se 365 tak likhein.");
  });

  it("a cash bill still works for a walk-in", () => {
    const { db, cashier, product } = setup();
    const pid = product("U3", 50, 100, 10);
    expect(completeSale(db, cashier, { clientTxnId: txn(), items: [{ productId: pid, quantity: 1 }], discount: 0, customerId: null, payments: cash(10000) }).credit).toBe(0);
  });
});
