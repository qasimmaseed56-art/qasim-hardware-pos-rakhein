import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { getSale } from "@/lib/services/sales";
import { formatDateTime } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import CancelBill from "./CancelBill";

export default async function BillPage({ params }: PageProps<"/bills/[id]">) {
  const user = await requireUser("sale.view");
  const sale = getSale(getDb(), user, Number((await params).id));
  if (!sale) notFound();
  const showCost = can(user.role, "product.view_cost");
  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Bill {sale.bill_no}</h1>
        {sale.status === "cancelled" ? <Badge color="red">Cancelled</Badge> : <Badge color="green">Completed</Badge>}
        <a className="btn-light ml-auto" href={`/receipt/${sale.id}`} target="_blank">🖨️ Receipt / Reprint</a>
      </div>
      <div className="card grid sm:grid-cols-3 gap-3 text-sm">
        <div><div className="text-gray-500">Date</div>{formatDateTime(sale.created_at)}</div>
        <div><div className="text-gray-500">Customer</div>{sale.is_walkin ? sale.customer_name : <Link className="underline text-brand-700" href={`/customers/${sale.customer_id}`}>{sale.customer_name}</Link>}</div>
        <div><div className="text-gray-500">Banaya</div>{sale.user_name}</div>
      </div>
      <div className="card !p-0 overflow-x-auto">
        <table className="table">
          <thead><tr><th>Product</th><th className="text-right">Qty</th><th className="text-right">Price</th><th className="text-right">Total</th>{showCost && <><th className="text-right">Cost</th><th className="text-right">Profit</th></>}</tr></thead>
          <tbody>
            {sale.items.map((i) => (
              <tr key={i.id}>
                <td>{i.product_name}</td>
                <td className="text-right">{i.quantity} {i.unit}</td>
                <td className="text-right"><Rs v={i.sale_price} /></td>
                <td className="text-right"><Rs v={i.line_total} /></td>
                {showCost && <><td className="text-right text-gray-500"><Rs v={i.cost_price ?? 0} /></td><td className="text-right"><Rs v={i.profit ?? 0} /></td></>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card grid sm:grid-cols-2 gap-4">
        <div className="space-y-1">
          <div className="flex justify-between"><span>Subtotal</span><Rs v={sale.subtotal} /></div>
          <div className="flex justify-between"><span>Discount</span><Rs v={sale.discount} /></div>
          <div className="flex justify-between text-lg font-bold border-t pt-1"><span>Total</span><Rs v={sale.total} /></div>
          {showCost && sale.profit !== undefined && <div className="flex justify-between text-green-700 font-semibold"><span>Final profit (Owner)</span><Rs v={sale.profit} /></div>}
        </div>
        <div className="space-y-1">
          {sale.payments.map((p, i) => <div key={i} className="flex justify-between capitalize"><span>{p.method}</span><Rs v={p.amount} /></div>)}
          {sale.change_given > 0 && <div className="flex justify-between text-gray-500"><span>Change diya</span><Rs v={sale.change_given} /></div>}
          {sale.credit_amount > 0 && (
            <div className="flex justify-between text-amber-700 font-semibold">
              <span>Udhaar (due {sale.due_date})</span><span><Rs v={sale.credit_amount - sale.credit_paid} /> baqi</span>
            </div>
          )}
        </div>
      </div>
      {sale.status === "cancelled" && (
        <div className="card bg-red-50 border-red-200">
          <b>Cancel ki wajah:</b> {sale.cancel_reason}<br />
          <span className="text-sm text-gray-600">{sale.cancelled_by_name} · {sale.cancelled_at && formatDateTime(sale.cancelled_at)}</span>
        </div>
      )}
      {sale.status === "completed" && can(user.role, "sale.cancel") && <CancelBill saleId={sale.id} />}
    </div>
  );
}
