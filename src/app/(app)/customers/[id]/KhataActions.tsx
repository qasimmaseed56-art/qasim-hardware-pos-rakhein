"use client";

import { useActionState, useState } from "react";
import { receivePaymentAction } from "@/app/actions";
import { formatRs } from "@/lib/money";
import { ErrorBox } from "@/components/ui";

export function PaymentForm({ customerId, balance }: { customerId: number; balance: number }) {
  const [state, action, pending] = useActionState(receivePaymentAction, null);
  return (
    <form action={action} className="card space-y-3">
      <h2 className="font-bold">💵 Udhaar wasooli</h2>
      <input type="hidden" name="customerId" value={customerId} />
      <div className="flex gap-2">
        <input name="amount" className="input" inputMode="decimal" placeholder={`Raqam (max ${formatRs(balance)})`} required />
        <select name="method" className="input !w-40">
          <option value="cash">Cash</option><option value="card">Card</option><option value="bank">Bank</option>
          <option value="easypaisa">Easypaisa</option><option value="jazzcash">JazzCash</option>
        </select>
      </div>
      <input name="notes" className="input" placeholder="Note (optional)" />
      <p className="text-xs text-gray-500">Raqam sab se purane bill mein pehle jama hogi.</p>
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && <div className="text-green-700">Payment save ho gayi. Ab baqi: {formatRs(state.data.remaining)}</div>}
      <button className="btn-success" disabled={pending}>Save payment</button>
    </form>
  );
}

export function CopyReminder({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="card space-y-3">
      <h2 className="font-bold">📱 Yaad-dehani message</h2>
      <p className="text-sm bg-gray-50 rounded p-3">{text}</p>
      <p className="text-xs text-gray-500">Copy kar ke WhatsApp pe khud bhejein (customer ki ijazat ke saath).</p>
      <button className="btn-light" onClick={async () => { await navigator.clipboard.writeText(text); setCopied(true); }}>{copied ? "✔ Copy ho gaya" : "Copy message"}</button>
    </div>
  );
}

export function PrintButton() {
  return <button className="btn-light no-print" onClick={() => window.print()}>🖨️ Print / PDF</button>;
}
