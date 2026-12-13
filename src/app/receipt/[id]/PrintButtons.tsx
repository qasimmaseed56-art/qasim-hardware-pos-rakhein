"use client";

export default function PrintButtons({ printLabel, closeLabel }: { printLabel: string; closeLabel: string }) {
  return (
    <div className="no-print flex gap-2 justify-center p-3 bg-gray-100">
      <button className="btn-primary" onClick={() => window.print()}>🖨️ {printLabel}</button>
      <button className="btn-light" onClick={() => window.close()}>{closeLabel}</button>
    </div>
  );
}
