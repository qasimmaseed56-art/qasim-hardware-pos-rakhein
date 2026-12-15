import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { formatRs } from "@/lib/money";
import { can } from "@/lib/permissions";
import { dashboardData } from "@/lib/services/dashboard";
import { expiringPaints } from "@/lib/services/paints";
import { PageHeader, Rs, SectionIcon, StatTile } from "@/components/ui";
import { Icon, type IconName } from "@/components/Icon";
import { SECTION_META, SECTIONS, saleHref } from "@/lib/sections";
import { SHOP_TZ } from "@/lib/time";

// Dashboard (spec 3.3 + new SRS UI-03): two big billing buttons, a few shortcuts and small indicators.
export default async function Dashboard({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const sp = await searchParams;
  const tr = makeT(user.language);
  const db = getDb();
  const d = dashboardData(db, user);
  const expiring = can(user.role, "product.view") ? expiringPaints(db, user).length : 0;


  const today = new Date().toLocaleDateString(user.language === "ur" ? "ur-PK" : "en-GB", { timeZone: SHOP_TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" });

  // New SRS FR-03: alerts that need action today. Each one opens the screen with the details.
  const alerts = [
    d.udhaar && d.udhaar.overdueCustomers > 0 && (
      <Alert key="due" href="/customers" tone="amber" icon="clock"
        title={<>{tr("dueToday")}: {tr("nCustomers", { n: d.udhaar.overdueCustomers })} · <span dir="ltr">{formatRs(d.udhaar.overdueAmount)}</span></>}
        lines={d.udhaar.overdueTop.map((c) => ({ id: c.id, left: c.name, right: <>{formatRs(c.due_amount)} <span className="text-slate-400">· {tr("dueSince")} {c.oldest_due}</span></> }))} />
    ),
    d.lowStock && d.lowStock.count > 0 && (
      <Alert key="low" href="/products?low=1" tone="red" icon="package" title={tr("lowStockAlert", { n: d.lowStock.count })}
        lines={d.lowStock.top.map((p) => ({ id: p.id, left: p.name, right: <>{p.quantity} {p.unit} <span className="text-slate-400">· {tr("reorderAt")} {p.reorder_level}</span></> }))} />
    ),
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
      <PageHeader title={tr("dashboard")} subtitle={<>{tr("goodMorning")} · {today}</>} />

      {/* Three separate parts of the shop. The main button opens that section's bill; the links open its stock, bills and report. */}
      <div className="grid gap-4 md:grid-cols-3">
        {SECTIONS.map((s) => {
          const m = SECTION_META[s];
          return (
            <div key={s} className="card flex flex-col !p-0">
              <div className="flex items-start gap-3 p-5 pb-4">
                <SectionIcon s={s} size="lg" />
                <div className="min-w-0 flex-1">
                  <div className="text-[1.05rem] font-semibold text-slate-900">{tr(m.label)}</div>
                  {d.sales
                    ? <div className="mt-0.5 text-sm text-slate-500">{tr("todaySales")}: <b className="font-semibold text-slate-800"><Rs v={d.sales[s]} /></b></div>
                    : null}
                </div>
              </div>
              <div className="px-5">
                <Link href={saleHref(s)} className={`btn w-full !py-2.5 text-white shadow-sm ${m.solid}`}>
                  <Icon name="receipt" className="size-[1.1rem]" />{tr("newSale")}
                </Link>
              </div>
              {d.lowStock && d.lowStock.bySection[s] > 0 && (
                <Link href={`/products?section=${s}&low=1`} className="mx-5 mt-3 flex items-center gap-1.5 text-sm font-medium text-red-700 hover:underline">
                  <Icon name="alert" className="size-4" />{tr("lowStockAlert", { n: d.lowStock.bySection[s] })}
                </Link>
              )}
              <div className="mt-4 flex flex-wrap gap-1 border-t border-slate-100 px-3 py-2.5">
                <QuickLink href={`/products?section=${s}`} icon="package" label={tr("stockShort")} />
                <QuickLink href={`/bills?section=${s}`} icon="file" label={tr("billsShort")} />
                {d.sales && <QuickLink href={`/reports?section=${s}`} icon="chart" label={tr("reportShort")} />}
                {s === "paint" && <QuickLink href="/paints" icon="palette" label={tr("shadesShort")} />}
              </div>
            </div>
          );
        })}
      </div>

      {/* New SRS FR-01/FR-02: small cards with today's numbers. Each card opens the screen with the details. */}
      <div className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {d.sales && (
          <Link href="/reports" className="card transition hover:border-slate-300 hover:shadow-raised">
            <StatTile label={tr("todayTotalSale")} value={<Rs v={d.sales.total} />} hint={tr("billsCount", { n: d.sales.bills })} icon="trendUp" tone="blue" />
          </Link>
        )}
        {d.cashInDrawer != null && (
          <Link href="/day-close" className="card transition hover:border-slate-300 hover:shadow-raised">
            <StatTile label={tr("cashInDrawer")} value={<Rs v={d.cashInDrawer} />} hint={tr("cashInDrawerHint")} icon="banknote" tone="green" />
          </Link>
        )}
        {d.udhaar && (
          <Link href="/customers" className="card transition hover:border-slate-300 hover:shadow-raised">
            <StatTile label={tr("udhaarPending")} value={<Rs v={d.udhaar.pending} />} hint={tr("nCustomers", { n: d.udhaar.customers })} icon="book" tone="amber" />
          </Link>
        )}
        {d.lowStock && (
          <Link href="/products?low=1" className={`card transition hover:border-slate-300 hover:shadow-raised ${d.lowStock.count > 0 ? "!border-red-200" : ""}`}>
            <StatTile label={tr("lowStock")} value={<span className={d.lowStock.count > 0 ? "text-red-600" : ""}>{d.lowStock.count}</span>} hint={tr("lowStockHint")} icon="package" tone={d.lowStock.count > 0 ? "red" : "gray"} />
          </Link>
        )}
      </div>

      {alerts.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-500">{tr("alertsTitle")}</h2>
          <div className="grid gap-4 md:grid-cols-2">{alerts}</div>
        </section>
      )}
    </div>
  );
}

function QuickLink({ href, icon, label }: { href: string; icon: IconName; label: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[0.82rem] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900">
      <Icon name={icon} className="size-4 text-slate-400" />{label}
    </Link>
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
