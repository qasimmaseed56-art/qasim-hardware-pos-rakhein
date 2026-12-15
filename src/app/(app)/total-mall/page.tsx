import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { totalMall } from "@/lib/services/products";
import { Rs } from "@/components/ui";

// Owner-only page (spec 5.6). Total Mall = sum(current quantity x saved purchase price).
export default async function TotalMallPage() {
  const user = await requireUser("total_mall.view");
  const tr = makeT(user.language);
  const { total, byCategory } = totalMall(getDb(), user);
  return (
    <div className="max-w-4xl space-y-4">
      <h1 className="page-title">{tr("tmTitle")}</h1>
      <div className="card bg-brand-50 border-brand-100">
        <div className="text-slate-600">{tr("tmTotal")}</div>
        <div className="text-4xl font-bold"><Rs v={total} /></div>
        <p className="text-sm text-slate-600 mt-2">{tr("tmNote")}</p>
      </div>
      <div className="card !p-0 overflow-x-auto">
        <table className="table">
          <thead><tr><th>{tr("category")}</th><th className="text-end">{tr("products")}</th><th className="text-end">{tr("goodsValue")}</th></tr></thead>
          <tbody>
            {byCategory.map((c) => (
              <tr key={c.category}><td>{c.category}</td><td className="text-end">{c.products}</td><td className="text-end font-semibold"><Rs v={c.value} /></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
