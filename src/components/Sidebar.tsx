"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { logoutAction, setLanguageAction } from "@/app/actions";
import { LANGS } from "@/lib/i18n";
import { shopTitle } from "@/lib/shop";
import { useShop, useT } from "./I18n";
import ShopMark from "./ShopMark";
import { Icon, type IconName } from "./Icon";

/** `group` starts a new labelled block in the menu (the label is shown once, above its first item). */
export type NavItem = { href: string; label: string; icon: IconName; soon?: boolean; group?: string };

export default function Sidebar({ items, userName, role, lang }: { items: NavItem[]; userName: string; role: string; lang: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const tr = useT();
  const shop = useShop();
  const title = shopTitle(shop, tr);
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

  const link = (it: NavItem) => {
    const active = isActive(it.href);
    return (
      <Link
        key={it.href}
        href={it.href}
        onClick={() => setOpen(false)}
        aria-current={active ? "page" : undefined}
        className={`group flex items-center gap-3 rounded-lg px-3 py-[0.4rem] text-[0.88rem] font-medium transition-colors ${
          active ? "bg-white/[0.09] text-white" : "text-slate-400 hover:bg-white/[0.05] hover:text-slate-100"
        }`}
      >
        <Icon name={it.icon} className={`size-[1.15rem] ${active ? "text-brand-200" : "text-slate-500 group-hover:text-slate-300"}`} />
        <span className="flex-1 truncate">{it.label}</span>
        {it.soon && <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[0.65rem] font-semibold text-slate-300">{tr("soon")}</span>}
      </Link>
    );
  };

  const initials = userName.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  return (
    <>
      <div className="no-print sticky top-0 z-40 flex items-center justify-between bg-slate-950 px-4 py-3 text-white md:hidden">
        <span className="font-semibold">{title.name} {title.sub}</span>
        <button className="btn-ghost !text-slate-200 hover:!bg-white/10" onClick={() => setOpen(!open)} aria-label={tr("menu")}>
          <Icon name={open ? "x" : "menu"} className="size-5" /> {tr("menu")}
        </button>
      </div>
      <aside
        className={`no-print ${open ? "flex" : "hidden"} md:flex flex-col fixed md:sticky top-0 z-30 h-screen w-64 shrink-0 border-e border-white/5 bg-slate-950 text-white`}
      >
        <div className="flex items-center gap-3 px-5 pt-5 pb-4">
          <ShopMark logo={shop.logo} className="size-9 rounded-lg shadow-sm ring-1 ring-white/10" icon="size-5" />
          <div className="min-w-0">
            <div className="truncate text-[0.95rem] font-semibold leading-tight">{title.name}</div>
            <div className="truncate text-[0.72rem] text-slate-400">{title.sub}</div>
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-4">
          {items.map((it, i) => (
            <div key={it.href}>
              {it.group && it.group !== items[i - 1]?.group && (
                <div className="px-3 pt-4 pb-1 text-[0.68rem] font-semibold uppercase tracking-[0.08em] text-slate-500">{it.group}</div>
              )}
              {link(it)}
            </div>
          ))}
        </nav>
        <div className="border-t border-white/[0.07] p-3">
          <div className="flex items-center gap-3 rounded-lg px-2 py-2">
            <span className="grid size-9 place-items-center rounded-full bg-slate-800 text-xs font-semibold text-slate-200 ring-1 ring-white/10">{initials}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">{userName}</div>
              <div className="truncate text-xs text-slate-400">{role}</div>
            </div>
            <form action={logoutAction} onSubmit={() => { if ("caches" in window) void caches.delete("qh-pos-v1"); }}>
              <button className="grid size-8 place-items-center rounded-md text-slate-400 hover:bg-white/10 hover:text-white" title={tr("logout")} aria-label={tr("logout")}>
                <Icon name="logout" className="size-4" />
              </button>
            </form>
          </div>
          <label className="mt-1 flex items-center gap-2 rounded-lg px-2 py-1.5 text-slate-400 hover:bg-white/[0.05]">
            <Icon name="globe" className="size-4" />
            <select
              className="w-full cursor-pointer bg-transparent text-sm text-slate-300 outline-none"
              value={lang}
              onChange={(e) => setLanguageAction(e.target.value)}
              aria-label="Language / زبان"
            >
              {LANGS.map((l) => <option key={l.id} value={l.id} className="text-black">{l.label}</option>)}
            </select>
          </label>
        </div>
      </aside>
    </>
  );
}
