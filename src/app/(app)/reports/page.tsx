import { parseSection, SECTION_META, SECTIONS } from "@/lib/sections";
import { formatRs } from "@/lib/money";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT, methodLabel } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { salesSummary, type SalesSummary } from "@/lib/services/reports";
import { shadeSales } from "@/lib/services/paints";
import { bestSelling, cashierReport, expenseReport, slowStock } from "@/lib/services/insights";
import { purchaseSummary, totalPayables } from "@/lib/services/purchases";
import { addDays, daysBetween, localDate } from "@/lib/time";
import { PageHeader, Rs } from "@/components/ui";
import { PrintButton } from "../customers/[id]/KhataActions";
import { Icon, type IconName } from "@/components/Icon";
import CountUp from "@/components/CountUp";
import { SplitBar } from "@/components/Charts";
import { OpenDetailsOnPrint, ReportTrend, type TrendRow } from "./ReportParts";

function range(period: string, today: string): [string, string] {
  if (period === "week") return [addDays(today, -6), today];
  if (period === "month") return [today.slice(0, 8) + "01", today];
  return [today, today];
}

const shortDay = (ymd: string, lang: string) =>
  new Date(ymd + "T12:00:00Z").toLocaleDateString(lang === "ur" ? "ur-PK" : "en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const monthName = (ym: string, lang: string) =>
  new Date(ym + "-15T12:00:00Z").toLocaleDateString(lang === "ur" ? "ur-PK" : "en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });

/** % change from before, or null when there is nothing to compare with. */
const cmp = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

// One colour for each way of paying, the same as on the dashboard.
const METHOD_COLOR: Record<string, string> = { cash: "#0b7a4b", easypaisa: "#22b8a6", jazzcash: "#ec4647", bank: "#257de0", card: "#7c5cd6" };

/** Graph rows: every day of the range (days with no sale as 0), or months when the range is long. One day alone shows the 14 days up to it. */
function trendRows(daily: SalesSummary["daily"], from: string, to: string, today: string, lang: string, profit: boolean): TrendRow[] {
  const days = daysBetween(from, to) + 1;
  const rows = new Map<string, TrendRow>();
  const byMonth = days > 62;
  const blank = (key: string, label: string, highlight = false): TrendRow => ({ key, label, sales: 0, bills: 0, highlight, ...(profit ? { profit: 0 } : {}) });
  if (byMonth) {
    // Months with a sale only, so a very long range stays short.
    for (const d of daily) { const m = d.date.slice(0, 7); if (!rows.has(m)) rows.set(m, blank(m, monthName(m, lang))); }
  } else {
    for (let i = 0; i < days; i++) { const d = addDays(from, i); rows.set(d, blank(d, shortDay(d, lang), d === today)); }
  }
  for (const d of daily) {
    const r = rows.get(byMonth ? d.date.slice(0, 7) : d.date);
    if (!r) continue;
    r.sales += d.netSales; r.bills += d.bills;
    if (r.profit !== undefined) r.profit += d.profit ?? 0;
  }
  return [...rows.values()];
}

// Owner's request (30 Dec 2026): a calm page. Four big numbers in plain words, one graph, how the
// profit was made, and every table behind a simple question.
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
  const allSold = bestSelling(db, user, from, to, section, 100_000);
  const best = allSold.slice(0, 20);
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

  // The same number of days just before, to say whether things went up or down.
  const span = daysBetween(from, to) + 1;
  const before = span > 0 && span <= 366 ? salesSummary(db, user, addDays(from, -span), addDays(from, -1), section) : null;
  const beforeText = span === 1 && to === today ? tr("fromYesterday") : tr("repVsBefore", { n: span });
  const left = section ? r.profit ?? 0 : r.netProfit ?? 0;
  const beforeLeft = before ? (section ? before.profit : before.netProfit) ?? 0 : 0;
  const change = (now: number, was: number) => {
    const v = before ? cmp(now, was) : null;
    // A tiny amount before gives a meaningless "9,000%", so it is left out.
    return v == null || v > 999 ? null : <><span className={`font-semibold ${v >= 0 ? "text-emerald-700" : "text-red-600"}`} dir="ltr">{v >= 0 ? "▲" : "▼"} {Math.abs(v)}%</span> {beforeText}</>;
  };
  const oneDay = from === to;
  const trendFrom = oneDay ? addDays(to, -13) : from;
  const trend = trendRows(oneDay ? salesSummary(db, user, trendFrom, to, section).daily : r.daily, trendFrom, to, today, user.language, showProfit);
  const methods = Object.entries(r.receivedByMethod);
  const slowValue = slow.length > 0 && slow[0].stock_value !== undefined ? slow.reduce((a, x) => a + (x.stock_value ?? 0), 0) : null;
  const custom = !!(sp.from || sp.to);
  const dates = oneDay ? shortDay(from, user.language) : `${shortDay(from, user.language)} – ${shortDay(to, user.language)}`;

  return (
    <div className="mx-auto max-w-6xl">
      <OpenDetailsOnPrint />
      <PageHeader title={tr(showProfit ? "reports" : "reportsBasic")}
        subtitle={<>{dates} {to.slice(0, 4)}{section && ` · ${tr(SECTION_META[section].label)}`}</>}>
        <PrintButton />
        <a className="btn-light" href={excelHref} download><Icon name="download" />{tr("downloadExcel")}</a>
      </PageHeader>

      <div className="no-print mb-5 flex flex-wrap items-center gap-3">
        <div className="seg">
          {tab("day", tr("today"))}{tab("week", tr("last7"))}{tab("month", tr("thisMonth"))}
          <details className="relative">
            <summary className="seg-item list-none [&::-webkit-details-marker]:hidden" data-active={custom}><Icon name="calendar" className="size-4" />{tr("pickDates")}</summary>
            <form className="card absolute start-0 top-full z-20 mt-2 grid w-64 gap-3 !p-4 shadow-raised">
              {section && <input type="hidden" name="section" value={section} />}
              <label className="text-sm text-slate-600">{tr("from")}<input type="date" name="from" defaultValue={from} className="input mt-1" /></label>
              <label className="text-sm text-slate-600">{tr("to")}<input type="date" name="to" defaultValue={to} className="input mt-1" /></label>
              <button className="btn-primary">{tr("show")}</button>
            </form>
          </details>
        </div>
        <div className="seg">
        {([undefined, ...SECTIONS] as const).map((s) => (
          <Link key={s ?? "all"} href={`?period=${period}${sp.from ? `&from=${from}&to=${to}` : ""}${s ? `&section=${s}` : ""}`}
            className="seg-item" data-active={section === s}>
            {s ? <><Icon name={SECTION_META[s].icon} className={`size-4 ${SECTION_META[s].accent}`} />{tr(SECTION_META[s].label)}</> : <><Icon name="store" className="size-4 text-slate-400" />{tr("wholeShop")}</>}
          </Link>
        ))}
        </div>
      </div>

      <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <BigTile href={bills({ status: "completed" })} icon="banknote" tone="blue" label={tr("repSale")} value={<CountUp value={r.netSales} />}
          hint={change(r.netSales, before?.netSales ?? 0) ?? tr("billsCount", { n: r.bills })} />
        {showProfit
          ? <BigTile icon={left < 0 ? "trendDown" : "trendUp"} tone={left < 0 ? "red" : "green"} label={left < 0 ? tr("repLoss") : tr("repLeft")} value={<CountUp value={left} />}
              hint={change(left, beforeLeft) ?? (section ? tr("afterDiscount") : undefined)} />
          : <BigTile href={bills({ status: "completed" })} icon="receipt" tone="green" label={tr("bills")} value={r.bills} />}
        {section
          ? <BigTile href={bills({ status: "completed" })} icon="receipt" tone="teal" label={tr("bills")} value={<CountUp value={r.bills} money={false} />} />
          : <BigTile href={`/expenses?from=${from}&to=${to}`} icon="wallet" tone="teal" label={tr("repMinusExpenses")} value={<CountUp value={r.expenses} />} />}
        <BigTile href={bills({ status: "completed", udhaar: "1" })} icon="book" tone="amber" label={tr("repUdhaar")} value={<CountUp value={r.udhaarGiven} />}
          hint={<>{tr("repUdhaarBack")}: <Rs v={r.udhaarReceived} /></>} />
      </div>

      <div className={`mt-4 grid gap-4 ${showProfit ? "lg:grid-cols-5" : ""}`}>
        <Panel className="lg:col-span-3" title={tr(span > 62 ? "repTrendMonths" : "repTrend")} hint={oneDay ? tr("repTrendLast14") : undefined}>
          <ReportTrend rows={trend} caption={tr("repTrend")} />
        </Panel>
        {showProfit && (
          <Panel className="lg:col-span-2" title={tr("repHowProfit")}>
            <ProfitSteps sale={r.netSales} left={left} per100={r.salesAfterReturns > 0 && left > 0 ? tr("repPer100", { n: Math.round((left / r.salesAfterReturns) * 100) }) : null}
              leftLabel={tr(left < 0 ? "repLoss" : "repLeft")} saleLabel={tr("repSale")}
              minus={[
                { label: tr("repMinusReturns"), v: r.returns, bar: "bg-red-400", hide: !r.returns },
                // Cost of what the customers kept: goods brought back are not counted.
                { label: tr("repMinusCost"), v: r.salesAfterReturns - (r.profit ?? 0), bar: "bg-slate-400" },
                { label: tr("repMinusExpenses"), v: r.expenses, bar: "bg-amber-500", hide: !!section },
              ]} />
            {section && <p className="mt-3 text-xs text-slate-500">{tr("sectionReportNote")}</p>}
          </Panel>
        )}
      </div>

      <h2 className="mb-3 mt-7 text-base font-semibold text-slate-900">{tr("repDetails")}</h2>
      <div className="card divide-y divide-slate-100 !p-0">
        <Drawer icon="trophy" title={tr("repQTop")} side={best[0]?.name}>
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
          <p className="px-5 py-3 text-xs text-slate-500">{tr("bestSellingNote")}</p>
        </Drawer>
        <Drawer icon="banknote" title={tr("repQMoney")} side={<Rs v={methods.reduce((a, [, v]) => a + v, 0)} />}>
          <div className="mx-auto max-w-md px-5 pb-5">
          <SplitBar emptyText={tr("noPayments")}
            parts={methods.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([m, v]) => ({ key: m, label: methodLabel(tr, m), value: v, color: METHOD_COLOR[m] ?? "#64748b" }))} />
          {/* More paid back than taken by this method: cannot be a part of the ring, so it is written. */}
          {methods.filter(([, v]) => v < 0).map(([m, v]) => (
            <p key={m} className="mt-2 flex justify-between px-1 text-sm text-red-700"><span>{methodLabel(tr, m)} · {tr("repPaidBack")}</span><Rs v={v} className="font-semibold" /></p>
          ))}
          <p className="mt-3 text-xs text-slate-500">{tr("moneyNote")}</p>
          </div>
        </Drawer>
        <Drawer icon="calendar" title={tr("repQDays")} side={dates}>
          <table className="table">
            <thead><tr><th>{tr("date")}</th><th className="text-end">{tr("bills")}</th><th className="text-end">{tr("netSales")}</th>{showProfit && <th className="text-end">{tr("profit")}</th>}</tr></thead>
            <tbody>
              {r.daily.map((d) => (
                <tr key={d.date}><td><Link className="link" href={`/bills?${new URLSearchParams({ from: d.date, to: d.date, status: "completed", ...(section ? { section } : {}) })}`}>{d.date}</Link></td><td className="text-end">{d.bills}</td><td className="text-end"><Rs v={d.netSales} /></td>{showProfit && <td className="text-end"><Rs v={d.profit ?? 0} /></td>}</tr>
              ))}
            </tbody>
          </table>
        </Drawer>
        <Drawer icon="turtle" title={tr("repQSlow")} open={sp.slow !== undefined} side={tr("repNItems", { n: slow.length })}>
          <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
            <span className="text-xs text-slate-500 no-print">{tr("notSoldFor")}</span>
            <div className="seg no-print !p-0.5">
              {[30, 60, 90, 180].map((d) => (
                <Link key={d} scroll={false} href={here({ slow: String(d) })} className="seg-item !px-2 !py-1 !text-xs" data-active={slowDays === d}>{tr("days", { n: d })}</Link>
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
          {slow.length > 30 && <p className="px-5 py-3 text-xs text-slate-500">{tr("moreInExcel", { n: slow.length - 30 })}</p>}
          {slowValue !== null && <p className="px-5 py-3 text-sm font-semibold">{tr("slowStockValue")}: <Rs v={slowValue} /></p>}
        </Drawer>
        {exp && (
          <Drawer icon="wallet" title={tr("repQExpenses")} side={<Rs v={exp.total} />}>
            <table className="table">
              <thead><tr><th>{tr("category")}</th><th className="text-end">{tr("entries")}</th><th className="text-end">{tr("amount")}</th></tr></thead>
              <tbody>
                {exp.byCategory.map((c) => <tr key={c.category}><td>{tr(`ex_${c.category}` as "ex_tea")}</td><td className="text-end">{c.n}</td><td className="text-end"><Rs v={c.amount} /></td></tr>)}
                {!exp.byCategory.length && <tr><td colSpan={3} className="text-slate-500">{tr("noExpenses")}</td></tr>}
              </tbody>
              {exp.total > 0 && <tfoot><tr className="font-bold"><td colSpan={2}>{tr("total")}</td><td className="text-end"><Rs v={exp.total} /></td></tr></tfoot>}
            </table>
            <p className="no-print px-5 py-3"><Link className="link text-sm" href={`/expenses?from=${from}&to=${to}`}>{tr("seeEntries")}</Link></p>
          </Drawer>
        )}
        {ps && !section && (
          <Drawer icon="truck" title={tr("repQSuppliers")} side={<Rs v={ps.purchaseTotal} />}>
            <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label={tr("purchasesReceived")} value={<Rs v={ps.purchaseTotal} />} sub={tr("billsCount", { n: ps.purchases })} />
            <Stat label={tr("paidToSuppliers")} value={<Rs v={ps.paidToSuppliers} />} />
            <Stat label={tr("returnedToSuppliers")} value={<Rs v={ps.returnedToSuppliers} />} />
            <Stat label={tr("payablesNow")} value={<Rs v={totalPayables(db, user)} />} />
            {ps.transportByShop + ps.transportBySupplier > 0 && (
              <Stat label={tr("transportCost")} value={<Rs v={ps.transportByShop + ps.transportBySupplier} />}
                sub={`${tr("transportByShop")}: ${formatRs(ps.transportByShop)} · ${tr("transportBySupplier")}: ${formatRs(ps.transportBySupplier)}`} />
            )}
            </div>
          </Drawer>
        )}
        {shades && (section === "paint" || shades.shades.length > 0) && (
          <Drawer icon="palette" title={tr("repPaintSales")} side={shades.shades[0]?.shade_name || undefined}>
            <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
              <div className="overflow-x-auto">
                <h3 className="px-5 pb-2 text-sm font-semibold">{tr("topShades")}</h3>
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
              <div className="overflow-x-auto">
                <h3 className="px-5 pb-2 text-sm font-semibold">{tr("topPacks")}</h3>
                <table className="table">
              <thead><tr><th>{tr("packSize")}</th><th className="text-end">{tr("qty")}</th><th className="text-end">{tr("amount")}</th></tr></thead>
              <tbody>
                {shades.packs.map((p) => <tr key={p.size}><td>{p.size}</td><td className="text-end">{p.qty}</td><td className="text-end"><Rs v={p.amount} /></td></tr>)}
                {!shades.packs.length && <tr><td colSpan={3} className="text-slate-500">{tr("noShadeSales")}</td></tr>}
              </tbody>
            </table>
              </div>
            </div>
          </Drawer>
        )}
        {cashiers && (
          <Drawer icon="user" title={tr("repQStaff")}>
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
          </Drawer>
        )}
        <Drawer icon="calculator" title={tr("repAllFigures")} side={tr("billsCount", { n: r.bills })}>
          <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2 lg:grid-cols-4">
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
        </Drawer>
      </div>
      <p className="no-print mt-4"><Link className="link" href={bills()}>{tr("allBillsInRange")}</Link></p>
    </div>
  );
}

const TILE_TONE = { blue: "bg-brand-50 text-brand-700", green: "bg-emerald-50 text-emerald-700", red: "bg-red-50 text-red-700", teal: "bg-teal-50 text-teal-700", amber: "bg-amber-50 text-amber-700" };

/** One of the four big numbers; opens the bills or expenses behind it (FR-36) when there is a link. */
function BigTile({ href, icon, tone, label, value, hint }: { href?: string; icon: IconName; tone: keyof typeof TILE_TONE; label: string; value: React.ReactNode; hint?: React.ReactNode }) {
  const cls = "card flex flex-col gap-2 !p-4 sm:flex-row sm:gap-3.5 sm:!p-5";
  const inner = (
    <>
      <span className={`grid size-9 shrink-0 place-items-center rounded-xl sm:size-11 ${TILE_TONE[tone]}`}><Icon name={icon} className="size-[1.4rem]" /></span>
      <span className="min-w-0">
        <span className="block text-sm text-slate-500">{label}</span>
        <span className={`block whitespace-nowrap text-[1.3rem] font-extrabold leading-tight tracking-tight sm:text-[1.7rem] ${tone === "green" ? "text-emerald-700" : tone === "red" ? "text-red-700" : "text-slate-900"}`}>{value}</span>
        {hint && <span className="block text-[0.8rem] text-slate-500">{hint}</span>}
      </span>
    </>
  );
  return href ? <Link href={href} className={`${cls} lift`}>{inner}</Link> : <div className={cls}>{inner}</div>;
}

function Panel({ title, hint, children, className = "" }: { title: string; hint?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`card min-w-0 ${className}`}>
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="font-semibold text-slate-900">{title}</h2>
        {hint && <span className="text-xs text-slate-500">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

/** Sale, then what goes out of it, then what is left: each bar starts where the one above it ended. */
function ProfitSteps({ sale, minus, left, saleLabel, leftLabel, per100 }: {
  sale: number; minus: { label: string; v: number; bar: string; hide?: boolean }[]; left: number; saleLabel: string; leftLabel: string; per100: string | null;
}) {
  const max = Math.max(sale, Math.abs(left), ...minus.map((m) => m.v), 1);
  const pct = (v: number) => (Math.max(0, v) / max) * 100;
  const shown = minus.filter((m) => !m.hide);
  const steps = shown.map((m, i) => {
    const end = sale - shown.slice(0, i + 1).reduce((a, x) => a + x.v, 0);
    return { ...m, start: pct(end), width: pct(end + m.v) - pct(end) };
  });
  const row = (key: string, label: string, v: React.ReactNode, bar: string, start: number, width: number, strong = false) => (
    <li key={key}>
      <div className={`mb-1 flex items-baseline justify-between gap-3 text-sm ${strong ? "font-bold" : ""}`}>
        <span className="text-slate-700">{label}</span>{v}
      </div>
      <div className="relative h-2.5 rounded-full bg-slate-100" dir="ltr">
        {width > 0 && <div className={`chart-fill absolute h-2.5 rounded-full ${bar}`} style={{ left: `${Math.min(start, 99)}%`, width: `${Math.max(1, width)}%` }} />}
      </div>
    </li>
  );
  return (
    <>
      <ul className="space-y-3.5">
        {row("sale", saleLabel, <Rs v={sale} className="font-semibold text-slate-900" />, "bg-brand-500", 0, pct(sale))}
        {steps.map((m) => row(m.label, m.label, <span className="font-semibold text-slate-900 tabular-nums" dir="ltr">− <Rs v={m.v} /></span>, m.bar, m.start, m.width))}
        {row("left", leftLabel, <Rs v={left} className={`text-lg ${left < 0 ? "text-red-700" : "text-emerald-700"}`} />, left < 0 ? "bg-red-500" : "bg-emerald-500", 0, pct(Math.abs(left)), true)}
      </ul>
      {per100 && <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{per100}</p>}
    </>
  );
}

/** One line of the details list; press it to open the table. */
function Drawer({ icon, title, side, open, children }: { icon: IconName; title: string; side?: React.ReactNode; open?: boolean; children: React.ReactNode }) {
  return (
    <details data-report className="group/r" open={open}>
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3.5 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600"><Icon name={icon} className="size-[1.1rem]" /></span>
        <span className="min-w-0 flex-1 font-semibold text-slate-900">{title}</span>
        <span className="shrink-0 text-sm text-slate-500">{side}</span>
        <Icon name="chevronRight" className="no-print size-4 shrink-0 rotate-90 text-slate-400 transition-transform group-open/r:-rotate-90" />
      </summary>
      <div className="overflow-x-auto">{children}</div>
    </details>
  );
}

function Stat({ label, value, sub, big, green, href, subHref }: {
  label: string; value: React.ReactNode; sub?: string; big?: boolean; green?: boolean; href?: string; subHref?: string;
}) {
  return (
    <div className="rounded-lg bg-slate-50 p-4">
      <div className="text-[0.82rem] font-medium text-slate-500">{label}</div>
      {href
        ? <Link href={href} className={`mt-1 inline-flex items-center gap-1 ${big ? "text-2xl" : "text-xl"} font-bold tracking-tight hover:text-brand-700 ${green ? "text-emerald-700" : "text-slate-900"}`} title={label}>{value}<Icon name="chevronRight" className="size-4 text-slate-300 rtl:rotate-180" /></Link>
        : <div className={`mt-1 ${big ? "text-2xl" : "text-xl"} font-bold tracking-tight ${green ? "text-emerald-700" : "text-slate-900"}`}>{value}</div>}
      {sub && (subHref ? <Link href={subHref} className="mt-1 block text-xs font-medium text-red-700 hover:underline">{sub}</Link> : <div className="mt-1 text-xs text-slate-500">{sub}</div>)}
    </div>
  );
}
