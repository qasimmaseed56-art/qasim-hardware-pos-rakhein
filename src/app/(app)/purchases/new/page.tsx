import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { listSuppliers } from "@/lib/services/purchases";
import { pickProducts } from "../data";
import NewPurchaseForm from "./NewPurchaseForm";

export default async function NewPurchasePage({ searchParams }: PageProps<"/purchases/new">) {
  const user = await requireUser("purchase.manage");
  const tr = makeT(user.language);
  const db = getDb();
  const sp = await searchParams;
  const suppliers = listSuppliers(db, user).map((s) => ({ id: s.id, name: s.name }));
  return (
    <div className="max-w-5xl">
      <h1 className="page-title">{tr("newPurchase")}</h1>
      <NewPurchaseForm suppliers={suppliers} products={pickProducts(db)} initialSupplier={Number(sp.supplier) || null} />
    </div>
  );
}
