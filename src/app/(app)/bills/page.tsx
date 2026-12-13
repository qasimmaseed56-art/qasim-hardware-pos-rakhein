import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { listSales } from "@/lib/services/sales";
import { formatDateTime } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import LiveSearch from "@/components/LiveSearch";

export default async function BillsPage({ searchParams }: PageProps<"/bills">) {
  const user = await requireUser("sale.view");
  const tr = makeT(user.language);
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const from = typeof sp.from === "string" ? sp.from : "";
  const to = typeof sp.to === "string" ? sp.to : "";
  const rows = listSales(getDb(), user, { q, from: from || undefined, to: to || undefined });
  return (
    <div className="max-w-6xl">
      <h1 className="page-title">{tr("bills")}</h1>
      <form className="flex flex-wrap gap-2 mb-4">
        <LiveSearch placeholder={tr("billSearchPh")} className="input !w-72" />
        <input type="date" name="from" defaultValue={from} className="input !w-44" aria-label={tr("from")} />
        <input type="date" name="to" defaultValue={to} className="input !w-44" aria-label={tr("to")} />
        <button className="btn-primary">{tr("search")}</button>
      </form>
      <div className="card !p-0 overflow-x-auto">
        <table className="table">
          <thead><tr><th>{tr("billNo")}</th><th>{tr("date")}</th><th>{tr("customer")}</th><th className="text-end">{tr("subtotal")}</th><th className="text-end">{tr("discount")}</th><th className="text-end">{tr("total")}</th><th>{tr("status")}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-gray-50">
                <td><Link className="text-brand-700 font-semibold underline" href={`/bills/${r.id}`}>{r.bill_no}</Link></td>
                <td className="text-sm">{formatDateTime(r.created_at)}</td>
                <td>{r.customer_name}</td>
                <td className="text-end"><Rs v={r.subtotal} /></td>
                <td className="text-end"><Rs v={r.discount} /></td>
                <td className="text-end font-semibold"><Rs v={r.total} /></td>
                <td>
                  {r.status === "cancelled" ? <Badge color="red">{tr("cancelled")}</Badge> : r.credit_amount > 0 ? <Badge color="amber">{tr("udhaar")}</Badge> : <Badge color="green">{tr("paid")}</Badge>}
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className="text-gray-500">{tr("noBills")}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
