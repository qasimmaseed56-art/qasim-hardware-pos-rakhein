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

type Searchable = {
  name: string; code: string; barcode?: string | null; brand?: string | null; size?: string | null;
  // Paints (SRS PT-02): search by shade name, shade code, brand or finish.
  shade_name?: string | null; shade_code?: string | null; finish?: string | null;
  shadeName?: string | null; shadeCode?: string | null;
};

/** Ranks matches: exact code/barcode/shade code first, then names starting with the query, then the rest. */
export function rankProducts<T extends Searchable>(items: T[], query: string, limit: number): T[] {
  const match = makeMatcher(query);
  if (!match) return [];
  const q = compact(query);
  const score = (p: T) =>
    compact(p.code) === q || (p.barcode && compact(p.barcode) === q) ||
    ((p.shade_code ?? p.shadeCode) && compact(String(p.shade_code ?? p.shadeCode)) === q) ? 0 : compact(p.name).startsWith(q) || compact(p.code).startsWith(q) ? 1 : 2;
  return items.filter((p) => match(p.name, p.code, p.barcode, p.brand, p.size, p.shade_name ?? p.shadeName, p.shade_code ?? p.shadeCode, p.finish)).sort((a, b) => score(a) - score(b)).slice(0, limit);
}
