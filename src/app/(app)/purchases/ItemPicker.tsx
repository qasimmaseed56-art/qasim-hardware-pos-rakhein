"use client";

import { useMemo, useState } from "react";
import { useT } from "@/components/I18n";
import { formatRs, lineTotal, toPaisa } from "@/lib/money";

export type PickProduct = { id: number; name: string; code: string; unit: string; cost: number; qty: number };
export type PickLine = { productId: number; name: string; unit: string; qty: string; cost: string };

export function linesToItems(lines: PickLine[]) {
  return lines.map((l) => ({ productId: l.productId, quantity: Number(l.qty), unitCost: toPaisaSafe(l.cost) }));
}

function toPaisaSafe(v: string) {
  try { return toPaisa(v); } catch { return -1; }
}

export function linesTotal(lines: PickLine[]) {
  return lines.reduce((s, l) => {
    const c = toPaisaSafe(l.cost); const q = Number(l.qty);
    return c >= 0 && q > 0 ? s + lineTotal(c, q) : s;
  }, 0);
}

/** Product search + editable list of quantity and cost per unit. Used for purchases, receiving and returns. */
export default function ItemPicker({ products, lines, setLines }: { products: PickProduct[]; lines: PickLine[]; setLines: (f: (l: PickLine[]) => PickLine[]) => void }) {
  const tr = useT();
  const [q, setQ] = useState("");
  const results = useMemo(() => {
    const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    return products.filter((p) => terms.every((t) => `${p.name} ${p.code}`.toLowerCase().includes(t))).slice(0, 12);
  }, [q, products]);

  const add = (p: PickProduct) => {
    setLines((ls) => (ls.some((l) => l.productId === p.id) ? ls : [...ls, { productId: p.id, name: p.name, unit: p.unit, qty: "1", cost: String(p.cost / 100) }]));
    setQ("");
  };
  const upd = (id: number, k: "qty" | "cost", v: string) => setLines((ls) => ls.map((l) => (l.productId === id ? { ...l, [k]: v } : l)));

  return (
    <div className="space-y-3">
      <div className="relative">
        <input className="input" placeholder={tr("productSearchPh")} value={q} onChange={(e) => setQ(e.target.value)} />
        {results.length > 0 && (
          <ul className="absolute z-10 mt-1 w-full rounded-lg border bg-white shadow max-h-72 overflow-y-auto">
            {results.map((p) => (
              <li key={p.id}>
                <button type="button" className="w-full text-start px-3 py-2 hover:bg-gray-50" onClick={() => add(p)}>
                  {p.name} <span className="text-gray-500 text-sm">{p.code} · {tr("stock")}: {p.qty}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {!lines.length && <p className="text-gray-500 text-sm">{tr("addItemsHint")}</p>}
      {lines.length > 0 && (
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th>{tr("product")}</th><th>{tr("quantity")}</th><th>{tr("unitCost")}</th><th className="text-end">{tr("lineTotal")}</th><th></th></tr></thead>
            <tbody>
              {lines.map((l) => {
                const c = toPaisaSafe(l.cost); const qn = Number(l.qty);
                return (
                  <tr key={l.productId}>
                    <td>{l.name}</td>
                    <td><input className="input !w-24 !py-1" inputMode="decimal" value={l.qty} onChange={(e) => upd(l.productId, "qty", e.target.value)} /> <span className="text-xs text-gray-500">{l.unit}</span></td>
                    <td><input className="input !w-32 !py-1" inputMode="decimal" value={l.cost} onChange={(e) => upd(l.productId, "cost", e.target.value)} /></td>
                    <td className="text-end" dir="ltr">{c >= 0 && qn > 0 ? formatRs(lineTotal(c, qn)) : "-"}</td>
                    <td><button type="button" className="text-red-600" aria-label={tr("remove")} onClick={() => setLines((ls) => ls.filter((x) => x.productId !== l.productId))}>✕</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="text-end font-bold text-lg mt-2">{tr("total")}: <span dir="ltr">{formatRs(linesTotal(lines))}</span></div>
        </div>
      )}
    </div>
  );
}
