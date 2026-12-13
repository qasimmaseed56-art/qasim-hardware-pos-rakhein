import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { formatRs } from "@/lib/money";
import { can } from "@/lib/permissions";
import { todaySalesTotal } from "@/lib/services/reports";
import { dueReminders } from "@/lib/services/customers";
import { Rs } from "@/components/ui";

// Minimal dashboard (spec 3.3): only the most-used shortcuts and one small indicator.
export default async function Dashboard({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const sp = await searchParams;
  const tr = makeT(user.language);
  const db = getDb();
  const today = todaySalesTotal(db);
  const due = dueReminders(db, user);

  const tile = (href: string, icon: string, label: string, primary = false) => (
    <Link href={href} className={`card flex flex-col items-center justify-center gap-3 py-10 text-center hover:shadow-md transition ${primary ? "bg-brand-600 text-white border-brand-600" : ""}`}>
      <span className="text-5xl" aria-hidden>{icon}</span>
      <span className="text-xl font-bold">{label}</span>
    </Link>
  );

  return (
    <div className="max-w-5xl">
      {sp.denied && <div className="mb-4 rounded-lg bg-amber-50 border border-amber-200 px-4 py-3">{tr("noPermission")}</div>}
      <div className="grid gap-4 sm:grid-cols-3">
        {tile("/sale", "🧾", tr("newSale"), true)}
        {tile("/products", "🔍", tr("searchProduct"))}
        {can(user.role, "product.manage") ? tile("/products/new", "➕", tr("addProduct")) : tile("/customers", "👥", tr("customers"))}
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="card">
          <div className="text-gray-500">{tr("todaySales")}</div>
          <div className="text-2xl font-bold"><Rs v={today.total} /></div>
          <div className="text-sm text-gray-500">{tr("billsCount", { n: today.bills })}</div>
        </div>
        <Link href="/customers" className="card hover:shadow-md">
          <div className="text-gray-500">{tr("dueToday")}</div>
          <div className="text-2xl font-bold">{tr("nCustomers", { n: due.length })}</div>
          <div className="text-sm text-gray-500">{tr("remainingAmt", { amt: formatRs(due.reduce((s, d) => s + d.due_amount, 0)) })}</div>
        </Link>
      </div>
    </div>
  );
}
