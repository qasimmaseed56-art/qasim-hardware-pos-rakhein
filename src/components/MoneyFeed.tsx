"use client";

import Link from "next/link";
import { useState } from "react";
import { formatRs } from "@/lib/money";
import { Toggle } from "./Charts";
import { useT } from "./I18n";

export type FeedRow = { key: string; time: string; title: string; note: string; amount: number; dir: "in" | "out" | "due"; href?: string };

const LOOK = {
  in: { sign: "+", box: "bg-emerald-50 text-emerald-700", text: "text-emerald-700" },
  out: { sign: "−", box: "bg-red-50 text-red-700", text: "text-red-700" },
  due: { sign: "…", box: "bg-amber-50 text-amber-800", text: "text-amber-800" },
} as const;

/** Today's money, latest first: what came in, what went out, and what was given on udhaar. */
export default function MoneyFeed({ rows }: { rows: FeedRow[] }) {
  const tr = useT();
  const [dir, setDir] = useState<"all" | "in" | "out">("all");
  const shown = rows.filter((r) => dir === "all" || r.dir === dir);
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-900">{tr("moneyToday")}</h2>
        <Toggle label={tr("moneyToday")} value={dir} onChange={setDir} options={[
          { value: "all", label: tr("all") }, { value: "in", label: tr("moneyIn") }, { value: "out", label: tr("moneyOut") },
        ]} />
      </div>
      {shown.length ? (
        <ul key={dir} className="-mx-2 max-h-[22rem] overflow-y-auto text-sm">
          {shown.map((r, i) => {
            const l = LOOK[r.dir];
            const inner = (
              <>
                <span className="w-11 shrink-0 text-xs text-slate-500 tabular-nums">{r.time}</span>
                <span aria-hidden className={`grid size-7 shrink-0 place-items-center rounded-full font-bold ${l.box}`}>{l.sign}</span>
                <span className="min-w-0 flex-1 truncate"><b className="font-semibold text-slate-900">{r.title}</b> <span className="text-slate-500">· {r.note}</span></span>
                <b className={`shrink-0 tabular-nums ${l.text}`} dir="ltr">{r.dir === "due" ? "" : l.sign + " "}{formatRs(r.amount)}</b>
              </>
            );
            const row = "flex items-center gap-3 rounded-lg px-2 py-2";
            return (
              <li key={r.key} className="grow-in border-b border-slate-100 last:border-0" style={{ animationDelay: `${Math.min(i, 10) * 35}ms` }}>
                {r.href ? <Link href={r.href} className={`${row} hover:bg-slate-50`}>{inner}</Link> : <div className={row}>{inner}</div>}
              </li>
            );
          })}
        </ul>
      ) : <p className="py-8 text-center text-sm text-slate-400">{tr("moneyNone")}</p>}
    </>
  );
}
