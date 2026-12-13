import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { totalMall } from "@/lib/services/products";
import { Rs } from "@/components/ui";

// Owner-only page (spec 5.6). Total Mall = sum(current quantity x saved purchase price).
export default async function TotalMallPage() {
  const user = await requireUser("total_mall.view");
  const { total, byCategory } = totalMall(getDb(), user);
  return (
    <div className="max-w-4xl space-y-4">
      <h1 className="page-title">Total Mall (dukaan mein maujood maal ki qeemat)</h1>
      <div className="card bg-brand-50 border-brand-100">
        <div className="text-gray-600">Kul maal (purchase price pe)</div>
        <div className="text-4xl font-bold"><Rs v={total} /></div>
        <p className="text-sm text-gray-600 mt-2">
          Formula: har product ki maujooda quantity × us ki purchase price. Is mein cash, customers ka udhaar,
          supplier ka baqi ya zakat shamil nahi. Saal ke aakhir mein zakat hisaab ke waqt yeh raqam madad de sakti hai.
        </p>
      </div>
      <div className="card !p-0 overflow-x-auto">
        <table className="table">
          <thead><tr><th>Category</th><th className="text-right">Products</th><th className="text-right">Maal ki qeemat</th></tr></thead>
          <tbody>
            {byCategory.map((c) => (
              <tr key={c.category}><td>{c.category}</td><td className="text-right">{c.products}</td><td className="text-right font-semibold"><Rs v={c.value} /></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
