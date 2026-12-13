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
