import { parseSection } from "@/lib/sections";
import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { audit, getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { reportExcel } from "@/lib/services/insights";
import { localDate } from "@/lib/time";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// New SRS FR-34: download the report on screen as Excel. Profit columns only for a login that may see profit.
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || !can(user.role, "report.basic")) return new Response("Forbidden", { status: 403 });
  const q = req.nextUrl.searchParams;
  const today = localDate();
  const from = DATE.test(q.get("from") ?? "") ? q.get("from")! : today;
  const to = DATE.test(q.get("to") ?? "") ? q.get("to")! : today;
  const section = parseSection(q.get("section"), undefined);
  const slow = [30, 60, 90, 180].includes(Number(q.get("slow"))) ? Number(q.get("slow")) : 60;
  const db = getDb();
  const data = reportExcel(db, user, from, to, section, slow);
  audit(db, { userId: user.id, action: "report.excel_download", after: { from, to, section: section ?? "all" } });
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="report-${from}-to-${to}${section ? `-${section}` : ""}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
