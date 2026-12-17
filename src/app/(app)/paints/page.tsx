import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { rankProducts } from "@/lib/search";
import { EXPIRY_WARN_DAYS, expiringPaints, getShade, listFormulas, listShades, lowStockPaints, shadeKey } from "@/lib/services/paints";
import { listProductsPage } from "@/lib/services/products";
import Pager from "@/components/Pager";
import { formatDateTime } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import { DeleteFormula, FormulaForm } from "./PaintForms";
import { Icon } from "@/components/Icon";

// New SRS section 4 (Paints): shades with their pack sizes, tinting formulas, expiry and low stock.
export default async function PaintsPage({ searchParams }: PageProps<"/paints">) {
  const user = await requireUser("stock.browse");
  const tr = makeT(user.language);
  const sp = await searchParams;
  const db = getDb();
  const tab = sp.tab === "alerts" || sp.tab === "formulas" ? sp.tab : "shades";
  const q = typeof sp.q === "string" ? sp.q : "";
  const shadeParam = typeof sp.shade === "string" ? sp.shade : "";
  const canManage = can(user.role, "product.manage");
  const formulas = listFormulas(db, user);

  const tabLink = (t: string, label: string) => (
    <Link href={`/paints?tab=${t}`} className="seg-item" data-active={tab === t && !shadeParam}>{label}</Link>
  );
  const header = (
    <div className="flex flex-wrap items-center gap-2">
      <h1 className="page-title !mb-0 me-auto">{tr("paintsHome")}</h1>
      <Link href="/sale?section=paint" className="btn-primary"><Icon name="paint" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("sectionPaintSale")}</Link>
      <div className="seg">{tabLink("shades", tr("shades"))}{tabLink("alerts", tr("paintAlerts"))}{tabLink("formulas", tr("formulas"))}</div>
    </div>
  );

  // ---------- one shade: all pack sizes and its formulas (PT-01, PT-03) ----------
  if (shadeParam) {
    const shade = getShade(db, user, shadeParam);
    if (!shade) return <div className="max-w-5xl space-y-4">{header}<div className="card">{tr("noProduct")}</div></div>;
    const mine = formulas.filter((f) => shadeKey(f) === shade.key || (f.brand.toLowerCase() === shade.brand.toLowerCase() && f.shade_code && f.shade_code.toLowerCase() === shade.shade_code.toLowerCase()));
    return (
      <div className="max-w-5xl space-y-4">
        {header}
        <div className="card flex flex-wrap items-center gap-4">
          <Swatch color={shade.shade_color} big />
          <div>
            <div className="text-2xl font-bold">{shade.shade_name || shade.shade_code}</div>
            <div className="text-slate-600">{[shade.brand, shade.shade_code, shade.finish, shade.paint_type].filter(Boolean).join(" · ")}</div>
            <div className="text-sm text-slate-500">{tr("totalTins", { n: shade.total_qty })}</div>
          </div>
        </div>
        <div className="card !p-0 overflow-x-auto">
          <table className="table">
            <thead><tr><th>{tr("packSize")}</th><th>{tr("name")}</th><th>{tr("code")}</th><th className="text-end">{tr("salePrice")}</th><th className="text-end">{tr("stock")}</th><th>{tr("expiry")}</th></tr></thead>
            <tbody>
              {shade.packs.map((p) => (
                <tr key={p.id}>
                  <td className="font-semibold">{p.size || "—"}</td>
                  <td><Link className="link" href={`/products/${p.id}`}>{p.name}</Link></td>
                  <td>{p.code}</td>
                  <td className="text-end"><Rs v={p.sale_price} /></td>
                  <td className={`text-end ${p.quantity <= p.reorder_level ? "text-red-700 font-semibold" : ""}`}>{p.quantity} {p.unit}</td>
                  <td>{p.expiry_date ?? ""}{p.batch_no ? <div className="text-xs text-slate-500">{tr("batchNo")}: {p.batch_no}</div> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <FormulaTable formulas={mine} canManage={canManage} tr={tr} />
        {canManage && (
          <FormulaForm
            packSizes={shade.packs.map((p) => p.size).filter((s): s is string => !!s)}
            initial={{ brand: shade.brand, shadeCode: shade.shade_code, shadeName: shade.shade_name }}
          />
        )}
      </div>
    );
  }

  // ---------- expiry and low stock (PT-05, PT-06) ----------
  if (tab === "alerts") {
    const expiring = expiringPaints(db, user);
    const low = lowStockPaints(db, user);
    return (
      <div className="max-w-5xl space-y-4">
        {header}
        <div className="card !p-0 overflow-x-auto">
          <h2 className="section-title px-5 pt-4 pb-3"><Icon name="clock" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />{tr("expiryList", { n: EXPIRY_WARN_DAYS })}</h2>
          <table className="table">
            <thead><tr><th>{tr("name")}</th><th>{tr("batchNo")}</th><th>{tr("expiry")}</th><th className="text-end">{tr("stock")}</th></tr></thead>
            <tbody>
              {expiring.map((p) => (
                <tr key={p.id}>
                  <td><Link className="link" href={`/products/${p.id}`}>{p.name}</Link></td>
                  <td>{p.batch_no}</td>
                  <td>{p.expiry_date} {p.expired ? <Badge color="red">{tr("expired")}</Badge> : <Badge color="amber">{tr("expiringSoon")}</Badge>}</td>
                  <td className="text-end">{p.quantity} {p.unit}</td>
                </tr>
              ))}
              {!expiring.length && <tr><td colSpan={4} className="text-slate-500">{tr("noExpiring")}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="card !p-0 overflow-x-auto">
          <h2 className="section-title px-5 pt-4 pb-3"><Icon name="trendDown" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />{tr("paintLowStock")}</h2>
          <table className="table">
            <thead><tr><th>{tr("name")}</th><th>{tr("packSize")}</th><th className="text-end">{tr("stock")}</th><th className="text-end">{tr("reorderLevel")}</th></tr></thead>
            <tbody>
              {low.map((p) => (
                <tr key={p.id}>
                  <td className="flex items-center gap-2"><Swatch color={p.shade_color} /><Link className="link" href={`/products/${p.id}`}>{p.name}</Link></td>
                  <td>{p.size}</td>
                  <td className="text-end text-red-700 font-semibold">{p.quantity} {p.unit}</td>
                  <td className="text-end">{p.reorder_level}</td>
                </tr>
              ))}
              {!low.length && <tr><td colSpan={4} className="text-slate-500">{tr("noLowStock")}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // ---------- all formulas (PT-03) ----------
  if (tab === "formulas") {
    return (
      <div className="max-w-5xl space-y-4">
        {header}
        <FormulaTable formulas={formulas} canManage={canManage} tr={tr} showShade />
        {canManage && <FormulaForm packSizes={[]} initial={{}} />}
      </div>
    );
  }

  // ---------- shade list (PT-01, PT-02) ----------
  // Search runs over every paint product; the cards are shown one page at a time.
  let allShades = listShades(db, user);
  if (q.trim()) {
    const packs = allShades.flatMap((s) => s.packs);
    const hits = new Set(rankProducts(packs, q, packs.length).map((p) => p.id));
    allShades = allShades.filter((s) => s.packs.some((p) => hits.has(p.id)));
  }
  const SHADE_PAGE = 60;
  const shadePages = Math.max(1, Math.ceil(allShades.length / SHADE_PAGE));
  const shadePage = Math.min(shadePages, Math.max(1, Number(typeof sp.page === "string" ? sp.page : "1") || 1));
  const shades = allShades.slice((shadePage - 1) * SHADE_PAGE, shadePage * SHADE_PAGE);
  const accPage = Number(typeof sp.apage === "string" ? sp.apage : "1") || 1;
  const othersPage = listProductsPage(db, user, { section: "paint", withoutShade: true, page: accPage });
  const others = othersPage.items;
  const paintsHref = (extra: Record<string, string>) => `/paints?${new URLSearchParams({ tab: "shades", ...(q && { q }), ...extra })}`;
  return (
    <div className="max-w-6xl space-y-4">
      {header}
      <form className="flex gap-2">
        <input type="hidden" name="tab" value="shades" />
        <input name="q" defaultValue={q} className="input-search" placeholder={tr("paintSearchPlaceholder")} />
        <button className="btn-primary">{tr("search")}</button>
      </form>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shades.map((s) => (
          <Link key={s.key} href={`/paints?shade=${encodeURIComponent(s.key)}`} className="card !p-3 flex gap-3 hover:shadow-md hover:border-rose-600">
            <Swatch color={s.shade_color} big />
            <div className="min-w-0 flex-1">
              <div className="font-bold leading-tight">{s.shade_name || s.shade_code}</div>
              <div className="text-xs text-slate-600">{[s.brand, s.shade_code, s.finish].filter(Boolean).join(" · ")}</div>
              <div className="mt-1 flex flex-wrap gap-1">
                {s.packs.map((p) => (
                  <span key={p.id} className={`text-xs rounded px-1.5 py-0.5 ${p.quantity <= 0 ? "bg-red-100 text-red-700" : "bg-slate-100"}`}>
                    {p.size || p.unit}: {p.quantity}
                  </span>
                ))}
              </div>
            </div>
          </Link>
        ))}
        {!shades.length && <div className="text-slate-500">{tr("noProduct")}</div>}
      </div>
      <Pager page={shadePage} pages={shadePages} total={allShades.length} pageSize={SHADE_PAGE} shown={shades.length}
        href={(n) => paintsHref({ ...(n > 1 && { page: String(n) }), ...(accPage > 1 && { apage: String(accPage) }) })} tr={tr} />
      {!q && others.length > 0 && (
        <div className="card">
          <h2 className="section-title mb-3"><Icon name="toolbox" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />{tr("paintAccessories")}</h2>
          <ul className="grid sm:grid-cols-2 gap-x-6 text-sm">
            {others.map((p) => (
              <li key={p.id} className="flex justify-between border-b py-1">
                <Link href={`/products/${p.id}`} className="link">{p.name}</Link>
                <span>{p.quantity} {p.unit} · <Rs v={p.sale_price} /></span>
              </li>
            ))}
          </ul>
          <Pager page={othersPage.page} pages={othersPage.pages} total={othersPage.total} pageSize={othersPage.pageSize} shown={others.length}
            href={(n) => paintsHref({ ...(shadePage > 1 && { page: String(shadePage) }), ...(n > 1 && { apage: String(n) }) })} tr={tr} />
        </div>
      )}
      {canManage && <Link href="/products/new?section=paint" className="btn-light inline-block"><Icon name="plus" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("addPaintProduct")}</Link>}
    </div>
  );
}

function Swatch({ color, big }: { color: string | null; big?: boolean }) {
  const size = big ? "w-14 h-14" : "w-5 h-5";
  return color
    ? <span className={`${size} shrink-0 rounded border border-slate-300 inline-block`} style={{ backgroundColor: color }} aria-hidden />
    : <span className={`${size} shrink-0 rounded border border-dashed border-slate-300 bg-slate-50 inline-flex items-center justify-center`} aria-hidden>{big ? <Icon name="palette" className="size-5 text-slate-400" /> : ""}</span>;
}

function FormulaTable({ formulas, canManage, tr, showShade }: {
  formulas: ReturnType<typeof listFormulas>; canManage: boolean; tr: ReturnType<typeof makeT>; showShade?: boolean;
}) {
  return (
    <div className="card !p-0 overflow-x-auto">
      <h2 className="section-title px-5 pt-4 pb-3"><Icon name="flask" className="me-2 inline size-[1.1em] align-[-0.2em] text-slate-400" />{tr("formulas")}</h2>
      <table className="table">
        <thead><tr>{showShade && <th>{tr("shade")}</th>}<th>{tr("packSize")}</th><th>{tr("base")}</th><th>{tr("formula")}</th><th>{tr("updated")}</th>{canManage && <th></th>}</tr></thead>
        <tbody>
          {formulas.map((f) => (
            <tr key={f.id}>
              {showShade && <td>{[f.brand, f.shade_name, f.shade_code].filter(Boolean).join(" · ")}</td>}
              <td>{f.pack_size || tr("anyPack")}</td>
              <td>{f.base}</td>
              <td className="whitespace-pre-wrap font-mono text-sm">{f.formula}{f.notes && <div className="text-xs text-slate-500 font-sans">{f.notes}</div>}</td>
              <td className="text-xs text-slate-500">{formatDateTime(f.updated_at)}<div>{f.user_name}</div></td>
              {canManage && <td><DeleteFormula id={f.id} /></td>}
            </tr>
          ))}
          {!formulas.length && <tr><td colSpan={6} className="text-slate-500">{tr("noFormulas")}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
