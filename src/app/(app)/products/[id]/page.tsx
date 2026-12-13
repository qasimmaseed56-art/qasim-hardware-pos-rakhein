import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { getProduct, listCategories, listUnits, stockHistory } from "@/lib/services/products";
import { formatDateTime } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import ProductForm from "../ProductForm";
import { ActiveToggle, AdjustStockForm } from "./ProductActions";

const TYPE_LABEL: Record<string, string> = {
  opening: "Opening", sale: "Sale", sale_cancel: "Bill cancel", purchase: "Purchase", customer_return: "Customer return",
  supplier_return: "Supplier return", adjustment: "Adjustment", import: "Import",
};

export default async function ProductPage({ params, searchParams }: PageProps<"/products/[id]">) {
  const user = await requireUser("product.view");
  const id = Number((await params).id);
  const edit = (await searchParams).edit === "1";
  const db = getDb();
  const p = getProduct(db, user, id);
  if (!p) notFound();
  const manage = can(user.role, "product.manage");
  const history = stockHistory(db, user, id);
  const money = (paisa: number) => (paisa / 100).toString();

  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{p.name}</h1>
        {!p.active && <Badge color="red">Band</Badge>}
        {p.is_dummy ? <Badge>dummy</Badge> : null}
        {manage && !edit && <a href={`?edit=1`} className="btn-light ml-auto">✏️ Edit</a>}
      </div>

      {edit && manage ? (
        <ProductForm
          categories={listCategories(db)} units={listUnits(db)}
          initial={{
            id: p.id, name: p.name, code: p.code, barcode: p.barcode ?? "", category: p.category, unit: p.unit,
            purchasePrice: money(p.purchase_price ?? 0), salePrice: money(p.sale_price), reorderLevel: String(p.reorder_level), photoUrl: p.photo_url ?? "",
          }}
        />
      ) : (
        <div className="card grid sm:grid-cols-4 gap-4">
          {p.photo_url && <img src={p.photo_url} alt="" className="w-32 h-32 object-cover rounded sm:row-span-2" />}
          <Field label="Code" value={p.code} />
          <Field label="Barcode" value={p.barcode ?? "-"} />
          <Field label="Category" value={p.category} />
          <Field label="Stock" value={<span className={p.quantity <= p.reorder_level ? "text-red-600" : ""}>{p.quantity} {p.unit}</span>} />
          <Field label="Reorder level" value={String(p.reorder_level)} />
          <Field label="Sale price" value={<Rs v={p.sale_price} />} />
          {p.purchase_price !== undefined && <Field label="Purchase price (Owner)" value={<Rs v={p.purchase_price} />} />}
        </div>
      )}

      {manage && (
        <div className="grid sm:grid-cols-2 gap-4">
          {can(user.role, "stock.adjust") && <AdjustStockForm productId={p.id} />}
          <div className="card">
            <h2 className="font-bold mb-2">Product band / chalu</h2>
            <p className="text-sm text-gray-600 mb-3">Band product naye bill mein nahi aata, lekin purana record mehfooz rehta hai.</p>
            <ActiveToggle id={p.id} active={!!p.active} />
          </div>
        </div>
      )}

      <div className="card !p-0 overflow-x-auto">
        <h2 className="font-bold p-4 pb-2">Stock history</h2>
        <table className="table">
          <thead><tr><th>Date</th><th>Type</th><th className="text-right">Change</th><th className="text-right">Balance</th><th>Reference / wajah</th><th>User</th></tr></thead>
          <tbody>
            {history.map((m) => (
              <tr key={m.id}>
                <td className="text-sm">{formatDateTime(m.created_at)}</td>
                <td>{TYPE_LABEL[m.type] ?? m.type}</td>
                <td className={`text-right font-semibold ${m.qty_change < 0 ? "text-red-600" : "text-green-700"}`}>{m.qty_change > 0 ? "+" : ""}{m.qty_change}</td>
                <td className="text-right">{m.balance_after}</td>
                <td className="text-sm">{[m.reference, m.reason].filter(Boolean).join(" · ")}</td>
                <td className="text-sm">{m.user_name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return <div><div className="text-sm text-gray-500">{label}</div><div className="font-semibold">{value}</div></div>;
}
