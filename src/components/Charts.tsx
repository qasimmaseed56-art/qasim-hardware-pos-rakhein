"use client";

// Light, dependency-free charts for the dashboards (owner's request, 15 Dec 2026).
// Plain HTML/CSS bars: one colour for one measure, thin marks, quiet grid, a tooltip on hover,
// and a hidden table so screen readers get the same numbers.

import Link from "next/link";
import { useState } from "react";
import { formatRs } from "@/lib/money";

/** "Rs 12.5k" / "Rs 1.2M" for axis labels (paisa in). */
export function compactRs(paisa: number): string {
  const r = paisa / 100;
  const abs = Math.abs(r);
  if (abs >= 1_000_000) return `Rs ${(r / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
  if (abs >= 1_000) return `Rs ${(r / 1_000).toFixed(abs >= 100_000 ? 0 : 1).replace(/\.0$/, "")}k`;
  return `Rs ${Math.round(r)}`;
}

/** A round top for the y axis so the gridlines land on easy numbers. */
function niceMax(v: number): number {
  if (v <= 0) return 100_00; // Rs 100 when there is nothing yet
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * exp >= v) return m * exp;
  return 10 * exp;
}

export type BarPoint = { key: string; label: string; value: number; lines?: string[]; highlight?: boolean };

/** Vertical bars for one measure over time (e.g. sale per day or per hour). */
export function BarChart({ points, height = 180, caption, emptyText, labelEvery = 1 }: {
  points: BarPoint[]; height?: number; caption: string; emptyText?: string; labelEvery?: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(...points.map((p) => p.value), 0));
  const grid = [1, 0.5, 0];
  const empty = points.every((p) => p.value === 0);
  const hp = hover != null ? points[hover] : null;
  return (
    <figure className="relative" dir="ltr">
      <div className="flex gap-2">
        {/* y axis labels */}
        <div className="relative w-12 shrink-0 text-end text-[0.68rem] text-slate-400" style={{ height }}>
          {grid.map((g) => (
            <span key={g} className="absolute end-0 -translate-y-1/2 tabular-nums" style={{ top: `${(1 - g) * 100}%` }}>{compactRs(max * g)}</span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="relative" style={{ height }} onMouseLeave={() => setHover(null)}>
            {grid.map((g) => (
              <div key={g} className={`absolute inset-x-0 border-t ${g === 0 ? "border-slate-300" : "border-dashed border-slate-200"}`} style={{ top: `${(1 - g) * 100}%` }} />
            ))}
            <div className="absolute inset-0 flex items-end gap-[2px]">
              {points.map((p, i) => (
                <div key={p.key} className="flex h-full min-w-0 flex-1 cursor-default items-end justify-center"
                  onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}
                  aria-label={`${p.label}: ${formatRs(p.value)}`}>
                  <div
                    className={`w-full max-w-9 rounded-t-[4px] transition-colors ${hover === i ? "bg-brand-700" : p.highlight ? "bg-brand-600" : "bg-brand-500/80"}`}
                    style={{ height: p.value > 0 ? `max(2px, ${(p.value / max) * 100}%)` : 0 }}
                  />
                </div>
              ))}
            </div>
            {empty && emptyText && (
              <div className="absolute inset-0 grid place-items-center text-sm text-slate-400">{emptyText}</div>
            )}
            {hp && (
              <div className="pointer-events-none absolute z-10 -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-2 text-xs text-white shadow-raised"
                style={{ left: `${((hover! + 0.5) / points.length) * 100}%`, bottom: `calc(${Math.min(100, (hp.value / max) * 100)}% + 8px)` }}>
                <div className="font-semibold">{hp.label}</div>
                <div className="tabular-nums">{formatRs(hp.value)}</div>
                {hp.lines?.map((l) => <div key={l} className="text-slate-300 tabular-nums">{l}</div>)}
              </div>
            )}
          </div>
          {/* x axis labels */}
          <div className="mt-1.5 flex gap-[2px] text-[0.68rem] text-slate-500">
            {points.map((p, i) => (
              <span key={p.key} className={`min-w-0 flex-1 truncate text-center ${p.highlight ? "font-semibold text-slate-800" : ""}`}>
                {i % labelEvery === 0 || p.highlight ? p.label : ""}
              </span>
            ))}
          </div>
        </div>
      </div>
      <table className="sr-only">
        <caption>{caption}</caption>
        <tbody>{points.map((p) => <tr key={p.key}><th>{p.label}</th><td>{formatRs(p.value)}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}

export type HBarRow = { key: string; label: React.ReactNode; value: number; note?: string; href?: string; tone?: "brand" | "amber" };

/** Horizontal bars with the name and amount written on each row (top items, how money came in). */
export function HBars({ rows, emptyText }: { rows: HBarRow[]; emptyText: string }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  if (!rows.length) return <p className="py-6 text-center text-sm text-slate-400">{emptyText}</p>;
  return (
    <ul className="space-y-3">
      {rows.map((r) => {
        const inner = (
          <>
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate text-slate-700">{r.label}</span>
              <span className="shrink-0 font-semibold text-slate-900 tabular-nums" dir="ltr">
                {formatRs(r.value)}{r.note && <span className="ms-1.5 font-normal text-slate-400">{r.note}</span>}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100">
              <div className={`h-2 rounded-full ${r.tone === "amber" ? "bg-amber-500" : "bg-brand-500"} transition-[width]`}
                style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
            </div>
          </>
        );
        return (
          <li key={r.key}>
            {r.href ? <Link href={r.href} className="block rounded-md hover:bg-slate-50">{inner}</Link> : inner}
          </li>
        );
      })}
    </ul>
  );
}

export type SplitPart = { key: string; label: string; value: number; color: string };

/**
 * One bar split into parts (e.g. today's sale per shop section), with a legend that names
 * each part and gives its amount and share, so the colour is never the only clue.
 */
export function SplitBar({ parts, emptyText }: { parts: SplitPart[]; emptyText: string }) {
  const [hover, setHover] = useState<string | null>(null);
  const total = parts.reduce((a, p) => a + p.value, 0);
  const pct = (v: number) => (total > 0 ? Math.round((v / total) * 100) : 0);
  return (
    <div>
      {total > 0 ? (
        <div className="flex h-4 gap-[2px] overflow-hidden rounded-[4px]" dir="ltr">
          {parts.filter((p) => p.value > 0).map((p) => (
            <div key={p.key} title={`${p.label}: ${formatRs(p.value)} (${pct(p.value)}%)`}
              onMouseEnter={() => setHover(p.key)} onMouseLeave={() => setHover(null)}
              className="h-full transition-opacity" style={{ width: `${(p.value / total) * 100}%`, background: p.color, opacity: hover && hover !== p.key ? 0.45 : 1 }} />
          ))}
        </div>
      ) : (
        <div className="grid h-4 place-items-center rounded-[4px] bg-slate-100" />
      )}
      {total === 0 && <p className="mt-2 text-sm text-slate-400">{emptyText}</p>}
      <ul className="mt-4 space-y-2">
        {parts.map((p) => (
          <li key={p.key} className={`flex items-center gap-2.5 rounded-md px-1 text-sm ${hover === p.key ? "bg-slate-50" : ""}`}
            onMouseEnter={() => setHover(p.key)} onMouseLeave={() => setHover(null)}>
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: p.color }} />
            <span className="flex-1 truncate text-slate-700">{p.label}</span>
            <span className="font-semibold text-slate-900 tabular-nums" dir="ltr">{formatRs(p.value)}</span>
            <span className="w-10 text-end text-xs text-slate-400 tabular-nums">{pct(p.value)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
