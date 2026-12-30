"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { formatRs } from "@/lib/money";
import { canPrintFrame, printFrame } from "@/lib/print";
import { waLink, waNumber } from "@/lib/share";
import { playSound } from "@/lib/sound";
import { useT } from "./I18n";
import { Icon } from "./Icon";

export type DoneBill = {
  saleId: number | null; billNo: string; change: number; credit: number; total: number; offline?: boolean;
  /** The bill as text for WhatsApp, and the customer's phone. */
  text: string; phone: string | null;
};

const AUTO_KEY = "qh_auto_print";
const noSubscribe = () => () => {};

/** After "Complete Sale": the money to give back, and the receipt on the same screen, ready to print with one click. */
export default function BillDone({ done, onNext }: { done: DoneBill; onNext: () => void }) {
  const tr = useT();
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  // Remembered on this device: a counter with a receipt printer prints every bill, the Owner's phone does not.
  const saved = useSyncExternalStore(noSubscribe, () => localStorage.getItem(AUTO_KEY) === "1", () => false);
  const [picked, setPicked] = useState<boolean | null>(null);
  const auto = picked ?? saved;
  useEffect(() => playSound("done"), []);
  const print = () => (canPrintFrame() ? printFrame(frame.current) : window.open(`/receipt/${done.saleId}`, "_blank"));
  return (
    <div className="mx-auto mt-2 grid max-w-4xl gap-4 md:mt-6 md:grid-cols-[minmax(0,1fr)_360px]">
      <div className="card done-in self-start space-y-4 !p-7">
        <span className={`pop grid size-14 place-items-center rounded-full ring-8 ${done.offline ? "bg-amber-50 text-amber-600 ring-amber-50/50" : "bg-emerald-50 text-emerald-600 ring-emerald-50/50"}`}><Icon name={done.offline ? "wifiOff" : "checkCircle"} className="size-7" /></span>
        <div>
          <h1 className="page-title !mb-1">{tr("billSaved")}</h1>
          <div className="text-slate-600">{done.offline ? tr("tempBillNo") : tr("billNo")}: <b className="text-slate-900">{done.billNo}</b></div>
        </div>
        {done.offline && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">{tr("offlineSaved")}</div>}
        <div className="flex items-baseline justify-between gap-3 rounded-xl bg-slate-100 px-4 py-3">
          <span className="text-slate-600">{tr("total")}</span><b className="text-2xl tabular-nums" dir="ltr">{formatRs(done.total)}</b>
        </div>
        {done.change > 0 && (
          <div className="flex items-baseline justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3 text-emerald-800">
            <span className="font-semibold">{tr("changeDue")}</span><b className="text-3xl tabular-nums" dir="ltr">{formatRs(done.change)}</b>
          </div>
        )}
        {done.credit > 0 && (
          <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900">
            <div className="flex justify-between gap-3"><span>{tr("paidNowAmt")}</span><b dir="ltr">{formatRs(done.total - done.credit)}</b></div>
            <div className="flex justify-between gap-3 text-lg"><span>{tr("restToKhata")}</span><b dir="ltr">{formatRs(done.credit)}</b></div>
          </div>
        )}
        <button className="btn-primary w-full !py-3 !text-base" onClick={onNext} autoFocus><Icon name="plus" className="size-5" />{tr("nextBill")}</button>
        <div className="grid grid-cols-2 gap-2">
          {done.saleId && <button className="btn-light" disabled={!ready} onClick={print}><Icon name="printer" className="size-4" />{tr("printReceipt")}</button>}
          <a className="btn-light" href={waLink(done.text, done.phone)} target="_blank" rel="noreferrer"><Icon name="phone" className="size-4" />{waNumber(done.phone) ? tr("sendWhatsappTo", { phone: done.phone! }) : tr("sendWhatsapp")}</a>
          {done.saleId && <a className="btn-light" href={`/api/bill-pdf/${done.saleId}`} target="_blank"><Icon name="download" className="size-4" />PDF</a>}
          {done.saleId && <a className="btn-light" href={`/bills/${done.saleId}`}><Icon name="file" className="size-4" />{tr("openBill")}</a>}
        </div>
        {done.saleId && (
          <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-600 pointer-coarse:hidden">
            <input type="checkbox" checked={auto} onChange={(e) => {
              setPicked(e.target.checked);
              try { localStorage.setItem(AUTO_KEY, e.target.checked ? "1" : "0"); } catch { /* not remembered */ }
            }} />
            {tr("autoPrint")}
          </label>
        )}
      </div>
      {done.saleId && (
        <div className="done-in rounded-xl bg-slate-200/70 p-4">
          {/* The real receipt page, so what is seen is what is printed. */}
          <iframe ref={frame} title={tr("receipt")} src={`/receipt/${done.saleId}?embed=1`} className="h-[34rem] w-full rounded-md bg-white shadow-card"
            onLoad={() => { setReady(true); if (auto && canPrintFrame()) print(); }} />
        </div>
      )}
    </div>
  );
}
