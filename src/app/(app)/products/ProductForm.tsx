"use client";

import { useActionState } from "react";
import { saveProductAction } from "@/app/actions";
import { ErrorBox } from "@/components/ui";

export type ProductFormValues = {
  id?: number; name: string; code: string; barcode: string; category: string; unit: string;
  purchasePrice: string; salePrice: string; reorderLevel: string; photoUrl: string;
};

export default function ProductForm({ initial, categories, units }: { initial?: ProductFormValues; categories: string[]; units: string[] }) {
  const [state, action, pending] = useActionState(saveProductAction, null);
  const v = initial;
  return (
    <form action={action} className="card grid gap-4 sm:grid-cols-2">
      {v?.id && <input type="hidden" name="id" value={v.id} />}
      <div className="sm:col-span-2"><label className="label">Product ka naam (size ke saath)</label><input name="name" className="input" required defaultValue={v?.name} placeholder="PVC Pipe 1/2 inch (10 ft)" /></div>
      <div><label className="label">Code / SKU (unique)</label><input name="code" className="input" required defaultValue={v?.code} /></div>
      <div><label className="label">Barcode (agar ho)</label><input name="barcode" className="input" defaultValue={v?.barcode} /></div>
      <div>
        <label className="label">Category</label>
        <input name="category" className="input" required list="categories" defaultValue={v?.category} />
        <datalist id="categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
      </div>
      <div>
        <label className="label">Unit</label>
        <select name="unit" className="input" defaultValue={v?.unit ?? "piece"}>{units.map((u) => <option key={u}>{u}</option>)}</select>
      </div>
      <div><label className="label">Purchase price (Rs) — sirf Owner dekhta hai</label><input name="purchasePrice" className="input" inputMode="decimal" required defaultValue={v?.purchasePrice} /></div>
      <div><label className="label">Sale price (Rs)</label><input name="salePrice" className="input" inputMode="decimal" required defaultValue={v?.salePrice} /></div>
      {!v?.id && <div><label className="label">Opening stock</label><input name="openingQty" className="input" inputMode="decimal" defaultValue="0" /></div>}
      <div><label className="label">Reorder level (is se kam ho to warning)</label><input name="reorderLevel" className="input" inputMode="decimal" defaultValue={v?.reorderLevel ?? "0"} /></div>
      <div className="sm:col-span-2"><label className="label">Photo link (optional)</label><input name="photoUrl" className="input" defaultValue={v?.photoUrl} placeholder="https://..." /></div>
      <div className="sm:col-span-2"><ErrorBox error={state && !state.ok ? state.error : null} /></div>
      <div className="sm:col-span-2"><button className="btn-primary" disabled={pending}>{pending ? "Save..." : "Save"}</button></div>
    </form>
  );
}
