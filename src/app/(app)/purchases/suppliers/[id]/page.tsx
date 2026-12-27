import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT, methodLabel } from "@/lib/i18n";
import { getSupplier, listPurchases, supplierLedger } from "@/lib/services/purchases";
import { formatDateTime } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import { PrintButton } from "../../../customers/[id]/KhataActions";
import NewSupplierForm from "../../NewSupplierForm";
import { pickProducts } from "../../data";
import { PaySupplierForm, ReturnForm, SupplierRefundForm } from "./SupplierActions";
import { Icon } from "@/components/Icon";

export default async function SupplierPage({ params }: PageProps<"/purchases/suppliers/[id]">) {
  const user = await requireUser("purchase.manage");
  const tr = makeT(user.language);
  const db = getDb();
  const id = Number((await params).id);
  const s = getSupplier(db, user, id);
  if (!s) notFound();
  const ledger = supplierLedger(db, user, id);
  const purchases = listPurchases(db, user, { supplierId: id });
  const describe = (l: (typeof ledger)[number]) =>
    l.kind === "purchase" ? tr("lg_purchase", { ref: l.ref }) : l.kind === "payment" ? tr("lg_payment", { ref: methodLabel(tr, l.ref.split(" - ")[0]) + (l.ref.includes(" - ") ? " - " + l.ref.split(" - ").slice(1).join(" - ") : "") }) : l.kind === "refund" ? tr("lg_refund", { ref: methodLabel(tr, l.ref.split(" - ")[0]) + (l.ref.includes(" - ") ? " - " + l.ref.split(" - ").slice(1).join(" - ") : "") }) : tr("lg_return", { ref: l.ref });

  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="me-auto">
          <h1 className="page-title !mb-0">{s.name}</h1>
          <div className="text-slate-500">{s.phone} {s.notes && `· ${s.notes}`}</div>
        </div>
        <Link href={`/activity?target=supplier:${s.id}`} className="btn-light no-print"><Icon name="clock" className="size-4" />{tr("actSeeRecord")}</Link>
        <Link href={`/purchases/new?supplier=${s.id}`} className="btn-primary no-print"><Icon name="plus" className="size-4" />{tr("newPurchase")}</Link>
        <div className="text-end">
          <div className="text-sm text-slate-500">{tr("payable")}</div>
          <div className={`text-3xl font-bold ${s.payable > 0 ? "text-amber-700" : "text-green-700"}`}><Rs v={s.payable} /></div>
        </div>
        {s.receivable > 0 && (
          <div className="text-end" data-testid="receivable">
            <div className="text-sm text-slate-500">{tr("receivable")}</div>
            <div className="text-3xl font-bold text-blue-700"><Rs v={s.receivable} /></div>
          </div>
        )}
      </div>
      <details className="no-print">
        <summary className="btn-light btn-sm w-fit cursor-pointer list-none"><Icon name="edit" className="size-4" />{tr("editDetails")}</summary>
        <div className="mt-2 max-w-md">
          <NewSupplierForm id={s.id} initial={{ name: s.name, phone: s.phone ?? "", notes: s.notes ?? "" }} />
        </div>
      </details>
      <div className="grid sm:grid-cols-3 gap-3">
        <div className="card !p-3"><div className="text-sm text-slate-500">{tr("totalPurchases")}</div><div className="font-bold"><Rs v={s.total_purchases} /></div></div>
        <div className="card !p-3"><div className="text-sm text-slate-500">{tr("totalPaid")}</div><div className="font-bold"><Rs v={s.total_paid} /></div></div>
        <div className="card !p-3"><div className="text-sm text-slate-500">{tr("totalReturns")}</div><div className="font-bold"><Rs v={s.total_returns} /></div></div>
      </div>
      <div className="grid lg:grid-cols-2 gap-4 no-print">
        {s.payable > 0 && <PaySupplierForm supplierId={s.id} payable={s.payable} />}
        {s.receivable > 0 && <SupplierRefundForm supplierId={s.id} receivable={s.receivable} />}
        <ReturnForm supplierId={s.id} products={pickProducts(db)} />
      </div>

      <div className="card !p-0 overflow-x-auto">
        <div className="flex items-center px-5 pt-4 pb-3"><h2 className="section-title me-auto">{tr("supplierStatement")}</h2><PrintButton /></div>
        <table className="table">
          <thead><tr><th>{tr("date")}</th><th>{tr("description")}</th><th className="text-end">{tr("purchasePlus")}</th><th className="text-end">{tr("paidMinus")}</th><th className="text-end">{tr("balance")}</th></tr></thead>
          <tbody>
            {ledger.map((l, i) => (
              <tr key={i}>
                <td className="text-sm">{formatDateTime(l.at)}</td>
                <td>{l.link_id ? <Link className="link" href={`/purchases/${l.link_id}`}>{describe(l)}</Link> : describe(l)}</td>
                <td className="text-end">{l.debit ? <Rs v={l.debit} /> : ""}</td>
                <td className="text-end text-green-700">{l.credit ? <Rs v={l.credit} /> : ""}</td>
                <td className="text-end font-semibold">
                  {l.balance < 0 ? <span className="text-blue-700"><Rs v={-l.balance} /> <span className="text-xs font-normal">({tr("receivable")})</span></span> : <Rs v={l.balance} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card !p-0 overflow-x-auto no-print">
        <h2 className="section-title px-5 pt-4 pb-3">{tr("recentPurchases")}</h2>
        <table className="table">
          <tbody>
            {purchases.map((p) => (
              <tr key={p.id}>
                <td><Link className="link" href={`/purchases/${p.id}`}>{p.purchase_no}</Link></td>
                <td>{p.order_date}</td>
                <td className="text-end"><Rs v={p.total} /></td>
                <td>{p.status === "received" ? <Badge color="green">{tr("receivedStatus")}</Badge> : p.status === "ordered" ? <Badge color="amber">{tr("ordered")}</Badge> : <Badge color="red">{tr("cancelled")}</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
