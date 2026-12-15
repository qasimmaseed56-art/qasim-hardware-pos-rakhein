import { parseSection } from "@/lib/sections";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { listCategories, listUnits, PAINT_FINISHES, PAINT_TYPES } from "@/lib/services/products";
import ProductForm from "../ProductForm";

export default async function NewProductPage({ searchParams }: PageProps<"/products/new">) {
  const user = await requireUser("product.manage");
  const db = getDb();
  return (
    <div className="max-w-3xl">
      <h1 className="page-title">{makeT(user.language)("newProductTitle")}</h1>
      <ProductForm categories={listCategories(db)} units={listUnits(db)} paintTypes={PAINT_TYPES} finishes={PAINT_FINISHES}
        defaultSection={parseSection((await searchParams).section, "A")} />
    </div>
  );
}
