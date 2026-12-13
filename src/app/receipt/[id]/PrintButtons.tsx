"use client";

export default function PrintButtons() {
  return (
    <div className="no-print flex gap-2 justify-center p-3 bg-gray-100">
      <button className="btn-primary" onClick={() => window.print()}>🖨️ Print</button>
      <button className="btn-light" onClick={() => window.close()}>Band karein</button>
    </div>
  );
}
