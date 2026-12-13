import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listSales } from "@/lib/services/sales";
import { formatDateTime } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";

export default async function BillsPage({ searchParams }: PageProps<"/bills">) {
  const user = await requireUser("sale.view");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const from = typeof sp.from === "string" ? sp.from : "";
  const to = typeof sp.to === "string" ? sp.to : "";
  const rows = listSales(getDb(), user, { q, from: from || undefined, to: to || undefined });
  return (
    <div className="max-w-6xl">
      <h1 className="page-title">Saved Bills</h1>
      <form className="flex flex-wrap gap-2 mb-4">
        <input name="q" defaultValue={q} className="input !w-72" placeholder="Bill no, customer ya phone" />
        <input type="date" name="from" defaultValue={from} className="input !w-44" />
        <input type="date" name="to" defaultValue={to} className="input !w-44" />
        <button className="btn-primary">Talaash</button>
      </form>
      <div className="card !p-0 overflow-x-auto">
        <table className="table">
          <thead><tr><th>Bill No</th><th>Date</th><th>Customer</th><th className="text-right">Subtotal</th><th className="text-right">Discount</th><th className="text-right">Total</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-gray-50">
                <td><Link className="text-brand-700 font-semibold underline" href={`/bills/${r.id}`}>{r.bill_no}</Link></td>
                <td className="text-sm">{formatDateTime(r.created_at)}</td>
                <td>{r.customer_name}</td>
                <td className="text-right"><Rs v={r.subtotal} /></td>
                <td className="text-right"><Rs v={r.discount} /></td>
                <td className="text-right font-semibold"><Rs v={r.total} /></td>
                <td>
                  {r.status === "cancelled" ? <Badge color="red">Cancelled</Badge> : r.credit_amount > 0 ? <Badge color="amber">Udhaar</Badge> : <Badge color="green">Paid</Badge>}
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className="text-gray-500">Koi bill nahi mila.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
