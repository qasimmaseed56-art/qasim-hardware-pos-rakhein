"use client";

import { useState, useTransition } from "react";
import { importProductsAction, previewImportAction } from "@/app/actions";
import { formatRs } from "@/lib/money";
import type { ImportRow } from "@/lib/services/importer";
import { useT } from "@/components/I18n";

export default function ImportClient() {
  const [csv, setCsv] = useState("");
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const tr = useT();

  async function onFile(f: File | undefined) {
    if (!f) return;
    const text = await f.text();
    setCsv(text);
    setMsg(null);
    start(async () => {
      const r = await previewImportAction(text);
      if (!r.ok) return setMsg(r.error);
      if (r.data.headerError) { setRows(null); return setMsg(r.data.headerError); }
      setRows(r.data.rows);
    });
  }

  const good = rows?.filter((r) => !r.errors.length).length ?? 0;
  const bad = (rows?.length ?? 0) - good;

  return (
    <div className="space-y-4">
      <div className="card">
        <input type="file" accept=".csv,text/csv" onChange={(e) => onFile(e.target.files?.[0])} />
      </div>
      {msg && <div className="card bg-amber-50 border-amber-200">{msg}</div>}
      {rows && (
        <div className="card !p-0 overflow-x-auto">
          <div className="p-4 flex items-center gap-4">
            <span className="text-green-700 font-semibold">{tr("okRows", { n: good })}</span>
            <span className="text-red-700 font-semibold">{tr("badRows", { n: bad })}</span>
            <button className="btn-primary ms-auto" disabled={pending || !good} onClick={() => start(async () => {
              const r = await importProductsAction(csv);
              if (!r.ok) return setMsg(r.error);
              setMsg(tr("importDone", { a: r.data.imported, b: r.data.skipped }));
              setRows(null);
            })}>{tr("saveNProducts", { n: good })}</button>
          </div>
          <table className="table text-sm">
            <thead><tr><th>{tr("line")}</th><th>{tr("code")}</th><th>{tr("name")}</th><th>{tr("category")}</th><th>{tr("unit")}</th><th>{tr("purchasePrice")}</th><th>{tr("salePrice")}</th><th>{tr("qty")}</th><th>{tr("problem")}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.line} className={r.errors.length ? "bg-red-50" : ""}>
                  <td>{r.line}</td><td>{r.code}</td><td>{r.name}</td><td>{r.category}</td><td>{r.unit}</td>
                  <td>{formatRs(r.purchasePrice)}</td><td>{formatRs(r.salePrice)}</td><td>{r.quantity}</td>
                  <td className="text-red-700">{r.errors.join("; ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
