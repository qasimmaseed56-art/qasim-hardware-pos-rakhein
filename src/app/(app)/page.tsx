import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { formatRs } from "@/lib/money";
import { can } from "@/lib/permissions";
import { dashboardData } from "@/lib/services/dashboard";
import { expiringPaints, lowStockPaints } from "@/lib/services/paints";
import { Rs } from "@/components/ui";

// Dashboard (spec 3.3 + new SRS UI-03): two big billing buttons, a few shortcuts and small indicators.
export default async function Dashboard({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const sp = await searchParams;
  const tr = makeT(user.language);
  const db = getDb();
  const d = dashboardData(db, user);
  const paintAlerts = can(user.role, "product.view") ? { expiring: expiringPaints(db, user).length, low: lowStockPaints(db, user).length } : null;

  const tile = (href: string, icon: string, label: string, primary = false) => (
    <Link href={href} className={`card flex flex-col items-center justify-center gap-3 py-10 text-center hover:shadow-md transition ${primary ? "bg-brand-600 text-white border-brand-600" : ""}`}>
      <span className="text-5xl" aria-hidden>{icon}</span>
      <span className="text-xl font-bold">{label}</span>
    </Link>
  );

  return (
    <div className="max-w-5xl">
      {sp.denied && <div className="mb-4 rounded-lg bg-amber-50 border border-amber-200 px-4 py-3">{tr("noPermission")}</div>}
      {/* New SRS section 2 / UI-03: two big billing buttons, one for each section, each in its own colour. */}
      <div className="grid gap-4 sm:grid-cols-2 mb-4">
        <Link href="/sale" className="card flex flex-col items-center justify-center gap-2 py-10 text-center hover:shadow-md transition bg-brand-600 text-white border-brand-600">
          <span className="text-5xl" aria-hidden>🔧🚿💡</span>
          <span className="text-2xl font-bold">{tr("sectionA")}</span>
          <span className="opacity-90">{tr("newSale")}</span>
        </Link>
        <Link href="/sale?section=paint" className="card flex flex-col items-center justify-center gap-2 py-10 text-center hover:shadow-md transition bg-gradient-to-r from-fuchsia-700 to-orange-500 text-white border-fuchsia-700">
          <span className="text-5xl" aria-hidden>🎨</span>
          <span className="text-2xl font-bold">{tr("sectionPaint")}</span>
          <span className="opacity-90">{tr("newSale")}</span>
        </Link>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {tile("/products", "🔍", tr("searchProduct"))}
        {tile("/paints", "🎨", tr("paintsHome"))}
        {can(user.role, "product.manage") ? tile("/products/new", "➕", tr("addProduct")) : tile("/customers", "👥", tr("customers"))}
      </div>
      {/* New SRS FR-01/FR-02: small cards under the big buttons. Each card opens the screen with the details. */}
      <div className="mt-4 grid gap-3 grid-cols-2 lg:grid-cols-4">
        {d.sales && (
          <Link href="/reports" className="card hover:shadow-md">
            <div className="text-gray-500 text-sm">{tr("todaySales")}</div>
            <div className="text-2xl font-bold"><Rs v={d.sales.total} /></div>
            <div className="text-xs text-gray-600">{tr("sectionA")}: {formatRs(d.sales.A)} · {tr("sectionPaint")}: {formatRs(d.sales.paint)}</div>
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
      {paintAlerts && (paintAlerts.expiring > 0 || paintAlerts.low > 0) && (
        <Link href="/paints?tab=alerts" className="card mt-4 block hover:shadow-md border-amber-300 bg-amber-50">
          <div className="font-semibold">🎨 {tr("paintAlerts")}</div>
          <div className="text-sm text-gray-700">
            {tr("paintExpiringN", { n: paintAlerts.expiring })} · {tr("paintLowN", { n: paintAlerts.low })}
          </div>
        </Link>
      )}
    </div>
  );
}
