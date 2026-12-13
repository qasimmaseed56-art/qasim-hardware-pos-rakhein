"use client";

import { useActionState } from "react";
import { closeDayAction } from "@/app/actions";
import { useT } from "@/components/I18n";
import { formatRs } from "@/lib/money";
import { ErrorBox } from "@/components/ui";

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
