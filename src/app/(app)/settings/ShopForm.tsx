"use client";

import { useState, useTransition } from "react";
import { saveShopAction } from "@/app/actions";
import { useT } from "@/components/I18n";
import { Icon } from "@/components/Icon";
import ReceiptPaper, { type ReceiptSale } from "@/components/ReceiptPaper";
import { ErrorBox } from "@/components/ui";
import { SHOP_COLORS, type ShopView } from "@/lib/shop";

const SAMPLE: ReceiptSale = {
  section: "A", bill_no: "MH-000072", created_at: "2026-12-27T10:15:00.000Z", customer_name: "Walk-in Customer", status: "completed",
  subtotal: 4100_00, discount: 100_00, total: 4000_00, change_given: 0, credit_amount: 0, due_date: null,
  items: [
    { id: 1, product_name: "Hand Shower", quantity: 1, unit: "piece", sale_price: 1300_00, line_total: 1300_00, mix_note: null },
    { id: 2, product_name: "Mortise Lock", quantity: 1, unit: "piece", sale_price: 2800_00, line_total: 2800_00, mix_note: null },
  ],
  payments: [{ method: "cash", amount: 4000_00 }],
};
const SWATCH = { blue: "#2554e0", green: "#0b7a4b", teal: "#0f6e84", red: "#b42318", black: "#1e293b" } as const;
const COLOR_NAME = { blue: "colorBlue", green: "colorGreen", teal: "colorTeal", red: "colorRed", black: "colorBlack" } as const;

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
          <div className="flex flex-wrap gap-3">
            {SHOP_COLORS.map((c) => (
              <label key={c} title={tr(COLOR_NAME[c])} className="grid size-11 cursor-pointer place-items-center rounded-full text-white ring-offset-2 transition has-checked:ring-2 has-checked:ring-slate-900 has-focus-visible:ring-4"
                style={{ background: SWATCH[c] }}>
                <input type="radio" name="shop-color" className="sr-only" aria-label={tr(COLOR_NAME[c])} checked={f.color === c} onChange={() => set({ color: c })} />
                {f.color === c && <Icon name="check" className="size-5" />}
              </label>
            ))}
          </div>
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
