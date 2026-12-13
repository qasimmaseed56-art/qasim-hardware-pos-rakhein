import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { listCategories, listProducts } from "@/lib/services/products";
import { Badge, Rs } from "@/components/ui";

export default async function ProductsPage({ searchParams }: PageProps<"/products">) {
  const user = await requireUser("product.view");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const category = typeof sp.category === "string" ? sp.category : "";
  const low = sp.low === "1";
  const inactive = sp.inactive === "1";
  const db = getDb();
  const products = listProducts(db, user, { q, category: category || undefined, lowOnly: low, includeInactive: inactive });
  const showCost = can(user.role, "product.view_cost");
  const manage = can(user.role, "product.manage");
  return (
    <div className="max-w-7xl">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <h1 className="text-2xl font-bold mr-auto">Products & Stock</h1>
        {manage && <Link href="/products/import" className="btn-light">📥 Excel/CSV Import</Link>}
        {manage && <Link href="/products/new" className="btn-primary">+ Naya Product</Link>}
      </div>
      <form className="flex flex-wrap gap-2 mb-4 items-center">
        <input name="q" defaultValue={q} autoFocus className="input !w-80" placeholder="🔍 Naam, code ya barcode" />
        <select name="category" defaultValue={category} className="input !w-56">
          <option value="">Sab categories</option>
          {listCategories(db).map((c) => <option key={c}>{c}</option>)}
        </select>
        <label className="flex items-center gap-1"><input type="checkbox" name="low" value="1" defaultChecked={low} /> Sirf kam stock</label>
        {manage && <label className="flex items-center gap-1"><input type="checkbox" name="inactive" value="1" defaultChecked={inactive} /> Band products bhi</label>}
        <button className="btn-primary">Talaash</button>
      </form>
      <div className="card !p-0 overflow-x-auto">
        <table className="table">
          <thead>
            <tr><th>Code</th><th>Product</th><th>Category</th><th className="text-right">Stock</th>{showCost && <th className="text-right">Purchase</th>}<th className="text-right">Sale price</th><th></th></tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} className={`hover:bg-gray-50 ${p.active ? "" : "opacity-50"}`}>
                <td className="text-sm text-gray-600">{p.code}</td>
                <td>
                  <Link href={`/products/${p.id}`} className="font-semibold text-brand-700 underline">{p.name}</Link>
                  {p.is_dummy ? <span className="ml-2"><Badge>dummy</Badge></span> : null}
                  {!p.active && <span className="ml-2"><Badge color="red">band</Badge></span>}
                </td>
                <td className="text-sm">{p.category}</td>
                <td className="text-right">
                  <span className={p.quantity <= p.reorder_level ? "text-red-600 font-bold" : ""}>{p.quantity}</span> <span className="text-xs text-gray-500">{p.unit}</span>
                  {p.quantity <= p.reorder_level && <div><Badge color="red">Kam stock</Badge></div>}
                </td>
                {showCost && <td className="text-right text-gray-600"><Rs v={p.purchase_price ?? 0} /></td>}
                <td className="text-right font-semibold"><Rs v={p.sale_price} /></td>
                <td><Link href={`/products/${p.id}`} className="text-sm underline">Detail</Link></td>
              </tr>
            ))}
            {!products.length && <tr><td colSpan={7} className="text-gray-500">Koi product nahi mila.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-gray-500 mt-2">{products.length} products</p>
    </div>
  );
}
