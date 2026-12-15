"use client";

import { useActionState, useTransition } from "react";
import { adjustStockAction, setProductActiveAction } from "@/app/actions";
import { ErrorBox } from "@/components/ui";
import { useT } from "@/components/I18n";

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
