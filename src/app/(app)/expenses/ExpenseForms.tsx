"use client";

import { useActionState, useState, useTransition } from "react";
import { addExpenseAction, cancelExpenseAction } from "@/app/actions";
import { useT } from "@/components/I18n";
import { methodLabel } from "@/lib/i18n";
import { ErrorBox } from "@/components/ui";
import { Icon } from "@/components/Icon";

const METHODS = ["cash", "bank", "easypaisa", "jazzcash", "card"];

export function AddExpenseForm({ categories, noteRequired = false }: { categories: string[]; noteRequired?: boolean }) {
  const [state, action, pending] = useActionState(addExpenseAction, null);
  const tr = useT();
  return (
    <form action={action} className="card space-y-3 self-start" key={state?.ok ? state.data : "form"}>
      <h2 className="section-title"><Icon name="plus" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />{tr("addExpense")}</h2>
      <div>
        <label className="label">{tr("expenseCategory")}</label>
        <select name="category" className="input" defaultValue="tea">
          {categories.map((c) => <option key={c} value={c}>{tr(`ex_${c}` as "ex_tea")}</option>)}
        </select>
      </div>
      <div>
        <label className="label">{tr("amount")} (Rs)</label>
        <input name="amount" className="input text-xl" inputMode="decimal" required />
      </div>
      <div>
        <label className="label">{tr("payment")}</label>
        <select name="method" className="input" defaultValue="cash">
          {METHODS.map((m) => <option key={m} value={m}>{methodLabel(tr, m)}</option>)}
        </select>
      </div>
      <input name="note" className="input" placeholder={noteRequired ? tr("expenseReasonRequired") : tr("expenseNote")} required={noteRequired} minLength={noteRequired ? 3 : undefined} />
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && <div className="text-green-700 font-semibold"><Icon name="check" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("expenseSaved")}</div>}
      <button className="btn-primary w-full" disabled={pending}>{pending ? tr("saving") : tr("save")}</button>
    </form>
  );
}

export function CancelExpense({ id }: { id: number }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button className="text-sm text-red-700 underline" onClick={() => setOpen(true)}>{tr("cancelExpense")}</button>;
  return (
    <div className="flex flex-col gap-1 min-w-48">
      <input className="input !py-1" autoFocus placeholder={tr("reasonRequired")} value={reason} onChange={(e) => setReason(e.target.value)} />
      {error && <div className="text-xs text-red-700">{error}</div>}
      <div className="flex gap-1">
        <button className="btn-danger !py-1 !px-2 text-sm" disabled={pending || !reason.trim()} onClick={() => start(async () => {
          const r = await cancelExpenseAction(id, reason);
          if (!r.ok) setError(r.error); else setOpen(false);
        })}>{tr("yesCancel")}</button>
        <button className="btn-light !py-1 !px-2 text-sm" onClick={() => setOpen(false)}>{tr("back")}</button>
      </div>
    </div>
  );
}
