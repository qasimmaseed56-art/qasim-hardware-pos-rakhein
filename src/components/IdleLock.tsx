"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { unlockScreenAction, logoutAction } from "@/app/actions";
import { useT } from "@/components/I18n";

const KEY = "qh_locked";

/**
 * SRS US-06: after some minutes without use the screen locks itself. The page underneath
 * (for example a half-made bill) stays as it is; the user's own password opens it again.
 */
export default function IdleLock({ minutes, userName }: { minutes: number; userName: string }) {
  const tr = useT();
  const [locked, setLocked] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lock = useCallback(() => {
    setLocked(true);
    try { sessionStorage.setItem(KEY, "1"); } catch { /* ignore */ }
  }, []);

  const restart = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    if (minutes > 0) timer.current = setTimeout(lock, minutes * 60_000);
  }, [minutes, lock]);

  useEffect(() => {
    if (minutes <= 0) return;
    // A page reload while locked stays locked.
    const reopen = setTimeout(() => { try { if (sessionStorage.getItem(KEY) === "1") setLocked(true); } catch { /* ignore */ } }, 0);
    const onActivity = () => { if (!document.hidden) restart(); };
    const events = ["mousemove", "mousedown", "keydown", "touchstart", "wheel", "scroll"] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    restart();
    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity));
      clearTimeout(reopen);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [minutes, restart]);

  if (!locked) return null;

  const unlock = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await unlockScreenAction(password);
      if (r.ok) {
        setLocked(false); setPassword("");
        try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
        restart();
      } else setError(r.error);
    });
  };

  return (
    <div className="fixed inset-0 z-[100] bg-gray-900/95 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <form onSubmit={unlock} className="card w-full max-w-sm space-y-4 text-center">
        <div className="text-5xl" aria-hidden>🔒</div>
        <h2 className="text-2xl font-bold">{tr("screenLocked")}</h2>
        <p className="text-gray-600">{tr("screenLockedHint", { name: userName })}</p>
        <input
          type="password" autoFocus className="input text-center text-xl" autoComplete="current-password"
          placeholder={tr("password")} value={password} onChange={(e) => setPassword(e.target.value)}
        />
        {error && <div className="rounded-lg bg-red-50 border border-red-200 p-2 text-red-800">{error}</div>}
        <button className="btn-primary w-full text-lg" disabled={pending || !password}>{pending ? "..." : tr("unlock")}</button>
        <button type="button" className="text-sm text-gray-500 underline"
          onClick={() => { try { sessionStorage.removeItem(KEY); } catch { /* ignore */ } void logoutAction(); }}>
          {tr("otherUserLogin")}
        </button>
      </form>
    </div>
  );
}
