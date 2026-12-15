"use client";

import { useActionState, useState, useTransition } from "react";
import { closeDayAction, reopenDayAction } from "@/app/actions";
import { useT } from "@/components/I18n";
import { formatRs } from "@/lib/money";
import { ErrorBox } from "@/components/ui";
import { Icon } from "@/components/Icon";

export default function DayCloseForm() {
  const [state, action, pending] = useActionState(closeDayAction, null);
  const tr = useT();
  return (
    <form action={action} className="card space-y-3">
      <label className="label" htmlFor="counted">{tr("dcCounted")}</label>
      <input id="counted" name="counted" className="input text-xl" inputMode="decimal" required />
      <input name="notes" className="input" placeholder={tr("note")} />
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && (
        <div className={state.data.difference === 0 ? "text-green-700 font-semibold" : "text-amber-700 font-semibold"}>
          {tr("dcSaved", { amt: formatRs(state.data.difference) })} {state.data.difference === 0 ? tr("dcBalanced") : ""}
        </div>
      )}
      <button className="btn-primary" disabled={pending}>{tr("dcButton")}</button>
    </form>
  );
}

/** SRS WF-03: only the Owner can reopen a closed day, with a reason (kept in the activity log). */
export function ReopenDay({ date }: { date: string }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button className="btn-light" onClick={() => setOpen(true)}><Icon name="unlock" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("reopenDay")}</button>;
  return (
    <div className="flex flex-wrap gap-2 items-center">
      <input className="input !w-64" autoFocus placeholder={tr("reopenReason")} value={reason} onChange={(e) => setReason(e.target.value)} />
      <button className="btn-primary" disabled={pending || !reason.trim()} onClick={() => start(async () => {
        const r = await reopenDayAction(date, reason);
        if (!r.ok) setError(r.error); else setOpen(false);
      })}>{tr("reopenDay")}</button>
      <button className="btn-light" onClick={() => setOpen(false)}>{tr("back")}</button>
      {error && <div className="text-red-700 w-full">{error}</div>}
    </div>
  );
}
