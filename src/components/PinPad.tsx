"use client";

import { useEffect, useRef, useState } from "react";
import { playSound } from "@/lib/sound";
import { Icon } from "./Icon";

/** Four dots and a number pad. The fourth digit sends it; the keyboard's numbers work too. Mount it again for a new try. */
export default function PinPad({ label, disabled, wrong, onPin }: { label: string; disabled?: boolean; /** The last try was wrong. */ wrong?: boolean; onPin: (pin: string) => void }) {
  const [pin, setPin] = useState("");
  const press = (key: string) => {
    if (disabled || pin.length === 4) return;
    if (key === "back") return setPin(pin.slice(0, -1));
    playSound("key");
    setPin(pin + key);
    if (pin.length === 3) onPin(pin + key);
  };
  const box = useRef<HTMLDivElement>(null);
  // Over a locked screen the cursor may still be in a box underneath: numbers typed now belong here.
  useEffect(() => box.current?.focus({ preventScroll: true }), []);
  const pressRef = useRef(press);
  useEffect(() => { pressRef.current = press; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || (e.target instanceof HTMLElement && e.target.closest("input, select, textarea"))) return;
      if (/^\d$/.test(e.key)) pressRef.current(e.key);
      else if (e.key === "Backspace") pressRef.current("back");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const key = "grid h-14 place-items-center rounded-xl border border-slate-200 bg-white text-xl font-semibold text-slate-900 transition hover:bg-slate-50 active:scale-95 active:bg-brand-50 disabled:opacity-50";
  return (
    <div ref={box} tabIndex={-1} role="group" aria-label={label} dir="ltr" className="outline-none">
      <div className={`mb-5 flex justify-center gap-4 ${wrong && !pin ? "shake" : ""}`} aria-hidden>
        {[0, 1, 2, 3].map((i) => <span key={i} className={`size-3.5 rounded-full border-2 transition ${i < pin.length ? "scale-110 border-brand-600 bg-brand-600" : wrong && !pin ? "border-red-500" : "border-slate-300"}`} />)}
      </div>
      <span className="sr-only" aria-live="polite">{pin.length} / 4</span>
      <div className="mx-auto grid max-w-64 grid-cols-3 gap-2.5">
        {[..."123456789"].map((d) => <button key={d} type="button" className={key} disabled={disabled} onClick={() => press(d)}>{d}</button>)}
        <span />
        <button type="button" className={key} disabled={disabled} onClick={() => press("0")}>0</button>
        <button type="button" className={`${key} !border-transparent !bg-transparent text-slate-500`} disabled={disabled} aria-label="⌫" onClick={() => press("back")}><Icon name="backspace" className="size-6" /></button>
      </div>
    </div>
  );
}
