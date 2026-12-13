"use client";

import { useActionState, useState, useTransition } from "react";
import { changePasswordAction, createUserAction, removeDummyDataAction, setUserActiveAction } from "@/app/actions";
import { ErrorBox } from "@/components/ui";

export function NewUserForm() {
  const [state, action, pending] = useActionState(createUserAction, null);
  return (
    <form action={action} className="card space-y-3">
      <h2 className="font-bold">+ Naya user (maslan Cashier)</h2>
      <input name="name" className="input" placeholder="Naam" required />
      <input name="username" className="input" placeholder="Username" required autoComplete="off" />
      <input name="password" type="password" className="input" placeholder="Password (kam az kam 6)" required autoComplete="new-password" />
      <select name="role" className="input" defaultValue="cashier"><option value="cashier">Cashier</option><option value="owner">Owner</option></select>
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && <div className="text-green-700">User ban gaya.</div>}
      <button className="btn-primary" disabled={pending}>Save</button>
    </form>
  );
}

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState(changePasswordAction, null);
  return (
    <form action={action} className="card space-y-3">
      <h2 className="font-bold">Apna password badlein</h2>
      <input name="current" type="password" className="input" placeholder="Purana password" required autoComplete="current-password" />
      <input name="next" type="password" className="input" placeholder="Naya password" required autoComplete="new-password" />
      <input name="confirm" type="password" className="input" placeholder="Naya password dobara" required autoComplete="new-password" />
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && <div className="text-green-700">Password badal gaya.</div>}
      <button className="btn-primary" disabled={pending}>Save</button>
    </form>
  );
}

export function UserToggle({ id, active }: { id: number; active: boolean }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span>
      <button className="text-sm underline" disabled={pending} onClick={() => start(async () => {
        const r = await setUserActiveAction(id, !active);
        if (!r.ok) setErr(r.error);
      })}>{active ? "Band karein" : "Chalu karein"}</button>
      {err && <span className="text-red-700 text-sm ml-2">{err}</span>}
    </span>
  );
}

export function RemoveDummyData({ count }: { count: number }) {
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="card border-amber-300 space-y-3">
      <h2 className="font-bold">Dummy data</h2>
      <p>Abhi {count} dummy products test ke liye hain. Asli products import karne se pehle inhein hata dein.</p>
      {msg && <div className="text-green-700">{msg}</div>}
      {!confirm ? (
        <button className="btn-light" onClick={() => setConfirm(true)}>Dummy data hatayein</button>
      ) : (
        <div className="flex gap-2 items-center">
          <span>Pakka?</span>
          <button className="btn-danger" disabled={pending} onClick={() => start(async () => {
            const r = await removeDummyDataAction();
            if (r.ok) setMsg(r.data.deactivatedOnly ? `${r.data.products} dummy products band kar diye (un ke test bills mehfooz hain).` : `${r.data.products} dummy products aur ${r.data.customers} dummy customers hata diye.`);
            setConfirm(false);
          })}>Haan, hatayein</button>
          <button className="btn-light" onClick={() => setConfirm(false)}>Nahi</button>
        </div>
      )}
    </div>
  );
}
