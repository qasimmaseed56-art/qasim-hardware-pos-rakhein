"use client";

import { createContext, useContext } from "react";
import { DEFAULT_SHOP, type ShopView } from "@/lib/shop";
import { makeT, type T } from "@/lib/i18n";

const LangContext = createContext("en");
const ShopContext = createContext<ShopView>({ ...DEFAULT_SHOP, logo: null });

export function I18nProvider({ lang, shop, children }: { lang: string; shop: ShopView; children: React.ReactNode }) {
  return <LangContext.Provider value={lang}><ShopContext.Provider value={shop}>{children}</ShopContext.Provider></LangContext.Provider>;
}

/** Translate function for client components. */
export function useT(): T {
  return makeT(useContext(LangContext));
}

/** The shop's name, phone and logo from Settings. */
export function useShop(): ShopView {
  return useContext(ShopContext);
}

export function useLang(): string {
  return useContext(LangContext);
}
