import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { expectedCash, listDayClosings } from "@/lib/services/reports";
import { localDate, formatDateTime } from "@/lib/time";
import { Rs } from "@/components/ui";
import DayCloseForm from "./DayCloseForm";

export default async function DayClosePage() {
  const user = await requireUser("day_close.create");
  const tr = makeT(user.language);
  const db = getDb();
  const today = localDate();
  const expected = expectedCash(db, today);
  const history = listDayClosings(db, user);
  return (
    <div className="max-w-4xl space-y-4">
      <h1 className="page-title">{tr("dayClose")}</h1>
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="card">
          <div className="text-gray-500">{tr("dcExpected", { date: today })}</div>
          <div className="text-3xl font-bold"><Rs v={expected} /></div>
          <p className="text-sm text-gray-500 mt-2">{tr("dcNote")}</p>
        </div>
        <DayCloseForm />
      </div>
      <div className="card !p-0 overflow-x-auto">
        <h2 className="font-bold p-4 pb-2">{tr("dcHistory")}</h2>
        <table className="table">
          <thead><tr><th>{tr("date")}</th><th className="text-end">{tr("dcShould")}</th><th className="text-end">{tr("dcCountedShort")}</th><th className="text-end">{tr("difference")}</th><th>{tr("notes")}</th><th>{tr("by")}</th></tr></thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.id}>
                <td>{h.local_date}<div className="text-xs text-gray-500">{formatDateTime(h.created_at)}</div></td>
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
