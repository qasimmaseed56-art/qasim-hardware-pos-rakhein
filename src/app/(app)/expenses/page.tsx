import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT, methodLabel } from "@/lib/i18n";
import { EXPENSE_CATEGORIES, expenseTotals, listExpenses } from "@/lib/services/expenses";
import { addDays, formatDateTime, localDate } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import { AddExpenseForm, CancelExpense } from "./ExpenseForms";

// SRS FR-30: daily expenses with type and note; included in profit reports and day closing.
export default async function ExpensesPage({ searchParams }: PageProps<"/expenses">) {
  const user = await requireUser("expense.manage");
  const tr = makeT(user.language);
  const sp = await searchParams;
  const today = localDate();
  const period = typeof sp.period === "string" ? sp.period : "day";
  const custom = typeof sp.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.from);
  const from = custom ? (sp.from as string) : period === "month" ? today.slice(0, 8) + "01" : period === "week" ? addDays(today, -6) : today;
  const to = custom && typeof sp.to === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.to) ? sp.to : today;
  const db = getDb();
  const rows = listExpenses(db, user, from, to);
  const totals = expenseTotals(db, from, to);
  const tab = (p: string, label: string) => (
    <Link href={`?period=${p}`} className="seg-item" data-active={period === p && !custom}>{label}</Link>
  );
  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="page-title !mb-0 me-auto">{tr("expenses")}</h1>
        <div className="seg">{tab("day", tr("today"))}{tab("week", tr("last7"))}{tab("month", tr("thisMonth"))}</div>
      </div>
      {custom && <p className="text-slate-600">{tr("rangeText", { from, to })}</p>}
      <div className="grid md:grid-cols-[360px_1fr] gap-4">
        <AddExpenseForm categories={[...EXPENSE_CATEGORIES]} noteRequired={user.role === "cashier"} />
        <div className="card">
          <div className="text-slate-500">{tr("expensesTotal")} ({from} – {today})</div>
          <div className="text-3xl font-bold"><Rs v={totals.total} /></div>
          <div className="mt-3 grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
            {EXPENSE_CATEGORIES.filter((c) => totals.byCategory[c]).map((c) => (
              <div key={c} className="flex justify-between"><span>{tr(`ex_${c}`)}</span><Rs v={totals.byCategory[c] ?? 0} /></div>
            ))}
          </div>
        </div>
      </div>
      <div className="card !p-0 overflow-x-auto">
        <table className="table">
          <thead><tr><th>{tr("date")}</th><th>{tr("expenseCategory")}</th><th>{tr("expenseNote")}</th><th>{tr("payment")}</th><th className="text-end">{tr("amount")}</th><th></th></tr></thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id} className={e.status === "cancelled" ? "opacity-60" : ""}>
                <td>{formatDateTime(e.created_at)}<div className="text-xs text-slate-500">{e.user_name}</div></td>
                <td>{tr(`ex_${e.category}`)}</td>
                <td className="text-sm">{e.note}{e.status === "cancelled" && <div className="text-xs text-red-700">{tr("cancelled")}: {e.cancel_reason}</div>}</td>
                <td className="text-sm">{methodLabel(tr, e.method)}</td>
                <td className={`text-end font-semibold ${e.status === "cancelled" ? "line-through" : ""}`}><Rs v={e.amount} /></td>
                <td>{e.status === "active" ? (e.local_date === today && <CancelExpense id={e.id} />) : <Badge color="red">{tr("cancelled")}</Badge>}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="text-slate-500">{tr("noExpenses")}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
