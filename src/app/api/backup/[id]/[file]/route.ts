import fs from "node:fs";
import path from "node:path";
import { getDb } from "@/lib/db";
import { backupFilePath, getBackup } from "@/lib/services/backup";
import { backupOwner } from "../../../_auth";

// Download one saved backup file (database or Excel) from this PC, e.g. to copy it to a USB stick. Owner only.
export async function GET(_req: Request, ctx: RouteContext<"/api/backup/[id]/[file]">) {
  const user = await backupOwner();
  if (!user) return new Response("Forbidden", { status: 403 });
  const { id, file } = await ctx.params;
  if (file !== "db" && file !== "xlsx") return new Response("Not found", { status: 404 });
  const row = getBackup(getDb(), Number(id));
  const p = row ? backupFilePath(row, file) : null;
  if (!p) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(fs.readFileSync(p)), {
    headers: {
      "Content-Type": file === "db" ? "application/x-sqlite3" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${path.basename(p)}"`,
      "Cache-Control": "no-store",
    },
  });
}
