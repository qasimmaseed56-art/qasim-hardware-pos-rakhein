// The shop's three parts (owner's decision, 15 Dec 2026): each has its own products, bill, stock and reports.
// "A" is the old code for Hardware & Sanitary and is kept so older bills and backups still match.
export const SECTIONS = ["A", "electric", "paint"] as const;
export type Section = (typeof SECTIONS)[number];

export function isSection(v: unknown): v is Section {
  return typeof v === "string" && (SECTIONS as readonly string[]).includes(v);
}

/** A section from a URL / form value; anything else gives `fallback`. */
export function parseSection<T extends Section | undefined>(v: unknown, fallback: T): Section | T {
  return isSection(v) ? v : fallback;
}

export const SECTION_META: Record<Section, {
  icon: string; label: "sectionA" | "sectionElectric" | "sectionPaint"; sale: "sectionAShort" | "sectionElectricSale" | "sectionPaintSale";
  printName: string; excelName: string; hero: string; button: string; badge: "blue" | "amber" | "green";
}> = {
  A: {
    icon: "🔧", label: "sectionA", sale: "sectionAShort", printName: "HARDWARE / SANITARY", excelName: "Hardware & Sanitary",
    hero: "bg-brand-600 border-brand-600", button: "bg-brand-600 text-white", badge: "blue",
  },
  electric: {
    icon: "💡", label: "sectionElectric", sale: "sectionElectricSale", printName: "ELECTRIC", excelName: "Electric",
    hero: "bg-gradient-to-r from-amber-500 to-yellow-500 border-amber-500", button: "bg-amber-500 text-white", badge: "green",
  },
  paint: {
    icon: "🎨", label: "sectionPaint", sale: "sectionPaintSale", printName: "PAINTS", excelName: "Paints",
    hero: "bg-gradient-to-r from-fuchsia-700 to-orange-500 border-fuchsia-700", button: "bg-fuchsia-700 text-white", badge: "amber",
  },
};

/** The New Bill link for a section. */
export function saleHref(s: Section) {
  return s === "A" ? "/sale" : `/sale?section=${s}`;
}

/** One-time move of electrical products into the Electric section (category names in English or Roman Urdu). */
export const ELECTRIC_CATEGORY_SQL =
  "(lower(category) LIKE '%electric%' OR lower(category) LIKE '%bijli%' OR lower(category) LIKE '%wire%' OR lower(category) LIKE '%cable%'" +
  " OR lower(category) LIKE '%switch%' OR lower(category) LIKE '%light%' OR lower(category) LIKE '%bulb%')";

/** Section names inside server messages (Roman Urdu messages are translated in messages.ts). */
export const SECTION_MSG_NAME: Record<Section, string> = { A: "Hardware / Sanitary", electric: "Electric", paint: "Paints" };

/** "<item>" belongs to another section: the message used by bills, quotations and held bills. */
export function wrongSectionMessage(itemName: string, itemSection: Section) {
  const n = SECTION_MSG_NAME[itemSection];
  return `"${itemName}" ${n} ka item hai. Ye ${n} bill mein banayein.`;
}
