"use client";

import { useActionState, useState, useTransition } from "react";
import { changePasswordAction, createUserAction, removeDummyDataAction, savePdfSettingsAction, setCashierRulesAction, setDirectPrintAction, setUserActiveAction, setPinAction, setUserPasswordAction } from "@/app/actions";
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

/** What a Cashier may do on a bill without the Owner's password. */
export function CashierLimitsForm({ maxDiscountPct, customItems }: { maxDiscountPct: number | null; customItems: boolean }) {
  const tr = useT();
  const [state, action, pending] = useActionState(setCashierRulesAction, null);
  return (
    <form action={action} className="card space-y-3">
      <h2 className="section-title">{tr("cashierLimits")}</h2>
      <p className="muted">{tr("cashierLimitsHint")}</p>
      <div>
        <label className="label" htmlFor="maxDiscountPct">{tr("maxDiscountPct")}</label>
        <input id="maxDiscountPct" name="maxDiscountPct" className="input !w-48" inputMode="decimal" placeholder={tr("noLimitPh")} defaultValue={maxDiscountPct ?? ""} />
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="customItems" defaultChecked={customItems} />{tr("cashierCustomAllowed")}</label>
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && <div className="text-green-700">{tr("saved")}</div>}
      <button className="btn-primary" disabled={pending}>{tr("save")}</button>
    </form>
  );
}

/** Automatic PDF of every bill: on / off and the folder on the shop PC. */
export function PdfSettingsForm({ auto, dir, waiting }: { auto: boolean; dir: string; waiting: number }) {
  const tr = useT();
  const [state, action, pending] = useActionState(savePdfSettingsAction, null);
  return (
    <form action={action} className="card space-y-3">
      <h2 className="section-title">{tr("pdfTitle")}</h2>
      <p className="muted">{tr("pdfHint")}</p>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="auto" defaultChecked={auto} />{tr("pdfAuto")}</label>
      <div>
        <label className="label" htmlFor="pdfDir">{tr("pdfFolder")}</label>
        <input id="pdfDir" name="dir" className="input" dir="ltr" defaultValue={dir} />
      </div>
      {auto && waiting > 0 && <div className="text-sm text-amber-800">{tr("pdfWaiting", { n: waiting })}</div>}
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && <div className="text-green-700">{tr("saved")}</div>}
      <button className="btn-primary" disabled={pending}>{tr("save")}</button>
    </form>
  );
}

/** Only shown in the installed Windows version, which can print without the print window. */
export function DirectPrintForm({ on }: { on: boolean }) {
  const tr = useT();
  const [state, action, pending] = useActionState(setDirectPrintAction, null);
  return (
    <form action={action} className="card space-y-3">
      <h2 className="section-title">{tr("directPrintTitle")}</h2>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="on" defaultChecked={on} />{tr("directPrintOn")}</label>
      <p className="muted">{tr("directPrintHint")}</p>
      <ErrorBox error={state && !state.ok ? state.error : null} />
      {state?.ok && <div className="text-green-700">{tr("saved")}</div>}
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

/** Owner gives a login a new password (each login has its own password). */
export function SetPasswordButton({ id, name }: { id: number; name: string }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button className="text-sm underline" onClick={() => { setOpen(true); setMsg(null); }}>{tr("setPassword")}</button>;
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => {
      e.preventDefault();
      start(async () => {
        const r = await setUserPasswordAction(id, pw);
        if (r.ok) { setMsg({ ok: true, text: tr("pwSetFor", { name }) }); setPw(""); setOpen(false); }
        else setMsg({ ok: false, text: r.error });
      });
    }}>
      <input type="password" className="input !w-44 !py-1" placeholder={tr("pwMin")} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" autoFocus aria-label={tr("newPw")} />
      <button className="btn-primary btn-sm" disabled={pending}>{tr("save")}</button>
      <button type="button" className="btn-light btn-sm" onClick={() => setOpen(false)}>{tr("cancel")}</button>
      {msg && <span className={`text-sm ${msg.ok ? "text-green-700" : "text-red-700"}`}>{msg.text}</span>}
    </form>
  );
}

/** The Owner gives a login a 4-digit PIN for the counter; their own password is asked each time. */
export function SetPinButton({ id, name, hasPin }: { id: number; name: string; hasPin: boolean }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const save = (value: string | null) => start(async () => {
    const r = await setPinAction(id, value, pw);
    setPw("");
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    setPin(""); setOpen(false);
    setMsg({ ok: true, text: tr(value === null ? "pinRemoved" : "pinSaved", { name }) });
  });
  if (!open) return (
    <span className="text-sm">
      <button className="underline" onClick={() => { setOpen(true); setMsg(null); }}>{tr(hasPin ? "pinChange" : "pinSet")}</button>
      {msg && <span className="ms-2 text-green-700">{msg.text}</span>}
    </span>
  );
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); save(pin); }}>
      <input type="password" inputMode="numeric" maxLength={4} className="input !w-40 !py-1" placeholder={tr("pinNew")} aria-label={tr("pinNew")} value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} autoComplete="off" autoFocus />
      <input type="password" className="input !w-40 !py-1" placeholder={tr("yourPassword")} aria-label={tr("yourPassword")} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
      <button className="btn-primary btn-sm" disabled={pending || pin.length !== 4 || !pw}>{tr("save")}</button>
      {hasPin && <button type="button" className="btn-light btn-sm" disabled={pending || !pw} onClick={() => save(null)}>{tr("pinRemove")}</button>}
      <button type="button" className="btn-light btn-sm" onClick={() => { setOpen(false); setPin(""); setPw(""); setMsg(null); }}>{tr("cancel")}</button>
      {msg && <span className="text-sm text-red-700">{msg.text}</span>}
    </form>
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
