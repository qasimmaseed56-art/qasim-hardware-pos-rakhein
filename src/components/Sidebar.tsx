"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { logoutAction, setLanguageAction } from "@/app/actions";
import { LANGS } from "@/lib/i18n";
import { useT } from "./I18n";

/** `group` starts a new labelled block in the menu (the label is shown once, above its first item). */
export type NavItem = { href: string; label: string; icon: string; soon?: boolean; group?: string };

export default function Sidebar({ items, userName, role, lang }: { items: NavItem[]; userName: string; role: string; lang: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const tr = useT();
  const search = useSearchParams();
  const all = items;
  // A link with a query (e.g. /sale?section=paint) is active only when the query matches;
  // the plain link with the same path (/sale) is then not active.
  const queryMatches = (href: string) => {
    const [path, q] = href.split("?");
    if (!q || !pathname.startsWith(path)) return false;
    return [...new URLSearchParams(q)].every(([k, v]) => search.get(k) === v);
  };
  const isActive = (href: string) => {
    if (href.includes("?")) return queryMatches(href);
    if (href === "/") return pathname === "/";
    return pathname.startsWith(href) && !all.some((o) => o.href.startsWith(href + "?") && queryMatches(o.href));
  };

  const link = (it: NavItem) => (
    <Link
      key={it.href}
      href={it.href}
      onClick={() => setOpen(false)}
      className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-[1.02rem] font-medium ${
        isActive(it.href) ? "bg-brand-600 text-white" : "text-gray-200 hover:bg-white/10"
      }`}
    >
      <span className="text-xl w-7 text-center" aria-hidden>{it.icon}</span>
      <span className="flex-1">{it.label}</span>
      {it.soon && <span className="text-[0.65rem] rounded bg-white/15 px-1.5 py-0.5">{tr("soon")}</span>}
    </Link>
  );

  return (
    <>
      <div className="no-print md:hidden flex items-center justify-between bg-slate-900 text-white px-4 py-3">
        <span className="font-bold">{tr("shopName")}</span>
        <button className="btn bg-white/10" onClick={() => setOpen(!open)} aria-label={tr("menu")}>☰ {tr("menu")}</button>
      </div>
      <aside
        className={`no-print ${open ? "block" : "hidden"} md:flex md:flex-col fixed md:sticky top-0 z-30 h-screen w-72 shrink-0 bg-slate-900 text-white p-3 overflow-y-auto`}
      >
        <div className="px-3 py-3 mb-2">
          <div className="text-lg font-bold leading-tight">{tr("shopName")}</div>
          <div className="text-xs text-gray-400">{tr("shopSub")}</div>
        </div>
        <nav className="flex flex-col gap-0.5">
          {items.map((it, i) => (
            <div key={it.href}>
              {it.group && it.group !== items[i - 1]?.group && (
                <div className={`px-3 pb-1 text-[0.7rem] font-semibold uppercase tracking-wide text-gray-400 ${i ? "mt-3 pt-3 border-t border-white/10" : ""}`}>{it.group}</div>
              )}
              {link(it)}
            </div>
          ))}
        </nav>
        <div className="mt-auto pt-4 border-t border-white/10 px-2 text-sm">
          <div className="font-semibold">{userName}</div>
          <div className="text-gray-400 mb-2">{role}</div>
          <select
            className="w-full rounded bg-white/10 px-2 py-1.5 mb-2"
            value={lang}
            onChange={(e) => setLanguageAction(e.target.value)}
            aria-label="Language / زبان"
          >
            {LANGS.map((l) => <option key={l.id} value={l.id} className="text-black">{l.label}</option>)}
          </select>
          <form action={logoutAction} onSubmit={() => { if ("caches" in window) void caches.delete("qh-pos-v1"); }}><button className="w-full rounded bg-white/10 px-2 py-1.5 hover:bg-white/20">{tr("logout")}</button></form>
        </div>
      </aside>
    </>
  );
}
