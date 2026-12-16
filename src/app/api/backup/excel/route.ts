import { getDb } from "@/lib/db";
import { audit } from "@/lib/db";
import { shopExcel } from "@/lib/services/excel";
import { localDate } from "@/lib/time";
import { backupOwner } from "../../_auth";

// New SRS DT-02: download all the Excel sheets now. Owner only (DT-08).
export async function GET() {
  const user = await backupOwner();
  if (!user) return new Response("Forbidden", { status: 403 });
  const db = getDb();
  const data = shopExcel(db, user);
  audit(db, { userId: user.id, action: "backup.excel_download" });
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="meezan-hardware-${localDate()}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
