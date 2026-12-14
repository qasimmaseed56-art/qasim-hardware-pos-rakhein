import { cookies } from "next/headers";
import { getDb } from "@/lib/db";
import { Drive, exchangeCode, googleConfig } from "@/lib/gdrive";
import { saveDriveConnection, uploadPending } from "@/lib/services/backup";
import { backupOwner } from "../../_auth";

// Step 2: Google sends the Owner back here with a one-time code; we keep only the refresh token, on this PC.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (code: string) => Response.redirect(new URL(`/backup?drive=${code}`, url), 303);
  const user = await backupOwner();
  if (!user) return new Response("Forbidden", { status: 403 });
  const store = await cookies();
  const state = store.get("qh_gstate")?.value;
  store.delete({ name: "qh_gstate", path: "/api/google" });
  if (url.searchParams.get("error")) return back("cancelled");
  const code = url.searchParams.get("code");
  if (!code || !state || url.searchParams.get("state") !== state) return back("failed");
  const cfg = googleConfig();
  if (!cfg) return back("not_configured");
  try {
    const tok = await exchangeCode(fetch, cfg, code, `${url.origin}/api/google/callback`);
    const email = await new Drive(fetch, cfg, tok.refresh_token!).userEmail();
    const db = getDb();
    saveDriveConnection(db, user, tok.refresh_token!, email);
    uploadPending(db).catch(() => { /* tried again by the timer */ });
  } catch (e) {
    console.error("[google]", e instanceof Error ? e.message : e);
    return back("failed");
  }
  return back("connected");
}
