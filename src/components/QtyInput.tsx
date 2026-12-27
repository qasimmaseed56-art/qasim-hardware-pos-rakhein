"use client";

import { useState } from "react";
import { parseQty } from "@/lib/qty";

/**
 * Quantity box on a bill line. It keeps exactly what is typed ("1." on the way to "1.5", or empty while the number is
 * replaced) and reports the quantity; 0 means "not a quantity yet" and must not remove the line or be saved.
 */
export default function QtyInput({ qty, onQty, label, className = "" }: {
  qty: number; onQty: (qty: number) => void; label: string; className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // When the quantity was changed elsewhere (+ / −, scanning the item again), the typed text is out of date.
  const text = draft !== null && parseQty(draft) === qty ? draft : String(qty);
  return (
    <input
      className={`input !py-1 text-center tabular-nums ${qty > 0 ? "" : "!border-red-500"} ${className}`}
      inputMode="decimal"
      autoComplete="off"
      aria-label={label}
      aria-invalid={!(qty > 0)}
      value={text}
      onChange={(e) => { setDraft(e.target.value); onQty(parseQty(e.target.value)); }}
      onBlur={() => { if (qty > 0) setDraft(null); }}
    />
  );
}
