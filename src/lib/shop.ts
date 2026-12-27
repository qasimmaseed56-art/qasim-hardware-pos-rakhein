import type { T } from "./i18n";

// The shop's name, phone and look, shown on screens, receipts, quotations and messages.
// The Owner changes them in Settings (services/shop-profile.ts); these are the values until then.
// Owner's decision (16 Dec 2026): the shop is "Meezan Hardware and Paint Store" (from the old store software's settings).

export const SHOP_COLORS = ["blue", "green", "teal", "red", "black"] as const;
export type ShopColor = (typeof SHOP_COLORS)[number];

export type Shop = {
  name: string;
  /** Second line under the name; may be empty. */
  sub: string;
  phone: string;
  address: string;
  /** Last lines of the receipt. */
  footer: string;
  /** Colour of the buttons and menus (globals.css, data-color). */
  color: ShopColor;
};
/** `logo` is where the logo picture is loaded from; null = no logo. */
export type ShopView = Shop & { logo: string | null };

export const DEFAULT_SHOP: Shop = {
  name: "Meezan Hardware",
  sub: "and Paint Store",
  phone: "0334 1212022",
  address: "",
  footer: "Shukriya! Dobara tashreef layein.",
  color: "blue",
};

/** Name on one line, for messages and titles. */
export const shopFull = (s: Pick<Shop, "name" | "sub">) => `${s.name} ${s.sub}`.trim();

/** The name for the screens: the shop's own name has an Urdu spelling, a name typed in Settings is shown as typed. */
export function shopTitle(s: Pick<Shop, "name" | "sub">, tr: T): { name: string; sub: string } {
  const own = s.name === DEFAULT_SHOP.name && s.sub === DEFAULT_SHOP.sub;
  return own ? { name: tr("shopName"), sub: tr("shopSub") } : { name: s.name, sub: s.sub };
}
