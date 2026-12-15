"use client";

import { useMemo, useState } from "react";
import { useT } from "@/components/I18n";
import { formatRs, landedCosts, lineTotal, suggestSalePrice, toPaisa } from "@/lib/money";
import { rankProducts } from "@/lib/search";
import { Icon } from "@/components/Icon";

export type PickProduct = { id: number; name: string; code: string; unit: string; cost: number; sale: number; qty: number };
/** newSale: FR-15, the new sale price typed while buying (empty = keep the old sale price). */
export type PickLine = { productId: number; name: string; unit: string; qty: string; cost: string; newSale?: string };

export function linesToItems(lines: PickLine[]) {
  return lines.map((l) => ({
    productId: l.productId, quantity: Number(l.qty), unitCost: toPaisaSafe(l.cost),
    ...(l.newSale?.trim() ? { newSalePrice: toPaisaSafe(l.newSale) } : {}),
  }));
}

export function toPaisaSafe(v: string) {
  try { return toPaisa(v); } catch { return -1; }
}

/** FR-12 transport typed on a purchase form, in paisa (-1 = not a valid amount, 0 = none). */
export function transportPaisa(v: string) {
  return v.trim() ? toPaisaSafe(v) : 0;
}

export function linesTotal(lines: PickLine[]) {
  return lines.reduce((s, l) => {
    const c = toPaisaSafe(l.cost); const q = Number(l.qty);
    return c >= 0 && q > 0 ? s + lineTotal(c, q) : s;
  }, 0);
}

/**
 * Product search + editable list of quantity and cost per unit. Used for purchases, receiving and returns.
 * With `pricing` (buying goods) it also shows each product's landed cost (cost + its share of the transport, FR-12),
 * the current sale price, and a suggested new sale price that keeps the old margin (FR-15), with a box to change it.
 */
export default function ItemPicker({ products, lines, setLines, pricing = false, transport = 0 }: {
  products: PickProduct[]; lines: PickLine[]; setLines: (f: (l: PickLine[]) => PickLine[]) => void; pricing?: boolean; transport?: number;
}) {
  const tr = useT();
  const [q, setQ] = useState("");
  const results = useMemo(() => rankProducts(products, q, 12), [q, products]);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  // Landed cost per unit, worked out exactly as the server does (same function, same order of lines).
  const landed = useMemo(() => {
    if (!pricing) return new Map<number, number>();
    const ok = lines.filter((l) => toPaisaSafe(l.cost) >= 0 && Number(l.qty) > 0);
    const costs = landedCosts(ok.map((l) => ({ unitCost: toPaisaSafe(l.cost), qty: Number(l.qty) })), transport > 0 ? transport : 0);
    return new Map(ok.map((l, i) => [l.productId, costs[i]]));
  }, [pricing, lines, transport]);

  const add = (p: PickProduct) => {
    setLines((ls) => (ls.some((l) => l.productId === p.id) ? ls : [...ls, { productId: p.id, name: p.name, unit: p.unit, qty: "1", cost: String(p.cost / 100) }]));
    setQ("");
  };
  const upd = (id: number, k: "qty" | "cost" | "newSale", v: string) => setLines((ls) => ls.map((l) => (l.productId === id ? { ...l, [k]: v } : l)));

  return (
    <div className="space-y-3">
      <div className="relative">
        <input className="input" placeholder={tr("productSearchPh")} value={q} onChange={(e) => setQ(e.target.value)} />
        {results.length > 0 && (
          <ul className="absolute z-10 mt-1 w-full rounded-lg border bg-white shadow max-h-72 overflow-y-auto">
            {results.map((p) => (
              <li key={p.id}>
                <button type="button" className="w-full text-start px-3 py-2 hover:bg-slate-50" onClick={() => add(p)}>
                  {p.name} <span className="text-slate-500 text-sm">{p.code} · {tr("stock")}: {p.qty}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {!lines.length && <p className="text-slate-500 text-sm">{tr("addItemsHint")}</p>}
      {lines.length > 0 && (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>{tr("product")}</th><th>{tr("quantity")}</th><th>{tr("unitCost")}</th><th className="text-end">{tr("lineTotal")}</th>
                {pricing && <><th className="text-end">{tr("landedCost")}</th><th className="text-end">{tr("salePrice")}</th><th>{tr("newSalePrice")}</th></>}
                <th></th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const c = toPaisaSafe(l.cost); const qn = Number(l.qty);
                return (
                  <tr key={l.productId}>
                    <td>{l.name}</td>
                    <td><input className="input !w-24 !py-1" inputMode="decimal" value={l.qty} onChange={(e) => upd(l.productId, "qty", e.target.value)} /> <span className="text-xs text-slate-500">{l.unit}</span></td>
                    <td><input className="input !w-32 !py-1" inputMode="decimal" value={l.cost} onChange={(e) => upd(l.productId, "cost", e.target.value)} /></td>
                    <td className="text-end" dir="ltr">{c >= 0 && qn > 0 ? formatRs(lineTotal(c, qn)) : "-"}</td>
                    {pricing && <PriceCells line={l} product={byId.get(l.productId)} landed={landed.get(l.productId)} onChange={(v) => upd(l.productId, "newSale", v)} />}
                    <td><button type="button" className="grid size-7 place-items-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={tr("remove")} onClick={() => setLines((ls) => ls.filter((x) => x.productId !== l.productId))}><Icon name="x" className="size-4" /></button></td>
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

function PriceCells({ line, product, landed, onChange }: { line: PickLine; product?: PickProduct; landed?: number; onChange: (v: string) => void }) {
  const tr = useT();
  if (!product) return <><td /><td /><td /></>;
  const suggestion = landed != null ? suggestSalePrice(product.cost, product.sale, landed) : null;
  const newSale = line.newSale?.trim() ? toPaisaSafe(line.newSale) : null;
  const sellAt = newSale != null && newSale > 0 ? newSale : product.sale;
  const loss = landed != null && sellAt > 0 && sellAt <= landed;
  const margin = landed != null && landed > 0 && sellAt > 0 ? Math.round(((sellAt - landed) / landed) * 1000) / 10 : null;
  return (
    <>
      <td className="text-end" dir="ltr">{landed != null ? formatRs(landed) : "-"}</td>
      <td className="text-end" dir="ltr">{formatRs(product.sale)}</td>
      <td>
        <input className={`input !w-28 !py-1 ${newSale === -1 ? "!border-red-500" : ""}`} inputMode="decimal" placeholder={tr("keepPrice")}
          value={line.newSale ?? ""} onChange={(e) => onChange(e.target.value)} aria-label={tr("newSalePrice")} />
        {suggestion != null && suggestion !== product.sale && (
          <button type="button" className="block text-xs link mt-1" onClick={() => onChange(String(suggestion / 100))}>
            {tr("suggested")}: <span dir="ltr">{formatRs(suggestion)}</span>
          </button>
        )}
        {margin != null && <div className={`text-xs mt-1 ${loss ? "text-red-700 font-bold" : "text-slate-500"}`}>{loss ? tr("belowCost") : `${tr("margin")}: ${margin}%`}</div>}
      </td>
    </>
  );
}

/** FR-12: transport (kiraya) box shared by the new purchase and receive forms. */
export function TransportFields({ amount, setAmount, paidBy, setPaidBy, method, setMethod, methods, methodName, goodsTotal }: {
  amount: string; setAmount: (v: string) => void; goodsTotal: number;
  paidBy: "supplier" | "shop"; setPaidBy: (v: "supplier" | "shop") => void;
  method: string; setMethod: (v: string) => void;
  methods: readonly string[]; methodName: (m: string) => string;
}) {
  const tr = useT();
  const has = transportPaisa(amount) > 0;
  return (
    <fieldset className="rounded-lg border p-3 space-y-2">
      <legend className="px-1 font-semibold"><Icon name="truck" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("transportCost")}</legend>
      <div className="flex flex-wrap gap-3 items-center">
        <input className={`input !w-40 ${transportPaisa(amount) === -1 ? "!border-red-500" : ""}`} inputMode="decimal" placeholder="0" value={amount}
          onChange={(e) => setAmount(e.target.value)} aria-label={tr("transportCost")} />
        <label className="flex items-center gap-1"><input type="radio" checked={paidBy === "supplier"} onChange={() => setPaidBy("supplier")} /> {tr("transportBySupplier")}</label>
        <label className="flex items-center gap-1"><input type="radio" checked={paidBy === "shop"} onChange={() => setPaidBy("shop")} /> {tr("transportByShop")}</label>
        {paidBy === "shop" && (
          <select className="input !w-40" value={method} onChange={(e) => setMethod(e.target.value)} aria-label={tr("method")}>
            {methods.map((m) => <option key={m} value={m}>{methodName(m)}</option>)}
          </select>
        )}
      </div>
      <p className="text-xs text-slate-500">{has ? tr(paidBy === "supplier" ? "transportSupplierHint" : "transportShopHint") : tr("transportHint")}</p>
      {has && paidBy === "supplier" && (
        <div className="text-end font-bold">{tr("supplierBillTotal")}: <span dir="ltr">{formatRs(goodsTotal + transportPaisa(amount))}</span></div>
      )}
    </fieldset>
  );
}
