/** Quantities are kept to 3 decimals (feet, meter, kg, litre). */
export const roundQty = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Reads what was typed in a quantity box: "2", "1.5", ".5", "2.". Anything that is not a clear quantity
 * (empty, "1,5", letters, more than 3 decimals) is 0, which the screens show in red and never save.
 */
export function parseQty(text: string): number {
  const t = text.trim();
  return /^(\d+\.?\d{0,3}|\.\d{1,3})$/.test(t) ? roundQty(Number(t)) : 0;
}
