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

/** A product's search text, normalised once so many searches over a big list stay fast (New Sale, up to 10,000 products). */
export type PreparedItem<T> = { item: T; text: string; flat: string; exact: string[]; starts: string[] };

export function prepareProducts<T extends Searchable>(items: T[]): PreparedItem<T>[] {
  return items.map((p) => {
    const text = norm([p.name, p.code, p.barcode, p.brand, p.size, p.shade_name ?? p.shadeName, p.shade_code ?? p.shadeCode, p.finish].filter(Boolean).join(" "));
    const shade = p.shade_code ?? p.shadeCode;
    return {
      item: p, text, flat: compact(text),
      exact: [compact(p.code), p.barcode ? compact(p.barcode) : "", shade ? compact(String(shade)) : ""].filter(Boolean),
      starts: [compact(p.name), compact(p.code)],
    };
  });
}

/** Same matching and order as `rankProducts`, over a prepared list. */
export function rankPrepared<T>(items: PreparedItem<T>[], query: string, limit: number): T[] {
  const terms = norm(query).split(/\s+/).filter(Boolean).map((t) => [t, compact(t)] as const);
  if (!terms.length) return [];
  const q = compact(query);
  const hits: { item: T; score: number }[] = [];
  for (const p of items) {
    if (!terms.every(([t, c]) => p.text.includes(t) || (c !== "" && p.flat.includes(c)))) continue;
    hits.push({ item: p.item, score: p.exact.includes(q) ? 0 : p.starts.some((s) => s.startsWith(q)) ? 1 : 2 });
  }
  return hits.sort((a, b) => a.score - b.score).slice(0, limit).map((h) => h.item);
}
