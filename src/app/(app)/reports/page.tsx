import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { salesSummary } from "@/lib/services/reports";
import { addDays, localDate } from "@/lib/time";
import { Rs } from "@/components/ui";
import { PrintButton } from "../customers/[id]/KhataActions";

function range(period: string, today: string): [string, string] {
  if (period === "week") return [addDays(today, -6), today];
  if (period === "month") return [today.slice(0, 8) + "01", today];
  return [today, today];
}

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const user = await requireUser("report.basic");
  const sp = await searchParams;
  const today = localDate();
  const period = typeof sp.period === "string" ? sp.period : "day";
  let [from, to] = range(period, today);
  if (typeof sp.from === "string" && sp.from) from = sp.from;
  if (typeof sp.to === "string" && sp.to) to = sp.to;
  const r = salesSummary(getDb(), user, from, to);
  const showProfit = can(user.role, "report.profit");
  const tab = (p: string, label: string) => (
    <Link href={`?period=${p}`} className={`btn ${period === p && !sp.from ? "bg-brand-600 text-white" : "bg-white border"}`}>{label}</Link>
  );

  return (
    <div className="max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold mr-auto">Reports {showProfit && "& Profit"}</h1>
        <div className="no-print flex gap-2">{tab("day", "Aaj")}{tab("week", "7 din")}{tab("month", "Is mahine")}<PrintButton /></div>
      </div>
      <form className="no-print flex flex-wrap gap-2 items-center">
        <input type="date" name="from" defaultValue={from} className="input !w-44" />
        <span>se</span>
        <input type="date" name="to" defaultValue={to} className="input !w-44" />
        <button className="btn-light">Dikhayein</button>
      </form>
      <p className="text-gray-600">{from} se {to} tak</p>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Stat label="Bills" value={String(r.bills)} sub={r.cancelledBills ? `${r.cancelledBills} cancelled` : undefined} />
        <Stat label="Sales (discount se pehle)" value={<Rs v={r.subtotal} />} />
        <Stat label="Discount" value={<Rs v={r.discount} />} />
        <Stat label="Net sales" value={<Rs v={r.netSales} />} big />
        <Stat label="Udhaar diya" value={<Rs v={r.udhaarGiven} />} />
        <Stat label="Udhaar wasool hua" value={<Rs v={r.udhaarReceived} />} />
        {showProfit && <Stat label="Maal ki laagat (cost)" value={<Rs v={r.cost ?? 0} />} />}
        {showProfit && <Stat label="Final profit" value={<Rs v={r.profit ?? 0} />} big green />}
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <div className="card">
          <h2 className="font-bold mb-2">Raqam kis tarah aayi</h2>
          <table className="table">
            <tbody>
              {Object.entries(r.receivedByMethod).map(([m, v]) => <tr key={m}><td className="capitalize">{m}</td><td className="text-right"><Rs v={v} /></td></tr>)}
              {!Object.keys(r.receivedByMethod).length && <tr><td className="text-gray-500">Koi payment nahi.</td></tr>}
            </tbody>
          </table>
          <p className="text-xs text-gray-500 mt-2">Bill ki payments + udhaar wasooli, cancel bills ka refund minus.</p>
        </div>
        <div className="card">
          <h2 className="font-bold mb-2">Din ba din</h2>
          <table className="table">
            <thead><tr><th>Date</th><th className="text-right">Bills</th><th className="text-right">Net sales</th>{showProfit && <th className="text-right">Profit</th>}</tr></thead>
            <tbody>
              {r.daily.map((d) => (
                <tr key={d.date}><td>{d.date}</td><td className="text-right">{d.bills}</td><td className="text-right"><Rs v={d.netSales} /></td>{showProfit && <td className="text-right"><Rs v={d.profit ?? 0} /></td>}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <p className="no-print"><Link className="underline text-brand-700" href={`/bills?from=${from}&to=${to}`}>Is muddat ke saare bills dekhein →</Link></p>
      <p className="text-sm text-gray-500">Purchases aur supplier reports Phase 2 mein aayengi.</p>
    </div>
  );
}

function Stat({ label, value, sub, big, green }: { label: string; value: React.ReactNode; sub?: string; big?: boolean; green?: boolean }) {
  return (
    <div className="card !p-4">
      <div className="text-sm text-gray-500">{label}</div>
      <div className={`${big ? "text-2xl" : "text-xl"} font-bold ${green ? "text-green-700" : ""}`}>{value}</div>
      {sub && <div className="text-xs text-gray-500">{sub}</div>}
    </div>
  );
}
