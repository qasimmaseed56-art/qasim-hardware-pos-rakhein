"use client";

import { useActionState } from "react";
import { closeDayAction } from "@/app/actions";
import { formatRs } from "@/lib/money";
import { ErrorBox } from "@/components/ui";

export default function DayCloseForm() {
  const [state, action, pending] = useActionState(closeDayAction, null);
  return (
    <form action={action} className="card space-y-3">
      <label className="label" htmlFor="counted">Galle mein gina hua cash (Rs)</label>
      <input id="counted" name="counted" className="input text-xl" inputMode="decimal" required />
      <input name="notes" className="input" placeholder="Note (optional)" />
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && (
        <div className={state.data.difference === 0 ? "text-green-700 font-semibold" : "text-amber-700 font-semibold"}>
          Save ho gaya. Farq: {formatRs(state.data.difference)} {state.data.difference === 0 ? "✔ hisaab poora" : ""}
        </div>
      )}
      <button className="btn-primary" disabled={pending}>Din band karein</button>
    </form>
  );
}
