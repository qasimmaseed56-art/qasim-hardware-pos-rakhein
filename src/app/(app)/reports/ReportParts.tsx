"use client";

import { useEffect, useState } from "react";
import { BarChart, Toggle } from "@/components/Charts";
import { useT } from "@/components/I18n";
import { formatRs } from "@/lib/money";

export type TrendRow = { key: string; label: string; sales: number; bills: number; profit?: number; highlight?: boolean };

/** Sale or profit over the chosen dates, as a moving area graph. */
export function ReportTrend({ rows, caption }: { rows: TrendRow[]; caption: string }) {
  const tr = useT();
  const hasProfit = rows.some((r) => r.profit !== undefined);
  const [metric, setMetric] = useState<"sales" | "profit">("sales");
  return (
    <div>
      {hasProfit && (
        <div className="no-print mb-4">
          <Toggle label={tr("chartMeasure")} value={metric} onChange={setMetric}
            options={[{ value: "sales", label: tr("repSale") }, { value: "profit", label: tr("profit") }]} />
        </div>
      )}
      <BarChart caption={caption} kind={rows.length < 3 ? "bar" : "area"} height={210} emptyText={tr("noSalesInRange")}
        labelEvery={Math.max(1, Math.ceil(rows.length / 7))}
        points={rows.map((r) => ({
          key: r.key, label: r.label, value: r[metric] ?? 0, highlight: r.highlight,
          lines: [
            ...(metric === "profit" ? [`${tr("repSale")}: ${formatRs(r.sales)}`] : r.profit !== undefined ? [`${tr("profit")}: ${formatRs(r.profit)}`] : []),
            tr("billsCount", { n: r.bills }),
          ],
        }))} />
    </div>
  );
}

/** Printing shows the whole report: closed detail rows open for the paper and close again afterwards. */
export function OpenDetailsOnPrint() {
  useEffect(() => {
    let opened: HTMLDetailsElement[] = [];
    const before = () => {
      // Some browsers send this event twice, so add to the list instead of starting it again.
      const closed = [...document.querySelectorAll<HTMLDetailsElement>("details[data-report]:not([open])")];
      closed.forEach((d) => { d.open = true; });
      opened.push(...closed);
    };
    const after = () => { opened.forEach((d) => { d.open = false; }); opened = []; };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => { window.removeEventListener("beforeprint", before); window.removeEventListener("afterprint", after); };
  }, []);
  return null;
}
