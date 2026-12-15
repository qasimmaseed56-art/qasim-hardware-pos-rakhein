import type { Section } from "@/lib/sections";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { listProducts } from "@/lib/services/products";
import { returnableItems } from "@/lib/services/returns";
import { UserError } from "@/lib/services/actor";
import ReturnClient from "./ReturnClient";

// SRS FR-28 / FR-29 and workflow "Return or exchange": open the original bill, pick items, refund or exchange.
export default async function ReturnPage({ params }: PageProps<"/bills/[id]/return">) {
  const user = await requireUser("sale.return");
  const tr = makeT(user.language);
  const db = getDb();
  const id = Number((await params).id);
  let data;
  try { data = returnableItems(db, user, id); } catch (e) { if (e instanceof UserError) notFound(); throw e; }
  const { sale, items } = data;
  if (sale.status !== "completed") notFound();
  const customer = db.prepare("SELECT name, is_walkin FROM customers WHERE id = ?").get(sale.customer_id) as { name: string; is_walkin: number };
  // Exchange items come from the same section as the original bill (new SRS section 2).
  const section = ((db.prepare("SELECT section FROM sales WHERE id = ?").get(id) as { section?: Section } | undefined)?.section) ?? "A";
  const products = listProducts(db, user, { section }).map((p) => ({
    id: p.id, name: p.name, code: p.code, barcode: p.barcode, brand: p.brand, size: p.size, unit: p.unit, price: p.sale_price, qty: p.quantity,
  }));
  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-bold me-auto">{tr("custReturnTitle", { bill: sale.bill_no })}</h1>
        <Link className="underline text-brand-700" href={`/bills/${sale.id}`}>{tr("back")}</Link>
      </div>
      <ReturnClient
        saleId={sale.id}
        customerName={customer.name}
        isWalkin={!!customer.is_walkin}
        outstanding={sale.credit_amount - sale.credit_paid}
        items={items.map((i) => ({ id: i.id, name: i.product_name, unit: i.unit, sold: i.quantity, returnable: i.returnable, unitValue: i.unitValue }))}
        products={products}
      />
    </div>
  );
}
