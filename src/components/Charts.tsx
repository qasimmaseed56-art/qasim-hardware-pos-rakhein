"use client";

// Light, dependency-free charts for the dashboards (owner's request, 15 Dec 2026).
// One colour for one measure, thin marks, quiet grid, a tooltip on hover, and a hidden table
// so screen readers get the same numbers. Buttons above a chart switch its type (bar / line / area,
// bar / ring), the measure (sale / bills / profit) and the period (7 / 14 / 30 days).

import Link from "next/link";
import { useState } from "react";
import { formatRs } from "@/lib/money";
import { useT } from "./I18n";

/** "Rs 12.5k" / "Rs 1.2M" for axis labels (paisa in). */
export function compactRs(paisa: number): string {
  const r = paisa / 100;
  const abs = Math.abs(r);
  if (abs >= 1_000_000) return `Rs ${(r / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
  if (abs >= 1_000) return `Rs ${(r / 1_000).toFixed(abs >= 100_000 ? 0 : 1).replace(/\.0$/, "")}k`;
  return `Rs ${Math.round(r)}`;
}

type Format = "money" | "count";
const fmtFull = (v: number, f: Format) => (f === "money" ? formatRs(v) : String(v));
const fmtAxis = (v: number, f: Format) => (f === "money" ? compactRs(v) : String(Math.round(v)));

/** A round top for the y axis so the gridlines land on easy numbers. */
function niceMax(v: number, f: Format): number {
  if (v <= 0) return f === "money" ? 100_00 : 4;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * exp >= v) return f === "count" ? Math.max(2, Math.ceil(m * exp)) : m * exp;
  return 10 * exp;
}

/** A soft curve through the points that never swings above or below them (monotone cubic). */
function curve(p: [number, number][]): string {
  if (p.length < 3) return p.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join(" ");
  const n = p.length;
  const d = p.slice(1).map(([x, y], i) => (y - p[i][1]) / (x - p[i][0]));
  const m = p.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
  return `M${p[0].join()}` + p.slice(1).map(([x, y], i) => {
    const [px, py] = p[i], h = (x - px) / 3;
    return ` C${px + h},${py + h * m[i]} ${x - h},${y - h * m[i + 1]} ${x},${y}`;
  }).join("");
}

export type ChartKind = "bar" | "line" | "area";
export type BarPoint = { key: string; label: string; value: number; lines?: string[]; highlight?: boolean };

/** One measure over time (sale per day, per hour ...) as bars, a line or a filled area. */
export function BarChart({ points, height = 180, caption, emptyText, labelEvery = 1, kind = "bar", format = "money" }: {
  points: BarPoint[]; height?: number; caption: string; emptyText?: string; labelEvery?: number; kind?: ChartKind; format?: Format;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const top = Math.max(...points.map((p) => p.value), 0);
  const min = Math.min(...points.map((p) => p.value), 0); // profit can go below zero
  const max = niceMax(top, format);
  const lo = min < 0 ? -niceMax(-min, format) : 0;
  const span = max - lo || 1;
  const y = (v: number) => ((v - lo) / span) * 100; // % from the bottom
  const grid = lo < 0 ? [max, 0, lo] : [max, max / 2, 0];
  const empty = points.every((p) => p.value === 0);
  const hp = hover != null ? points[hover] : null;
  const n = points.length;
  const xs = (i: number) => ((i + 0.5) / n) * 100;
  const path = curve(points.map((p, i) => [xs(i), 100 - y(p.value)]));
  // New numbers are drawn again from the start.
  const drawKey = `${kind}:${n}:${points.map((p) => p.value).join()}`;
  return (
    <figure className="relative" dir="ltr">
      <div className="flex gap-2">
        <div className="relative w-12 shrink-0 text-end text-[0.68rem] text-slate-400" style={{ height }}>
          {grid.map((g) => (
            <span key={g} className="absolute end-0 -translate-y-1/2 tabular-nums" style={{ top: `${100 - y(g)}%` }}>{fmtAxis(g, format)}</span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="relative" style={{ height }} onMouseLeave={() => setHover(null)}>
            {grid.map((g) => (
              <div key={g} className={`absolute inset-x-0 border-t ${g === 0 ? "border-slate-300" : "border-dashed border-slate-200"}`} style={{ top: `${100 - y(g)}%` }} />
            ))}
            {kind === "bar" ? (
              <div key={drawKey} className="absolute inset-0 flex gap-[2px]">
                {points.map((p, i) => (
                  <div key={p.key} className="relative h-full min-w-0 flex-1">
                    <div
                      className={`chart-bar absolute inset-x-0 mx-auto max-w-9 transition-colors ${p.value >= 0 ? "rounded-t-[4px]" : "rounded-b-[4px]"} ${
                        hover === i ? "bg-brand-700" : p.value < 0 ? "bg-red-400" : p.highlight ? "bg-brand-600" : "bg-brand-500/80"}`}
                      style={p.value >= 0
                        ? { transformOrigin: "bottom", animationDelay: `${(i / n) * 300}ms`, bottom: `${y(0)}%`, height: p.value > 0 ? `max(2px, ${y(p.value) - y(0)}%)` : 0 }
                        : { transformOrigin: "top", animationDelay: `${(i / n) * 300}ms`, top: `${100 - y(0)}%`, height: `${y(0) - y(p.value)}%` }}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div key={drawKey} className="chart-wipe absolute inset-0">
                <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
                  {kind === "area" && <path d={`${path} L${xs(n - 1)},${100 - y(0)} L${xs(0)},${100 - y(0)} Z`} className="fill-brand-500/15" />}
                  <path d={path} fill="none" className="stroke-brand-600" strokeWidth={2.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
                  {hover != null && <line x1={xs(hover)} x2={xs(hover)} y1={0} y2={100} className="stroke-slate-300" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
                </svg>
                {points.map((p, i) => (
                  <span key={p.key} className={`absolute size-3 -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-white transition ${hover === i || p.highlight ? "" : "opacity-0"} ${hover === i ? "bg-brand-700 scale-125" : p.highlight ? "bg-brand-600" : "bg-brand-500"}`}
                    style={{ left: `${xs(i)}%`, bottom: `${y(p.value)}%` }} />
                ))}
              </div>
            )}
            {/* Hover targets: the whole column, wider than the mark. */}
            <div className="absolute inset-0 flex">
              {points.map((p, i) => (
                <div key={p.key} className="h-full min-w-0 flex-1 cursor-default" tabIndex={0}
                  onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                  aria-label={`${p.label}: ${fmtFull(p.value, format)}`} />
              ))}
            </div>
            {empty && emptyText && <div className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-slate-400">{emptyText}</div>}
            {hp && (
              <div className="pointer-events-none absolute z-10 -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-2 text-xs text-white shadow-raised"
                style={{ left: `${Math.min(88, Math.max(12, xs(hover!)))}%`, bottom: `calc(${Math.min(100, y(Math.max(hp.value, 0)))}% + 10px)` }}>
                <div className="font-semibold">{hp.label}</div>
                <div className="tabular-nums">{fmtFull(hp.value, format)}</div>
                {hp.lines?.map((l) => <div key={l} className="text-slate-300 tabular-nums">{l}</div>)}
              </div>
            )}
          </div>
          <div className="relative mt-1.5 h-4 text-[0.68rem] text-slate-500">
            {/* Every few labels, always the last one, and none so close to the last that they overlap. */}
            {points.map((p, i) => (i % labelEvery === 0 && n - 1 - i >= labelEvery / 2) || i === n - 1 ? (
              <span key={p.key} className={`absolute -translate-x-1/2 whitespace-nowrap ${i !== n - 1 && (Math.floor(i / labelEvery) % 2 || n - 1 - i < n / 6) ? "max-lg:hidden" : ""} ${p.highlight ? "font-semibold text-slate-800" : ""}`} style={{ left: `${xs(i)}%` }}>
                {p.label}
              </span>
            ) : null)}
          </div>
        </div>
      </div>
      <table className="sr-only">
        <caption>{caption}</caption>
        <tbody>{points.map((p) => <tr key={p.key}><th>{p.label}</th><td>{fmtFull(p.value, format)}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}

/** Small row of toggle buttons. */
export function Toggle<T extends string | number>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-medium" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={`rounded-md px-2.5 py-1 transition ${value === o.value ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export type DayRow = { date: string; label: string; sales: number; bills: number; profit?: number; isToday?: boolean };

/**
 * Owner's trend chart with buttons: chart type (bar / line / area), measure (sale / bills / profit)
 * and period (7 / 14 / 30 days). `days` holds the last 30 days, today last.
 */
export function TrendChart({ days, caption }: { days: DayRow[]; caption: string }) {
  const tr = useT();
  const [kind, setKind] = useState<ChartKind>("area");
  const [range, setRange] = useState<7 | 14 | 30>(14);
  const hasProfit = days.some((d) => d.profit !== undefined);
  const [metric, setMetric] = useState<"sales" | "bills" | "profit">("sales");
  const shown = days.slice(-range);
  const total = shown.reduce((a, d) => a + (d[metric] ?? 0), 0);
  const prev = days.slice(-2 * range, -range);
  const prevTotal = prev.length === range ? prev.reduce((a, d) => a + (d[metric] ?? 0), 0) : null;
  const change = prevTotal ? Math.round(((total - prevTotal) / Math.abs(prevTotal)) * 100) : null;
  const format: Format = metric === "bills" ? "count" : "money";
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Toggle label={tr("chartMeasure")} value={metric} onChange={setMetric} options={[
          { value: "sales", label: tr("chartMonthSale") }, { value: "bills", label: tr("bills") },
          ...(hasProfit ? [{ value: "profit" as const, label: tr("profit") }] : []),
        ]} />
        <Toggle label={tr("chartType")} value={kind} onChange={setKind} options={[
          { value: "bar", label: tr("chartBar") }, { value: "line", label: tr("chartLine") }, { value: "area", label: tr("chartArea") },
        ]} />
        <Toggle label={tr("chartPeriod")} value={range} onChange={setRange} options={[
          { value: 7, label: tr("daysN", { n: 7 }) }, { value: 14, label: tr("daysN", { n: 14 }) }, { value: 30, label: tr("daysN", { n: 30 }) },
        ]} />
      </div>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-2xl font-bold tracking-tight text-slate-900 tabular-nums" dir="ltr">{fmtFull(total, format)}</span>
        <span className="text-sm text-slate-500">{tr("inLastNDays", { n: range })}</span>
        {change !== null && Number.isFinite(change) && (
          <span className={`text-sm font-semibold ${change >= 0 ? "text-emerald-700" : "text-red-600"}`} dir="ltr">
            {change >= 0 ? "▲" : "▼"} {Math.abs(change)}% <span className="font-normal text-slate-500">{tr("vsPrevious", { n: range })}</span>
          </span>
        )}
      </div>
      <BarChart caption={caption} kind={kind} format={format} labelEvery={range === 30 ? 5 : range === 14 ? 2 : 1} emptyText={tr("chartNoSales")}
        points={shown.map((d) => ({
          key: d.date, label: d.label, value: d[metric] ?? 0, highlight: d.isToday,
          lines: [
            ...(metric !== "sales" ? [`${tr("chartMonthSale")}: ${formatRs(d.sales)}`] : []),
            ...(metric !== "bills" ? [tr("billsCount", { n: d.bills })] : []),
            ...(metric !== "profit" && d.profit !== undefined ? [`${tr("profit")}: ${formatRs(d.profit)}`] : []),
          ],
        }))} />
    </div>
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
              <div className={`chart-fill h-2 rounded-full ${r.tone === "amber" ? "bg-amber-500" : "bg-brand-500"} transition-[width]`}
                style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
            </div>
          </>
        );
        return <li key={r.key}>{r.href ? <Link href={r.href} className="block rounded-md hover:bg-slate-50">{inner}</Link> : inner}</li>;
      })}
    </ul>
  );
}

export type SplitPart = { key: string; label: string; value: number; color: string };

/**
 * Parts of a whole (e.g. today's sale per shop section) as one split bar or a ring, with a button to switch,
 * and a legend that names each part with its amount and share, so colour is never the only clue.
 */
export function SplitBar({ parts, emptyText }: { parts: SplitPart[]; emptyText: string }) {
  const tr = useT();
  const [hover, setHover] = useState<string | null>(null);
  const [kind, setKind] = useState<"bar" | "ring">("ring");
  const total = parts.reduce((a, p) => a + p.value, 0);
  const pct = (v: number) => (total > 0 ? Math.round((v / total) * 100) : 0);
  const shown = parts.filter((p) => p.value > 0);
  // Ring: each part is an arc of a circle (r = 15.915 makes the circumference 100), 1.5 gap between arcs.
  const gap = shown.length > 1 ? 1.5 : 0;
  const arcs = shown.map((p, i) => {
    const len = (p.value / total) * 100;
    const start = shown.slice(0, i).reduce((a, x) => a + (x.value / total) * 100, 0);
    return { ...p, dash: `${Math.max(0.5, len - gap)} ${100 - Math.max(0.5, len - gap)}`, offset: 25 - start };
  });
  const hp = parts.find((p) => p.key === hover);
  return (
    <div>
      <div className="mb-4 flex justify-end">
        <Toggle label={tr("chartType")} value={kind} onChange={setKind} options={[{ value: "ring", label: tr("chartRing") }, { value: "bar", label: tr("chartBar") }]} />
      </div>
      {total === 0 ? (
        <>
          <div className="grid h-4 place-items-center rounded-[4px] bg-slate-100" />
          <p className="mt-2 text-sm text-slate-400">{emptyText}</p>
        </>
      ) : kind === "bar" ? (
        <div className="chart-wipe flex h-4 gap-[2px] overflow-hidden rounded-[4px]" dir="ltr">
          {shown.map((p) => (
            <div key={p.key} title={`${p.label}: ${formatRs(p.value)} (${pct(p.value)}%)`}
              onMouseEnter={() => setHover(p.key)} onMouseLeave={() => setHover(null)}
              className="h-full transition-opacity" style={{ width: `${(p.value / total) * 100}%`, background: p.color, opacity: hover && hover !== p.key ? 0.45 : 1 }} />
          ))}
        </div>
      ) : (
        <div className="relative mx-auto size-44">
          <svg viewBox="0 0 42 42" className="size-full" aria-hidden>
            <circle cx="21" cy="21" r="15.915" fill="none" className="stroke-slate-100" strokeWidth="6" />
            {arcs.map((a) => (
              <circle key={a.key} cx="21" cy="21" r="15.915" fill="none" stroke={a.color} strokeWidth={hover === a.key ? 7.5 : 6}
                strokeDasharray={a.dash} strokeDashoffset={a.offset} className="chart-ring transition-[stroke-width,opacity]"
                style={{ opacity: hover && hover !== a.key ? 0.45 : 1 }}
                onMouseEnter={() => setHover(a.key)} onMouseLeave={() => setHover(null)} />
            ))}
          </svg>
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
            <div>
              <div className="text-[0.7rem] text-slate-500">{hp ? hp.label : tr("total")}</div>
              <div className="text-base font-bold text-slate-900 tabular-nums" dir="ltr">{formatRs(hp ? hp.value : total)}</div>
              {hp && <div className="text-[0.7rem] text-slate-500">{pct(hp.value)}%</div>}
            </div>
          </div>
        </div>
      )}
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

/** Cashier's sale per hour with a bar / line / area switch. */
export function HourChart({ points, caption, emptyText }: { points: BarPoint[]; caption: string; emptyText: string }) {
  const tr = useT();
  const [kind, setKind] = useState<ChartKind>("bar");
  return (
    <div>
      <div className="mb-3 flex justify-end">
        <Toggle label={tr("chartType")} value={kind} onChange={setKind} options={[
          { value: "bar", label: tr("chartBar") }, { value: "line", label: tr("chartLine") }, { value: "area", label: tr("chartArea") },
        ]} />
      </div>
      <BarChart caption={caption} kind={kind} labelEvery={2} emptyText={emptyText} points={points} />
    </div>
  );
}
