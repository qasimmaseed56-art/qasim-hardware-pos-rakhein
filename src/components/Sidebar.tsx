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

/** `more`: kept under "More", for screens that are not needed every day. `badge`: a number that needs attention. */
export type NavItem = { href: string; label: string; icon: IconName; more?: boolean; badge?: number };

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
        className="menu-item flex items-center gap-3 rounded-lg px-3 py-[0.55rem] short:py-1 text-[0.92rem] font-medium"
      >
        <Icon name={it.icon} className="size-[1.15rem]" />
        <span className="flex-1 truncate">{it.label}</span>
        {!!it.badge && <span className="rounded-full bg-red-600 px-2 py-0.5 text-[0.7rem] font-bold leading-4 text-white tabular-nums" title={tr("lowStock")}>{it.badge > 999 ? "999+" : it.badge}</span>}
      </Link>
    );
  };

  const more = items.filter((i) => i.more);
  const inMore = more.some((i) => isActive(i.href));
  const initials = userName.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  return (
    <>
      <div className="no-print sticky top-0 z-40 flex items-center justify-between menu px-4 py-3 md:hidden">
        <span className="font-semibold">{title.name} {title.sub}</span>
        <button className="btn menu-item" onClick={() => setOpen(!open)} aria-label={tr("menu")}>
          <Icon name={open ? "x" : "menu"} className="size-5" /> {tr("menu")}
        </button>
      </div>
      <aside
        className={`no-print ${open ? "flex" : "hidden"} md:flex flex-col fixed md:sticky top-0 z-30 h-dvh w-64 shrink-0 border-e menu menu-line`}
      >
        <div className="flex items-center gap-3 px-5 pt-5 pb-4 short:pt-3 short:pb-2">
          <ShopMark logo={shop.logo} className="size-9 rounded-lg shadow-sm ring-1 ring-white/20" icon="size-5" />
          <div className="min-w-0">
            <div className="truncate text-[0.95rem] font-semibold leading-tight">{title.name}</div>
            <div className="truncate text-[0.72rem] menu-dim">{title.sub}</div>
          </div>
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 short:pb-1">
          <div className="space-y-0.5">{items.filter((i) => !i.more).map(link)}</div>
          {more.length > 0 && (
            // Opens by itself while one of its screens is on show.
            <details key={String(inMore)} open={inMore} className="group/more mt-0.5">
              <summary className="menu-item flex cursor-pointer list-none items-center gap-3 rounded-lg px-3 py-[0.55rem] short:py-1 text-[0.92rem] font-medium [&::-webkit-details-marker]:hidden">
                <Icon name="menu" className="size-[1.15rem]" />
                <span className="flex-1">{tr("menuMore")}</span>
                <Icon name="chevronRight" className="size-4 rotate-90 transition-transform group-open/more:-rotate-90" />
              </summary>
              <div className="mt-0.5 space-y-0.5 ps-3">{more.map(link)}</div>
            </details>
          )}
        </nav>
        <div className="border-t menu-line p-3 short:px-3 short:py-1">
          <div className="flex items-center gap-3 rounded-lg px-2 py-2 short:py-1">
            <span className="grid size-9 place-items-center rounded-full bg-slate-800 text-xs font-semibold text-slate-200 ring-1 ring-white/10">{initials}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">{userName}</div>
              <div className="truncate text-xs menu-dim">{role}</div>
            </div>
            <form action={logoutAction} onSubmit={() => { if ("caches" in window) void caches.delete("qh-pos-v1"); }}>
              <button className="grid size-8 place-items-center rounded-md menu-item" title={tr("logout")} aria-label={tr("logout")}>
                <Icon name="logout" className="size-4" />
              </button>
            </form>
          </div>
          <label className="mt-1 flex items-center gap-2 rounded-lg px-2 py-1.5 short:mt-0 short:py-0.5 menu-item">
            <Icon name="globe" className="size-4" />
            <select
              className="w-full cursor-pointer bg-transparent text-sm outline-none"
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
