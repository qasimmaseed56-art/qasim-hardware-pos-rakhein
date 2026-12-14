import crypto from "node:crypto";
import { cookies } from "next/headers";
import { authUrl, googleConfig, isLoopback } from "@/lib/gdrive";
import { backupOwner } from "../../_auth";

// Step 1 of connecting Google Drive: send the Owner to Google's sign-in page.
export async function GET(req: Request) {
  const user = await backupOwner();
  if (!user) return new Response("Forbidden", { status: 403 });
  const url = new URL(req.url);
  const back = (code: string) => Response.redirect(new URL(`/backup?drive=${code}`, url), 303);
  const cfg = googleConfig();
  if (!cfg) return back("not_configured");
  // Google lets a "Desktop app" sign in only through the computer itself (http://localhost).
  if (!isLoopback(url.host)) return back("use_localhost");
  const state = crypto.randomBytes(24).toString("hex");
  (await cookies()).set("qh_gstate", state, { httpOnly: true, sameSite: "lax", path: "/api/google", maxAge: 600 });
  return Response.redirect(authUrl(cfg.clientId, `${url.origin}/api/google/callback`, state), 303);
}
