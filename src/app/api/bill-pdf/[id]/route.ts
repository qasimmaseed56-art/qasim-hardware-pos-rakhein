import { getReadyUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { receiptPdf } from "@/lib/receipt-pdf";
import { getShopLogo } from "@/lib/services/shop-profile";
import { receiptData } from "@/lib/services/receipt";

/** One bill as a PDF, made fresh, for any login that may see bills. */
export async function GET(_req: Request, { params }: RouteContext<"/api/bill-pdf/[id]">) {
  const user = await getReadyUser();
  if (!user || !can(user.role, "sale.view")) return new Response("Forbidden", { status: 403 });
  const data = receiptData(getDb(), user, Number((await params).id));
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(await receiptPdf(data, getShopLogo(getDb()))), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${data.sale.bill_no.replace(/[^\w-]/g, "_")}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
