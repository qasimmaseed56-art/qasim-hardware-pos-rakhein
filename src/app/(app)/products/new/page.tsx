import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { listCategories, listUnits } from "@/lib/services/products";
import ProductForm from "../ProductForm";

export default async function NewProductPage() {
  await requireUser("product.manage");
  const db = getDb();
  return (
    <div className="max-w-3xl">
      <h1 className="page-title">Naya Product</h1>
      <ProductForm categories={listCategories(db)} units={listUnits(db)} />
    </div>
  );
}
