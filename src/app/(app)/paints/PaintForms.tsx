"use client";

import { useActionState, useState, useTransition } from "react";
import { deleteFormulaAction, saveFormulaAction } from "@/app/actions";
import { useT } from "@/components/I18n";
import { ErrorBox } from "@/components/ui";
import { Icon } from "@/components/Icon";

/** Add or update a tinting formula. The same brand + shade + pack size replaces the old formula. */
export function FormulaForm({ packSizes, initial }: { packSizes: string[]; initial: { brand?: string; shadeCode?: string; shadeName?: string } }) {
  const [state, action, pending] = useActionState(saveFormulaAction, null);
  const tr = useT();
  return (
    <form action={action} className="card space-y-3" key={state?.ok ? state.data : "form"}>
      <h2 className="section-title"><Icon name="plus" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />{tr("saveFormula")}</h2>
      <div className="grid sm:grid-cols-3 gap-3">
        <div><label className="label">{tr("brand")}</label><input name="brand" className="input" defaultValue={initial.brand ?? ""} /></div>
        <div><label className="label">{tr("shadeCode")}</label><input name="shadeCode" className="input" defaultValue={initial.shadeCode ?? ""} /></div>
        <div><label className="label">{tr("shadeName")}</label><input name="shadeName" className="input" defaultValue={initial.shadeName ?? ""} /></div>
        <div>
          <label className="label">{tr("packSize")}</label>
          <input name="packSize" className="input" list="formula-packs" placeholder={tr("anyPack")} />
          <datalist id="formula-packs">{packSizes.map((s) => <option key={s} value={s} />)}</datalist>
        </div>
        <div><label className="label">{tr("base")}</label><input name="base" className="input" placeholder="White base / Deep base" /></div>
      </div>
      <div>
        <label className="label">{tr("formula")}</label>
        <textarea name="formula" className="input font-mono" rows={3} required placeholder={tr("formulaHint")} />
      </div>
      <input name="notes" className="input" placeholder={tr("notes")} />
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && <div className="text-green-700 font-semibold"><Icon name="check" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("formulaSaved")}</div>}
      <button className="btn-primary" disabled={pending}>{pending ? tr("saving") : tr("save")}</button>
    </form>
  );
}

export function DeleteFormula({ id }: { id: number }) {
  const tr = useT();
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!sure) return <button className="text-sm text-red-700 underline" onClick={() => setSure(true)}>{tr("remove")}</button>;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex gap-1">
        <button className="btn-danger !py-1 !px-2 text-sm" disabled={pending} onClick={() => start(async () => {
          const r = await deleteFormulaAction(id);
          if (!r.ok) setError(r.error);
        })}>{tr("yesRemove")}</button>
        <button className="btn-light !py-1 !px-2 text-sm" onClick={() => setSure(false)}>{tr("back")}</button>
      </div>
      {error && <div className="text-xs text-red-700">{error}</div>}
    </div>
  );
}
