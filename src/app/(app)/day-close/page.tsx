import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { daySummary, listDayClosings } from "@/lib/services/reports";
import { can } from "@/lib/permissions";
import { localDate, formatDateTime } from "@/lib/time";
import { Rs } from "@/components/ui";
import DayCloseForm, { ReopenDay } from "./DayCloseForm";

export default async function DayClosePage() {
  const user = await requireUser("day_close.create");
  const tr = makeT(user.language);
  const db = getDb();
  const today = localDate();
  const d = daySummary(db, today);
  const expected = d.expected;
  const history = listDayClosings(db, user);
  return (
    <div className="max-w-4xl space-y-4">
      <h1 className="page-title">{tr("dayClose")}</h1>
      {d.closed && (
        <div className="card bg-green-50 border-green-200 flex flex-wrap items-center gap-3">
          <div className="me-auto font-semibold text-green-800">🔒 {tr("dayClosedBanner")}</div>
          {can(user.role, "day_close.reopen") && <ReopenDay date={today} />}
        </div>
      )}
      {/* SRS WF-02: the day in one place. */}
      <div className="card">
        <h2 className="font-bold mb-2">{tr("daySummary")} ({today})</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-1">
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
      {/* New SRS section 2: cash of each section separately, then the shop's shared cash out. */}
      <div className="card">
        <h2 className="font-bold mb-2">{tr("cashBySection")}</h2>
        <div className="grid sm:grid-cols-3 gap-3">
          <div className="rounded-lg bg-brand-50 p-3">
            <div className="font-semibold">🔧 {tr("sectionA")}</div>
            <Line label={tr("dsTotalSale")} v={d.bySection.A.sale} />
            <Line label={tr("cashLabel")} v={d.bySection.A.cash} />
          </div>
          <div className="rounded-lg bg-fuchsia-50 p-3">
            <div className="font-semibold">🎨 {tr("sectionPaint")}</div>
            <Line label={tr("dsTotalSale")} v={d.bySection.paint.sale} />
            <Line label={tr("cashLabel")} v={d.bySection.paint.cash} />
          </div>
          <div className="rounded-lg bg-gray-50 p-3">
            <div className="font-semibold">🏪 {tr("sharedCash")}</div>
            <Line label={tr("sharedCashOut")} v={d.bySection.sharedCash} />
            <Line label={tr("totalCash")} v={d.bySection.totalCash} />
          </div>
        </div>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="card">
          <div className="text-gray-500">{tr("dcExpected", { date: today })}</div>
          <div className="text-3xl font-bold"><Rs v={expected} /></div>
          <p className="text-sm text-gray-500 mt-2">{tr("dcNote")}</p>
        </div>
        {d.closed ? <div className="card text-gray-600">🔒 {tr("dayClosedBanner")}</div> : <DayCloseForm />}
      </div>
      <div className="card !p-0 overflow-x-auto">
        <h2 className="font-bold p-4 pb-2">{tr("dcHistory")}</h2>
        <table className="table">
          <thead><tr><th>{tr("date")}</th><th className="text-end">{tr("dcShould")}</th><th className="text-end">{tr("dcCountedShort")}</th><th className="text-end">{tr("difference")}</th><th>{tr("notes")}</th><th>{tr("by")}</th></tr></thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.id}>
                <td>
                  {h.local_date}<div className="text-xs text-gray-500">{formatDateTime(h.created_at)}</div>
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
    <div className="flex justify-between border-b border-dashed py-1">
      <span className="text-gray-600">{label}{sub && <span className="block text-xs text-gray-400">{sub}</span>}</span>
      <span className={`font-semibold ${v < 0 ? "text-red-700" : ""}`}><Rs v={v} /></span>
    </div>
  );
}
