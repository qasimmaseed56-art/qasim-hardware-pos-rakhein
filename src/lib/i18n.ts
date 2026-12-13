// Small label dictionary. Language is stored per user and can be switched without restarting.
export type Lang = "en" | "roman" | "ur";
export const LANGS: { id: Lang; label: string }[] = [
  { id: "en", label: "English" },
  { id: "roman", label: "Roman Urdu" },
  { id: "ur", label: "اردو" },
];

const dict = {
  dashboard: { en: "Dashboard", roman: "Dashboard", ur: "ڈیش بورڈ" },
  newSale: { en: "New Sale / Billing", roman: "Naya Bill", ur: "نیا بل" },
  products: { en: "Products & Stock", roman: "Maal aur Stock", ur: "مال اور اسٹاک" },
  customers: { en: "Customers / Khata", roman: "Customer / Khata", ur: "گاہک / کھاتہ" },
  purchases: { en: "Purchases & Suppliers", roman: "Khareed aur Supplier", ur: "خریداری اور سپلائر" },
  reports: { en: "Reports & Profit", roman: "Report aur Munafa", ur: "رپورٹ اور منافع" },
  reportsBasic: { en: "Reports", roman: "Report", ur: "رپورٹ" },
  totalMall: { en: "Total Mall", roman: "Total Maal", ur: "کل مال" },
  ai: { en: "AI Assistant", roman: "AI Madadgar", ur: "اے آئی مددگار" },
  settings: { en: "Settings", roman: "Settings", ur: "سیٹنگز" },
  bills: { en: "Saved Bills", roman: "Purane Bill", ur: "محفوظ بل" },
  dayClose: { en: "Day Closing", roman: "Din Band", ur: "دن بند" },
  logout: { en: "Log out", roman: "Log out", ur: "لاگ آؤٹ" },
  searchProduct: { en: "Search Product", roman: "Product Talaash", ur: "پروڈکٹ تلاش" },
  addProduct: { en: "Add Product", roman: "Naya Product", ur: "نیا پروڈکٹ" },
  todaySales: { en: "Today's Sales", roman: "Aaj ki Sale", ur: "آج کی سیل" },
  dueToday: { en: "Collect today", roman: "Aaj kis se lena hai", ur: "آج کس سے لینا ہے" },
  completeSale: { en: "Complete Sale", roman: "Bill Mukammal", ur: "بل مکمل" },
} as const;

export type LabelKey = keyof typeof dict;

export function t(lang: string, key: LabelKey): string {
  const l = (["en", "roman", "ur"].includes(lang) ? lang : "en") as Lang;
  return dict[key][l];
}
