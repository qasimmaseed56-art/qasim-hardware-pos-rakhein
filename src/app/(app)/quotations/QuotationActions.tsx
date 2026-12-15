"use client";

import { useState, useTransition } from "react";
import { cancelQuotationAction } from "@/app/actions";
import { useT } from "@/components/I18n";

export function CancelQuotation({ id }: { id: number }) {
  const tr = useT();
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!sure) return <button className="text-sm text-red-700 underline" onClick={() => setSure(true)}>{tr("cancel")}</button>;
  return (
    <span className="inline-flex gap-1 items-center">
      <button className="btn-danger !py-1 !px-2 text-sm" disabled={pending} onClick={() => start(async () => {
        const r = await cancelQuotationAction(id);
        if (!r.ok) setError(r.error); else setSure(false);
      })}>{tr("yesCancel")}</button>
      <button className="btn-light !py-1 !px-2 text-sm" onClick={() => setSure(false)}>{tr("back")}</button>
      {error && <span className="text-xs text-red-700">{error}</span>}
    </span>
  );
}
