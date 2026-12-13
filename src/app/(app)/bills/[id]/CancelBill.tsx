"use client";

import { useState, useTransition } from "react";
import { cancelSaleAction } from "@/app/actions";

export default function CancelBill({ saleId }: { saleId: number }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button className="btn-light text-red-700" onClick={() => setOpen(true)}>Bill cancel karein (Owner)</button>;
  return (
    <div className="card border-red-300 space-y-3">
      <div className="font-semibold">Bill cancel karne se stock wapis ho jayega aur raqam refund likhi jayegi. Bill delete nahi hoga.</div>
      <textarea className="input" rows={2} placeholder="Wajah (zaroori)" value={reason} onChange={(e) => setReason(e.target.value)} />
      {error && <div className="text-red-700">{error}</div>}
      <div className="flex gap-2">
        <button className="btn-danger" disabled={pending || !reason.trim()} onClick={() => start(async () => {
          const r = await cancelSaleAction(saleId, reason);
          if (!r.ok) setError(r.error); else setOpen(false);
        })}>Haan, cancel karein</button>
        <button className="btn-light" onClick={() => setOpen(false)}>Wapis</button>
      </div>
    </div>
  );
}
