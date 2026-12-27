"use client";

import { useState, useTransition } from "react";
import { saveShopAction } from "@/app/actions";
import { useT } from "@/components/I18n";
import { Icon } from "@/components/Icon";
import ReceiptPaper, { type ReceiptSale } from "@/components/ReceiptPaper";
import { ErrorBox } from "@/components/ui";
import type { ShopView } from "@/lib/shop";
import { buttonColor, menuInk, THEMES } from "@/lib/theme";

const SAMPLE: ReceiptSale = {
  section: "A", bill_no: "MH-000072", created_at: "2026-12-27T10:15:00.000Z", customer_name: "Walk-in Customer", status: "completed",
  subtotal: 4100_00, discount: 100_00, total: 4000_00, change_given: 0, credit_amount: 0, due_date: null,
  items: [
    { id: 1, product_name: "Hand Shower", quantity: 1, unit: "piece", sale_price: 1300_00, line_total: 1300_00, mix_note: null },
    { id: 2, product_name: "Mortise Lock", quantity: 1, unit: "piece", sale_price: 2800_00, line_total: 2800_00, mix_note: null },
  ],
  payments: [{ method: "cash", amount: 4000_00 }],
};

/** Makes any picture a small PNG in the browser, so a photo from the phone does not slow every receipt. */
async function smallPng(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 360 / bmp.width, 240 / bmp.height);
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/png");
}

/** Name, address, phone, logo, receipt footer and colour of the shop, with the receipt shown as it will be printed. */
export default function ShopForm({ shop }: { shop: ShopView }) {
  const tr = useT();
  const [f, setF] = useState(shop);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const set = (patch: Partial<ShopView>) => { setF({ ...f, ...patch }); setSaved(false); };
  const text = (key: "name" | "sub" | "phone" | "address", label: string, max: number) => (
    <div>
      <label className="label" htmlFor={`shop-${key}`}>{label}</label>
      <input id={`shop-${key}`} className="input" value={f[key]} maxLength={max} required={key === "name"} onChange={(e) => set({ [key]: e.target.value })} />
    </div>
  );
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const { logo, ...rest } = f;
    start(async () => {
      const r = await saveShopAction({ ...rest, logo: logo === shop.logo ? undefined : logo });
      setError(r.ok ? null : r.error);
      setSaved(r.ok);
    });
  };
  return (
    <form onSubmit={save} className="card !p-0 grid overflow-hidden lg:grid-cols-[minmax(0,1fr)_348px]">
      <div className="space-y-4 p-5">
        <div>
          <h2 className="section-title">{tr("shopInfo")}</h2>
          <p className="muted">{tr("shopInfoHint")}</p>
        </div>
        <div className="flex items-center gap-4">
          <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-slate-400">
            {/* eslint-disable-next-line @next/next/no-img-element -- may be a picture that is not saved yet */}
            {f.logo ? <img src={f.logo} alt={tr("logo")} className="max-h-full max-w-full object-contain p-1" /> : <Icon name="store" className="size-8" />}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="btn-light cursor-pointer focus-within:ring-4 focus-within:ring-brand-100">
              {tr(f.logo ? "logoChange" : "logoAdd")}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                try { set({ logo: await smallPng(file) }); setError(null); } catch { setError(tr("logoBad")); }
              }} />
            </label>
            {f.logo && <button type="button" className="btn-ghost" onClick={() => set({ logo: null })}>{tr("logoRemove")}</button>}
            <span className="muted">{tr("logoHint")}</span>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {text("name", tr("shopNameField"), 60)}
          {text("sub", tr("shopSubField"), 60)}
          {text("phone", tr("phone"), 60)}
          {text("address", tr("address"), 120)}
        </div>
        <div>
          <label className="label" htmlFor="shop-footer">{tr("receiptFooter")}</label>
          <textarea id="shop-footer" className="input" rows={2} maxLength={400} value={f.footer} onChange={(e) => set({ footer: e.target.value })} />
          <p className="muted mt-1">{tr("receiptFooterHint")}</p>
        </div>
        <fieldset className="!border-0 !p-0">
          <legend className="label !px-0">{tr("appColor")}</legend>
          <div className="grid grid-cols-6 gap-2 sm:grid-cols-12 lg:grid-cols-6 xl:grid-cols-12">
            {THEMES.map((c) => {
              const on = f.color === c.color && f.menu === c.menu;
              return (
                <button key={c.key} type="button" title={tr(c.key)} aria-label={tr(c.key)} aria-pressed={on} onClick={() => set({ color: c.color, menu: c.menu })}
                  className={`relative grid aspect-square max-h-12 w-full place-items-center overflow-hidden rounded-lg text-white ring-offset-2 transition ${on ? "ring-2 ring-slate-900" : "ring-1 ring-slate-200 hover:ring-slate-400"}`}
                  style={{ background: `linear-gradient(135deg, ${c.menu} 50%, ${c.color} 50%)` }}>
                  {on && <span className="grid size-5 place-items-center rounded-full bg-white text-slate-900"><Icon name="check" className="size-3.5" /></span>}
                </button>
              );
            })}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3">
            {([["color", "colorButtons"], ["menu", "colorMenu"]] as const).map(([key, label]) => (
              <label key={key} className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-slate-700">
                <input type="color" value={f[key]} onChange={(e) => set({ [key]: e.target.value })} className="h-10 w-14 cursor-pointer rounded-lg border border-slate-300 bg-white p-1" />
                {tr(label)}
              </label>
            ))}
            {/* A small picture of the menu and a button in the picked colours, before anything is saved. */}
            <div className="flex h-16 w-44 overflow-hidden rounded-lg border border-slate-200" aria-hidden>
              <div className="flex w-14 flex-col justify-center gap-1.5 px-2" style={{ background: f.menu }}>
                {[1, 0.55, 0.55].map((o, i) => <span key={i} className="h-1.5 rounded-full" style={{ background: menuInk(f.menu), opacity: o }} />)}
              </div>
              <div className="grid flex-1 place-items-center bg-canvas">
                <span className="rounded-md px-3 py-1 text-xs font-semibold text-white" style={{ background: buttonColor(f.color) }}>{tr("save")}</span>
              </div>
            </div>
          </div>
          <p className="muted mt-2">{tr("colorHint")}</p>
        </fieldset>
        <ErrorBox error={error} />
        <div className="flex items-center gap-3">
          <button className="btn-primary" disabled={pending}>{tr("save")}</button>
          {saved && <span className="text-green-700">{tr("saved")}</span>}
        </div>
      </div>
      <div className="bg-slate-200/70 p-5">
        <h3 className="mb-3 text-sm font-semibold">{tr("receiptPreview")}</h3>
        <div className="rounded-md bg-white py-3 shadow-card"><ReceiptPaper shop={f} sale={SAMPLE} balance={0} now={SAMPLE.created_at} /></div>
      </div>
    </form>
  );
}
