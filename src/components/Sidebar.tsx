"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { logoutAction, setLanguageAction } from "@/app/actions";
import { LANGS } from "@/lib/i18n";

export type NavItem = { href: string; label: string; icon: string; soon?: boolean };

export default function Sidebar({
  items, extra, userName, role, lang, logoutLabel,
}: { items: NavItem[]; extra: NavItem[]; userName: string; role: string; lang: string; logoutLabel: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  const link = (it: NavItem) => (
    <Link
      key={it.href}
      href={it.href}
      onClick={() => setOpen(false)}
      className={`flex items-center gap-3 rounded-lg px-3 py-3 text-[1.02rem] font-medium ${
        isActive(it.href) ? "bg-brand-600 text-white" : "text-gray-200 hover:bg-white/10"
      }`}
    >
      <span className="text-xl w-7 text-center" aria-hidden>{it.icon}</span>
      <span className="flex-1">{it.label}</span>
      {it.soon && <span className="text-[0.65rem] rounded bg-white/15 px-1.5 py-0.5">Soon</span>}
    </Link>
  );

  return (
    <>
      <div className="no-print md:hidden flex items-center justify-between bg-slate-900 text-white px-4 py-3">
        <span className="font-bold">Qasim Hardware</span>
        <button className="btn bg-white/10" onClick={() => setOpen(!open)} aria-label="Menu">☰ Menu</button>
      </div>
      <aside
        className={`no-print ${open ? "block" : "hidden"} md:flex md:flex-col fixed md:sticky top-0 z-30 h-screen w-72 shrink-0 bg-slate-900 text-white p-3 overflow-y-auto`}
      >
        <div className="px-3 py-3 mb-2">
          <div className="text-lg font-bold leading-tight">Qasim Hardware</div>
          <div className="text-xs text-gray-400">& Sanitary Store</div>
        </div>
        <nav className="flex flex-col gap-1">{items.map(link)}</nav>
        <div className="mt-4 border-t border-white/10 pt-3 flex flex-col gap-1">{extra.map(link)}</div>
        <div className="mt-auto pt-4 border-t border-white/10 px-2 text-sm">
          <div className="font-semibold">{userName}</div>
          <div className="text-gray-400 capitalize mb-2">{role}</div>
          <select
            className="w-full rounded bg-white/10 px-2 py-1.5 mb-2"
            value={lang}
            onChange={(e) => setLanguageAction(e.target.value)}
            aria-label="Language"
          >
            {LANGS.map((l) => <option key={l.id} value={l.id} className="text-black">{l.label}</option>)}
          </select>
          <form action={logoutAction}><button className="w-full rounded bg-white/10 px-2 py-1.5 hover:bg-white/20">{logoutLabel}</button></form>
        </div>
      </aside>
    </>
  );
}
