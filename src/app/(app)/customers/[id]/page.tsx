import { getShop } from "@/lib/services/shop-profile";
import { shopFull, shopTitle } from "@/lib/shop";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT, methodLabel } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { customerKhata } from "@/lib/services/customers";
import { formatRs } from "@/lib/money";
import { formatDateTime } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import { PaymentForm, PrintButton, CopyReminder } from "./KhataActions";
import NewCustomerForm from "../NewCustomerForm";
import { Icon } from "@/components/Icon";

export default async function CustomerPage({ params }: PageProps<"/customers/[id]">) {
  const user = await requireUser("customer.view");
  const tr = makeT(user.language);
  const k = customerKhata(getDb(), user, Number((await params).id));
  if (!k || k.customer.is_walkin) notFound();
  const { customer, openBills, statement, ageing, balanceA, balanceElectric, balancePaint, paintMixes } = k;
  const reminder = tr("reminderText", { shop: shopFull(shopTitle(getShop(getDb()), tr)), name: customer.name, amt: formatRs(customer.balance) });

  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="me-auto">
          <h1 className="page-title !mb-0">{customer.name}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <Badge color={customer.customer_type === "contractor" ? "blue" : "gray"}>{tr(`ct_${customer.customer_type ?? "regular"}`)}</Badge>{" "}
            {customer.phone} {customer.address && `· ${customer.address}`} {customer.notes && `· ${customer.notes}`}
          </div>
        </div>
        <div className="text-end">
          <div className="text-sm text-slate-500">{tr("balanceDue")}</div>
          <div className={`text-3xl font-bold ${customer.balance > 0 ? "text-amber-700" : "text-green-700"}`}><Rs v={customer.balance} /></div>
          {/* New SRS section 2: one khata, with each section's share shown. */}
          {(balancePaint > 0 || balanceElectric > 0) && (
            <div className="text-xs text-slate-600">
              <Icon name="wrench" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("sectionA")}: <Rs v={balanceA} /> · <Icon name="zap" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("sectionElectric")}: <Rs v={balanceElectric} /> · <Icon name="palette" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("sectionPaint")}: <Rs v={balancePaint} />
            </div>
          )}
        </div>
      </div>

      <div className="grid sm:grid-cols-4 gap-3 no-print">
        <Age label={tr("age0")} v={ageing.d0_30} />
        <Age label={tr("age1")} v={ageing.d31_60} />
        <Age label={tr("age2")} v={ageing.d61_90} />
        <Age label={tr("age3")} v={ageing.d90plus} red />
      </div>

      <div className="grid lg:grid-cols-2 gap-4 no-print">
        {customer.balance > 0 && can(user.role, "khata.receive_payment") && <PaymentForm customerId={customer.id} balance={customer.balance} />}
        {customer.balance > 0 && <CopyReminder text={reminder} />}
      </div>

      {can(user.role, "customer.create") && (
        <details className="no-print">
          <summary className="btn-light btn-sm w-fit cursor-pointer list-none"><Icon name="edit" className="size-4" />{tr("editDetails")}</summary>
          <div className="mt-2 max-w-md">
            <NewCustomerForm id={customer.id} title={tr("editDetails")} initial={{
              name: customer.name, phone: customer.phone ?? "", notes: customer.notes ?? "",
              address: customer.address ?? "", customerType: customer.customer_type ?? "regular",
            }} />
          </div>
        </details>
      )}

      {paintMixes.length > 0 && (
        <div className="card !p-0 overflow-x-auto">
          <h2 className="section-title px-5 pt-4 pb-3"><Icon name="palette" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />{tr("paintMixes")}</h2>
          <table className="table">
            <thead><tr><th>{tr("bill")}</th><th>{tr("date")}</th><th>{tr("product")}</th><th>{tr("mixNote")}</th></tr></thead>
            <tbody>
              {paintMixes.map((m, i) => (
                <tr key={i}>
                  <td><Link className="link" href={`/bills/${m.sale_id}`}>{m.bill_no}</Link></td>
                  <td>{m.local_date}</td>
                  <td>{m.product_name} <span className="text-xs text-slate-500">× {m.quantity} {m.unit}</span></td>
                  <td className="whitespace-pre-wrap font-mono text-sm">{m.mix_note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card !p-0 overflow-x-auto">
        <h2 className="section-title px-5 pt-4 pb-3">{tr("openBills")}</h2>
        <table className="table">
          <thead><tr><th>{tr("bill")}</th><th>{tr("date")}</th><th>{tr("due")}</th><th className="text-end">{tr("udhaar")}</th><th className="text-end">{tr("returnedAmt")}</th><th className="text-end">{tr("remainingShort")}</th></tr></thead>
          <tbody>
            {openBills.map((b) => (
              <tr key={b.id}>
                <td><Link className="link" href={`/bills/${b.id}`}>{b.bill_no}</Link></td>
                <td>{b.local_date} <span className="text-xs text-slate-500">({tr("days", { n: b.age_days })})</span></td>
                <td>{b.due_date} {b.overdue && <Badge color="red">{tr("due")}</Badge>}</td>
                <td className="text-end"><Rs v={b.credit_amount} /></td>
                <td className="text-end"><Rs v={b.credit_paid} /></td>
                <td className="text-end font-semibold"><Rs v={b.outstanding} /></td>
              </tr>
            ))}
            {!openBills.length && <tr><td colSpan={6} className="text-slate-500">{tr("noOpenBills")}</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card !p-0 overflow-x-auto">
        <div className="flex items-center px-5 pt-4 pb-3"><h2 className="section-title me-auto">{tr("statement")}</h2><PrintButton /></div>
        <table className="table">
          <thead><tr><th>{tr("date")}</th><th>{tr("description")}</th><th className="text-end">{tr("udhaarPlus")}</th><th className="text-end">{tr("collectedMinus")}</th><th className="text-end">{tr("balance")}</th></tr></thead>
          <tbody>
            {statement.map((s, i) => (
              <tr key={i}>
                <td className="text-sm">{formatDateTime(s.created_at)}</td>
                <td>{s.kind === "bill" ? tr("stUdhaarBill", { ref: s.ref }) : s.kind === "return" ? tr("stReturn", { ref: s.ref }) + (s.notes ? ` - ${s.notes}` : "") : tr("stPayment", { ref: methodLabel(tr, s.ref) }) + (s.notes ? ` - ${s.notes}` : "")}</td>
                <td className="text-end">{s.debit ? <Rs v={s.debit} /> : ""}</td>
                <td className="text-end text-green-700">{s.credit ? <Rs v={s.credit} /> : ""}</td>
                <td className="text-end font-semibold"><Rs v={s.balance} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Age({ label, v, red }: { label: string; v: number; red?: boolean }) {
  return <div className="card !p-3"><div className="text-sm text-slate-500">{label}</div><div className={`font-bold ${red && v > 0 ? "text-red-600" : ""}`}><Rs v={v} /></div></div>;
}
