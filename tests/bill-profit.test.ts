import { describe, expect, it } from "vitest";
import { billProfit } from "@/lib/money";
import { can } from "@/lib/permissions";

describe("profit panel on the New Sale screen", () => {
  it("shows cost, sale and profit, and updates with the discount (spec 13.1 example)", () => {
    const b = billProfit([{ price: 600000, cost: 500000, qty: 1 }], 30000);
    expect(b.costTotal).toBe(500000);
    expect(b.saleTotal).toBe(600000);
    expect(b.profitBeforeDiscount).toBe(100000);
    expect(b.profitAfterDiscount).toBe(70000);
    expect(b.maxDiscountNoLoss).toBe(100000);
    expect(b.marginPct).toBe(14);
  });

  it("adds up several lines, fractional quantities, and goes negative when discount is more than profit", () => {
    const b = billProfit([{ price: 10000, cost: 8000, qty: 2.5 }, { price: 50000, cost: 45000, qty: 2 }], 20000);
    expect(b.costTotal).toBe(20000 + 90000);
    expect(b.saleTotal).toBe(25000 + 100000);
    expect(b.profitBeforeDiscount).toBe(15000);
    expect(b.profitAfterDiscount).toBe(-5000);
  });

  it("is for the owner only now that the cashier has a separate login, and cashier cannot see costs elsewhere", () => {
    expect(can("owner", "sale.view_bill_profit")).toBe(true);
    expect(can("cashier", "sale.view_bill_profit")).toBe(false);
    expect(can("cashier", "product.view_cost")).toBe(false);
    expect(can("cashier", "report.profit")).toBe(false);
  });
});
