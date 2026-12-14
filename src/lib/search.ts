// Forgiving product matching used by every search box:
// - case does not matter, word order does not matter ("1/2 pvc" finds "PVC Pipe 1/2 inch")
// - punctuation is ignored inside codes ("pvc050" finds "PVC-050")
const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
const compact = (s: string) => norm(s).replace(/[^\p{L}\p{N}]+/gu, "");

export function makeMatcher(query: string) {
  const terms = norm(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return null;
  return (...fields: (string | null | undefined)[]) => {
    const text = norm(fields.filter(Boolean).join(" "));
    const flat = compact(text);
    return terms.every((t) => text.includes(t) || (compact(t) !== "" && flat.includes(compact(t))));
  };
}

/** Ranks matches: exact code/barcode first, then names starting with the query, then the rest. */
export function rankProducts<T extends { name: string; code: string; barcode?: string | null; brand?: string | null; size?: string | null }>(items: T[], query: string, limit: number): T[] {
  const match = makeMatcher(query);
  if (!match) return [];
  const q = compact(query);
  const score = (p: T) =>
    compact(p.code) === q || (p.barcode && compact(p.barcode) === q) ? 0 : compact(p.name).startsWith(q) || compact(p.code).startsWith(q) ? 1 : 2;
  return items.filter((p) => match(p.name, p.code, p.barcode, p.brand, p.size)).sort((a, b) => score(a) - score(b)).slice(0, limit);
}
