import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT, methodLabel } from "@/lib/i18n";
import { getPurchase } from "@/lib/services/purchases";
import { formatDateTime } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import { pickProducts } from "../data";
import ReceiveForm from "./ReceiveForm";
import { Icon } from "@/components/Icon";

export default async function PurchasePage({ params }: PageProps<"/purchases/[id]">) {
  const user = await requireUser("purchase.manage");
  const tr = makeT(user.language);
  const db = getDb();
  const p = getPurchase(db, user, Number((await params).id));
  if (!p) notFound();
  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="page-title !mb-0">{p.purchase_no}</h1>
        {p.status === "received" ? <Badge color="green">{tr("receivedStatus")}</Badge> : p.status === "ordered" ? <Badge color="amber">{tr("ordered")}</Badge> : <Badge color="red">{tr("cancelled")}</Badge>}
      </div>
      <div className="card grid sm:grid-cols-4 gap-3 text-sm">
        <div><div className="text-slate-500">{tr("supplier")}</div><Link className="link" href={`/purchases/suppliers/${p.supplier_id}`}>{p.supplier_name}</Link></div>
        <div><div className="text-slate-500">{tr("orderDate")}</div>{p.order_date}</div>
        <div><div className="text-slate-500">{tr("receivedDate")}</div>{p.received_date ?? "-"} {p.received_by_name && `· ${p.received_by_name}`}</div>
        <div><div className="text-slate-500">{tr("invoiceNo")}</div>{p.invoice_no ?? "-"}</div>
        {p.notes && <div className="sm:col-span-4"><div className="text-slate-500">{tr("notes")}</div>{p.notes}</div>}
      </div>

      {p.status === "ordered" ? (
        <ReceiveForm
          purchaseId={p.id}
          products={pickProducts(db)}
          initialLines={p.items.map((i) => ({ productId: i.product_id, name: i.product_name, unit: i.unit, qty: String(i.quantity), cost: String(i.unit_cost / 100) }))}
        />
      ) : (
        <div className="card !p-0 overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>{tr("product")}</th><th className="text-end">{tr("qty")}</th><th className="text-end">{tr("unitCost")}</th>
                {p.transport_cost > 0 && <th className="text-end">{tr("landedCost")}</th>}
                <th className="text-end">{tr("total")}</th>
              </tr>
            </thead>
            <tbody>
              {p.items.map((i) => (
                <tr key={i.id}>
                  <td>{i.product_name}</td><td className="text-end">{i.quantity} {i.unit}</td><td className="text-end"><Rs v={i.unit_cost} /></td>
                  {p.transport_cost > 0 && <td className="text-end">{i.landed_cost != null ? <Rs v={i.landed_cost} /> : "-"}</td>}
                  <td className="text-end"><Rs v={i.line_total} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {p.transport_cost > 0 && (
            <div className="px-4 pt-3 text-end text-sm text-slate-700">
              <Icon name="truck" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("transportCost")}: <Rs v={p.transport_cost} /> ·{" "}
              {p.transport_paid_by === "supplier" ? tr("transportBySupplier") : `${tr("transportByShop")} (${methodLabel(tr, p.transport_method ?? "cash")})`}
            </div>
          )}
          <div className="p-4 text-end text-lg font-bold">{tr("total")}: <Rs v={p.total} /></div>
        </div>
      )}

      {p.payments.length > 0 && (
        <div className="card">
          <h2 className="section-title mb-3">{tr("payment")}</h2>
          {p.payments.map((x, i) => <div key={i} className="flex justify-between"><span>{formatDateTime(x.created_at)} · {methodLabel(tr, x.method)}</span><Rs v={x.amount} /></div>)}
        </div>
      )}
    </div>
  );
}
