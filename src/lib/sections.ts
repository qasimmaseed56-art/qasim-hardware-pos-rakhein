import type { IconName } from "@/components/Icon";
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
  icon: IconName; label: "sectionA" | "sectionElectric" | "sectionPaint"; sale: "sectionAShort" | "sectionElectricSale" | "sectionPaintSale";
  /** chip: soft icon background; accent: icon colour; solid: strong colour for the main button. */
  printName: string; excelName: string; chip: string; accent: string; solid: string; badge: "blue" | "amber" | "red";
}> = {
  A: {
    icon: "wrench", label: "sectionA", sale: "sectionAShort", printName: "HARDWARE / SANITARY", excelName: "Hardware & Sanitary",
    chip: "bg-brand-50 text-brand-700 ring-brand-100", accent: "text-brand-600", solid: "bg-slate-900 hover:bg-slate-800", badge: "blue",
  },
  electric: {
    icon: "zap", label: "sectionElectric", sale: "sectionElectricSale", printName: "ELECTRIC", excelName: "Electric",
    chip: "bg-amber-50 text-amber-700 ring-amber-100", accent: "text-amber-500", solid: "bg-slate-900 hover:bg-slate-800", badge: "amber",
  },
  paint: {
    icon: "paint", label: "sectionPaint", sale: "sectionPaintSale", printName: "PAINTS", excelName: "Paints",
    chip: "bg-rose-50 text-rose-700 ring-rose-100", accent: "text-rose-500", solid: "bg-slate-900 hover:bg-slate-800", badge: "red",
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
