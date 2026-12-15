"use client";

import { useActionState } from "react";
import { loginAction } from "@/app/actions";
import { ErrorBox } from "@/components/ui";

export default function LoginForm({ labels }: { labels: { username: string; password: string; login: string } }) {
  const [state, action, pending] = useActionState(loginAction, null);
  return (
    <form action={action} className="space-y-4">
      <div><label className="label" htmlFor="username">{labels.username}</label><input id="username" name="username" className="input" autoFocus required autoComplete="username" /></div>
      <div><label className="label" htmlFor="password">{labels.password}</label><input id="password" name="password" type="password" className="input" required autoComplete="current-password" /></div>
      {state && !state.ok && <ErrorBox error={state.error} />}
      <button className="btn-primary w-full !py-2.5" disabled={pending}>{pending ? "..." : labels.login}</button>
    </form>
  );
}
