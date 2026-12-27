"use client";

import { useActionState, useState, useTransition } from "react";
import { adjustStockAction, setProductActiveAction, setProductPhotoAction } from "@/app/actions";
import PhotoPicker from "@/components/PhotoPicker";
import { ErrorBox } from "@/components/ui";
import { useT } from "@/components/I18n";

/** The photo is saved as soon as it is chosen, so many products can be done quickly from a phone. */
export function ProductPhoto({ id, photo }: { id: number; photo: string | null }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <PhotoPicker photo={photo} disabled={pending} error={error} onPick={(next) => start(async () => {
      const r = await setProductPhotoAction(id, next);
      setError(r.ok ? null : r.error);
    })} />
  );
}

export function AdjustStockForm({ productId }: { productId: number }) {
  const [state, action, pending] = useActionState(adjustStockAction, null);
  const tr = useT();
  return (
    <form action={action} className="card space-y-3">
      <h2 className="section-title">{tr("adjustTitle")}</h2>
      <input type="hidden" name="productId" value={productId} />
      <div className="flex gap-2">
        <select name="direction" className="input !w-40"><option value="add">{tr("increase")}</option><option value="remove">{tr("decrease")}</option></select>
        <input name="quantity" className="input" inputMode="decimal" placeholder={tr("quantity")} required />
      </div>
      <input name="reason" className="input" placeholder={tr("adjustReasonPh")} required />
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && <div className="text-green-700">{tr("stockUpdated")}</div>}
      <button className="btn-primary" disabled={pending}>{tr("save")}</button>
    </form>
  );
}

export function ActiveToggle({ id, active }: { id: number; active: boolean }) {
  const [pending, start] = useTransition();
  const tr = useT();
  return (
    <button className={active ? "btn-light text-red-700" : "btn-success"} disabled={pending} onClick={() => start(async () => { await setProductActiveAction(id, !active); })}>
      {active ? tr("switchOff") : tr("switchOn")}
    </button>
  );
}
