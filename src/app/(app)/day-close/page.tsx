import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { expectedCash, listDayClosings } from "@/lib/services/reports";
import { localDate, formatDateTime } from "@/lib/time";
import { Rs } from "@/components/ui";
import DayCloseForm from "./DayCloseForm";

export default async function DayClosePage() {
  const user = await requireUser("day_close.create");
  const db = getDb();
  const today = localDate();
  const expected = expectedCash(db, today);
  const history = listDayClosings(db, user);
  return (
    <div className="max-w-4xl space-y-4">
      <h1 className="page-title">Din Band (Day Closing)</h1>
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="card">
          <div className="text-gray-500">Aaj ({today}) galle mein hona chahiye (cash)</div>
          <div className="text-3xl font-bold"><Rs v={expected} /></div>
          <p className="text-sm text-gray-500 mt-2">Aaj ki cash sale + cash udhaar wasooli − cancel bills ka cash refund. Shuru ka khula paisa (float) shamil nahi.</p>
        </div>
        <DayCloseForm />
      </div>
      <div className="card !p-0 overflow-x-auto">
        <h2 className="font-bold p-4 pb-2">Pichle din</h2>
        <table className="table">
          <thead><tr><th>Date</th><th className="text-right">Hona chahiye</th><th className="text-right">Gina</th><th className="text-right">Farq</th><th>Note</th><th>Kis ne</th></tr></thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.id}>
                <td>{h.local_date}<div className="text-xs text-gray-500">{formatDateTime(h.created_at)}</div></td>
                <td className="text-right"><Rs v={h.expected_cash} /></td>
                <td className="text-right"><Rs v={h.counted_cash} /></td>
                <td className={`text-right font-semibold ${h.difference < 0 ? "text-red-600" : h.difference > 0 ? "text-amber-700" : "text-green-700"}`}><Rs v={h.difference} /></td>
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
