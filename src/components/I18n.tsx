"use client";

import { createContext, useContext } from "react";
import { makeT, type T } from "@/lib/i18n";

const LangContext = createContext("en");

export function I18nProvider({ lang, children }: { lang: string; children: React.ReactNode }) {
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}

/** Translate function for client components. */
export function useT(): T {
  return makeT(useContext(LangContext));
}

export function useLang(): string {
  return useContext(LangContext);
}
