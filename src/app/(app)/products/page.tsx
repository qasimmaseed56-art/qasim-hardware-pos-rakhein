import { Icon } from "@/components/Icon";
import { parseSection, SECTION_META, SECTIONS } from "@/lib/sections";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { listCategories, listProductsPage } from "@/lib/services/products";
import Pager from "@/components/Pager";
import { belowZeroSales } from "@/lib/services/sales";
import { formatDateTime } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import LiveSearch from "@/components/LiveSearch";

export default async function ProductsPage({ searchParams }: PageProps<"/products">) {
  const user = await requireUser("stock.browse");
  const tr = makeT(user.language);
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const category = typeof sp.category === "string" ? sp.category : "";
  const low = sp.low === "1";
  const inactive = sp.inactive === "1";
  const section = parseSection(sp.section, undefined);
  const db = getDb();
  // One page at a time (the shop can have 10,000 products); search runs over all of them on the server.
  const page = Number(typeof sp.page === "string" ? sp.page : "1") || 1;
  const result = listProductsPage(db, user, { q, category: category || undefined, lowOnly: low, includeInactive: inactive, section, page });
  const products = result.items;
  const pageHref = (n: number) => `/products?${new URLSearchParams({ ...(q && { q }), ...(category && { category }), ...(low && { low: "1" }), ...(inactive && { inactive: "1" }), ...(section && { section }), ...(n > 1 && { page: String(n) }) })}`;
  const showCost = can(user.role, "product.view_cost");
  const manage = can(user.role, "product.manage");
  // Owner: bills made below zero stock (with the Cashier's or Owner's reason), so the stock can be fixed later.
  const belowZero = can(user.role, "stock.adjust") ? belowZeroSales(db, user).filter((r) => r.stockNow < 0 || sp.belowzero === "all") : [];
  return (
    <div className="max-w-7xl">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <h1 className="page-title !mb-0 me-auto">{tr("products")}</h1>
        {can(user.role, "label.print") && <Link href="/labels" className="btn-light">{tr("printLabels")}</Link>}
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
      {belowZero.length > 0 && (
        <div id="below-zero" className="card !p-0 mb-4 overflow-x-auto border-amber-300">
          <div className="px-5 pt-4 pb-2">
            <h2 className="section-title text-amber-900">{tr("belowZeroTitle")}</h2>
            <p className="text-sm text-slate-600">{tr("belowZeroInfo")}</p>
          </div>
          <table className="table">
            <thead><tr><th>{tr("dateTime")}</th><th>{tr("product")}</th><th className="text-end">{tr("stock")}</th><th>{tr("reason")}</th><th>{tr("by")}</th><th></th></tr></thead>
            <tbody>
              {belowZero.map((r, i) => (
                <tr key={i}>
                  <td className="text-sm">{formatDateTime(r.created_at)}<div><Link className="link text-xs" href={`/bills/${r.saleId}`}>{r.billNo}</Link></div></td>
                  <td>{r.productId ? <Link className="link" href={`/products/${r.productId}`}>{r.productName}</Link> : r.productName}</td>
                  <td className={`text-end font-semibold ${r.stockNow < 0 ? "text-red-700" : "text-emerald-700"}`}>{r.stockNow}</td>
                  <td className="text-sm">{r.reason ?? "—"}</td>
                  <td className="text-sm">{r.user_name}</td>
                  <td>{r.stockNow < 0 ? <Badge color="red">{tr("belowZeroStill")}</Badge> : <Badge color="green">{tr("belowZeroFixed")}</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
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
      <Pager page={result.page} pages={result.pages} total={result.total} pageSize={result.pageSize} shown={products.length} href={pageHref} tr={tr} />
    </div>
  );
}
