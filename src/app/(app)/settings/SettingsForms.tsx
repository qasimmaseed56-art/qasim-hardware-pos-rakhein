"use client";

import { useActionState, useState, useTransition } from "react";
import { changePasswordAction, createUserAction, removeDummyDataAction, setUserActiveAction } from "@/app/actions";
import { ErrorBox } from "@/components/ui";
import { useT } from "@/components/I18n";

export function NewUserForm() {
  const tr = useT();
  const [state, action, pending] = useActionState(createUserAction, null);
  return (
    <form action={action} className="card space-y-3">
      <h2 className="section-title">{tr("newUser")}</h2>
      <input name="name" className="input" placeholder={tr("name")} required />
      <input name="username" className="input" placeholder={tr("username")} required autoComplete="off" />
      <input name="password" type="password" className="input" placeholder={tr("pwMin")} required autoComplete="new-password" />
      <select name="role" className="input" defaultValue="cashier"><option value="cashier">{tr("cashier")}</option><option value="owner">{tr("owner")}</option></select>
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && <div className="text-green-700">{tr("userCreated")}</div>}
      <button className="btn-primary" disabled={pending}>{tr("save")}</button>
    </form>
  );
}

export function ChangePasswordForm() {
  const tr = useT();
  const [state, action, pending] = useActionState(changePasswordAction, null);
  return (
    <form action={action} className="card space-y-3">
      <h2 className="section-title">{tr("changePw")}</h2>
      <input name="current" type="password" className="input" placeholder={tr("oldPw")} required autoComplete="current-password" />
      <input name="next" type="password" className="input" placeholder={tr("newPw")} required autoComplete="new-password" />
      <input name="confirm" type="password" className="input" placeholder={tr("newPw2")} required autoComplete="new-password" />
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && <div className="text-green-700">{tr("pwChanged")}</div>}
      <button className="btn-primary" disabled={pending}>{tr("save")}</button>
    </form>
  );
}

export function UserToggle({ id, active }: { id: number; active: boolean }) {
  const tr = useT();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span>
      <button className="text-sm underline" disabled={pending} onClick={() => start(async () => {
        const r = await setUserActiveAction(id, !active);
        if (!r.ok) setErr(r.error);
      })}>{active ? tr("turnOff") : tr("turnOn")}</button>
      {err && <span className="text-red-700 text-sm ml-2">{err}</span>}
    </span>
  );
}

export function RemoveDummyData({ count }: { count: number }) {
  const tr = useT();
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="card border-amber-300 space-y-3">
      <h2 className="section-title">{tr("dummyTitle")}</h2>
      <p>{tr("dummyInfo", { n: count })}</p>
      {msg && <div className="text-green-700">{msg}</div>}
      {!confirm ? (
        <button className="btn-light" onClick={() => setConfirm(true)}>{tr("dummyRemove")}</button>
      ) : (
        <div className="flex gap-2 items-center">
          <span>{tr("sure")}</span>
          <button className="btn-danger" disabled={pending} onClick={() => start(async () => {
            const r = await removeDummyDataAction();
            if (r.ok) setMsg(r.data.deactivatedOnly ? tr("dummyDeactivated", { n: r.data.products }) : tr("dummyRemoved", { a: r.data.products, b: r.data.customers }));
            setConfirm(false);
          })}>{tr("yesRemove")}</button>
          <button className="btn-light" onClick={() => setConfirm(false)}>{tr("no")}</button>
        </div>
      )}
    </div>
  );
}
