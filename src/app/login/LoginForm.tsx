"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { loginAction, loginPinAction } from "@/app/actions";
import PinPad from "@/components/PinPad";
import { ErrorBox } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { playSound } from "@/lib/sound";
import type { LoginChoice } from "@/lib/services/pin";

type Labels = Record<"username" | "password" | "login" | "owner" | "cashier" | "ownerHint" | "cashierHint" | "pin" | "usePassword" | "usePin", string>;

/** Pick who you are, then the PIN if the Owner gave one, otherwise the username and password. */
export default function LoginForm({ labels, choices }: { labels: Labels; choices: LoginChoice[] }) {
  const [state, action, pending] = useActionState(loginAction, null);
  const [who, setWho] = useState<LoginChoice | undefined>(choices[0]);
  const [username, setUsername] = useState(who?.username ?? "");
  const [byPassword, setByPassword] = useState(false);
  // PINs that stopped working while this screen was open.
  const [stopped, setStopped] = useState<number[]>([]);
  const [pinError, setPinError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [checking, start] = useTransition();
  const pwRef = useRef<HTMLInputElement>(null);
  const canPin = !!who?.pin && !stopped.includes(who.id);
  const focusPassword = () => setTimeout(() => pwRef.current?.focus(), 0);
  const pick = (c: LoginChoice) => {
    setWho(c); setUsername(c.username); setPinError(null); setByPassword(false); setTries(0);
    focusPassword();
  };
  const sendPin = (pin: string) => start(async () => {
    const r = await loginPinAction(who!.id, pin);
    // A right PIN opens the software; only a wrong one comes back here.
    if (!r || r.ok) return;
    playSound("error");
    setPinError(r.error);
    setTries((n) => n + 1);
    if (r.code === "PIN_STOPPED") { setStopped((s) => [...s, who!.id]); focusPassword(); }
  });
  // With one login per role the tabs say Owner / Cashier; with more, each person's name.
  const byName = choices.length > 2;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2" role="tablist">
        {choices.map((c) => (
          <button key={c.id} type="button" role="tab" aria-selected={who?.id === c.id} onClick={() => pick(c)}
            className={`flex min-w-0 flex-col items-center gap-1 rounded-lg border px-3 py-3 text-sm font-semibold transition ${who?.id === c.id
              ? "border-brand-600 bg-brand-50 text-brand-800 ring-2 ring-brand-100" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
            <Icon name={c.role === "owner" ? "store" : "user"} className="size-5" />
            <span className="max-w-full truncate">{byName ? c.name : labels[c.role]}</span>
            <span className="text-[0.7rem] font-normal text-slate-500">{byName ? labels[c.role] : c.role === "owner" ? labels.ownerHint : labels.cashierHint}</span>
          </button>
        ))}
      </div>
      {canPin && !byPassword ? (
        <div className="space-y-4 pt-2">
          <p className="text-center text-sm font-medium text-slate-600">{labels.pin}</p>
          <PinPad key={`${who.id}-${tries}`} label={labels.pin} disabled={checking} wrong={tries > 0} onPin={sendPin} />
          <ErrorBox error={pinError} />
          <button type="button" className="link mx-auto block text-sm" onClick={() => { setByPassword(true); setPinError(null); focusPassword(); }}>{labels.usePassword}</button>
        </div>
      ) : (
        <form action={action} className="space-y-4">
          <div><label className="label" htmlFor="username">{labels.username}</label>
            <input id="username" name="username" className="input" required autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} /></div>
          <div><label className="label" htmlFor="password">{labels.password}</label>
            <input ref={pwRef} id="password" name="password" type="password" className="input" autoFocus required autoComplete="current-password" /></div>
          <ErrorBox error={state && !state.ok ? state.error : pinError} />
          <button className="btn-primary w-full !py-2.5" disabled={pending}>{pending ? "..." : labels.login}</button>
          {canPin && <button type="button" className="link mx-auto block text-sm" onClick={() => setByPassword(false)}>{labels.usePin}</button>}
        </form>
      )}
    </div>
  );
}
