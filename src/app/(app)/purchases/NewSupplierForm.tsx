"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createSupplierAction, updateSupplierAction } from "@/app/actions";
import { useT } from "@/components/I18n";
import { ErrorBox } from "@/components/ui";

type Values = { name: string; phone: string; notes: string };
const EMPTY: Values = { name: "", phone: "", notes: "" };

/** New supplier, or (with `id`) correct an existing supplier's details. */
export default function NewSupplierForm({ id, initial = EMPTY }: { id?: number; initial?: Values }) {
  const tr = useT();
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const field = (key: keyof Values, label: string) => (
    <input className="input" placeholder={label} aria-label={label} value={v[key]} onChange={(e) => { setSaved(false); setV({ ...v, [key]: e.target.value }); }} />
  );
  return (
    <div className="card space-y-3 self-start">
      <h2 className="section-title">{tr(id ? "editDetails" : "newSupplier")}</h2>
      {field("name", tr("name"))}
      {field("phone", tr("phone"))}
      {field("notes", tr("note"))}
      <ErrorBox error={error} />
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending} onClick={() => start(async () => {
          const r = id ? await updateSupplierAction(id, v) : await createSupplierAction(v);
          if (!r.ok) return setError(r.error);
          if (id) setSaved(true); else setV(EMPTY);
          setError(null);
          router.refresh();
        })}>{tr("save")}</button>
        {saved && <span className="text-green-700">{tr("saved")}</span>}
      </div>
    </div>
  );
}
