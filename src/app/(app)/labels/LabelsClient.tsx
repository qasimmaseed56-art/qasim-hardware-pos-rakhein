"use client";

import { useMemo, useState } from "react";
import { useT } from "@/components/I18n";
import { code128Svg } from "@/lib/barcode";
import { formatRs } from "@/lib/money";
import { rankProducts } from "@/lib/search";
import { Icon } from "@/components/Icon";

type P = { id: number; name: string; code: string; price: number };

export default function LabelsClient({ products, initialId }: { products: P[]; initialId: number | null }) {
  const tr = useT();
  const [q, setQ] = useState("");
  const [counts, setCounts] = useState<Record<number, number>>(initialId ? { [initialId]: 1 } : {});
  const [showPrice, setShowPrice] = useState(true);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const results = useMemo(() => rankProducts(products, q, 10), [q, products]);
  const chosen = Object.entries(counts).filter(([, n]) => n > 0).map(([id, n]) => ({ p: byId.get(Number(id))!, n })).filter((x) => x.p);
  const labels = chosen.flatMap(({ p, n }) => Array.from({ length: n }, () => p));
  const svgs = new Map<number, string>();
  for (const { p } of chosen) {
    try { svgs.set(p.id, code128Svg(p.code, { height: 40, module: 2 })); } catch { svgs.set(p.id, ""); }
  }

  return (
    <div className="space-y-4">
      <div className="card no-print space-y-3">
        <div className="relative">
          <input className="input" placeholder={tr("productSearchPh")} value={q} onChange={(e) => setQ(e.target.value)} />
          {results.length > 0 && (
            <ul className="absolute z-10 mt-1 w-full rounded-lg border bg-white shadow">
              {results.map((p) => (
                <li key={p.id}><button className="w-full text-start px-3 py-2 hover:bg-gray-50" onClick={() => { setCounts((c) => ({ ...c, [p.id]: (c[p.id] ?? 0) + 1 })); setQ(""); }}>{p.name} <span className="text-sm text-gray-500">{p.code}</span></button></li>
              ))}
            </ul>
          )}
        </div>
        {chosen.length > 0 && (
          <table className="table">
            <thead><tr><th>{tr("product")}</th><th>{tr("labelCount")}</th><th></th></tr></thead>
            <tbody>
              {chosen.map(({ p, n }) => (
                <tr key={p.id}>
                  <td>{p.name} <span className="text-sm text-gray-500">{p.code}</span></td>
                  <td><input className="input !w-24 !py-1" type="number" min={0} max={500} value={n} onChange={(e) => setCounts((c) => ({ ...c, [p.id]: Math.max(0, Math.min(500, Number(e.target.value) || 0)) }))} /></td>
                  <td><button className="grid size-7 place-items-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={tr("remove")} onClick={() => setCounts((c) => ({ ...c, [p.id]: 0 }))}><Icon name="x" className="size-4" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2"><input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} /> {tr("showPrice")}</label>
          <button className="btn-primary ms-auto" disabled={!labels.length} onClick={() => window.print()}>{tr("printNLabels", { n: labels.length })}</button>
        </div>
      </div>

      <style>{`@media print { @page { margin: 5mm; } main { padding: 0 !important; } }`}</style>
      <div className="flex flex-wrap gap-2 print:gap-1" dir="ltr">
        {labels.map((p, i) => (
          <div key={i} className="w-[50mm] h-[25mm] border border-dashed border-gray-300 print:border-gray-200 bg-white flex flex-col items-center justify-center overflow-hidden px-1 text-black">
            <div className="text-[9px] leading-tight font-semibold text-center line-clamp-1">{p.name}</div>
            <div className="w-full h-[11mm] [&>svg]:w-full [&>svg]:h-full" dangerouslySetInnerHTML={{ __html: svgs.get(p.id) ?? "" }} />
            <div className="text-[9px] font-mono">{p.code}</div>
            {showPrice && <div className="text-[11px] font-bold">{formatRs(p.price)}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}
