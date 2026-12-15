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
