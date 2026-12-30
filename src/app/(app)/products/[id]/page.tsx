import { SECTION_META } from "@/lib/sections";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { productRates } from "@/lib/services/rates";
import { getProduct, listCategories, listUnits, PAINT_FINISHES, PAINT_TYPES, stockHistory } from "@/lib/services/products";
import { formatDateTime } from "@/lib/time";
import { makeT, type LabelKey } from "@/lib/i18n";
import { Badge, Rs } from "@/components/ui";
import ProductForm from "../ProductForm";
import { ActiveToggle, AdjustStockForm, ProductPhoto } from "./ProductActions";
import { Icon } from "@/components/Icon";


export default async function ProductPage({ params, searchParams }: PageProps<"/products/[id]">) {
  const user = await requireUser("stock.browse");
  const tr = makeT(user.language);
  const id = Number((await params).id);
  const edit = (await searchParams).edit === "1";
  const db = getDb();
  const p = getProduct(db, user, id);
  if (!p) notFound();
  const manage = can(user.role, "product.manage");
  const history = stockHistory(db, user, id);
  const money = (paisa: number) => (paisa / 100).toString();
  const rates = productRates(db, id);

  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="page-title !mb-0">{p.name}</h1>
        {!p.active && <Badge color="red">{tr("inactive")}</Badge>}
        <Badge color={SECTION_META[p.section].badge}><Icon name={SECTION_META[p.section].icon} className="size-3.5" />{tr(SECTION_META[p.section].label)}</Badge>
        {p.is_dummy ? <Badge>{tr("dummy")}</Badge> : null}
        {can(user.role, "label.print") && !edit && <a href={`/labels?product=${p.id}`} className="btn-light ms-auto">{tr("printLabels")}</a>}
        {can(user.role, "activity.view") && !edit && <a href={`/activity?target=product:${p.id}`} className="btn-light"><Icon name="clock" className="size-4" />{tr("actSeeRecord")}</a>}
        {manage && !edit && <a href={`?edit=1`} className="btn-light"><Icon name="edit" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("edit")}</a>}
      </div>

      {edit && manage ? (
        <ProductForm
          categories={listCategories(db)} units={listUnits(db)} paintTypes={PAINT_TYPES} finishes={PAINT_FINISHES}
          initial={{
            id: p.id, name: p.name, code: p.code, barcode: p.barcode ?? "", brand: p.brand ?? "", size: p.size ?? "", category: p.category, unit: p.unit,
            purchasePrice: money(p.purchase_price ?? 0), salePrice: money(p.sale_price), reorderLevel: String(p.reorder_level),
            rateContractor: rates.contractor !== undefined ? money(rates.contractor) : "",
            rateShopkeeper: rates.shopkeeper !== undefined ? money(rates.shopkeeper) : "",
            rateRegular: rates.regular !== undefined ? money(rates.regular) : "",
            section: p.section, paintType: p.paint_type ?? "", shadeName: p.shade_name ?? "", shadeCode: p.shade_code ?? "",
            shadeColor: p.shade_color ?? "", finish: p.finish ?? "", base: p.base ?? "", batchNo: p.batch_no ?? "", expiryDate: p.expiry_date ?? "",
          }}
        />
      ) : (
        <div className="card grid sm:grid-cols-4 gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small picture kept by the shop */}
          {p.photo_url && !manage && <img src={p.photo_url} alt="" className="size-32 rounded-xl object-cover sm:row-span-2" />}
          {manage && <div className="sm:col-span-4"><ProductPhoto id={p.id} photo={p.photo_url} /></div>}
          <Field label={tr("code")} value={p.code} />
          <Field label={tr("pfBarcode")} value={p.barcode ?? "-"} />
          <Field label={tr("category")} value={p.category} />
          {p.brand && <Field label={tr("brand")} value={p.brand} />}
          {p.size && <Field label={tr("size")} value={p.size} />}
          {p.section === "paint" && (p.shade_name || p.shade_code) && (
            <Field label={tr("shade")} value={<span className="inline-flex items-center gap-2">
              {p.shade_color && <span className="w-5 h-5 rounded border inline-block" style={{ backgroundColor: p.shade_color }} />}
              {[p.shade_name, p.shade_code].filter(Boolean).join(" · ")}
            </span>} />
          )}
          {p.section === "paint" && p.paint_type && <Field label={tr("paintType")} value={tr(`pt_${p.paint_type.replace(/[^a-z]/g, "_")}` as LabelKey)} />}
          {p.section === "paint" && p.finish && <Field label={tr("finish")} value={p.finish} />}
          {p.section === "paint" && p.base && <Field label={tr("base")} value={p.base} />}
          {p.section === "paint" && p.batch_no && <Field label={tr("batchNo")} value={p.batch_no} />}
          {p.section === "paint" && p.expiry_date && <Field label={tr("expiry")} value={p.expiry_date} />}
          <Field label={tr("stock")} value={<span className={p.quantity <= p.reorder_level ? "text-red-600" : ""}>{p.quantity} {p.unit}</span>} />
          <Field label={tr("reorderShort")} value={String(p.reorder_level)} />
          <Field label={tr("salePrice")} value={<Rs v={p.sale_price} />} />
          {rates.contractor !== undefined && <Field label={tr("rate_contractor")} value={<Rs v={rates.contractor} />} />}
          {rates.shopkeeper !== undefined && <Field label={tr("rate_shopkeeper")} value={<Rs v={rates.shopkeeper} />} />}
          {rates.regular !== undefined && <Field label={tr("rate_regular")} value={<Rs v={rates.regular} />} />}
          {p.purchase_price !== undefined && <Field label={tr("purchasePrice")} value={<Rs v={p.purchase_price} />} />}
        </div>
      )}

      {manage && (
        <div className="grid sm:grid-cols-2 gap-4">
          {can(user.role, "stock.adjust") && <AdjustStockForm productId={p.id} />}
          <div className="card">
            <h2 className="section-title mb-3">{tr("onOffTitle")}</h2>
            <p className="text-sm text-slate-600 mb-3">{tr("onOffInfo")}</p>
            <ActiveToggle id={p.id} active={!!p.active} />
          </div>
        </div>
      )}

      <div className="card !p-0 overflow-x-auto">
        <h2 className="section-title px-5 pt-4 pb-3">{tr("stockHistory")}</h2>
        <table className="table">
          <thead><tr><th>{tr("date")}</th><th>{tr("type")}</th><th className="text-end">+/−</th><th className="text-end">{tr("balance")}</th><th>{tr("refReason")}</th><th>{tr("user")}</th></tr></thead>
          <tbody>
            {history.map((m) => (
              <tr key={m.id}>
                <td className="text-sm">{formatDateTime(m.created_at)}</td>
                <td>{tr(`mv_${m.type}` as LabelKey)}</td>
                <td className={`text-end font-semibold ${m.qty_change < 0 ? "text-red-600" : "text-green-700"}`}>{m.qty_change > 0 ? "+" : ""}{m.qty_change}</td>
                <td className="text-end">{m.balance_after}</td>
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
  return <div><div className="text-sm text-slate-500">{label}</div><div className="font-semibold">{value}</div></div>;
}
