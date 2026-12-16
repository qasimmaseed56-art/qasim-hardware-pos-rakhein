"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { exchangeAction, lookupPosProductAction, returnAction, searchPosProductsAction } from "@/app/actions";
import { useT } from "@/components/I18n";
import { methodLabel } from "@/lib/i18n";
import { formatRs, lineTotal } from "@/lib/money";
import type { PosProduct } from "@/lib/services/pos";
import type { Section } from "@/lib/sections";
import type { PaymentMethod } from "@/lib/services/sales";
import { Icon } from "@/components/Icon";

type Item = { id: number; name: string; unit: string; sold: number; returnable: number; unitValue: number };
type Product = PosProduct;

const METHODS: PaymentMethod[] = ["cash", "card", "bank", "easypaisa", "jazzcash"];
const newTxnId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export default function ReturnClient({
  saleId, customerName, isWalkin, outstanding, items, section,
}: { saleId: number; customerName: string; isWalkin: boolean; outstanding: number; items: Item[]; section: Section }) {
  const tr = useT();
  const [qty, setQty] = useState<Record<number, string>>({});
  const [reason, setReason] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [exchangeOn, setExchangeOn] = useState(false);
  const [query, setQuery] = useState("");
  const [newLines, setNewLines] = useState<{ productId: number; qty: number }[]>([]);
  const [newPay, setNewPay] = useState<"cash" | "udhaar">("cash");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [txnId] = useState(newTxnId);
  const [pending, start] = useTransition();
  // Exchange products are searched on the server (all products of this bill's section, not only the first 2,000).
  const [byId, setById] = useState(() => new Map<number, Product>());
  const [found, setFound] = useState<{ q: string; items: Product[] }>({ q: "", items: [] });
  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const r = await searchPosProductsAction({ section, q });
        if (!stale && r.ok) setFound({ q, items: r.data.items.slice(0, 8) });
      } catch { /* no connection: keep the last list */ }
    }, 150);
    return () => { stale = true; clearTimeout(t); };
  }, [query, section]);

  const picked = items
    .map((i) => ({ item: i, q: Number(qty[i.id] || 0) }))
    .filter((x) => Number.isFinite(x.q) && x.q > 0);
  // Same rule as the server (bill discount shared over items); the server's figure is final.
  const value = picked.reduce((s, x) => s + Math.round(x.item.unitValue * x.q), 0);
  const udhaarCut = Math.min(outstanding, value);
  const refund = value - udhaarCut;
  const newTotal = newLines.reduce((s, l) => s + lineTotal(byId.get(l.productId)!.price, l.qty), 0);
  const diff = exchangeOn ? newTotal - refund : 0; // > 0: customer pays; < 0: give back
  const results = query.trim() && found.q === query.trim() ? found.items : [];
  const allReturned = items.every((i) => i.returnable <= 0);

  function addNew(p: Product) {
    setById((m) => new Map(m).set(p.id, p));
    setNewLines((ls) => {
      const i = ls.findIndex((l) => l.productId === p.id);
      return i >= 0 ? ls.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l)) : [...ls, { productId: p.id, qty: 1 }];
    });
    setQuery("");
  }

  /** Enter (or a barcode scanner): the exact code / barcode, otherwise the first suggestion. */
  async function onSearchEnter() {
    const typed = query.trim();
    if (!typed) return;
    try {
      const r = await lookupPosProductAction(section, typed);
      if (r.ok && r.data) return addNew(r.data);
      if (found.q === typed && found.items[0]) return addNew(found.items[0]);
      const s = await searchPosProductsAction({ section, q: typed });
      if (s.ok && s.data.items[0]) addNew(s.data.items[0]);
    } catch { /* no connection */ }
  }

  function save() {
    setError(null);
    const ret = { saleId, items: picked.map((x) => ({ saleItemId: x.item.id, quantity: x.q })), reason, refundMethod: method };
    start(async () => {
      if (exchangeOn && newLines.length) {
        // New bill: paid in cash with what the customer hands over, or put on udhaar.
        const sale = {
          clientTxnId: txnId, items: newLines.map((l) => ({ productId: l.productId, quantity: l.qty })), discount: 0, customerId: null,
          payments: newPay === "cash" ? [{ method: "cash" as PaymentMethod, amount: newTotal }] : [], dueDays: newPay === "udhaar" ? 15 : null,
        };
        const r = await exchangeAction({ ret: { ...ret, refundMethod: "cash" }, sale });
        if (!r.ok) return setError(r.error);
        setDone(tr("exchangeSaved", { no: r.data.returnNo, bill: r.data.billNo }));
      } else {
        const r = await returnAction(ret);
        if (!r.ok) return setError(r.error);
        setDone(tr("returnSaved", { no: r.data.returnNo }));
      }
    });
  }

  if (done) {
    return (
      <div className="card text-center space-y-3 max-w-lg mx-auto">
        <div className="text-5xl"><Icon name="checkCircle" className="me-1.5 inline size-[1.05em] align-[-0.15em]" /></div>
        <div className="text-xl font-bold">{done}</div>
        <Link className="btn-primary inline-block" href={`/bills/${saleId}`}>{tr("back")}</Link>
      </div>
    );
  }
  if (allReturned) return <div className="card">{tr("nothingToReturn")}</div>;

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
      <div className="space-y-4">
        <div className="card !p-0 overflow-x-auto">
          <h2 className="section-title px-5 pt-4 pb-3">{tr("returnPick")} <span className="text-slate-500 font-normal">· {customerName}</span></h2>
          <table className="table">
            <thead><tr><th>{tr("product")}</th><th className="text-end">{tr("sold")}</th><th className="text-end">{tr("alreadyReturned")}</th><th className="text-end">{tr("price")}</th><th className="text-end">{tr("returnQty")}</th></tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id} className={i.returnable <= 0 ? "opacity-50" : ""}>
                  <td>{i.name}</td>
                  <td className="text-end">{i.sold} {i.unit}</td>
                  <td className="text-end">{Math.round((i.sold - i.returnable) * 1000) / 1000}</td>
                  <td className="text-end" dir="ltr">{formatRs(Math.round(i.unitValue))}</td>
                  <td className="text-end">
                    <input
                      className="input !w-24 !py-1 text-center" inputMode="decimal" placeholder="0" disabled={i.returnable <= 0}
                      value={qty[i.id] ?? ""} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })}
                      aria-label={`${tr("returnQty")} ${i.name}`}
                    />
                    {Number(qty[i.id] || 0) > i.returnable && <div className="text-xs text-red-600">max {i.returnable}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card space-y-3">
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" className="w-5 h-5" checked={exchangeOn} onChange={(e) => setExchangeOn(e.target.checked)} />
            <Icon name="refresh" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("exchangeAdd")}
          </label>
          {exchangeOn && (
            <>
              <div className="relative">
                <input className="input" placeholder={tr("searchPlaceholder")} value={query} onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void onSearchEnter(); } }} />
                {results.length > 0 && (
                  <ul className="absolute z-10 mt-1 w-full rounded-lg border bg-white shadow">
                    {results.map((p) => (
                      <li key={p.id}>
                        <button className="w-full text-start px-3 py-2 hover:bg-slate-50 flex justify-between" onClick={() => addNew(p)}>
                          <span>{p.name} <span className="text-xs text-slate-500">{p.code}{p.size ? ` · ${p.size}` : ""}</span></span>
                          <span className="font-semibold" dir="ltr">{formatRs(p.price)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <ul className="divide-y divide-slate-100">
                {newLines.map((l) => {
                  const p = byId.get(l.productId)!;
                  return (
                    <li key={l.productId} className="py-2 flex items-center gap-2">
                      <span className="flex-1">{p.name}</span>
                      <input className="input !w-20 !py-1 text-center" inputMode="decimal" value={l.qty}
                        onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setNewLines((ls) => ls.map((x) => (x.productId === l.productId ? { ...x, qty: v } : x)).filter((x) => x.qty > 0)); }} />
                      <span className="w-24 text-end font-semibold" dir="ltr">{formatRs(lineTotal(p.price, l.qty))}</span>
                      <button className="grid size-7 place-items-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={tr("remove")} onClick={() => setNewLines((ls) => ls.filter((x) => x.productId !== l.productId))}><Icon name="x" className="size-4" /></button>
                    </li>
                  );
                })}
              </ul>
              {newLines.length > 0 && (
                <div className="flex gap-2 items-center">
                  <span className="text-sm">{tr("newBillPayment")}:</span>
                  <button className={`btn !py-1 !px-3 ${newPay === "cash" ? "bg-brand-600 text-white" : "bg-white border"}`} onClick={() => setNewPay("cash")}>{methodLabel(tr, "cash")}</button>
                  {!isWalkin && <button className={`btn !py-1 !px-3 ${newPay === "udhaar" ? "bg-amber-600 text-white" : "bg-white border"}`} onClick={() => setNewPay("udhaar")}>{tr("udhaar")}</button>}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <div className="card space-y-3 self-start lg:sticky lg:top-4">
        <Row label={tr("returnValue")} value={formatRs(value)} />
        {udhaarCut > 0 && <Row label={tr("udhaarCut")} value={formatRs(udhaarCut)} />}
        {!exchangeOn && (
          <>
            <div className="flex justify-between text-xl font-bold border-t pt-2"><span>{tr("refundToCustomer")}</span><span dir="ltr">{formatRs(refund)}</span></div>
            {refund > 0 && (
              <div>
                <label className="label">{tr("refundBy")}</label>
                <select className="input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                  {METHODS.map((m) => <option key={m} value={m}>{methodLabel(tr, m)}</option>)}
                </select>
              </div>
            )}
          </>
        )}
        {exchangeOn && (
          <>
            <Row label={tr("newItemsTotal")} value={formatRs(newTotal)} />
            {newPay === "cash" ? (
              <div className={`flex justify-between text-xl font-bold border-t pt-2 ${diff < 0 ? "text-amber-700" : "text-green-700"}`}>
                <span>{diff >= 0 ? tr("takeFromCustomer") : tr("giveToCustomer")}</span><span dir="ltr">{formatRs(Math.abs(diff))}</span>
              </div>
            ) : (
              <Row label={tr("refundToCustomer")} value={formatRs(refund)} />
            )}
          </>
        )}
        <textarea className="input" rows={2} placeholder={tr("returnReason")} value={reason} onChange={(e) => setReason(e.target.value)} />
        {error && <div className="rounded-lg bg-red-50 border border-red-200 p-2 text-red-800">{error}</div>}
        <button
          className="btn-success w-full text-lg"
          disabled={pending || !picked.length || !reason.trim() || (exchangeOn && !newLines.length)}
          onClick={save}
        >
          {pending ? tr("saving") : exchangeOn ? <><Icon name="refresh" className="size-4" />{tr("saveExchange")}</> : <><Icon name="undo" className="size-4" />{tr("saveReturn")}</>}
        </button>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between"><span>{label}</span><span className="font-semibold tabular-nums" dir="ltr">{value}</span></div>;
}
