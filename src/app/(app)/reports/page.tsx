import { parseSection, SECTION_META, SECTIONS } from "@/lib/sections";
import { formatRs } from "@/lib/money";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT, methodLabel } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { salesSummary } from "@/lib/services/reports";
import { shadeSales } from "@/lib/services/paints";
import { bestSelling, cashierReport, expenseReport, slowStock } from "@/lib/services/insights";
import { purchaseSummary, totalPayables } from "@/lib/services/purchases";
import { addDays, localDate } from "@/lib/time";
import { Rs } from "@/components/ui";
import { PrintButton } from "../customers/[id]/KhataActions";
import { Icon } from "@/components/Icon";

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
  const section = parseSection(sp.section, undefined);
  const r = salesSummary(db, user, from, to, section);
  const shades = !section || section === "paint" ? shadeSales(db, user, from, to) : null;
  const secQ = section ? `&section=${section}` : "";
  const showProfit = can(user.role, "report.profit");
  const showPurchases = can(user.role, "purchase.manage");
  const ps = showPurchases ? purchaseSummary(db, user, from, to) : null;
  const slowDays = [30, 60, 90, 180].includes(Number(sp.slow)) ? Number(sp.slow) : 60;
  const best = bestSelling(db, user, from, to, section, 20);
  const slow = slowStock(db, user, slowDays, section);
  const exp = !section ? expenseReport(db, user, from, to) : null;
  const cashiers = showProfit ? cashierReport(db, user, from, to, section) : null;
  // FR-36: every total opens the bills behind it.
  const bills = (extra: Record<string, string> = {}) =>
    `/bills?${new URLSearchParams({ from, to, ...(section ? { section } : {}), ...extra })}`;
  const here = (extra: Record<string, string>) =>
    `?${new URLSearchParams({ period, ...(sp.from ? { from, to } : {}), ...(section ? { section } : {}), ...extra })}`;
  const excelHref = `/api/reports/excel?${new URLSearchParams({ from, to, slow: String(slowDays), ...(section ? { section } : {}) })}`;
  const tab = (p: string, label: string) => (
    <Link href={`?period=${p}${secQ}`} className="seg-item" data-active={period === p && !sp.from}>{label}</Link>
  );

  return (
    <div className="max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="page-title !mb-0 me-auto">{tr(showProfit ? "reports" : "reportsBasic")}</h1>
        <div className="no-print flex flex-wrap items-center gap-2"><div className="seg">{tab("day", tr("today"))}{tab("week", tr("last7"))}{tab("month", tr("thisMonth"))}</div><PrintButton />
          <a className="btn-light" href={excelHref} download><Icon name="download" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("downloadExcel")}</a></div>
      </div>
      <div className="no-print seg">
        {([undefined, ...SECTIONS] as const).map((s) => (
          <Link key={s ?? "all"} href={`?period=${period}${sp.from ? `&from=${from}&to=${to}` : ""}${s ? `&section=${s}` : ""}`}
            className="seg-item" data-active={section === s}>
            {s ? <><Icon name={SECTION_META[s].icon} className={`size-4 ${SECTION_META[s].accent}`} />{tr(SECTION_META[s].label)}</> : <><Icon name="store" className="size-4 text-slate-400" />{tr("wholeShop")}</>}
          </Link>
        ))}
      </div>
      <form className="no-print flex flex-wrap gap-2 items-center">
        {section && <input type="hidden" name="section" value={section} />}
        <input type="date" name="from" defaultValue={from} className="input !w-44" aria-label={tr("from")} />
        <span>–</span>
        <input type="date" name="to" defaultValue={to} className="input !w-44" aria-label={tr("to")} />
        <button className="btn-light">{tr("show")}</button>
      </form>
      <p className="text-slate-600">{tr("rangeText", { from, to })}{section && ` · ${tr(SECTION_META[section].label)}`}</p>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label={tr("bills")} value={String(r.bills)} href={bills({ status: "completed" })}
          sub={r.cancelledBills ? tr("nCancelled", { n: r.cancelledBills }) : undefined} subHref={r.cancelledBills ? bills({ status: "cancelled" }) : undefined} />
        <Stat label={tr("grossSales")} value={<Rs v={r.subtotal} />} href={bills({ status: "completed" })} />
        <Stat label={tr("discount")} value={<Rs v={r.discount} />} href={bills({ status: "completed", discount: "1" })} />
        <Stat label={tr("netSales")} value={<Rs v={r.netSales} />} big href={bills({ status: "completed" })} />
        <Stat label={tr("udhaarGiven")} value={<Rs v={r.udhaarGiven} />} href={bills({ status: "completed", udhaar: "1" })} />
        <Stat label={tr("udhaarCollected")} value={<Rs v={r.udhaarReceived} />} />
        <Stat label={tr("returnsLabel")} value={<Rs v={r.returns} />} sub={r.returnsCount ? tr("nReturns", { n: r.returnsCount }) : undefined} />
        <Stat label={tr("salesAfterReturns")} value={<Rs v={r.salesAfterReturns} />} />
        {!section && <Stat label={tr("expensesTotal")} value={<Rs v={r.expenses} />} href={`/expenses?from=${from}&to=${to}`} />}
        {showProfit && <Stat label={tr("goodsCost")} value={<Rs v={r.cost ?? 0} />} />}
        {showProfit && <Stat label={tr("profitAfterReturns")} value={<Rs v={r.profit ?? 0} />} />}
        {showProfit && r.marginPct != null && <Stat label={tr("marginAfterReturns")} value={`${r.marginPct}%`} />}
        {showProfit && !section && <Stat label={tr("netProfitLabel")} value={<Rs v={r.netProfit ?? 0} />} big green={(r.netProfit ?? 0) >= 0} />}
      </div>
      {section && <p className="text-sm text-slate-500">{tr("sectionReportNote")}</p>}

      {ps && !section && (
        <div>
          <h2 className="section-title mb-3">{tr("purchasesSection")}</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label={tr("purchasesReceived")} value={<Rs v={ps.purchaseTotal} />} sub={tr("billsCount", { n: ps.purchases })} />
            <Stat label={tr("paidToSuppliers")} value={<Rs v={ps.paidToSuppliers} />} />
            <Stat label={tr("returnedToSuppliers")} value={<Rs v={ps.returnedToSuppliers} />} />
            <Stat label={tr("payablesNow")} value={<Rs v={totalPayables(db, user)} />} />
            {ps.transportByShop + ps.transportBySupplier > 0 && (
              <Stat label={tr("transportCost")} value={<Rs v={ps.transportByShop + ps.transportBySupplier} />}
                sub={`${tr("transportByShop")}: ${formatRs(ps.transportByShop)} · ${tr("transportBySupplier")}: ${formatRs(ps.transportBySupplier)}`} />
            )}
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-4">
        <div className="card">
          <h2 className="section-title mb-3">{tr("moneyByMethod")}</h2>
          <table className="table">
            <tbody>
              {Object.entries(r.receivedByMethod).map(([m, v]) => <tr key={m}><td>{methodLabel(tr, m)}</td><td className="text-end"><Rs v={v} /></td></tr>)}
              {!Object.keys(r.receivedByMethod).length && <tr><td className="text-slate-500">{tr("noPayments")}</td></tr>}
            </tbody>
          </table>
          <p className="text-xs text-slate-500 mt-2">{tr("moneyNote")}</p>
        </div>
        <div className="card">
          <h2 className="section-title mb-3">{tr("dayByDay")}</h2>
          <table className="table">
            <thead><tr><th>{tr("date")}</th><th className="text-end">{tr("bills")}</th><th className="text-end">{tr("netSales")}</th>{showProfit && <th className="text-end">{tr("profit")}</th>}</tr></thead>
            <tbody>
              {r.daily.map((d) => (
                <tr key={d.date}><td><Link className="link" href={`/bills?${new URLSearchParams({ from: d.date, to: d.date, status: "completed", ...(section ? { section } : {}) })}`}>{d.date}</Link></td><td className="text-end">{d.bills}</td><td className="text-end"><Rs v={d.netSales} /></td>{showProfit && <td className="text-end"><Rs v={d.profit ?? 0} /></td>}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {shades && (section === "paint" || shades.shades.length > 0) && (
        <div className="grid lg:grid-cols-[2fr_1fr] gap-4">
          <div className="card !p-0 overflow-x-auto">
            <h2 className="section-title px-5 pt-4 pb-3"><Icon name="palette" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />{tr("topShades")}</h2>
            <table className="table">
              <thead><tr><th>{tr("shade")}</th><th className="text-end">{tr("qty")}</th><th className="text-end">{tr("bills")}</th><th className="text-end">{tr("amount")}</th></tr></thead>
              <tbody>
                {shades.shades.slice(0, 20).map((s) => (
                  <tr key={`${s.brand}|${s.shade_code}|${s.shade_name}`}>
                    <td className="flex items-center gap-2">
                      <span className="w-4 h-4 rounded-sm border inline-block shrink-0" style={{ backgroundColor: s.shade_color ?? "transparent" }} />
                      {[s.shade_name, s.shade_code].filter(Boolean).join(" · ")} <span className="text-xs text-slate-500">{s.brand}</span>
                    </td>
                    <td className="text-end">{s.qty}</td><td className="text-end">{s.bills}</td><td className="text-end"><Rs v={s.amount} /></td>
                  </tr>
                ))}
                {!shades.shades.length && <tr><td colSpan={4} className="text-slate-500">{tr("noShadeSales")}</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="card !p-0 overflow-x-auto">
            <h2 className="section-title px-5 pt-4 pb-3"><Icon name="can" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />{tr("topPacks")}</h2>
            <table className="table">
              <thead><tr><th>{tr("packSize")}</th><th className="text-end">{tr("qty")}</th><th className="text-end">{tr("amount")}</th></tr></thead>
              <tbody>
                {shades.packs.map((p) => <tr key={p.size}><td>{p.size}</td><td className="text-end">{p.qty}</td><td className="text-end"><Rs v={p.amount} /></td></tr>)}
                {!shades.packs.length && <tr><td colSpan={3} className="text-slate-500">{tr("noShadeSales")}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Step 6: best selling and slow stock (FR-31, FR-32). */}
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="card !p-0 overflow-x-auto">
          <h2 className="section-title px-5 pt-4 pb-3"><Icon name="trophy" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />{tr("bestSelling")}</h2>
          <table className="table">
            <thead><tr><th>#</th><th>{tr("product")}</th><th className="text-end">{tr("qty")}</th><th className="text-end">{tr("bills")}</th><th className="text-end">{tr("amount")}</th>{showProfit && <th className="text-end">{tr("profit")}</th>}</tr></thead>
            <tbody>
              {best.map((b, i) => (
                <tr key={b.product_id}>
                  <td>{i + 1}</td>
                  <td><Link className="link" href={bills({ status: "completed", product: String(b.product_id) })}>{b.name}</Link>
                    {b.returned > 0 && <div className="text-xs text-slate-500">{tr("returnedQty", { n: b.returned })}</div>}</td>
                  <td className="text-end whitespace-nowrap">{b.qty} {b.unit}</td><td className="text-end">{b.bills}</td>
                  <td className="text-end"><Rs v={b.amount} /></td>{showProfit && <td className="text-end"><Rs v={b.profit ?? 0} /></td>}
                </tr>
              ))}
              {!best.length && <tr><td colSpan={6} className="text-slate-500">{tr("noSalesInRange")}</td></tr>}
            </tbody>
          </table>
          <p className="text-xs text-slate-500 px-5 py-3">{tr("bestSellingNote")}</p>
        </div>
        <div className="card !p-0 overflow-x-auto">
          <div className="flex flex-wrap items-center gap-2 px-5 pt-4 pb-3">
            <h2 className="section-title me-auto"><Icon name="turtle" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />{tr("slowStock")}</h2>
            <span className="text-xs text-slate-500 no-print">{tr("notSoldFor")}</span>
            <div className="seg no-print !p-0.5">
              {[30, 60, 90, 180].map((d) => (
                <Link key={d} href={here({ slow: String(d) })} className="seg-item !px-2 !py-1 !text-xs" data-active={slowDays === d}>{tr("days", { n: d })}</Link>
              ))}
            </div>
          </div>
          <table className="table">
            <thead><tr><th>{tr("product")}</th><th className="text-end">{tr("stock")}</th><th>{tr("lastSold")}</th>{slow.some((x) => x.stock_value !== undefined) && <th className="text-end">{tr("stockValue")}</th>}</tr></thead>
            <tbody>
              {slow.slice(0, 30).map((x) => (
                <tr key={x.id}>
                  <td><Link className="font-medium text-slate-900 hover:text-brand-700 hover:underline" href={`/products/${x.id}`}>{x.name}</Link></td>
                  <td className="text-end whitespace-nowrap">{x.quantity} {x.unit}</td>
                  <td className="text-sm whitespace-nowrap">{x.last_sold ? <>{x.last_sold} <span className="text-slate-500">({tr("daysAgo", { n: x.days_idle ?? 0 })})</span></> : <span className="text-red-700">{tr("neverSold")}</span>}</td>
                  {x.stock_value !== undefined && <td className="text-end"><Rs v={x.stock_value} /></td>}
                </tr>
              ))}
              {!slow.length && <tr><td colSpan={4} className="text-slate-500">{tr("noSlowStock")}</td></tr>}
            </tbody>
          </table>
          {slow.length > 30 && <p className="text-xs text-slate-500 px-5 py-3">{tr("moreInExcel", { n: slow.length - 30 })}</p>}
          {slow.length > 0 && slow[0].stock_value !== undefined && (
            <p className="text-sm px-5 py-3 font-semibold">{tr("slowStockValue")}: <Rs v={slow.reduce((a, x) => a + (x.stock_value ?? 0), 0)} /></p>
          )}
        </div>
      </div>

      {/* Step 6: expense report (FR-33) and work per login (FR-35). */}
      <div className="grid lg:grid-cols-2 gap-4">
        {exp && (
          <div className="card">
            <h2 className="section-title mb-3"><Icon name="wallet" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />{tr("expenseReport")}</h2>
            <table className="table">
              <thead><tr><th>{tr("category")}</th><th className="text-end">{tr("entries")}</th><th className="text-end">{tr("amount")}</th></tr></thead>
              <tbody>
                {exp.byCategory.map((c) => <tr key={c.category}><td>{tr(`ex_${c.category}` as "ex_tea")}</td><td className="text-end">{c.n}</td><td className="text-end"><Rs v={c.amount} /></td></tr>)}
                {!exp.byCategory.length && <tr><td colSpan={3} className="text-slate-500">{tr("noExpenses")}</td></tr>}
              </tbody>
              {exp.total > 0 && <tfoot><tr className="font-bold"><td colSpan={2}>{tr("total")}</td><td className="text-end"><Rs v={exp.total} /></td></tr></tfoot>}
            </table>
            <p className="no-print mt-2"><Link className="link text-sm" href={`/expenses?from=${from}&to=${to}`}>{tr("seeEntries")}</Link></p>
          </div>
        )}
        {cashiers && (
          <div className="card !p-0 overflow-x-auto">
            <h2 className="section-title px-5 pt-4 pb-3"><Icon name="user" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />{tr("cashierReport")}</h2>
            <table className="table">
              <thead><tr><th>{tr("user")}</th><th className="text-end">{tr("bills")}</th><th className="text-end">{tr("netSales")}</th><th className="text-end">{tr("discount")}</th><th className="text-end">{tr("udhaar")}</th><th className="text-end">{tr("cancelled")}</th><th className="text-end">{tr("returnsLabel")}</th></tr></thead>
              <tbody>
                {cashiers.map((c) => (
                  <tr key={c.user_id}>
                    <td><Link className="link" href={bills({ user: String(c.user_id) })}>{c.name}</Link></td>
                    <td className="text-end">{c.bills}</td><td className="text-end"><Rs v={c.net_sales} /></td><td className="text-end"><Rs v={c.discount} /></td>
                    <td className="text-end"><Rs v={c.udhaar} /></td>
                    <td className="text-end">{c.cancelled > 0 ? <Link className="underline text-red-700" href={bills({ user: String(c.user_id), status: "cancelled" })}>{c.cancelled}</Link> : 0}</td>
                    <td className="text-end"><Rs v={c.returns} /></td>
                  </tr>
                ))}
                {!cashiers.length && <tr><td colSpan={7} className="text-slate-500">{tr("noSalesInRange")}</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="no-print"><Link className="link" href={bills()}>{tr("allBillsInRange")}</Link></p>
    </div>
  );
}

function Stat({ label, value, sub, big, green, href, subHref }: {
  label: string; value: React.ReactNode; sub?: string; big?: boolean; green?: boolean; href?: string; subHref?: string;
}) {
  return (
    <div className="card !p-4">
      <div className="text-[0.82rem] font-medium text-slate-500">{label}</div>
      {href
        ? <Link href={href} className={`mt-1 inline-flex items-center gap-1 ${big ? "text-2xl" : "text-xl"} font-bold tracking-tight hover:text-brand-700 ${green ? "text-emerald-700" : "text-slate-900"}`} title={label}>{value}<Icon name="chevronRight" className="size-4 text-slate-300 rtl:rotate-180" /></Link>
        : <div className={`mt-1 ${big ? "text-2xl" : "text-xl"} font-bold tracking-tight ${green ? "text-emerald-700" : "text-slate-900"}`}>{value}</div>}
      {sub && (subHref ? <Link href={subHref} className="mt-1 block text-xs font-medium text-red-700 hover:underline">{sub}</Link> : <div className="mt-1 text-xs text-slate-500">{sub}</div>)}
    </div>
  );
}
