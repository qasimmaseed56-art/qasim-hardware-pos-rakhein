import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT, methodLabel } from "@/lib/i18n";
import { formatRs } from "@/lib/money";
import { can } from "@/lib/permissions";
import { dashboardData, moneyMoves, monthSoFar, moneyMix, myDay, salesByDay, todayDetails, topItems } from "@/lib/services/dashboard";
import { usersWithDefaultPassword } from "@/lib/services/users";
import { HBars, HourChart, SplitBar, TrendChart } from "@/components/Charts";
import CountUp from "@/components/CountUp";
import MoneyFeed from "@/components/MoneyFeed";
import { formatDateTime } from "@/lib/time";
import { Badge } from "@/components/ui";
import { secondLateDays } from "@/lib/services/backup-copies";
import { expiringPaints } from "@/lib/services/paints";
import { PageHeader, Rs, SectionIcon, StatTile } from "@/components/ui";
import { Icon, type IconName } from "@/components/Icon";
import { SECTION_META, SECTIONS, saleHref } from "@/lib/sections";
import { SHOP_TZ } from "@/lib/time";

// Dashboard (spec 3.3 + new SRS UI-03): big billing buttons, a few shortcuts and small indicators.
// Owner's request (15 Dec 2026): the Owner and the Cashier each get their own dashboard with light charts,
// so both can see at a glance what is going on. The Owner sees the whole shop (and profit); the Cashier their own counter work.
export default async function Dashboard({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const sp = await searchParams;
  const tr = makeT(user.language);
  const db = getDb();
  const d = dashboardData(db, user);
  const expiring = can(user.role, "stock.browse") ? expiringPaints(db, user).length : 0;


  const isOwner = user.role === "owner";
  // What a login sees follows its permissions, not its role name: a Cashier given reports and profit
  // (owner's decision, 16 Dec 2026) gets the same shop-wide cards and charts as the Owner.
  const full = can(user.role, "report.profit");
  const today = new Date().toLocaleDateString(user.language === "ur" ? "ur-PK" : "en-GB", { timeZone: SHOP_TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" });

  const usbLate = can(user.role, "backup.manage") ? secondLateDays(db) : null;

  // New SRS FR-03: alerts that need action today. Each one opens the screen with the details.
  const alerts = [
    usbLate != null && <Alert key="usb" href="/backup" tone="red" icon="database" title={tr("copyLate", { n: usbLate })} />,
    !full && d.udhaar && d.udhaar.overdueCustomers > 0 && (
      <Alert key="due" href="/customers" tone="amber" icon="clock"
        title={<>{tr("dueToday")}: {tr("nCustomers", { n: d.udhaar.overdueCustomers })} · <span dir="ltr">{formatRs(d.udhaar.overdueAmount)}</span></>}
        lines={d.udhaar.overdueTop.map((c) => ({ id: c.id, left: c.name, right: <>{formatRs(c.due_amount)} <span className="text-slate-400">· {tr("dueSince")} {c.oldest_due}</span></> }))} />
    ),
    !full && d.lowStock && d.lowStock.count > 0 && (
      <Alert key="low" href="/products?low=1" tone="red" icon="package" title={tr("lowStockAlert", { n: d.lowStock.count })}
        lines={d.lowStock.top.map((p) => ({ id: p.id, left: p.name, right: <>{p.quantity} {p.unit} <span className="text-slate-400">· {tr("reorderAt")} {p.reorder_level}</span></> }))} />
    ),
    d.belowZero != null && d.belowZero > 0 && <Alert key="bz" href="/products#below-zero" tone="red" icon="alert" title={tr("belowZeroAlert", { n: d.belowZero })} />,
    d.payables && d.payables.total > 0 && (
      <Alert key="pay" href="/purchases" tone="blue" icon="truck"
        title={<>{tr("payToSuppliers")}: <span dir="ltr">{formatRs(d.payables.total)}</span></>}
        lines={d.payables.top.map((s) => ({ id: s.id, left: s.name, right: formatRs(s.payable) }))} />
    ),
    d.openQuotes != null && d.openQuotes > 0 && <Alert key="qt" href="/quotations" tone="gray" icon="quote" title={tr("openQuotesN", { n: d.openQuotes })} />,
    expiring > 0 && <Alert key="exp" href="/paints?tab=alerts" tone="amber" icon="palette" title={tr("paintExpiringN", { n: expiring })} />,
  ].filter(Boolean);

  return (
    <div className="mx-auto max-w-6xl">
      {sp.denied && <div className="mb-5 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><Icon name="alert" className="size-4" />{tr("noPermission")}</div>}
      <PageHeader title={tr("helloName", { name: user.name })} subtitle={today}>
        <Badge color={isOwner ? "blue" : "gray"}><Icon name={isOwner ? "store" : "user"} className="size-3.5" />{tr(user.role)}</Badge>
      </PageHeader>
      {can(user.role, "user.manage") && <DefaultPasswordWarning user={user} tr={tr} />}

      {full && d.sales && <OwnerTiles user={user} tr={tr} d={d} />}

      {/* Three separate parts of the shop: one press opens that section's bill. */}
      <div className="stagger mt-4 grid gap-3 lg:grid-cols-3">
        {SECTIONS.map((s) => (
          <Link key={s} href={saleHref(s)} className="card lift flex min-w-0 items-center gap-3 !p-3.5">
            <SectionIcon s={s} />
            <span className="min-w-0 flex-1">
              <span className="block text-[0.92rem] font-semibold leading-snug text-slate-900">{tr(SECTION_META[s].label)}</span>
              {d.sales && <span className="block text-xs text-slate-500">{tr("todaySales")}: <b className="font-semibold text-slate-700"><Rs v={d.sales[s]} /></b></span>}
            </span>
            <span className="btn-primary btn-sm !gap-1.5"><Icon name="plus" className="size-4" />{tr("newSale")}</span>
          </Link>
        ))}
      </div>

      {!full && <CashierPanels user={user} tr={tr} />}
      {full && d.sales && <OwnerCharts user={user} tr={tr} d={d} />}

      {alerts.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500">{tr("alertsTitle")}</h2>
          <div className="grid gap-4 md:grid-cols-2">{alerts}</div>
        </section>
      )}

      {full && d.sales && <OwnerDetails user={user} tr={tr} todayBySection={d.sales} />}
    </div>
  );
}

const ALERT_TONE = {
  amber: "bg-amber-50 text-amber-700 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  blue: "bg-brand-50 text-brand-700 ring-brand-200",
  gray: "bg-slate-100 text-slate-600 ring-slate-200",
};

function Alert({ href, tone, icon, title, lines }: {
  href: string; tone: keyof typeof ALERT_TONE; icon: IconName; title: React.ReactNode;
  lines?: { id: number | string; left: React.ReactNode; right: React.ReactNode }[];
}) {
  return (
    <Link href={href} className="card group block !p-0 transition hover:border-slate-300 hover:shadow-raised">
      <div className="flex items-center gap-3 px-5 py-4">
        <span className={`grid size-9 place-items-center rounded-lg ring-1 ring-inset ${ALERT_TONE[tone]}`}><Icon name={icon} className="size-[1.1rem]" /></span>
        <div className="flex-1 font-semibold text-slate-900">{title}</div>
        <Icon name="chevronRight" className="size-4 text-slate-400 transition group-hover:translate-x-0.5 rtl:rotate-180" />
      </div>
      {lines && lines.length > 0 && (
        <ul className="divide-y divide-slate-100 border-t border-slate-100 text-sm">
          {lines.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
              <span className="truncate text-slate-700">{l.left}</span>
              <span className="shrink-0 font-medium text-slate-900 tabular-nums" dir="ltr">{l.right}</span>
            </li>
          ))}
        </ul>
      )}
    </Link>
  );
}

type Tr = ReturnType<typeof makeT>;
type U = Awaited<ReturnType<typeof requireUser>>;

/** Owner: reminder while a login still has its starting password. */
function DefaultPasswordWarning({ user, tr }: { user: U; tr: Tr }) {
  const weak = usersWithDefaultPassword(getDb(), user);
  if (!weak.length) return null;
  return (
    <Link href="/settings" className="mb-5 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 hover:bg-amber-100">
      <Icon name="lock" className="mt-0.5 size-4 shrink-0" />
      <span>{tr("defaultPwWarning", { names: weak.map((u) => `${u.name} (${u.username})`).join(", ") })}</span>
    </Link>
  );
}

// Section colours for the split bar: same hues as each section's icon (blue, amber, red), checked for colour-blind separation.
const SECTION_COLOR = { A: "#257de0", electric: "#f2a600", paint: "#ec4647" } as const;

function ChartCard({ title, hint, children, className = "" }: { title: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; className?: string }) {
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

const shortDay = (ymd: string, lang: string) =>
  new Date(ymd + "T12:00:00Z").toLocaleDateString(lang === "ur" ? "ur-PK" : "en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

type D = ReturnType<typeof dashboardData>;

/** The four numbers looked at most, large. */
function OwnerTiles({ user, tr, d }: { user: U; tr: Tr; d: D }) {
  const [yesterday, today] = salesByDay(getDb(), user, 2);
  const up = cmp(today.sales, yesterday.sales);
  return (
    <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      <BigTile href="/reports" icon="banknote" tone="blue" label={tr("todaySaleTile")} value={<CountUp value={today.sales} />}
        hint={<>{up != null && <><Change v={up} /> {tr("fromYesterday")} · </>}{tr("billsCount", { n: today.bills })}</>} />
      <BigTile href="/reports" icon="trendUp" tone="green" label={tr("todayProfitTile")} value={<CountUp value={today.profit ?? 0} />} hint={tr("afterDiscount")} />
      {d.cashInDrawer != null && <BigTile href="/day-close" icon="wallet" tone="teal" label={tr("cashInDrawer")} value={<CountUp value={d.cashInDrawer} />} hint={tr("cashInDrawerHint")} />}
      {d.udhaar && <BigTile href="/customers" icon="book" tone="amber" label={tr("udhaarPending")} value={<CountUp value={d.udhaar.pending} />} hint={tr("nCustomers", { n: d.udhaar.customers })} />}
    </div>
  );
}

const TILE_TONE = { blue: "bg-brand-50 text-brand-700", green: "bg-emerald-50 text-emerald-700", teal: "bg-teal-50 text-teal-700", amber: "bg-amber-50 text-amber-700" };

function BigTile({ href, icon, tone, label, value, hint }: { href: string; icon: IconName; tone: keyof typeof TILE_TONE; label: string; value: React.ReactNode; hint: React.ReactNode }) {
  return (
    <Link href={href} className="card lift flex flex-col gap-2 !p-4 sm:flex-row sm:gap-3.5 sm:!p-5">
      <span className={`grid size-9 shrink-0 place-items-center rounded-xl sm:size-11 ${TILE_TONE[tone]}`}><Icon name={icon} className="size-[1.4rem]" /></span>
      <span className="min-w-0">
        <span className="block text-sm text-slate-500">{label}</span>
        <span className="block whitespace-nowrap text-[1.3rem] font-extrabold sm:text-[1.7rem] leading-tight tracking-tight text-slate-900">{value}</span>
        <span className="block text-[0.8rem] text-slate-500">{hint}</span>
      </span>
    </Link>
  );
}

function Change({ v }: { v: number }) {
  return <span className={`font-semibold ${v >= 0 ? "text-emerald-700" : "text-red-600"}`} dir="ltr">{v >= 0 ? "▲" : "▼"} {Math.abs(v)}%</span>;
}

// One colour for each way of paying, the same every day.
const METHOD_COLOR: Record<string, string> = { cash: "#0b7a4b", easypaisa: "#22b8a6", jazzcash: "#ec4647", bank: "#257de0", card: "#7c5cd6", udhaar: "#f2a600" };

/** Sale over time, how today's money came in, today's money line by line, low stock and late udhaar. */
function OwnerCharts({ user, tr, d }: { user: U; tr: Tr; d: D }) {
  const db = getDb();
  // 60 days so the 30-day view can be compared with the 30 days before it.
  const days = salesByDay(db, user, 60);
  const last = days.length - 1;
  const mix = moneyMix(db, user, 1);
  const TITLE = { bill: "moveBill", khata: "moveKhata", refund: "moveRefund", expense: "moveExpense", supplier: "moveSupplier", supplierRefund: "moveSupplierRefund", transport: "moveTransport" } as const;
  const feed = moneyMoves(db, user).map((m) => ({
    key: m.key, time: shopTime(m.at), dir: m.dir, amount: m.amount, title: tr(TITLE[m.kind], { no: m.ref ?? "" }),
    note: [m.kind === "expense" ? tr(`ex_${m.who}` as Parameters<Tr>[0]) : m.who, m.dir === "due" ? tr("moveUdhaar") : m.method ? methodLabel(tr, m.method) : tr("moveSplit")].filter(Boolean).join(", "),
    href: m.id == null ? (m.kind === "expense" ? "/expenses" : undefined)
      : m.kind === "bill" || m.kind === "refund" ? `/bills/${m.id}` : m.kind === "khata" ? `/customers/${m.id}` : "/purchases",
  }));
  return (
    <>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <ChartCard className="lg:col-span-2" title={tr("chartSalesTrend")} hint={tr("chartHoverHint")}>
          <TrendChart caption={tr("chartSalesTrend")}
            days={days.map((x, i) => ({ ...x, label: i === last ? tr("today") : shortDay(x.date, user.language), isToday: i === last }))} />
        </ChartCard>
        <ChartCard title={tr("chartMoneyIn")} hint={tr("today")}>
          <SplitBar emptyText={tr("chartNoSalesToday")}
            parts={mix.map((m) => ({ key: m.key, label: m.key === "udhaar" ? tr("chartUdhaarGiven") : methodLabel(tr, m.key), value: m.amount, color: METHOD_COLOR[m.key] ?? "#64748b" }))} />
        </ChartCard>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <section className="card min-w-0 lg:col-span-3"><MoneyFeed rows={feed} /></section>
        <div className="grid min-w-0 content-start gap-4 lg:col-span-2">
          {d.lowStock && (
            <ShortList title={tr("lowStockCard")} href="/products?low=1" link={tr("seeAllN", { n: d.lowStock.count })} empty={tr("lowStockNone")}
              rows={d.lowStock.top.map((p) => ({
                key: p.id, href: `/products/${p.id}`, left: p.name,
                right: <Badge color={p.quantity <= 0 ? "red" : "amber"}>{p.quantity <= 0 ? tr("finished") : `${p.quantity} ${p.unit}`}</Badge>,
              }))} />
          )}
          {d.udhaar && (
            <ShortList title={tr("udhaarRemind")} href="/customers" link={tr("seeAllN", { n: d.udhaar.overdueCustomers })} empty={tr("udhaarRemindNone")}
              rows={d.udhaar.overdueTop.map((c) => ({
                key: c.id, href: `/customers/${c.id}`, left: <>{c.name}<span className="block text-xs text-slate-500">{tr("dueSince")} {c.oldest_due}</span></>, right: <Rs v={c.due_amount} className="font-semibold text-amber-800" />,
              }))} />
          )}
        </div>
      </div>
    </>
  );
}

function ShortList({ title, href, link, rows, empty }: {
  title: string; href: string; link: string; empty: string; rows: { key: number; href: string; left: React.ReactNode; right: React.ReactNode }[];
}) {
  return (
    <section className="card min-w-0">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 className="font-semibold text-slate-900">{title}</h2>
        {rows.length > 0 && <Link href={href} className="link text-sm">{link}</Link>}
      </div>
      {rows.length ? (
        <ul className="stagger -mx-2 divide-y divide-slate-100 text-sm">
          {rows.map((r) => (
            <li key={r.key}><Link href={r.href} className="flex items-center justify-between gap-3 rounded-md px-2 py-2 hover:bg-slate-50">
              <span className="min-w-0 truncate text-slate-800">{r.left}</span><span className="shrink-0">{r.right}</span>
            </Link></li>
          ))}
        </ul>
      ) : <p className="py-4 text-center text-sm text-slate-400">{empty}</p>}
    </section>
  );
}

const shopTime = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { timeZone: SHOP_TZ, hour: "2-digit", minute: "2-digit" });

/** The rest, closed until asked for: sections, today next to yesterday, this month, staff and best sellers. */
function OwnerDetails({ user, tr, todayBySection }: { user: U; tr: Tr; todayBySection: Record<"A" | "electric" | "paint", number> }) {
  const db = getDb();
  const month = monthSoFar(db, user);
  const top = topItems(db, user, 7, 5);
  const mix = moneyMix(db, user, 7);
  const t = todayDetails(db, user);
  return (
    <details className="group/d mt-6">
      <summary className="btn-light w-full cursor-pointer list-none !whitespace-normal !py-2.5 [&::-webkit-details-marker]:hidden">
        <Icon name="chart" className="size-4" />{tr("dashMore")}<Icon name="chevronRight" className="size-4 rotate-90 transition-transform group-open/d:-rotate-90" />
      </summary>
      <div className="stagger">
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <ChartCard className="lg:col-span-2" title={tr("todayDetails")} hint={tr("vsYesterday")}>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
              <DetailStat label={tr("chartMonthSale")} v={<Rs v={t.sales} />} cmp={cmp(t.sales, t.yesterdaySales)} sub={<>{tr("yesterday")}: <Rs v={t.yesterdaySales} /></>} />
              <DetailStat label={tr("bills")} v={t.bills} cmp={cmp(t.bills, t.yesterdayBills)} sub={<>{tr("yesterday")}: {t.yesterdayBills}</>} />
              <DetailStat label={tr("avgBill")} v={<Rs v={t.avgBill} />} cmp={cmp(t.avgBill, t.yesterdayAvg)} sub={<>{tr("yesterday")}: <Rs v={t.yesterdayAvg} /></>} />
              <DetailStat label={tr("discountGiven")} v={<Rs v={t.discount} />} href="/bills?discount=1" />
              <DetailStat label={tr("chartUdhaarGiven")} v={<Rs v={t.udhaarGiven} />} sub={<>{tr("udhaarCollectedToday")}: <Rs v={t.udhaarCollected} /></>} href="/customers" />
              <DetailStat label={tr("returnsAndCancels")} v={<Rs v={t.returns} />} sub={tr("returnsCancelsSub", { r: t.returnsCount, c: t.cancelled })} href="/bills?status=cancelled" />
            </dl>
          </ChartCard>
          <ChartCard title={tr("chartMonth")}>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
              <MonthStat label={tr("chartMonthSale")} v={month.sales} hint={tr("billsCount", { n: month.bills })} />
              <MonthStat label={tr("profitAfterReturns")} v={month.profit} />
              <MonthStat label={tr("expenses")} v={month.expenses} />
              <MonthStat label={tr("netProfitLabel")} v={month.netProfit} tone={month.netProfit >= 0 ? "green" : "red"} />
            </dl>
            <Link href="/reports" className="link mt-4 inline-flex items-center gap-1 text-sm">{tr("chartFullReport")}<Icon name="chevronRight" className="size-4 rtl:rotate-180" /></Link>
          </ChartCard>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <ChartCard title={tr("chartTodaySections")}>
            <SplitBar emptyText={tr("chartNoSalesToday")}
              parts={SECTIONS.map((s) => ({ key: s, label: tr(SECTION_META[s].label), value: todayBySection[s], color: SECTION_COLOR[s] }))} />
          </ChartCard>
          <ChartCard title={tr("chartTopItems")} hint={tr("last7Days")}>
            <HBars emptyText={tr("chartNoSales")}
              rows={top.map((r) => ({ key: String(r.id), label: r.name, value: r.amount, note: `${r.qty} ${r.unit}`, href: `/bills?product=${r.id}` }))} />
          </ChartCard>
          <ChartCard title={tr("chartMoneyIn")} hint={tr("last7Days")}>
            <HBars emptyText={tr("chartNoSales")}
              rows={mix.map((m) => ({ key: m.key, label: m.key === "udhaar" ? tr("chartUdhaarGiven") : methodLabel(tr, m.key), value: m.amount, tone: m.key === "udhaar" ? "amber" : "brand" }))} />
          </ChartCard>
          <ChartCard title={tr("staffToday")}>
            <HBars emptyText={tr("chartNoSalesToday")}
              rows={t.byLogin.map((u) => ({ key: String(u.id), label: <>{u.name} <span className="text-xs text-slate-400">· {tr(u.role === "owner" ? "owner" : "cashier")}</span></>, value: u.sales, note: tr("billsCount", { n: u.bills }), href: `/bills?user=${u.id}` }))} />
          </ChartCard>
        </div>
      </div>
    </details>
  );
}

/** % change from yesterday, or null when yesterday was 0. */
const cmp = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

function DetailStat({ label, v, cmp, sub, href }: { label: string; v: React.ReactNode; cmp?: number | null; sub?: React.ReactNode; href?: string }) {
  const body = (
    <>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-1 flex items-baseline gap-2">
        <span className="text-lg font-bold text-slate-900 tabular-nums">{v}</span>
        {cmp != null && <span className={`text-xs font-semibold ${cmp >= 0 ? "text-emerald-700" : "text-red-600"}`} dir="ltr">{cmp >= 0 ? "▲" : "▼"} {Math.abs(cmp)}%</span>}
      </dd>
      {sub && <dd className="text-xs text-slate-400">{sub}</dd>}
    </>
  );
  return href ? <Link href={href} className="-m-2 block rounded-lg p-2 hover:bg-slate-50">{body}</Link> : <div>{body}</div>;
}

function MonthStat({ label, v, hint, tone }: { label: string; v: number; hint?: string; tone?: "green" | "red" }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={`mt-1 text-lg font-bold tabular-nums ${tone === "green" ? "text-emerald-700" : tone === "red" ? "text-red-600" : "text-slate-900"}`}><Rs v={v} /></dd>
      {hint && <dd className="text-xs text-slate-400">{hint}</dd>}
    </div>
  );
}

const hourLabel = (h: number) => `${((h + 11) % 12) + 1}${h < 12 ? "am" : "pm"}`;

/** Cashier: their own work today — bills, money taken, udhaar given, sale per hour and latest bills. */
function CashierPanels({ user, tr }: { user: U; tr: Tr }) {
  const me = myDay(getDb(), user);
  const nowHour = (new Date().getUTCHours() + 5) % 24;
  return (
    <>
      <div className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Link href={`/bills?mine=1`} className="card transition hover:border-slate-300 hover:shadow-raised">
          <StatTile label={tr("myBillsToday")} value={me.bills} hint={tr("myBillsHint")} icon="receipt" tone="blue" />
        </Link>
        <div className="card"><StatTile label={tr("mySaleToday")} value={<Rs v={me.sales} />} icon="trendUp" tone="green" /></div>
        <div className="card">
          <StatTile label={tr("myMoneyToday")} value={<Rs v={me.received} />} hint={tr("myMoneyHint")} icon="banknote" tone="green" />
        </div>
        <Link href="/bills?mine=1&pay=due" className="card transition hover:border-slate-300 hover:shadow-raised">
          <StatTile label={tr("myUdhaarToday")} value={<Rs v={me.udhaar} />} hint={tr("myUdhaarHint")} icon="book" tone="amber" />
        </Link>
      </div>
      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        <ChartCard className="lg:col-span-2" title={tr("chartMyHours")} hint={tr("chartHoverHint")}>
          <HourChart caption={tr("chartMyHours")} emptyText={tr("chartNoSalesToday")}
            points={me.byHour.map((h) => ({ key: String(h.hour), label: hourLabel(h.hour), value: h.sales, highlight: h.hour === nowHour, lines: [tr("billsCount", { n: h.bills })] }))} />
        </ChartCard>
        <ChartCard title={tr("myLatestBills")}>
          {me.recent.length ? (
            <ul className="-mx-2 divide-y divide-slate-100 text-sm">
              {me.recent.map((b) => (
                <li key={b.id}>
                  <Link href={`/bills/${b.id}`} className="flex items-center gap-2 rounded-md px-2 py-2 hover:bg-slate-50">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-slate-800">{b.bill_no}</span>
                      <span className="block truncate text-xs text-slate-500">{b.customer_name} · {formatDateTime(b.created_at).split(", ")[1] ?? ""}</span>
                    </span>
                    <span className="text-end">
                      <Rs v={b.total} className="block font-semibold text-slate-900" />
                      {b.status === "cancelled" ? <Badge color="red">{tr("cancelled")}</Badge>
                        : b.credit_amount > 0 ? <Badge color="amber">{b.paid_amount > 0 ? tr("payPartialShort") : tr("udhaar")}</Badge>
                        : <Badge color="green">{tr("paid")}</Badge>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="py-6 text-center text-sm text-slate-400">{tr("chartNoSalesToday")}</p>}
          <Link href="/bills?mine=1" className="link mt-3 inline-flex items-center gap-1 text-sm">{tr("allBills")}<Icon name="chevronRight" className="size-4 rtl:rotate-180" /></Link>
        </ChartCard>
      </div>
    </>
  );
}
