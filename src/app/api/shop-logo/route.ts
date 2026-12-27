import { getDb } from "@/lib/db";
import { getShopLogo } from "@/lib/services/shop-profile";

/** The shop's logo. Open without a login, because the login screen shows it. */
export async function GET(req: Request) {
  const logo = getShopLogo(getDb());
  if (!logo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(logo), {
    headers: {
      "Content-Type": "image/png",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": new URL(req.url).searchParams.has("v") ? "public, max-age=31536000, immutable" : "no-cache",
    },
  });
}
