"use client";

import { useActionState, useRef, useState } from "react";
import { loginAction } from "@/app/actions";
import { ErrorBox } from "@/components/ui";
import { Icon } from "@/components/Icon";

type Labels = { username: string; password: string; login: string; owner: string; cashier: string; ownerHint: string; cashierHint: string };

/** Owner and Cashier each sign in with their own username and password; the tab just fills the username. */
export default function LoginForm({ labels, usernames }: { labels: Labels; usernames: { owner?: string; cashier?: string } }) {
  const [state, action, pending] = useActionState(loginAction, null);
  const [role, setRole] = useState<"owner" | "cashier">("owner");
  const [username, setUsername] = useState(usernames.owner ?? "");
  const pwRef = useRef<HTMLInputElement>(null);
  const pick = (r: "owner" | "cashier") => {
    setRole(r);
    setUsername(usernames[r] ?? "");
    setTimeout(() => pwRef.current?.focus(), 0);
  };
  return (
    <form action={action} className="space-y-4">
      <div className="grid grid-cols-2 gap-2" role="tablist">
        {(["owner", "cashier"] as const).map((r) => (
          <button key={r} type="button" role="tab" aria-selected={role === r} onClick={() => pick(r)}
            className={`flex flex-col items-center gap-1 rounded-lg border px-3 py-3 text-sm font-semibold transition ${role === r
              ? "border-brand-600 bg-brand-50 text-brand-800 ring-2 ring-brand-100" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
            <Icon name={r === "owner" ? "store" : "user"} className="size-5" />
            {labels[r]}
            <span className="text-[0.7rem] font-normal text-slate-500">{r === "owner" ? labels.ownerHint : labels.cashierHint}</span>
          </button>
        ))}
      </div>
      <div><label className="label" htmlFor="username">{labels.username}</label>
        <input id="username" name="username" className="input" required autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} /></div>
      <div><label className="label" htmlFor="password">{labels.password}</label>
        <input ref={pwRef} id="password" name="password" type="password" className="input" autoFocus required autoComplete="current-password" /></div>
      {state && !state.ok && <ErrorBox error={state.error} />}
      <button className="btn-primary w-full !py-2.5" disabled={pending}>{pending ? "..." : labels.login}</button>
    </form>
  );
}
