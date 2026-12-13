"use client";

import { useActionState } from "react";
import { loginAction } from "@/app/actions";
import { ErrorBox } from "@/components/ui";

export default function LoginForm() {
  const [state, action, pending] = useActionState(loginAction, null);
  return (
    <form action={action} className="space-y-4">
      <div><label className="label" htmlFor="username">Username</label><input id="username" name="username" className="input" autoFocus required autoComplete="username" /></div>
      <div><label className="label" htmlFor="password">Password</label><input id="password" name="password" type="password" className="input" required autoComplete="current-password" /></div>
      {state && !state.ok && <ErrorBox error={state.error} />}
      <button className="btn-primary w-full" disabled={pending}>{pending ? "..." : "Login"}</button>
    </form>
  );
}
