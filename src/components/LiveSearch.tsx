"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

/** Search box that updates the list as you type (no need to press Search). */
export default function LiveSearch({ placeholder, param = "q", className = "input-search !w-80" }: { placeholder: string; param?: string; className?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [value, setValue] = useState(params.get(param) ?? "");
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function onChange(v: string) {
    setValue(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const next = new URLSearchParams(params.toString());
      if (v.trim()) next.set(param, v); else next.delete(param);
      next.delete("page"); // a new search starts on its first page
      start(() => router.replace(`${pathname}${next.size ? "?" + next.toString() : ""}`, { scroll: false }));
    }, 250);
  }

  return (
    <div className="relative">
      <input name={param} value={value} onChange={(e) => onChange(e.target.value)} autoFocus autoComplete="off" className={className} placeholder={placeholder} />
      {pending && <span className="absolute end-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm">…</span>}
    </div>
  );
}
