import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { t } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { todaySalesTotal } from "@/lib/services/reports";
import { dueReminders } from "@/lib/services/customers";
import { Rs } from "@/components/ui";

// Minimal dashboard (spec 3.3): only the most-used shortcuts and one small indicator.
export default async function Dashboard({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const sp = await searchParams;
  const L = user.language;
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
      {sp.denied && <div className="mb-4 rounded-lg bg-amber-50 border border-amber-200 px-4 py-3">Aap ko us page ki ijazat nahi hai.</div>}
      <div className="grid gap-4 sm:grid-cols-3">
        {tile("/sale", "🧾", t(L, "newSale"), true)}
        {tile("/products", "🔍", t(L, "searchProduct"))}
        {can(user.role, "product.manage") ? tile("/products/new", "➕", t(L, "addProduct")) : tile("/customers", "👥", t(L, "customers"))}
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="card">
          <div className="text-gray-500">{t(L, "todaySales")}</div>
          <div className="text-2xl font-bold"><Rs v={today.total} /></div>
          <div className="text-sm text-gray-500">{today.bills} bills</div>
        </div>
        <Link href="/customers?due=1" className="card hover:shadow-md">
          <div className="text-gray-500">{t(L, "dueToday")}</div>
          <div className="text-2xl font-bold">{due.length} customers</div>
          <div className="text-sm text-gray-500"><Rs v={due.reduce((s, d) => s + d.due_amount, 0)} /> baqi</div>
        </Link>
      </div>
    </div>
  );
}
