import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { listPurchases, listSuppliers, totalPayables, totalReceivables } from "@/lib/services/purchases";
import { Badge, Rs } from "@/components/ui";
import NewSupplierForm from "./NewSupplierForm";
import { Icon } from "@/components/Icon";

export default async function PurchasesPage() {
  const user = await requireUser("purchase.manage");
  const tr = makeT(user.language);
  const db = getDb();
  const suppliers = listSuppliers(db, user);
  const purchases = listPurchases(db, user);
  const receivables = totalReceivables(db, user);
  const statusBadge = (s: string) =>
    s === "received" ? <Badge color="green">{tr("receivedStatus")}</Badge> : s === "ordered" ? <Badge color="amber">{tr("ordered")}</Badge> : <Badge color="red">{tr("cancelled")}</Badge>;

  return (
    <div className="max-w-7xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="page-title !mb-0 me-auto">{tr("purchases")}</h1>
        <div className="text-end me-4"><div className="text-sm text-slate-500">{tr("totalPayable")}</div><div className="text-xl font-bold text-amber-700"><Rs v={totalPayables(db, user)} /></div></div>
        {receivables > 0 && <div className="text-end me-4"><div className="text-sm text-slate-500">{tr("supplierReceivableTotal")}</div><div className="text-xl font-bold text-blue-700"><Rs v={receivables} /></div></div>}
        {suppliers.length > 0 && <Link href="/purchases/new" className="btn-primary"><Icon name="plus" className="size-4" />{tr("newPurchase")}</Link>}
      </div>

      <div className="grid lg:grid-cols-[1fr_320px] gap-4">
        <div className="card !p-0 overflow-x-auto">
          <h2 className="section-title px-5 pt-4 pb-3">{tr("suppliers")}</h2>
          <table className="table">
            <thead><tr><th>{tr("name")}</th><th>{tr("phone")}</th><th className="text-end">{tr("totalPurchases")}</th><th className="text-end">{tr("payable")}</th><th className="text-end">{tr("receivable")}</th></tr></thead>
            <tbody>
              {suppliers.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td><Link href={`/purchases/suppliers/${s.id}`} className="font-semibold link">{s.name}</Link></td>
                  <td className="text-sm">{s.phone}</td>
                  <td className="text-end"><Rs v={s.total_purchases} /></td>
                  <td className={`text-end font-semibold ${s.payable > 0 ? "text-amber-700" : ""}`}><Rs v={s.payable} /></td>
                  <td className="text-end font-semibold text-blue-700">{s.receivable > 0 ? <Rs v={s.receivable} /> : ""}</td>
                </tr>
              ))}
              {!suppliers.length && <tr><td colSpan={5} className="text-slate-500">{tr("noSuppliers")}</td></tr>}
            </tbody>
          </table>
        </div>
        <NewSupplierForm />
      </div>

      <div className="card !p-0 overflow-x-auto">
        <h2 className="section-title px-5 pt-4 pb-3">{tr("recentPurchases")}</h2>
        <table className="table">
          <thead><tr><th>{tr("purchaseNo")}</th><th>{tr("supplier")}</th><th>{tr("orderDate")}</th><th>{tr("receivedDate")}</th><th className="text-end">{tr("total")}</th><th>{tr("status")}</th></tr></thead>
          <tbody>
            {purchases.map((p) => (
              <tr key={p.id} className="hover:bg-slate-50">
                <td><Link href={`/purchases/${p.id}`} className="font-semibold link">{p.purchase_no}</Link>{p.invoice_no && <div className="text-xs text-slate-500">{p.invoice_no}</div>}</td>
                <td>{p.supplier_name}</td>
                <td>{p.order_date}</td>
                <td>{p.received_date ?? "-"}</td>
                <td className="text-end"><Rs v={p.total} /></td>
                <td>{statusBadge(p.status)}</td>
              </tr>
            ))}
            {!purchases.length && <tr><td colSpan={6} className="text-slate-500">{tr("noPurchases")}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
