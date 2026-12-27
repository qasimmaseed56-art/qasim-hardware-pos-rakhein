"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { logoutAction, unlockPinAction, unlockScreenAction } from "@/app/actions";
import { useT } from "@/components/I18n";
import { Icon } from "@/components/Icon";
import PinPad from "@/components/PinPad";
import { playSound } from "@/lib/sound";

const KEY = "qh_locked";

/**
 * SRS US-06: after some minutes without use the screen locks itself. The page underneath
 * (for example a half-made bill) stays as it is; the user's own PIN or password opens it again.
 */
export default function IdleLock({ minutes, userName, pin }: { minutes: number; userName: string; pin: boolean }) {
  const tr = useT();
  const [locked, setLocked] = useState(false);
  const [password, setPassword] = useState("");
  const [byPassword, setByPassword] = useState(false);
  const [tries, setTries] = useState(0);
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

  const open = () => {
    setLocked(false); setPassword(""); setByPassword(false); setTries(0); setError(null);
    try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
    restart();
  };
  const unlock = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await unlockScreenAction(password);
      if (r.ok) open(); else setError(r.error);
    });
  };
  const unlockPin = (typed: string) => {
    setError(null);
    start(async () => {
      const r = await unlockPinAction(typed);
      if (r.ok) return open();
      playSound("error");
      setError(r.error);
      setTries((n) => n + 1);
      if (r.code === "PIN_STOPPED") setByPassword(true);
    });
  };
  const usePin = pin && !byPassword;

  return (
    <div className="fixed inset-0 z-[100] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <form onSubmit={unlock} className="card !p-8 w-full max-w-sm space-y-4 text-center shadow-raised">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-slate-100 text-slate-600" aria-hidden><Icon name="lock" className="size-6" /></span>
        <h2 className="text-xl font-semibold">{tr("screenLocked")}</h2>
        <p className="text-sm text-slate-500">{tr(usePin ? "screenLockedPin" : "screenLockedHint", { name: userName })}</p>
        {usePin && <PinPad key={tries} label={tr("pinType")} disabled={pending} wrong={tries > 0} onPin={unlockPin} />}
        {!usePin && <input
          type="password" autoFocus className="input text-center text-xl" autoComplete="current-password"
          placeholder={tr("password")} value={password} onChange={(e) => setPassword(e.target.value)}
        />}
        {error && <div className="rounded-lg bg-red-50 border border-red-200 p-2 text-sm text-red-800">{error}</div>}
        {usePin
          ? <button type="button" className="link block w-full text-sm" onClick={() => { setByPassword(true); setError(null); }}>{tr("pinUsePassword")}</button>
          : <button className="btn-primary w-full !py-2.5" disabled={pending || !password}>{pending ? "..." : tr("unlock")}</button>}
        <button type="button" className="text-sm font-medium text-slate-500 hover:text-slate-800 hover:underline"
          onClick={() => { try { sessionStorage.removeItem(KEY); } catch { /* ignore */ } void logoutAction(); }}>
          {tr("otherUserLogin")}
        </button>
      </form>
    </div>
  );
}
