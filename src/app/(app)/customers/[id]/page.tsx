import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { customerKhata } from "@/lib/services/customers";
import { formatRs } from "@/lib/money";
import { formatDateTime } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import { PaymentForm, PrintButton, CopyReminder } from "./KhataActions";

export default async function CustomerPage({ params }: PageProps<"/customers/[id]">) {
  const user = await requireUser("customer.view");
  const k = customerKhata(getDb(), user, Number((await params).id));
  if (!k || k.customer.is_walkin) notFound();
  const { customer, openBills, statement, ageing } = k;
  const reminder =
    `Assalam o Alaikum ${customer.name}, Qasim Hardware & Sanitary Store ki taraf se yaad-dehani: ` +
    `aap ka baqi udhaar ${formatRs(customer.balance)} hai. Meherbani farma kar jald ada kar dein. Shukriya.`;

  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h1 className="text-2xl font-bold">{customer.name}</h1>
          <div className="text-gray-500">{customer.phone} {customer.notes && `· ${customer.notes}`}</div>
        </div>
        <div className="text-right">
          <div className="text-sm text-gray-500">Baqi udhaar</div>
          <div className={`text-3xl font-bold ${customer.balance > 0 ? "text-amber-700" : "text-green-700"}`}><Rs v={customer.balance} /></div>
        </div>
      </div>

      <div className="grid sm:grid-cols-4 gap-3 no-print">
        <Age label="0–30 din" v={ageing.d0_30} />
        <Age label="31–60 din" v={ageing.d31_60} />
        <Age label="61–90 din" v={ageing.d61_90} />
        <Age label="90+ din" v={ageing.d90plus} red />
      </div>

      <div className="grid lg:grid-cols-2 gap-4 no-print">
        {customer.balance > 0 && can(user.role, "khata.receive_payment") && <PaymentForm customerId={customer.id} balance={customer.balance} />}
        {customer.balance > 0 && <CopyReminder text={reminder} />}
      </div>

      <div className="card !p-0 overflow-x-auto">
        <h2 className="font-bold p-4 pb-2">Baqi bills (purana pehle)</h2>
        <table className="table">
          <thead><tr><th>Bill</th><th>Date</th><th>Due</th><th className="text-right">Udhaar</th><th className="text-right">Wapis aya</th><th className="text-right">Baqi</th></tr></thead>
          <tbody>
            {openBills.map((b) => (
              <tr key={b.id}>
                <td><Link className="underline text-brand-700" href={`/bills/${b.id}`}>{b.bill_no}</Link></td>
                <td>{b.local_date} <span className="text-xs text-gray-500">({b.age_days} din)</span></td>
                <td>{b.due_date} {b.overdue && <Badge color="red">Due</Badge>}</td>
                <td className="text-right"><Rs v={b.credit_amount} /></td>
                <td className="text-right"><Rs v={b.credit_paid} /></td>
                <td className="text-right font-semibold"><Rs v={b.outstanding} /></td>
              </tr>
            ))}
            {!openBills.length && <tr><td colSpan={6} className="text-gray-500">Koi baqi bill nahi.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card !p-0 overflow-x-auto">
        <div className="flex items-center p-4 pb-2"><h2 className="font-bold mr-auto">Khata statement</h2><PrintButton /></div>
        <table className="table">
          <thead><tr><th>Date</th><th>Tafseel</th><th className="text-right">Udhaar (+)</th><th className="text-right">Wasooli (−)</th><th className="text-right">Balance</th></tr></thead>
          <tbody>
            {statement.map((s, i) => (
              <tr key={i}>
                <td className="text-sm">{formatDateTime(s.created_at)}</td>
                <td>{s.description}</td>
                <td className="text-right">{s.debit ? <Rs v={s.debit} /> : ""}</td>
                <td className="text-right text-green-700">{s.credit ? <Rs v={s.credit} /> : ""}</td>
                <td className="text-right font-semibold"><Rs v={s.balance} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Age({ label, v, red }: { label: string; v: number; red?: boolean }) {
  return <div className="card !p-3"><div className="text-sm text-gray-500">{label}</div><div className={`font-bold ${red && v > 0 ? "text-red-600" : ""}`}><Rs v={v} /></div></div>;
}
