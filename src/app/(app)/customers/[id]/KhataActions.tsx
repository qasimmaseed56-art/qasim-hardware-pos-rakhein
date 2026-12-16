"use client";

import { useActionState, useState } from "react";
import { receivePaymentAction } from "@/app/actions";
import { formatRs } from "@/lib/money";
import { ErrorBox } from "@/components/ui";
import { useT } from "@/components/I18n";
import { methodLabel } from "@/lib/i18n";
import { Icon } from "@/components/Icon";

export function PaymentForm({ customerId, balance }: { customerId: number; balance: number }) {
  const [state, action, pending] = useActionState(receivePaymentAction, null);
  const tr = useT();
  return (
    <form id="collect" action={action} className="card scroll-mt-6 space-y-3">
      <h2 className="section-title">{tr("collectTitle")}</h2>
      <input type="hidden" name="customerId" value={customerId} />
      <div className="flex gap-2">
        <input name="amount" className="input" inputMode="decimal" placeholder={tr("amountMax", { max: formatRs(balance) })} required />
        <select name="method" className="input !w-40">
          {(["cash", "card", "bank", "easypaisa", "jazzcash"] as const).map((m) => <option key={m} value={m}>{methodLabel(tr, m)}</option>)}
        </select>
      </div>
      <input name="notes" className="input" placeholder={tr("note")} />
      <p className="text-xs text-slate-500">{tr("oldestFirst")}</p>
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && <div className="text-green-700">{tr("paymentSaved", { amt: formatRs(state.data.remaining) })}</div>}
      <button className="btn-success" disabled={pending}>{tr("savePayment")}</button>
    </form>
  );
}

export function CopyReminder({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const tr = useT();
  return (
    <div className="card space-y-3">
      <h2 className="section-title">{tr("reminderTitle")}</h2>
      <p className="text-sm bg-slate-50 rounded p-3">{text}</p>
      <p className="text-xs text-slate-500">{tr("reminderHint")}</p>
      <button className="btn-light" onClick={async () => { await navigator.clipboard.writeText(text); setCopied(true); }}>{copied ? tr("copied") : tr("copyMessage")}</button>
    </div>
  );
}

export function PrintButton() {
  const tr = useT();
  return <button className="btn-light no-print" onClick={() => window.print()}><Icon name="printer" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("printPdf")}</button>;
}
