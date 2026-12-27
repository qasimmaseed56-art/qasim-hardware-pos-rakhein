"use client";

import { useActionState, useState } from "react";
import { saveProductAction } from "@/app/actions";
import { useT } from "@/components/I18n";
import { ErrorBox } from "@/components/ui";
import { SECTION_META, SECTIONS, type Section } from "@/lib/sections";
import { Icon } from "@/components/Icon";
import PhotoPicker from "@/components/PhotoPicker";

export type ProductFormValues = {
  id?: number; name: string; code: string; barcode: string; brand: string; size: string; category: string; unit: string;
  purchasePrice: string; salePrice: string; reorderLevel: string;
  section?: Section;
  rateContractor?: string; rateShopkeeper?: string; rateRegular?: string;
  paintType?: string; shadeName?: string; shadeCode?: string; shadeColor?: string; finish?: string; base?: string; batchNo?: string; expiryDate?: string;
};

export default function ProductForm({ initial, categories, units, paintTypes = [], finishes = [], defaultSection = "A" }: {
  initial?: ProductFormValues; categories: string[]; units: string[];
  paintTypes?: readonly string[]; finishes?: readonly string[]; defaultSection?: Section;
}) {
  const [state, action, pending] = useActionState(saveProductAction, null);
  const tr = useT();
  const v = initial;
  const [buy, setBuy] = useState(v?.purchasePrice ?? "");
  const [sell, setSell] = useState(v?.salePrice ?? "");
  const [section, setSection] = useState<Section>(v?.section ?? defaultSection);
  const [color, setColor] = useState(v?.shadeColor || "");
  const [photo, setPhoto] = useState<string | null>(null);
  const n = (x: string) => Number(String(x).replace(/,/g, ""));
  // SRS FR-23: warn when the sale price is below the purchase price.
  const belowCost = buy !== "" && sell !== "" && Number.isFinite(n(buy)) && Number.isFinite(n(sell)) && n(sell) < n(buy);
  return (
    <form action={action} className="card grid gap-4 sm:grid-cols-2">
      {v?.id && <input type="hidden" name="id" value={v.id} />}
      {/* New SRS section 2: every product belongs to one billing section. */}
      <div className="sm:col-span-2">
        <label className="label">{tr("section")}</label>
        <div className="seg">
          {SECTIONS.map((s) => (
            <label key={s} className="seg-item">
              <input type="radio" name="section" value={s} checked={section === s} onChange={() => setSection(s)} className="sr-only" />
              <Icon name={SECTION_META[s].icon} className={`size-4 ${SECTION_META[s].accent}`} />{tr(SECTION_META[s].label)}
            </label>
          ))}
        </div>
      </div>
      <div className="sm:col-span-2"><label className="label">{tr("pfName")}</label><input name="name" className="input" required defaultValue={v?.name} placeholder="PVC Pipe 1/2 inch (10 ft)" /></div>
      <div><label className="label">{tr("pfCode")}</label><input name="code" className="input" required defaultValue={v?.code} dir="ltr" /></div>
      <div><label className="label">{tr("pfBarcode")}</label><input name="barcode" className="input" defaultValue={v?.barcode} dir="ltr" /></div>
      <div><label className="label">{tr("brand")}</label><input name="brand" className="input" defaultValue={v?.brand} placeholder={tr("brandHint")} /></div>
      <div><label className="label">{tr("size")}</label><input name="size" className="input" defaultValue={v?.size} placeholder={tr("sizeHint")} /></div>
      <div>
        <label className="label">{tr("category")}</label>
        <input name="category" className="input" required list="categories" defaultValue={v?.category} />
        <datalist id="categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
      </div>
      <div>
        <label className="label">{tr("unit")}</label>
        <select name="unit" className="input" defaultValue={v?.unit ?? "piece"}>{units.map((u) => <option key={u}>{u}</option>)}</select>
      </div>
      <div><label className="label">{tr("pfPurchase")}</label><input name="purchasePrice" className="input" inputMode="decimal" required value={buy} onChange={(e) => setBuy(e.target.value)} /></div>
      <div><label className="label">{tr("pfSale")}</label><input name="salePrice" className="input" inputMode="decimal" required value={sell} onChange={(e) => setSell(e.target.value)} />
        {belowCost && <div className="text-sm font-semibold text-red-700 mt-1"><Icon name="alert" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("belowCostSale")}</div>}
      </div>
      {/* FR-25: special rates, used on the bill automatically for that type of customer. Empty = normal sale price. */}
      <fieldset className="sm:col-span-2 grid gap-3 sm:grid-cols-3 rounded-lg border border-blue-200 bg-blue-50/40 p-3">
        <legend className="px-1 font-semibold text-blue-900"><Icon name="star" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("specialRates")}</legend>
        {([["rateContractor", "rate_contractor"], ["rateShopkeeper", "rate_shopkeeper"], ["rateRegular", "rate_regular"]] as const).map(([name, label]) => (
          <div key={name}>
            <label className="label">{tr(label)}</label>
            <input name={name} className="input" inputMode="decimal" defaultValue={v?.[name] ?? ""} placeholder={sell || "—"} />
          </div>
        ))}
        <p className="sm:col-span-3 text-xs text-slate-600">{tr("specialRatesHint")}</p>
      </fieldset>
      {!v?.id && <div><label className="label">{tr("openingStock")}</label><input name="openingQty" className="input" inputMode="decimal" defaultValue="0" /></div>}
      <div><label className="label">{tr("reorderLevel")}</label><input name="reorderLevel" className="input" inputMode="decimal" defaultValue={v?.reorderLevel ?? "0"} /></div>
      {section === "paint" && (
        <fieldset className="sm:col-span-2 grid gap-4 sm:grid-cols-2 rounded-lg border border-rose-200 bg-rose-50/50 p-3">
          <legend className="px-1 font-semibold text-rose-800"><Icon name="palette" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("paintDetails")}</legend>
          <div>
            <label className="label">{tr("paintType")}</label>
            <select name="paintType" className="input" defaultValue={v?.paintType ?? ""}>
              <option value="">—</option>
              {paintTypes.map((t) => <option key={t} value={t}>{tr(`pt_${t.replace(/[^a-z]/g, "_")}` as "pt_enamel")}</option>)}
            </select>
          </div>
          <div>
            <label className="label">{tr("finish")}</label>
            <select name="finish" className="input" defaultValue={v?.finish ?? ""}>
              <option value="">—</option>
              {finishes.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>
          <div><label className="label">{tr("shadeName")}</label><input name="shadeName" className="input" defaultValue={v?.shadeName} placeholder="Ivory" /></div>
          <div><label className="label">{tr("shadeCode")}</label><input name="shadeCode" className="input" defaultValue={v?.shadeCode} placeholder="1001" dir="ltr" /></div>
          <div>
            <label className="label">{tr("shadeColor")}</label>
            <div className="flex gap-2 items-center">
              <input type="color" className="h-10 w-14 rounded border" value={color || "#ffffff"} onChange={(e) => setColor(e.target.value)} aria-label={tr("shadeColor")} />
              <input name="shadeColor" className="input" value={color} onChange={(e) => setColor(e.target.value)} placeholder="#f4ecd8" dir="ltr" />
            </div>
          </div>
          <div><label className="label">{tr("base")}</label><input name="base" className="input" defaultValue={v?.base} placeholder="White base" /></div>
          <div><label className="label">{tr("batchNo")}</label><input name="batchNo" className="input" defaultValue={v?.batchNo} dir="ltr" /></div>
          <div><label className="label">{tr("expiry")}</label><input type="date" name="expiryDate" className="input" defaultValue={v?.expiryDate} /></div>
          <p className="sm:col-span-2 text-xs text-slate-600">{tr("paintDetailsHint")}</p>
        </fieldset>
      )}
      {/* On an existing product the photo has its own place on the product's page and is saved at once. */}
      {!v?.id && (
        <div className="sm:col-span-2">
          <span className="label">{tr("photo")}</span>
          <PhotoPicker photo={photo} onPick={setPhoto} />
          <input type="hidden" name="photo" value={photo ?? ""} />
        </div>
      )}
      <div className="sm:col-span-2"><ErrorBox error={state && !state.ok ? state.error : null} /></div>
      <div className="sm:col-span-2"><button className="btn-primary" disabled={pending}>{pending ? tr("saving") : tr("save")}</button></div>
    </form>
  );
}
