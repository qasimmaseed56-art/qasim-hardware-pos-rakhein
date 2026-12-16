import { SECTION_META, SECTIONS } from "@/lib/sections";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { daySummary, listDayClosings } from "@/lib/services/reports";
import { cashierExpenses } from "@/lib/services/expenses";
import { can } from "@/lib/permissions";
import { localDate, formatDateTime } from "@/lib/time";
import { Rs } from "@/components/ui";
import DayCloseForm, { ReopenDay } from "./DayCloseForm";
import { Icon } from "@/components/Icon";

export default async function DayClosePage() {
  const user = await requireUser("day_close.create");
  const tr = makeT(user.language);
  const db = getDb();
  const today = localDate();
  const d = daySummary(db, today);
  const expected = d.expected;
  const history = listDayClosings(db, user);
  // Owner's decision (16 Dec 2026): the Cashier's expenses, with their reasons, shown to the Owner separately.
  const cashierExp = can(user.role, "expense.review") ? cashierExpenses(db, user, today, today) : null;
  return (
    <div className="max-w-4xl space-y-4">
      <h1 className="page-title">{tr("dayClose")}</h1>
      {d.closed && (
        <div className="card bg-green-50 border-green-200 flex flex-wrap items-center gap-3">
          <div className="me-auto font-semibold text-green-800"><Icon name="lock" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("dayClosedBanner")}</div>
          {can(user.role, "day_close.reopen") && <ReopenDay date={today} />}
        </div>
      )}
      {/* SRS WF-02: the day in one place. */}
      <div className="card">
        <h2 className="section-title mb-3">{tr("daySummary")} ({today})</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-x-8">
          <Line label={tr("dsTotalSale")} v={d.totalSale} sub={tr("billsCount", { n: d.bills })} />
          <Line label={tr("dsCashIn")} v={d.cashIn} />
          <Line label={tr("dsUdhaarGiven")} v={d.udhaarGiven} />
          <Line label={tr("dsOldUdhaar")} v={d.oldUdhaarReceived} />
          <Line label={tr("dsReturns")} v={d.returns} />
          <Line label={tr("dsCashRefunds")} v={-d.cashRefunds} />
          <Line label={tr("dsSupplierCash")} v={-d.supplierCash} />
          <Line label={tr("dsExpensesCash")} v={-d.expensesCash} sub={d.expenses !== d.expensesCash ? `${tr("expensesTotal")}: Rs ${(d.expenses / 100).toLocaleString("en-PK")}` : undefined} />
        </div>
      </div>
      {cashierExp && (
        <div className="card !p-0 overflow-x-auto">
          <div className="flex items-baseline justify-between px-5 pt-4 pb-3">
            <h2 className="section-title">{tr("cashierExpensesTitle")}</h2>
            <span className="font-semibold"><Rs v={cashierExp.total} /></span>
          </div>
          {cashierExp.rows.length === 0 ? <p className="px-5 pb-4 text-sm text-slate-500">{tr("cashierExpensesNone")}</p> : (
            <table className="table">
              <thead><tr><th>{tr("dateTime")}</th><th>{tr("by")}</th><th>{tr("reason")}</th><th className="text-end">{tr("amount")}</th></tr></thead>
              <tbody>
                {cashierExp.rows.map((e) => (
                  <tr key={e.id} className={e.status === "cancelled" ? "text-slate-400 line-through" : ""}>
                    <td className="text-sm">{formatDateTime(e.created_at)}<div className="text-xs text-slate-500">{tr(`ex_${e.category}`)} · {e.method}</div></td>
                    <td className="text-sm">{e.user_name}</td>
                    <td className="text-sm">{e.note}</td>
                    <td className="text-end"><Rs v={e.amount} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {/* New SRS section 2: cash of each section separately, then the shop's shared cash out. */}
      <div className="card">
        <h2 className="section-title mb-3">{tr("cashBySection")}</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {SECTIONS.map((s) => (
            <div key={s} className="rounded-xl border border-slate-200 p-4">
              <div className="mb-1 flex items-center gap-2 font-semibold"><Icon name={SECTION_META[s].icon} className={`size-4 ${SECTION_META[s].accent}`} />{tr(SECTION_META[s].label)}</div>
              <Line label={tr("dsTotalSale")} v={d.bySection[s].sale} />
              <Line label={tr("cashLabel")} v={d.bySection[s].cash} />
            </div>
          ))}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="mb-1 flex items-center gap-2 font-semibold"><Icon name="store" className="size-4 text-slate-500" />{tr("sharedCash")}</div>
            <Line label={tr("sharedCashOut")} v={d.bySection.sharedCash} />
            <Line label={tr("totalCash")} v={d.bySection.totalCash} />
          </div>
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="card">
          <div className="text-sm font-medium text-slate-500">{tr("dcExpected", { date: today })}</div>
          <div className="mt-2 text-3xl font-bold tracking-tight"><Rs v={expected} /></div>
          <p className="text-sm text-slate-500 mt-2">{tr("dcNote")}</p>
        </div>
        {d.closed ? <div className="card text-slate-600"><Icon name="lock" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("dayClosedBanner")}</div> : <DayCloseForm />}
      </div>
      <div className="card !p-0 overflow-x-auto">
        <h2 className="section-title px-5 pt-4 pb-3">{tr("dcHistory")}</h2>
        <table className="table">
          <thead><tr><th>{tr("date")}</th><th className="text-end">{tr("dcShould")}</th><th className="text-end">{tr("dcCountedShort")}</th><th className="text-end">{tr("difference")}</th><th>{tr("notes")}</th><th>{tr("by")}</th></tr></thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.id}>
                <td>
                  {h.local_date}<div className="text-xs text-slate-500">{formatDateTime(h.created_at)}</div>
                  {h.reopened_at && <div className="text-xs text-amber-700">{tr("reopened")}: {h.reopen_reason}</div>}
                </td>
                <td className="text-end"><Rs v={h.expected_cash} /></td>
                <td className="text-end"><Rs v={h.counted_cash} /></td>
                <td className={`text-end font-semibold ${h.difference < 0 ? "text-red-600" : h.difference > 0 ? "text-amber-700" : "text-green-700"}`}><Rs v={h.difference} /></td>
                <td className="text-sm">{h.notes}</td>
                <td className="text-sm">{h.user_name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Line({ label, v, sub }: { label: string; v: number; sub?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-slate-100 py-2 text-sm last:border-0">
      <span className="text-slate-600">{label}{sub && <span className="block text-xs text-slate-400">{sub}</span>}</span>
      <span className={`shrink-0 whitespace-nowrap font-semibold ${v < 0 ? "text-red-700" : "text-slate-900"}`}><Rs v={v} /></span>
    </div>
  );
}
