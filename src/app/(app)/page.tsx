import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { formatRs } from "@/lib/money";
import { can } from "@/lib/permissions";
import { dashboardData } from "@/lib/services/dashboard";
import { expiringPaints } from "@/lib/services/paints";
import { Rs } from "@/components/ui";
import { SECTION_META, SECTIONS, saleHref } from "@/lib/sections";

// Dashboard (spec 3.3 + new SRS UI-03): two big billing buttons, a few shortcuts and small indicators.
export default async function Dashboard({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const sp = await searchParams;
  const tr = makeT(user.language);
  const db = getDb();
  const d = dashboardData(db, user);
  const expiring = can(user.role, "product.view") ? expiringPaints(db, user).length : 0;


  return (
    <div className="max-w-6xl">
      {sp.denied && <div className="mb-4 rounded-lg bg-amber-50 border border-amber-200 px-4 py-3">{tr("noPermission")}</div>}
      {/* Three separate parts of the shop. The big area opens that section's bill; the links below open its stock, bills and report. */}
      <div className="grid gap-4 md:grid-cols-3 mb-4">
        {SECTIONS.map((s) => {
          const m = SECTION_META[s];
          return (
            <div key={s} className="card !p-0 overflow-hidden">
              <Link href={saleHref(s)} className={`flex flex-col items-center justify-center gap-1 py-8 text-center text-white hover:opacity-95 transition ${m.hero}`}>
                <span className="text-5xl" aria-hidden>{m.icon}</span>
                <span className="text-2xl font-bold">{tr(m.label)}</span>
                <span className="opacity-90">🧾 {tr("newSale")}</span>
              </Link>
              <div className="px-4 py-3 text-sm space-y-2">
                {d.sales && <div className="flex justify-between"><span className="text-gray-500">{tr("todaySales")}</span><b><Rs v={d.sales[s]} /></b></div>}
                {d.lowStock && d.lowStock.bySection[s] > 0 && (
                  <Link href={`/products?section=${s}&low=1`} className="block text-red-700 underline">📦 {tr("lowStockAlert", { n: d.lowStock.bySection[s] })}</Link>
                )}
                <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 border-t">
                  <Link className="underline text-brand-700" href={`/products?section=${s}`}>📦 {tr("stockShort")}</Link>
                  <Link className="underline text-brand-700" href={`/bills?section=${s}`}>📄 {tr("billsShort")}</Link>
                  {d.sales && <Link className="underline text-brand-700" href={`/reports?section=${s}`}>📊 {tr("reportShort")}</Link>}
                  {s === "paint" && <Link className="underline text-brand-700" href="/paints">🌈 {tr("shadesShort")}</Link>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {/* New SRS FR-01/FR-02: small cards under the big buttons. Each card opens the screen with the details. */}
      <div className="mt-4 grid gap-3 grid-cols-2 lg:grid-cols-4">
        {d.sales && (
          <Link href="/reports" className="card hover:shadow-md">
            <div className="text-gray-500 text-sm">🧮 {tr("todayTotalSale")}</div>
            <div className="text-2xl font-bold"><Rs v={d.sales.total} /></div>
            <div className="text-xs text-gray-500">{tr("billsCount", { n: d.sales.bills })}</div>
          </Link>
        )}
        {d.cashInDrawer != null && (
          <Link href="/day-close" className="card hover:shadow-md">
            <div className="text-gray-500 text-sm">💵 {tr("cashInDrawer")}</div>
            <div className="text-2xl font-bold"><Rs v={d.cashInDrawer} /></div>
            <div className="text-xs text-gray-500">{tr("cashInDrawerHint")}</div>
          </Link>
        )}
        {d.udhaar && (
          <Link href="/customers" className="card hover:shadow-md">
            <div className="text-gray-500 text-sm">📒 {tr("udhaarPending")}</div>
            <div className="text-2xl font-bold"><Rs v={d.udhaar.pending} /></div>
            <div className="text-xs text-gray-500">{tr("nCustomers", { n: d.udhaar.customers })}</div>
          </Link>
        )}
        {d.lowStock && (
          <Link href="/products?low=1" className={`card hover:shadow-md ${d.lowStock.count > 0 ? "border-red-300 bg-red-50" : ""}`}>
            <div className="text-gray-500 text-sm">📦 {tr("lowStock")}</div>
            <div className="text-2xl font-bold">{d.lowStock.count}</div>
            <div className="text-xs text-gray-500">{tr("lowStockHint")}</div>
          </Link>
        )}
      </div>

      {/* New SRS FR-03: alerts that need action today. */}
      {(() => {
        const alerts = [
          d.udhaar && d.udhaar.overdueCustomers > 0 && (
            <Link key="due" href="/customers" className="card block hover:shadow-md border-amber-300 bg-amber-50">
              <div className="font-semibold">⏰ {tr("dueToday")}: {tr("nCustomers", { n: d.udhaar.overdueCustomers })} · <span dir="ltr">{formatRs(d.udhaar.overdueAmount)}</span></div>
              <ul className="text-sm text-gray-700 mt-1">
                {d.udhaar.overdueTop.map((c) => <li key={c.id}>{c.name} — <span dir="ltr">{formatRs(c.due_amount)}</span> ({tr("dueSince")} {c.oldest_due})</li>)}
              </ul>
            </Link>
          ),
          d.lowStock && d.lowStock.count > 0 && (
            <Link key="low" href="/products?low=1" className="card block hover:shadow-md border-red-300 bg-red-50">
              <div className="font-semibold">📦 {tr("lowStockAlert", { n: d.lowStock.count })}</div>
              <ul className="text-sm text-gray-700 mt-1">
                {d.lowStock.top.map((p) => <li key={p.id}>{p.name} — {p.quantity} {p.unit} ({tr("reorderAt")} {p.reorder_level})</li>)}
              </ul>
            </Link>
          ),
          d.payables && d.payables.total > 0 && (
            <Link key="pay" href="/purchases" className="card block hover:shadow-md border-sky-300 bg-sky-50">
              <div className="font-semibold">🚚 {tr("payToSuppliers")}: <span dir="ltr">{formatRs(d.payables.total)}</span></div>
              <ul className="text-sm text-gray-700 mt-1">
                {d.payables.top.map((s) => <li key={s.id}>{s.name} — <span dir="ltr">{formatRs(s.payable)}</span></li>)}
              </ul>
            </Link>
          ),
          d.openQuotes != null && d.openQuotes > 0 && (
            <Link key="qt" href="/quotations" className="card block hover:shadow-md">
              <div className="font-semibold">📝 {tr("openQuotesN", { n: d.openQuotes })}</div>
            </Link>
          ),
        ].filter(Boolean);
        return alerts.length ? <div className="mt-4 grid gap-3 md:grid-cols-2">{alerts}</div> : null;
      })()}
      {expiring > 0 && (
        <Link href="/paints?tab=alerts" className="card mt-4 block hover:shadow-md border-amber-300 bg-amber-50">
          <div className="font-semibold">🎨 {tr("paintExpiringN", { n: expiring })}</div>
        </Link>
      )}

    </div>
  );
}
