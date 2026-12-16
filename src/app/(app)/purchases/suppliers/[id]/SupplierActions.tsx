"use client";

import { useActionState, useState, useTransition } from "react";
import { paySupplierAction, supplierRefundAction, supplierReturnAction } from "@/app/actions";
import { useT } from "@/components/I18n";
import { ErrorBox } from "@/components/ui";
import { methodLabel } from "@/lib/i18n";
import { formatRs } from "@/lib/money";
import ItemPicker, { linesToItems, type PickLine, type PickProduct } from "../../ItemPicker";

export function PaySupplierForm({ supplierId, payable }: { supplierId: number; payable: number }) {
  const tr = useT();
  const [state, action, pending] = useActionState(paySupplierAction, null);
  return (
    <form action={action} className="card space-y-3">
      <h2 className="section-title">{tr("paySupplierTitle")}</h2>
      <input type="hidden" name="supplierId" value={supplierId} />
      <div className="flex gap-2">
        <input name="amount" className="input" inputMode="decimal" placeholder={tr("amountMax", { max: formatRs(payable) })} required />
        <select name="method" className="input !w-40">
          {(["cash", "card", "bank", "easypaisa", "jazzcash"] as const).map((m) => <option key={m} value={m}>{methodLabel(tr, m)}</option>)}
        </select>
      </div>
      <input name="notes" className="input" placeholder={tr("note")} />
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && <div className="text-green-700">{tr("paymentDone", { amt: formatRs(state.data.remaining) })}</div>}
      <button className="btn-success" disabled={pending}>{tr("savePayment")}</button>
    </form>
  );
}

export function SupplierRefundForm({ supplierId, receivable }: { supplierId: number; receivable: number }) {
  const tr = useT();
  const [state, action, pending] = useActionState(supplierRefundAction, null);
  return (
    <form action={action} className="card space-y-3">
      <h2 className="section-title">{tr("refundTitle")}</h2>
      <p className="text-sm text-slate-600">{tr("receivableInfo")}</p>
      <input type="hidden" name="supplierId" value={supplierId} />
      <div className="flex gap-2">
        <input name="amount" className="input" inputMode="decimal" placeholder={tr("amountMax", { max: formatRs(receivable) })} required />
        <select name="method" className="input !w-40">
          {(["cash", "card", "bank", "easypaisa", "jazzcash"] as const).map((m) => <option key={m} value={m}>{methodLabel(tr, m)}</option>)}
        </select>
      </div>
      <input name="notes" className="input" placeholder={tr("note")} />
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && <div className="text-green-700">{tr("refundDone", { amt: formatRs(state.data.remaining) })}</div>}
      <button className="btn-success" disabled={pending}>{tr("saveRefund")}</button>
    </form>
  );
}

export function ReturnForm({ supplierId, products }: { supplierId: number; products: PickProduct[] }) {
  const tr = useT();
  const [lines, setLines] = useState<PickLine[]>([]);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="card space-y-3">
      <h2 className="section-title">{tr("returnTitle")}</h2>
      <p className="text-sm text-slate-600">{tr("returnInfo")}</p>
      <ItemPicker products={products} lines={lines} setLines={setLines} />
      <input className="input" placeholder={tr("reasonRequired")} value={reason} onChange={(e) => setReason(e.target.value)} />
      <ErrorBox error={error} />
      {msg && <div className="text-green-700">{msg}</div>}
      <button className="btn-primary" disabled={pending || !lines.length || !reason.trim()} onClick={() => start(async () => {
        setError(null);
        const r = await supplierReturnAction({ supplierId, items: linesToItems(lines), reason });
        if (!r.ok) return setError(r.error);
        setMsg(r.data.receivable > 0 ? tr("returnSavedCredit", { no: r.data.returnNo, amt: formatRs(r.data.receivable) }) : tr("returnSaved", { no: r.data.returnNo }));
        setLines([]); setReason("");
      })}>{tr("saveReturn")}</button>
    </div>
  );
}
