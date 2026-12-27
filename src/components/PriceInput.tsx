"use client";

import { useState } from "react";
import { toPaisa } from "@/lib/money";

/** Typed rupees in paisa; -1 = not a price yet (empty, or not a number). */
export function parsePrice(text: string): number {
  if (!text.trim()) return -1;
  try { const p = toPaisa(text); return p >= 0 ? p : -1; } catch { return -1; }
}

/** Price box on a bill line (rupees). Like QtyInput it keeps what is typed; -1 is reported until it is a price. */
export default function PriceInput({ price, onPrice, label, className = "" }: {
  price: number; onPrice: (paisa: number) => void; label: string; className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft !== null && parsePrice(draft) === price ? draft : price >= 0 ? String(price / 100) : "";
  return (
    <input
      className={`input text-end tabular-nums ${price >= 0 ? "" : "!border-red-500"} ${className}`}
      inputMode="decimal"
      autoComplete="off"
      dir="ltr"
      aria-label={label}
      aria-invalid={price < 0}
      value={text}
      onFocus={(e) => e.target.select()}
      onChange={(e) => { setDraft(e.target.value); onPrice(parsePrice(e.target.value)); }}
      onBlur={() => { if (price >= 0) setDraft(null); }}
    />
  );
}
