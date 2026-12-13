import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { dueReminders, listCustomers } from "@/lib/services/customers";
import { localDate } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import NewCustomerForm from "./NewCustomerForm";

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  const user = await requireUser("customer.view");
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
        <h1 className="text-2xl font-bold mr-auto">Customers / Khata</h1>
        <div className="text-right"><div className="text-sm text-gray-500">Kul lena hai (receivable)</div><div className="text-xl font-bold"><Rs v={totalReceivable} /></div></div>
      </div>

      <div className="card border-amber-300">
        <h2 className="font-bold text-lg mb-2">📅 Aaj kis se lena hai ({due.length})</h2>
        {!due.length && <p className="text-gray-500">Aaj koi udhaar due nahi hai.</p>}
        <ul className="divide-y">
          {due.map((d) => (
            <li key={d.id} className="py-2 flex flex-wrap items-center gap-3">
              <Link href={`/customers/${d.id}`} className="font-semibold text-brand-700 underline">{d.name}</Link>
              <span className="text-sm text-gray-500">{d.phone}</span>
              <Badge color={d.oldest_due < today ? "red" : "amber"}>Due {d.oldest_due}</Badge>
              <span className="ml-auto font-bold"><Rs v={d.due_amount} /></span>
            </li>
          ))}
        </ul>
      </div>

      <div className="grid lg:grid-cols-[1fr_320px] gap-4">
        <div>
          <form className="flex flex-wrap gap-2 mb-3 items-center">
            <input name="q" defaultValue={q} className="input !w-72" placeholder="🔍 Naam ya phone" />
            <label className="flex items-center gap-1"><input type="checkbox" name="balance" value="1" defaultChecked={onlyBalance} /> Sirf jin pe udhaar hai</label>
            <button className="btn-primary">Talaash</button>
          </form>
          <div className="card !p-0 overflow-x-auto">
            <table className="table">
              <thead><tr><th>Naam</th><th>Phone</th><th>Agli due date</th><th className="text-right">Baqi udhaar</th></tr></thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-gray-50">
                    <td><Link href={`/customers/${c.id}`} className="font-semibold text-brand-700 underline">{c.name}</Link></td>
                    <td className="text-sm">{c.phone}</td>
                    <td className="text-sm">{c.next_due ?? "-"}</td>
                    <td className={`text-right font-semibold ${c.balance > 0 ? "text-amber-700" : ""}`}><Rs v={c.balance} /></td>
                  </tr>
                ))}
                {!customers.length && <tr><td colSpan={4} className="text-gray-500">Koi customer nahi mila.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        {can(user.role, "customer.create") && <NewCustomerForm />}
      </div>
    </div>
  );
}
