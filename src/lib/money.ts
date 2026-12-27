// Money helpers. All amounts are integers in paisa (Rs 1 = 100 paisa).

export function toPaisa(rupees: number | string): number {
  const n = typeof rupees === "string" ? Number(rupees.replace(/,/g, "").trim()) : rupees;
  if (!Number.isFinite(n)) throw new Error("Invalid amount");
  return Math.round(n * 100);
}

export function toRupees(paisa: number): number {
  return paisa / 100;
}

export function formatRs(paisa: number): string {
  const sign = paisa < 0 ? "-" : "";
  const abs = Math.abs(paisa);
  const rupees = Math.floor(abs / 100);
  const p = abs % 100;
  const r = rupees.toLocaleString("en-PK");
  return `${sign}Rs ${r}${p ? "." + String(p).padStart(2, "0") : ""}`;
}

/**
 * The bill discount typed in rupees ("50") or in percent ("5%"), in paisa. A percent is rounded to whole rupees, because
 * the counter gives notes, not paisa. Text that is not a number counts as no discount.
 */
export function discountPaisa(text: string, subtotal: number): number {
  const t = text.trim();
  if (!t) return 0;
  const pct = t.endsWith("%");
  try {
    const paisa = toPaisa(pct ? t.slice(0, -1) : t); // for a percent: hundredths of a percent
    return pct ? Math.round((subtotal * paisa) / 10000 / 100) * 100 : paisa;
  } catch { return 0; }
}

/** Line total for a quantity (can be fractional, e.g. 2.5 feet) at a unit price in paisa. */
export function lineTotal(unitPricePaisa: number, qty: number): number {
  return Math.round(unitPricePaisa * qty);
}

/** Profit numbers for the bill being made (all paisa). Used by the profit panel on the New Sale screen. */
export function billProfit(lines: { price: number; cost: number; qty: number }[], discount: number) {
  const saleTotal = lines.reduce((s, l) => s + lineTotal(l.price, l.qty), 0);
  const costTotal = lines.reduce((s, l) => s + lineTotal(l.cost, l.qty), 0);
  const profitBeforeDiscount = saleTotal - costTotal;
  const profitAfterDiscount = profitBeforeDiscount - discount;
  return {
    saleTotal, costTotal, profitBeforeDiscount, profitAfterDiscount,
    /** Largest discount that still does not sell below purchase cost. */
    maxDiscountNoLoss: Math.max(0, profitBeforeDiscount),
    /** Profit after discount as a percent of the purchase cost (null when cost is 0). */
    marginPct: costTotal > 0 ? Math.round((profitAfterDiscount / costTotal) * 1000) / 10 : null,
  };
}

/**
 * New SRS FR-12: transport on a purchase is shared over the lines by their value (whole paisa, the shares add up exactly),
 * and each product's cost becomes the landed cost per unit = supplier price + its transport share per unit.
 */
export function landedCosts(lines: { unitCost: number; qty: number }[], transport: number): number[] {
  const totals = lines.map((l) => lineTotal(l.unitCost, l.qty));
  const sum = totals.reduce((a, b) => a + b, 0);
  if (!(transport > 0) || !lines.length) return lines.map((l) => l.unitCost);
  // Lines worth nothing (e.g. free items) share by quantity instead.
  const weights = sum > 0 ? totals : lines.map((l) => l.qty);
  const wsum = weights.reduce((a, b) => a + b, 0);
  let given = 0;
  return lines.map((l, i) => {
    const share = i === lines.length - 1 ? transport - given : Math.floor((transport * weights[i]) / wsum);
    given += share;
    return l.unitCost + Math.round(share / l.qty);
  });
}

/** FR-15: a sale price that keeps the old profit margin on the new cost, rounded to whole rupees. */
export function suggestSalePrice(oldCost: number, oldSale: number, newCost: number): number | null {
  if (!(oldCost > 0) || !(oldSale > 0) || newCost === oldCost) return null;
  return Math.round((newCost * oldSale) / oldCost / 100) * 100;
}
