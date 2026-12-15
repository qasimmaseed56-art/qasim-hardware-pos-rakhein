import { Icon } from "@/components/Icon";
import { parseSection, SECTION_META, SECTIONS } from "@/lib/sections";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { listCategories, listProducts } from "@/lib/services/products";
import { Badge, Rs } from "@/components/ui";
import LiveSearch from "@/components/LiveSearch";

export default async function ProductsPage({ searchParams }: PageProps<"/products">) {
  const user = await requireUser("product.view");
  const tr = makeT(user.language);
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const category = typeof sp.category === "string" ? sp.category : "";
  const low = sp.low === "1";
  const inactive = sp.inactive === "1";
  const section = parseSection(sp.section, undefined);
  const db = getDb();
  const products = listProducts(db, user, { q, category: category || undefined, lowOnly: low, includeInactive: inactive, section });
  const showCost = can(user.role, "product.view_cost");
  const manage = can(user.role, "product.manage");
  return (
    <div className="max-w-7xl">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <h1 className="page-title !mb-0 me-auto">{tr("products")}</h1>
        {manage && <Link href="/labels" className="btn-light">{tr("printLabels")}</Link>}
        {manage && <Link href="/products/import" className="btn-light">{tr("csvImport")}</Link>}
        {manage && <Link href={section ? `/products/new?section=${section}` : "/products/new"} className="btn-primary"><Icon name="plus" className="size-4" />{tr("newProduct")}</Link>}
      </div>
      {/* Each section's stock on its own tab. */}
      <div className="seg mb-4">
        {([undefined, ...SECTIONS] as const).map((s) => {
          const qs = new URLSearchParams({ ...(q && { q }), ...(category && { category }), ...(low && { low: "1" }), ...(inactive && { inactive: "1" }), ...(s && { section: s }) });
          return (
            <Link key={s ?? "all"} href={`/products?${qs}`}
              className="seg-item" data-active={section === s}>
              {s ? <><Icon name={SECTION_META[s].icon} className={`size-4 ${SECTION_META[s].accent}`} />{tr(SECTION_META[s].label)}</> : <><Icon name="store" className="size-4 text-slate-400" />{tr("allSections")}</>}
            </Link>
          );
        })}
      </div>
      <form className="flex flex-wrap gap-2 mb-4 items-center">
        <LiveSearch placeholder={tr("productSearchPh")} />
        <select name="category" defaultValue={category} className="input !w-56">
          <option value="">{tr("allCategories")}</option>
          {listCategories(db).map((c) => <option key={c}>{c}</option>)}
        </select>
        {section && <input type="hidden" name="section" value={section} />}
        <label className="flex items-center gap-1"><input type="checkbox" name="low" value="1" defaultChecked={low} /> {tr("lowOnly")}</label>
        {manage && <label className="flex items-center gap-1"><input type="checkbox" name="inactive" value="1" defaultChecked={inactive} /> {tr("showInactive")}</label>}
        <button className="btn-primary">{tr("search")}</button>
      </form>
      <div className="card !p-0 overflow-x-auto">
        <table className="table">
          <thead>
            <tr><th>{tr("code")}</th><th>{tr("product")}</th><th>{tr("category")}</th><th className="text-end">{tr("stock")}</th>{showCost && <th className="text-end">{tr("purchasePrice")}</th>}<th className="text-end">{tr("salePrice")}</th><th></th></tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} className={`hover:bg-slate-50 ${p.active ? "" : "opacity-50"}`}>
                <td className="text-sm text-slate-600">{p.code}</td>
                <td>
                  <Link href={`/products/${p.id}`} className="font-semibold text-slate-900 hover:text-brand-700 hover:underline underline-offset-2">{p.name}</Link>
                  {(p.brand || p.size || p.shade_name || p.shade_code) && (
                    <div className="text-xs text-slate-500 flex items-center gap-1">
                      {p.section === "paint" && p.shade_color && <span className="w-3 h-3 rounded-sm border inline-block" style={{ backgroundColor: p.shade_color }} />}
                      {[p.brand, p.size, p.section === "paint" ? [p.shade_name, p.shade_code].filter(Boolean).join(" ") : null].filter(Boolean).join(" · ")}
                    </div>
                  )}
                  {!section && <span className="ms-1.5 inline-block align-[-0.15em]" title={tr(SECTION_META[p.section].label)}><Icon name={SECTION_META[p.section].icon} className={`size-3.5 ${SECTION_META[p.section].accent}`} /></span>}
                  {p.is_dummy ? <span className="ms-2"><Badge>{tr("dummy")}</Badge></span> : null}
                  {!p.active && <span className="ms-2"><Badge color="red">{tr("off")}</Badge></span>}
                </td>
                <td className="text-sm">{p.category}</td>
                <td className="text-end">
                  <span className={p.quantity <= p.reorder_level ? "text-red-600 font-bold" : ""}>{p.quantity}</span> <span className="text-xs text-slate-500">{p.unit}</span>
                  {p.quantity <= p.reorder_level && <div><Badge color="red">{tr("lowStock")}</Badge></div>}
                </td>
                {showCost && <td className="text-end text-slate-600"><Rs v={p.purchase_price ?? 0} /></td>}
                <td className="text-end font-semibold"><Rs v={p.sale_price} /></td>
                <td><Link href={`/products/${p.id}`} className="text-sm underline">{tr("detail")}</Link></td>
              </tr>
            ))}
            {!products.length && <tr><td colSpan={7} className="text-slate-500">{tr("noProduct")}</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-slate-500 mt-2">{tr("nProducts", { n: products.length })}</p>
    </div>
  );
}
