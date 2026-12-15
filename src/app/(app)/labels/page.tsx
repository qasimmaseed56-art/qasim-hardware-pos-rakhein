import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { listProducts } from "@/lib/services/products";
import LabelsClient from "./LabelsClient";

export default async function LabelsPage({ searchParams }: PageProps<"/labels">) {
  const user = await requireUser("product.manage");
  const tr = makeT(user.language);
  const sp = await searchParams;
  const products = listProducts(getDb(), user).map((p) => ({ id: p.id, name: p.name, code: p.barcode || p.code, price: p.sale_price }));
  return (
    <div className="max-w-6xl">
      <h1 className="page-title no-print">{tr("labelsTitle")}</h1>
      <p className="text-slate-600 mb-4 no-print">{tr("labelsInfo")}</p>
      <LabelsClient products={products} initialId={Number(sp.product) || null} />
    </div>
  );
}
