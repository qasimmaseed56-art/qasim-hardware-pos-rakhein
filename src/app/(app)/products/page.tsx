import { Icon } from "@/components/Icon";
import { parseSection, type Section, SECTION_META, SECTIONS } from "@/lib/sections";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { listCategories, listProductsPage, stockCounts } from "@/lib/services/products";
import Pager from "@/components/Pager";
import { belowZeroSales } from "@/lib/services/sales";
import { formatDateTime } from "@/lib/time";
import { Badge, Rs, SectionIcon } from "@/components/ui";
import LiveSearch from "@/components/LiveSearch";

export default async function ProductsPage({ searchParams }: PageProps<"/products">) {
  const user = await requireUser("stock.browse");
  const tr = makeT(user.language);
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const category = typeof sp.category === "string" ? sp.category : "";
  const low = sp.low === "1";
  const out = sp.out === "1";
  const inactive = sp.inactive === "1";
  const section = parseSection(sp.section, undefined);
  const db = getDb();
  // One page at a time (the shop can have 10,000 products); search runs over all of them on the server.
  const page = Number(typeof sp.page === "string" ? sp.page : "1") || 1;
  const result = listProductsPage(db, user, { q, category: category || undefined, lowOnly: low, outOnly: out, includeInactive: inactive, section, page });
  const products = result.items;
  const filters = { ...(q && { q }), ...(category && { category }), ...(low && { low: "1" }), ...(out && { out: "1" }), ...(inactive && { inactive: "1" }), ...(section && { section }) };
  // The same list with something changed; an empty value takes that filter away.
  const href = (change: Record<string, string>) => `/products?${new URLSearchParams(Object.entries({ ...filters, ...change }).filter(([, v]) => v))}`;
  const pageHref = (n: number) => href({ page: n > 1 ? String(n) : "" });
  const counts = stockCounts(db, user, section);
  const showCost = can(user.role, "product.view_cost");
  const manage = can(user.role, "product.manage");
  // Owner: bills made below zero stock (with the Cashier's or Owner's reason), so the stock can be fixed later.
  const belowZero = can(user.role, "stock.adjust") ? belowZeroSales(db, user).filter((r) => r.stockNow < 0 || sp.belowzero === "all") : [];
  return (
    <div className="max-w-7xl">
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="me-auto">
          <h1 className="page-title !mb-0">{tr("products")}</h1>
          <p className="muted">{tr("stockLine", counts)}</p>
        </div>
        {can(user.role, "label.print") && <Link href="/labels" className="btn-light">{tr("printLabels")}</Link>}
        {manage && <Link href="/products/import" className="btn-light">{tr("csvImport")}</Link>}
        {manage && <Link href={section ? `/products/new?section=${section}` : "/products/new"} className="btn-primary"><Icon name="plus" className="size-4" />{tr("newProduct")}</Link>}
      </div>
      {/* Each section's stock on its own tab, and only what is low or finished. */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="seg">
          {([undefined, ...SECTIONS] as const).map((s) => (
            <Link key={s ?? "all"} href={href({ section: s ?? "" })} className="seg-item" data-active={section === s}>
              {s ? <><Icon name={SECTION_META[s].icon} className={`size-4 ${SECTION_META[s].accent}`} />{tr(SECTION_META[s].label)}</> : <><Icon name="store" className="size-4 text-slate-400" />{tr("allSections")}</>}
            </Link>
          ))}
        </div>
        <div className="seg">
          <Link href={href({ low: "", out: "" })} className="seg-item" data-active={!low && !out}>{tr("allStock")}</Link>
          <Link href={href({ low: "1", out: "" })} className="seg-item" data-active={low}><span className="size-2 rounded-full bg-amber-500" />{tr("lowN", { n: counts.low })}</Link>
          <Link href={href({ low: "", out: "1" })} className="seg-item" data-active={out}><span className="size-2 rounded-full bg-red-600" />{tr("finishedN", { n: counts.out })}</Link>
        </div>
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
        {low && <input type="hidden" name="low" value="1" />}
        {out && <input type="hidden" name="out" value="1" />}
        {manage && <label className="flex items-center gap-1"><input type="checkbox" name="inactive" value="1" defaultChecked={inactive} /> {tr("showInactive")}</label>}
        <button className="btn-primary">{tr("search")}</button>
      </form>
      <div className="card !p-0 overflow-x-auto">
        <table className="table">
          <thead>
            <tr><th>{tr("product")}</th><th className="max-sm:hidden">{tr("category")}</th><th>{tr("stock")}</th>{showCost && <th className="text-end">{tr("purchasePrice")}</th>}<th className="text-end">{tr("salePrice")}</th>{showCost && <th className="text-end">{tr("marginPct")}</th>}</tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} className={`hover:bg-slate-50 ${p.active ? "" : "opacity-50"}`}>
                <td>
                  <div className="flex min-w-52 items-center gap-3">
                  <Thumb photo={p.photo_url} shade={p.section === "paint" ? p.shade_color : null} s={p.section} />
                  <div className="min-w-0">
                  <Link href={`/products/${p.id}`} className="font-semibold text-slate-900 hover:text-brand-700 hover:underline underline-offset-2">{p.name}</Link>
                  {!section && (p.photo_url || p.shade_color) && <span className="ms-1.5 inline-block align-[-0.15em]" title={tr(SECTION_META[p.section].label)}><Icon name={SECTION_META[p.section].icon} className={`size-3.5 ${SECTION_META[p.section].accent}`} /></span>}
                  {p.is_dummy ? <span className="ms-2"><Badge>{tr("dummy")}</Badge></span> : null}
                  {!p.active && <span className="ms-2"><Badge color="red">{tr("off")}</Badge></span>}
                  <div className="text-xs text-slate-500">
                    {[p.code, p.brand, p.size, p.section === "paint" ? [p.shade_name, p.shade_code].filter(Boolean).join(" ") : null].filter(Boolean).join(" · ")}
                  </div>
                  </div>
                  </div>
                </td>
                <td className="text-sm max-sm:hidden">{p.category}</td>
                <td><StockBar qty={p.quantity} reorder={p.reorder_level} unit={p.unit} finished={tr("finished")} low={tr("lowStock")} /></td>
                {showCost && <td className="whitespace-nowrap text-end text-slate-600"><Rs v={p.purchase_price ?? 0} /></td>}
                <td className="whitespace-nowrap text-end font-semibold"><Rs v={p.sale_price} /></td>
                {showCost && <td className="text-end"><MarginPct cost={p.purchase_price ?? 0} sale={p.sale_price} /></td>}
              </tr>
            ))}
            {!products.length && <tr><td colSpan={6} className="text-slate-500">{tr("noProduct")}</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager page={result.page} pages={result.pages} total={result.total} pageSize={result.pageSize} shown={products.length} href={pageHref} tr={tr} />
    </div>
  );
}

/** The product's photo, its paint shade, or the sign of its section. */
function Thumb({ photo, shade, s }: { photo: string | null; shade: string | null; s: Section }) {
  // eslint-disable-next-line @next/next/no-img-element -- a small picture kept by the shop
  if (photo) return <img src={photo} alt="" loading="lazy" className="size-9 shrink-0 rounded-lg object-cover ring-1 ring-slate-200" />;
  if (shade) return <span className="size-9 shrink-0 rounded-lg ring-1 ring-inset ring-slate-900/15" style={{ backgroundColor: shade }} />;
  return <SectionIcon s={s} />;
}

/** Stock as a coloured bar: red = finished, amber = at or below the reorder level, green = enough. Full at three times that level. */
function StockBar({ qty, reorder, unit, finished, low }: { qty: number; reorder: number; unit: string; finished: string; low: string }) {
  const state = qty <= 0 ? "out" : qty <= reorder ? "low" : "ok";
  const full = Math.max(reorder * 3, 1);
  const color = { out: "bg-red-600", low: "bg-amber-500", ok: "bg-emerald-600" }[state];
  const text = { out: "text-red-700", low: "text-amber-800", ok: "text-slate-800" }[state];
  return (
    <div className="relative flex items-center gap-3" title={state === "low" ? low : undefined}>
      <span className={`h-2 w-12 shrink-0 sm:w-20 overflow-hidden rounded-full ${state === "out" ? "bg-red-100" : "bg-slate-100"}`} aria-hidden>
        <span className={`chart-fill block h-full rounded-full ${color}`} style={{ width: `${state === "out" ? 0 : Math.max(6, Math.min(100, (qty / full) * 100))}%` }} />
      </span>
      <span className={`whitespace-nowrap text-sm font-semibold tabular-nums ${text}`}>
        {qty === 0 ? finished : <>{qty} <span className="font-normal text-slate-500">{unit}</span></>}
        {state === "low" && <span className="sr-only">{low}</span>}
      </span>
    </div>
  );
}

/** Profit as a share of the sale price, as on bills and reports. */
function MarginPct({ cost, sale }: { cost: number; sale: number }) {
  if (sale <= 0 || cost <= 0) return <span className="text-slate-400">—</span>;
  const m = Math.round(((sale - cost) / sale) * 100);
  return <span className={`font-semibold tabular-nums ${m < 0 ? "text-red-700" : m < 10 ? "text-amber-800" : "text-emerald-700"}`} dir="ltr">{m}%</span>;
}
