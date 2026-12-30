"use client";

import { createContext, useContext, useState } from "react";
import { Icon } from "@/components/Icon";
import { useT } from "@/components/I18n";

/**
 * Customers ask to see their bill on this screen (owner's request, 30 Dec 2026), so cost, profit and margin start
 * hidden every time a bill opens. The choice is deliberately not remembered: the next customer must not see it.
 */
const Ctx = createContext<{ shown: boolean; setShown: (v: boolean) => void }>({ shown: false, setShown: () => {} });

export function ProfitCover({ children }: { children: React.ReactNode }) {
  const [shown, setShown] = useState(false);
  return <Ctx value={{ shown, setShown }}>{children}</Ctx>;
}

export function WhenProfitShown({ children }: { children: React.ReactNode }) {
  return useContext(Ctx).shown ? children : null;
}

/** While hidden this is only an eye, with no word about profit that a customer could read. */
export function ProfitButton() {
  const tr = useT();
  const { shown, setShown } = useContext(Ctx);
  const label = tr(shown ? "hideProfit" : "showProfit");
  return (
    <button type="button" className="no-print inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-400 hover:bg-slate-100 hover:text-slate-700"
      aria-label={label} aria-pressed={shown} onClick={() => setShown(!shown)}>
      <Icon name="eye" className="size-4" />{shown && label}
    </button>
  );
}
