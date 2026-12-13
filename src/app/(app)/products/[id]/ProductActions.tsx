"use client";

import { useActionState, useTransition } from "react";
import { adjustStockAction, setProductActiveAction } from "@/app/actions";
import { ErrorBox } from "@/components/ui";

export function AdjustStockForm({ productId }: { productId: number }) {
  const [state, action, pending] = useActionState(adjustStockAction, null);
  return (
    <form action={action} className="card space-y-3">
      <h2 className="font-bold">Stock theek karein (Owner)</h2>
      <input type="hidden" name="productId" value={productId} />
      <div className="flex gap-2">
        <select name="direction" className="input !w-40"><option value="add">Barhayein (+)</option><option value="remove">Kam karein (−)</option></select>
        <input name="quantity" className="input" inputMode="decimal" placeholder="Quantity" required />
      </div>
      <input name="reason" className="input" placeholder="Wajah (zaroori), maslan: toot gaya, ginti theek ki" required />
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && <div className="text-green-700">Stock update ho gaya.</div>}
      <button className="btn-primary" disabled={pending}>Save</button>
    </form>
  );
}

export function ActiveToggle({ id, active }: { id: number; active: boolean }) {
  const [pending, start] = useTransition();
  return (
    <button className={active ? "btn-light text-red-700" : "btn-success"} disabled={pending} onClick={() => start(async () => { await setProductActiveAction(id, !active); })}>
      {active ? "Product band karein" : "Product dobara chalu karein"}
    </button>
  );
}
