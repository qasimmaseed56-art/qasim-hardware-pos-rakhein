import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { dueReminders, listCustomers } from "@/lib/services/customers";
import { localDate } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import LiveSearch from "@/components/LiveSearch";
import NewCustomerForm from "./NewCustomerForm";

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  const user = await requireUser("customer.view");
  const tr = makeT(user.language);
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const onlyBalance = sp.balance === "1";
  const db = getDb();
  const due = dueReminders(db, user);
  const customers = listCustomers(db, user, { q, withBalanceOnly: onlyBalance });
  const today = localDate();
  const totalReceivable = listCustomers(db, user).reduce((s, c) => s + c.balance, 0);

  return (
    <div className="max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold me-auto">{tr("customers")}</h1>
        <div className="text-end"><div className="text-sm text-gray-500">{tr("totalReceivable")}</div><div className="text-xl font-bold"><Rs v={totalReceivable} /></div></div>
      </div>

      <div className="card border-amber-300">
        <h2 className="font-bold text-lg mb-2">{tr("collectTodayTitle", { n: due.length })}</h2>
        {!due.length && <p className="text-gray-500">{tr("noneDue")}</p>}
        <ul className="divide-y">
          {due.map((d) => (
            <li key={d.id} className="py-2 flex flex-wrap items-center gap-3">
              <Link href={`/customers/${d.id}`} className="font-semibold text-brand-700 underline">{d.name}</Link>
              <span className="text-sm text-gray-500">{d.phone}</span>
              <Badge color={d.oldest_due < today ? "red" : "amber"}>{tr("dueOn", { date: d.oldest_due })}</Badge>
              <span className="ms-auto font-bold"><Rs v={d.due_amount} /></span>
            </li>
          ))}
        </ul>
      </div>

      <div className="grid lg:grid-cols-[1fr_320px] gap-4">
        <div>
          <form className="flex flex-wrap gap-2 mb-3 items-center">
            <LiveSearch placeholder={tr("custSearchPh")} className="input !w-72" />
            <label className="flex items-center gap-1"><input type="checkbox" name="balance" value="1" defaultChecked={onlyBalance} /> {tr("onlyWithBalance")}</label>
            <button className="btn-primary">{tr("search")}</button>
          </form>
          <div className="card !p-0 overflow-x-auto">
            <table className="table">
              <thead><tr><th>{tr("name")}</th><th>{tr("phone")}</th><th>{tr("nextDue")}</th><th className="text-end">{tr("balanceDue")}</th></tr></thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-gray-50">
                    <td><Link href={`/customers/${c.id}`} className="font-semibold text-brand-700 underline">{c.name}</Link>
                      {c.customer_type && c.customer_type !== "regular" && <span className="ms-2 text-xs rounded bg-gray-100 px-1">{tr(`ct_${c.customer_type}`)}</span>}
                    </td>
                    <td className="text-sm">{c.phone}</td>
                    <td className="text-sm">{c.next_due ?? "-"}</td>
                    <td className={`text-end font-semibold ${c.balance > 0 ? "text-amber-700" : ""}`}><Rs v={c.balance} /></td>
                  </tr>
                ))}
                {!customers.length && <tr><td colSpan={4} className="text-gray-500">{tr("noCustomers")}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        {can(user.role, "customer.create") && <NewCustomerForm />}
      </div>
    </div>
  );
}
