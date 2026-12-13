"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createCustomerAction } from "@/app/actions";
import { ErrorBox } from "@/components/ui";
import { useT } from "@/components/I18n";

export default function NewCustomerForm() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const tr = useT();
  return (
    <div className="card space-y-3 self-start">
      <h2 className="font-bold">{tr("newCustomerTitle")}</h2>
      <input className="input" placeholder={tr("name")} value={name} onChange={(e) => setName(e.target.value)} />
      <input className="input" placeholder={tr("phone")} value={phone} onChange={(e) => setPhone(e.target.value)} />
      <input className="input" placeholder={tr("note")} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <ErrorBox error={error} />
      <button className="btn-primary" disabled={pending} onClick={() => start(async () => {
        const r = await createCustomerAction({ name, phone, notes });
        if (!r.ok) return setError(r.error);
        router.push(`/customers/${r.data}`);
      })}>{tr("save")}</button>
    </div>
  );
}
