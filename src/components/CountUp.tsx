"use client";

import { useEffect, useRef, useState } from "react";
import { formatRs } from "@/lib/money";

/** A big number that counts up to its value when the screen opens, and moves to the new value when it changes. */
export default function CountUp({ value, money = true }: { value: number; money?: boolean }) {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    const start = from.current;
    from.current = value;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches || start === value;
    let raf = 0, t0 = 0;
    const step = (t: number) => {
      t0 ||= t;
      const p = still ? 1 : Math.min(1, (t - t0) / 700);
      const v = start + (value - start) * (1 - (1 - p) ** 3);
      setShown(p === 1 ? value : money ? Math.round(v / 100) * 100 : Math.round(v));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); from.current = 0; };
  }, [value, money]);
  return <span className="tabular-nums" dir="ltr">{money ? formatRs(shown) : shown}</span>;
}
