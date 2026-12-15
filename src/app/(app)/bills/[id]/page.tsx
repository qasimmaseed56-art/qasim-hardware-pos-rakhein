import { parseSection, SECTION_META } from "@/lib/sections";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT, methodLabel } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { getSale } from "@/lib/services/sales";
import { listReturnsForSale } from "@/lib/services/returns";
import { formatDateTime } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import CancelBill from "./CancelBill";
import { Icon } from "@/components/Icon";
import ShareBill from "@/components/ShareBill";
import { billText } from "@/lib/share";

export default async function BillPage({ params, searchParams }: PageProps<"/bills/[id]">) {
  const user = await requireUser("sale.view");
  const tr = makeT(user.language);
  const sale = getSale(getDb(), user, Number((await params).id));
  if (!sale) notFound();
  const showCost = can(user.role, "product.view_cost");
  const returns = listReturnsForSale(getDb(), user, sale.id);
  return (
    <div className="max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="page-title !mb-0">{tr("bill")} {sale.bill_no}</h1>
        <Badge color={SECTION_META[parseSection(sale.section, "A")].badge}><Icon name={SECTION_META[parseSection(sale.section, "A")].icon} className="size-3.5" />{tr(SECTION_META[parseSection(sale.section, "A")].label)}</Badge>
        {sale.status === "cancelled" ? <Badge color="red">{tr("cancelled")}</Badge> : <Badge color="green">{tr("completed")}</Badge>}
        <Link className="btn-ghost ms-auto" href="/bills"><Icon name="file" className="size-4" />{tr("billsAll")}</Link>
        {sale.status === "completed" && can(user.role, "sale.cancel") && returns.length === 0 && sale.credit_paid === 0 && (
          <Link className="btn-light" href={`/sale?edit=${sale.id}`}><Icon name="edit" className="size-4" />{tr("editBill")}</Link>
        )}
        {sale.status === "completed" && can(user.role, "sale.return") && (
          <Link className="btn-primary" href={`/bills/${sale.id}/return`}><Icon name="undo" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("returnExchange")}</Link>
        )}
      </div>
      {sale.editedFromNo && (await searchParams).edited === "1" && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800">
          <Icon name="checkCircle" className="size-4" />{tr("billEditedNote", { old: sale.editedFromNo, now: sale.bill_no })}
        </div>
      )}
      {sale.editedFromNo && (
        <div className="flex items-center gap-2 rounded-lg border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm text-brand-900">
          <Icon name="edit" className="size-4" />{tr("editOfBill")} <Link className="font-semibold underline" href={`/bills/${sale.edited_from}`}>{sale.editedFromNo}</Link>
        </div>
      )}
      {sale.replacedBy && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <Icon name="edit" className="size-4" />{tr("billWasEdited")} <Link className="font-semibold underline" href={`/bills/${sale.replacedBy.id}`}>{sale.replacedBy.bill_no}</Link>
        </div>
      )}
      {/* Send or print this bill */}
      <div className="card flex flex-wrap items-center gap-3 !py-3">
        <span className="me-auto text-sm font-medium text-slate-700">{tr("sendThisBill")}</span>
        <ShareBill phone={sale.customer_phone} receiptHref={`/receipt/${sale.id}`} text={billText({
          bill_no: sale.bill_no, date: formatDateTime(sale.created_at), customer_name: sale.customer_name,
          total: sale.total, discount: sale.discount, paid: sale.paid_amount + sale.credit_paid,
          remaining: sale.status === "completed" ? sale.credit_amount - sale.credit_paid : 0, due_date: sale.due_date,
          cancelled: sale.status === "cancelled",
          items: sale.items.map((i) => ({ name: i.product_name, qty: i.quantity, unit: i.unit, total: i.line_total })),
        })} />
      </div>
      <div className="card grid sm:grid-cols-3 gap-3 text-sm">
        <div><div className="text-slate-500">{tr("date")}</div>{formatDateTime(sale.created_at)}</div>
        <div><div className="text-slate-500">{tr("customer")}</div>{sale.is_walkin ? sale.customer_name : <Link className="link" href={`/customers/${sale.customer_id}`}>{sale.customer_name}</Link>}</div>
        <div><div className="text-slate-500">{tr("madeBy")}</div>{sale.user_name}</div>
      </div>
      <div className="card !p-0 overflow-x-auto">
        <table className="table">
          <thead><tr><th>{tr("product")}</th><th className="text-end">{tr("qty")}</th><th className="text-end">{tr("price")}</th><th className="text-end">{tr("total")}</th>{showCost && <><th className="text-end">{tr("cost")}</th><th className="text-end">{tr("profit")}</th></>}</tr></thead>
          <tbody>
            {sale.items.map((i) => (
              <tr key={i.id}>
                <td>{i.product_name}{i.mix_note && <div className="text-xs text-rose-800 whitespace-pre-wrap"><Icon name="palette" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{i.mix_note}</div>}</td>
                <td className="text-end">{i.quantity} {i.unit}</td>
                <td className="text-end"><Rs v={i.sale_price} /></td>
                <td className="text-end"><Rs v={i.line_total} /></td>
                {showCost && <><td className="text-end text-slate-500"><Rs v={i.cost_price ?? 0} /></td><td className="text-end"><Rs v={i.profit ?? 0} /></td></>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card grid sm:grid-cols-2 gap-4">
        <div className="space-y-1">
          <div className="flex justify-between"><span>{tr("subtotal")}</span><Rs v={sale.subtotal} /></div>
          <div className="flex justify-between"><span>{tr("discount")}</span><Rs v={sale.discount} /></div>
          <div className="flex justify-between text-lg font-bold border-t pt-1"><span>{tr("total")}</span><Rs v={sale.total} /></div>
          {showCost && sale.profit !== undefined && <div className="flex justify-between text-green-700 font-semibold"><span>{tr("finalProfitOwner")}</span><Rs v={sale.profit} /></div>}
        </div>
        <div className="space-y-1">
          {sale.payments.map((p, i) => <div key={i} className="flex justify-between"><span>{methodLabel(tr, p.method)}</span><Rs v={p.amount} /></div>)}
          {sale.change_given > 0 && <div className="flex justify-between text-slate-500"><span>{tr("changeGiven")}</span><Rs v={sale.change_given} /></div>}
          {sale.credit_amount > 0 && (
            <div className="flex justify-between text-amber-700 font-semibold">
              <span>{tr("udhaarDue", { date: sale.due_date ?? "" })}</span><span><Rs v={sale.credit_amount - sale.credit_paid} /> {tr("remainingShort")}</span>
            </div>
          )}
        </div>
      </div>
      {returns.length > 0 && (
        <div className="card !p-0 overflow-x-auto">
          <h2 className="section-title px-5 pt-4 pb-3">{tr("returnsOnBill")}</h2>
          <table className="table">
            <thead><tr><th>{tr("date")}</th><th>{tr("product")}</th><th className="text-end">{tr("returnValue")}</th><th className="text-end">{tr("udhaarCut")}</th><th className="text-end">{tr("refundToCustomer")}</th><th>{tr("reason")}</th></tr></thead>
            <tbody>
              {returns.map((r) => (
                <tr key={r.id}>
                  <td><b>{r.return_no}</b><div className="text-xs text-slate-500">{formatDateTime(r.created_at)} · {r.user_name}</div></td>
                  <td className="text-sm">
                    {r.items.map((i, k) => <div key={k}>{i.product_name} × {i.quantity} {i.unit}</div>)}
                    {r.exchange_sale_id && <div className="text-xs"><Icon name="refresh" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("newBill")}: <Link className="link" href={`/bills/${r.exchange_sale_id}`}>{r.exchange_bill_no}</Link></div>}
                  </td>
                  <td className="text-end"><Rs v={r.total} /></td>
                  <td className="text-end"><Rs v={r.udhaar_adjusted} /></td>
                  <td className="text-end"><Rs v={r.refund_amount} />{r.refund_method && <div className="text-xs text-slate-500">{methodLabel(tr, r.refund_method)}</div>}</td>
                  <td className="text-sm">{r.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sale.status === "cancelled" && (
        <div className="card bg-red-50 border-red-200">
          <b>{tr("cancelReason")}</b> {sale.cancel_reason}<br />
          <span className="text-sm text-slate-600">{sale.cancelled_by_name} · {sale.cancelled_at && formatDateTime(sale.cancelled_at)}</span>
        </div>
      )}
      {sale.status === "completed" && can(user.role, "sale.cancel") && <CancelBill saleId={sale.id} />}
    </div>
  );
}
