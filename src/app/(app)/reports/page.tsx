import { formatRs } from "@/lib/money";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT, methodLabel } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { salesSummary } from "@/lib/services/reports";
import { shadeSales } from "@/lib/services/paints";
import { purchaseSummary, totalPayables } from "@/lib/services/purchases";
import { addDays, localDate } from "@/lib/time";
import { Rs } from "@/components/ui";
import { PrintButton } from "../customers/[id]/KhataActions";

function range(period: string, today: string): [string, string] {
  if (period === "week") return [addDays(today, -6), today];
  if (period === "month") return [today.slice(0, 8) + "01", today];
  return [today, today];
}

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const user = await requireUser("report.basic");
  const tr = makeT(user.language);
  const sp = await searchParams;
  const today = localDate();
  const period = typeof sp.period === "string" ? sp.period : "day";
  let [from, to] = range(period, today);
  if (typeof sp.from === "string" && sp.from) from = sp.from;
  if (typeof sp.to === "string" && sp.to) to = sp.to;
  const db = getDb();
  // New SRS section 2: reports for each section separately, or the whole shop.
  const section = sp.section === "A" || sp.section === "paint" ? sp.section : undefined;
  const r = salesSummary(db, user, from, to, section);
  const shades = section !== "A" ? shadeSales(db, user, from, to) : null;
  const secQ = section ? `&section=${section}` : "";
  const showProfit = can(user.role, "report.profit");
  const showPurchases = can(user.role, "purchase.manage");
  const ps = showPurchases ? purchaseSummary(db, user, from, to) : null;
  const tab = (p: string, label: string) => (
    <Link href={`?period=${p}${secQ}`} className={`btn ${period === p && !sp.from ? "bg-brand-600 text-white" : "bg-white border"}`}>{label}</Link>
  );

  return (
    <div className="max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold me-auto">{tr(showProfit ? "reports" : "reportsBasic")}</h1>
        <div className="no-print flex gap-2">{tab("day", tr("today"))}{tab("week", tr("last7"))}{tab("month", tr("thisMonth"))}<PrintButton /></div>
      </div>
      <div className="no-print flex flex-wrap gap-2">
        {([["", `🏪 ${tr("wholeShop")}`], ["A", `🔧 ${tr("sectionA")}`], ["paint", `🎨 ${tr("sectionPaint")}`]] as const).map(([s, label]) => (
          <Link key={s} href={`?period=${period}${sp.from ? `&from=${from}&to=${to}` : ""}${s ? `&section=${s}` : ""}`}
            className={`btn ${(section ?? "") === s ? (s === "paint" ? "bg-fuchsia-700 text-white" : "bg-brand-600 text-white") : "bg-white border"}`}>{label}</Link>
        ))}
      </div>
      <form className="no-print flex flex-wrap gap-2 items-center">
        {section && <input type="hidden" name="section" value={section} />}
        <input type="date" name="from" defaultValue={from} className="input !w-44" aria-label={tr("from")} />
        <span>–</span>
        <input type="date" name="to" defaultValue={to} className="input !w-44" aria-label={tr("to")} />
        <button className="btn-light">{tr("show")}</button>
      </form>
      <p className="text-gray-600">{tr("rangeText", { from, to })}{section && ` · ${section === "paint" ? tr("sectionPaint") : tr("sectionA")}`}</p>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label={tr("bills")} value={String(r.bills)} sub={r.cancelledBills ? tr("nCancelled", { n: r.cancelledBills }) : undefined} />
        <Stat label={tr("grossSales")} value={<Rs v={r.subtotal} />} />
        <Stat label={tr("discount")} value={<Rs v={r.discount} />} />
        <Stat label={tr("netSales")} value={<Rs v={r.netSales} />} big />
        <Stat label={tr("udhaarGiven")} value={<Rs v={r.udhaarGiven} />} />
        <Stat label={tr("udhaarCollected")} value={<Rs v={r.udhaarReceived} />} />
        <Stat label={tr("returnsLabel")} value={<Rs v={r.returns} />} sub={r.returnsCount ? tr("nReturns", { n: r.returnsCount }) : undefined} />
        {!section && <Stat label={tr("expensesTotal")} value={<Rs v={r.expenses} />} />}
        {showProfit && <Stat label={tr("goodsCost")} value={<Rs v={r.cost ?? 0} />} />}
        {showProfit && <Stat label={tr("profitAfterReturns")} value={<Rs v={r.profit ?? 0} />} />}
        {showProfit && !section && <Stat label={tr("netProfitLabel")} value={<Rs v={r.netProfit ?? 0} />} big green={(r.netProfit ?? 0) >= 0} />}
      </div>
      {section && <p className="text-sm text-gray-500">{tr("sectionReportNote")}</p>}

      {ps && !section && (
        <div>
          <h2 className="font-bold text-lg mb-2">{tr("purchasesSection")}</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label={tr("purchasesReceived")} value={<Rs v={ps.purchaseTotal} />} sub={tr("billsCount", { n: ps.purchases })} />
            <Stat label={tr("paidToSuppliers")} value={<Rs v={ps.paidToSuppliers} />} />
            <Stat label={tr("returnedToSuppliers")} value={<Rs v={ps.returnedToSuppliers} />} />
            <Stat label={tr("payablesNow")} value={<Rs v={totalPayables(db, user)} />} />
            {ps.transportByShop + ps.transportBySupplier > 0 && (
              <Stat label={`🚚 ${tr("transportCost")}`} value={<Rs v={ps.transportByShop + ps.transportBySupplier} />}
                sub={`${tr("transportByShop")}: ${formatRs(ps.transportByShop)} · ${tr("transportBySupplier")}: ${formatRs(ps.transportBySupplier)}`} />
            )}
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-4">
        <div className="card">
          <h2 className="font-bold mb-2">{tr("moneyByMethod")}</h2>
          <table className="table">
            <tbody>
              {Object.entries(r.receivedByMethod).map(([m, v]) => <tr key={m}><td>{methodLabel(tr, m)}</td><td className="text-end"><Rs v={v} /></td></tr>)}
              {!Object.keys(r.receivedByMethod).length && <tr><td className="text-gray-500">{tr("noPayments")}</td></tr>}
            </tbody>
          </table>
          <p className="text-xs text-gray-500 mt-2">{tr("moneyNote")}</p>
        </div>
        <div className="card">
          <h2 className="font-bold mb-2">{tr("dayByDay")}</h2>
          <table className="table">
            <thead><tr><th>{tr("date")}</th><th className="text-end">{tr("bills")}</th><th className="text-end">{tr("netSales")}</th>{showProfit && <th className="text-end">{tr("profit")}</th>}</tr></thead>
            <tbody>
              {r.daily.map((d) => (
                <tr key={d.date}><td>{d.date}</td><td className="text-end">{d.bills}</td><td className="text-end"><Rs v={d.netSales} /></td>{showProfit && <td className="text-end"><Rs v={d.profit ?? 0} /></td>}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {shades && (
        <div className="grid lg:grid-cols-[2fr_1fr] gap-4">
          <div className="card !p-0 overflow-x-auto">
            <h2 className="font-bold p-4 pb-0">🎨 {tr("topShades")}</h2>
            <table className="table">
              <thead><tr><th>{tr("shade")}</th><th className="text-end">{tr("qty")}</th><th className="text-end">{tr("bills")}</th><th className="text-end">{tr("amount")}</th></tr></thead>
              <tbody>
                {shades.shades.slice(0, 20).map((s) => (
                  <tr key={`${s.brand}|${s.shade_code}|${s.shade_name}`}>
                    <td className="flex items-center gap-2">
                      <span className="w-4 h-4 rounded-sm border inline-block shrink-0" style={{ backgroundColor: s.shade_color ?? "transparent" }} />
                      {[s.shade_name, s.shade_code].filter(Boolean).join(" · ")} <span className="text-xs text-gray-500">{s.brand}</span>
                    </td>
                    <td className="text-end">{s.qty}</td><td className="text-end">{s.bills}</td><td className="text-end"><Rs v={s.amount} /></td>
                  </tr>
                ))}
                {!shades.shades.length && <tr><td colSpan={4} className="text-gray-500">{tr("noShadeSales")}</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="card !p-0 overflow-x-auto">
            <h2 className="font-bold p-4 pb-0">🥫 {tr("topPacks")}</h2>
            <table className="table">
              <thead><tr><th>{tr("packSize")}</th><th className="text-end">{tr("qty")}</th><th className="text-end">{tr("amount")}</th></tr></thead>
              <tbody>
                {shades.packs.map((p) => <tr key={p.size}><td>{p.size}</td><td className="text-end">{p.qty}</td><td className="text-end"><Rs v={p.amount} /></td></tr>)}
                {!shades.packs.length && <tr><td colSpan={3} className="text-gray-500">{tr("noShadeSales")}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <p className="no-print"><Link className="underline text-brand-700" href={`/bills?from=${from}&to=${to}`}>{tr("allBillsInRange")}</Link></p>
    </div>
  );
}

function Stat({ label, value, sub, big, green }: { label: string; value: React.ReactNode; sub?: string; big?: boolean; green?: boolean }) {
  return (
    <div className="card !p-4">
      <div className="text-sm text-gray-500">{label}</div>
      <div className={`${big ? "text-2xl" : "text-xl"} font-bold ${green ? "text-green-700" : ""}`}>{value}</div>
      {sub && <div className="text-xs text-gray-500">{sub}</div>}
    </div>
  );
}
