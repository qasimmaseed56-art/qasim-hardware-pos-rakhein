"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createCustomerAction } from "@/app/actions";
import { ErrorBox } from "@/components/ui";

export default function NewCustomerForm() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div className="card space-y-3 self-start">
      <h2 className="font-bold">+ Naya customer</h2>
      <input className="input" placeholder="Naam" value={name} onChange={(e) => setName(e.target.value)} />
      <input className="input" placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
      <input className="input" placeholder="Note (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
      <ErrorBox error={error} />
      <button className="btn-primary" disabled={pending} onClick={() => start(async () => {
        const r = await createCustomerAction({ name, phone, notes });
        if (!r.ok) return setError(r.error);
        router.push(`/customers/${r.data}`);
      })}>Save</button>
    </div>
  );
}
