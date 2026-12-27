import { getReadyUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { getProductPhoto } from "@/lib/services/product-photo";

/** A product's photo, for any login that may see products. */
export async function GET(req: Request, { params }: RouteContext<"/api/product-photo/[id]">) {
  const user = await getReadyUser();
  if (!user || !can(user.role, "product.view")) return new Response("Forbidden", { status: 403 });
  const photo = getProductPhoto(getDb(), user, Number((await params).id));
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(photo), {
    headers: {
      "Content-Type": "image/jpeg",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": new URL(req.url).searchParams.has("v") ? "private, max-age=31536000, immutable" : "no-cache",
    },
  });
}
