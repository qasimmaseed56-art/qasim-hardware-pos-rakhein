"use client";
import { Icon } from "@/components/Icon";

export default function PrintButtons({ printLabel, closeLabel }: { printLabel: string; closeLabel: string }) {
  return (
    <div className="no-print flex gap-2 justify-center p-3 bg-gray-100">
      <button className="btn-primary" onClick={() => window.print()}><Icon name="printer" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{printLabel}</button>
      <button className="btn-light" onClick={() => window.close()}>{closeLabel}</button>
    </div>
  );
}
