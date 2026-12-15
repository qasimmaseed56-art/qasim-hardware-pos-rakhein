"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createSupplierAction } from "@/app/actions";
import { useT } from "@/components/I18n";
import { ErrorBox } from "@/components/ui";

export default function NewSupplierForm() {
  const tr = useT();
  const router = useRouter();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="card space-y-3 self-start">
      <h2 className="section-title">{tr("newSupplier")}</h2>
      <input className="input" placeholder={tr("name")} value={name} onChange={(e) => setName(e.target.value)} />
      <input className="input" placeholder={tr("phone")} value={phone} onChange={(e) => setPhone(e.target.value)} />
      <input className="input" placeholder={tr("note")} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <ErrorBox error={error} />
      <button className="btn-primary" disabled={pending} onClick={() => start(async () => {
        const r = await createSupplierAction({ name, phone, notes });
        if (!r.ok) return setError(r.error);
        setName(""); setPhone(""); setNotes(""); setError(null);
        router.refresh();
      })}>{tr("save")}</button>
    </div>
  );
}
