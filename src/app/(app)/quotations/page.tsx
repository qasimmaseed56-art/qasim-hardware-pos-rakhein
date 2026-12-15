import { SECTION_META } from "@/lib/sections";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { listQuotations } from "@/lib/services/quotations";
import { formatDateTime } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import { CancelQuotation } from "./QuotationActions";
import { Icon } from "@/components/Icon";

// New SRS FR-22: all quotations; an open one becomes a bill in one click (with its quoted prices).
export default async function QuotationsPage({ searchParams }: PageProps<"/quotations">) {
  const user = await requireUser("sale.view");
  const tr = makeT(user.language);
  const sp = await searchParams;
  const status = sp.status === "open" || sp.status === "converted" || sp.status === "cancelled" ? sp.status : "";
  const q = typeof sp.q === "string" ? sp.q : "";
  const rows = listQuotations(getDb(), user, { status: status || undefined, q });
  const mayBill = can(user.role, "sale.create");
  const tab = (s: string, label: string) => (
    <Link href={`?status=${s}`} className="seg-item" data-active={status === s}>{label}</Link>
  );
  return (
    <div className="max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="page-title !mb-0 me-auto">{tr("quotations")}</h1>
        <div className="seg">{tab("", tr("all"))}{tab("open", tr("qs_open"))}{tab("converted", tr("qs_converted"))}{tab("cancelled", tr("qs_cancelled"))}</div>
      </div>
      <form className="flex gap-2">
        {status && <input type="hidden" name="status" value={status} />}
        <input name="q" defaultValue={q} className="input-search max-w-md" placeholder={tr("quoteSearch")} />
        <button className="btn-primary">{tr("search")}</button>
      </form>
      <p className="text-sm text-slate-600">{tr("quoteHowTo")}</p>
      <div className="card !p-0 overflow-x-auto">
        <table className="table">
          <thead><tr><th>{tr("quoteNo")}</th><th>{tr("date")}</th><th>{tr("customer")}</th><th className="text-end">{tr("total")}</th><th>{tr("status")}</th><th></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="font-semibold">{r.quote_no}<div className="mt-0.5 flex items-center gap-1 text-xs font-normal text-slate-500"><Icon name={SECTION_META[r.section].icon} className={`size-3.5 ${SECTION_META[r.section].accent}`} />{tr(SECTION_META[r.section].label)}</div></td>
                <td className="text-sm">{formatDateTime(r.created_at)}<div className="text-xs text-slate-500">{tr("validUntil", { date: r.valid_until })}</div></td>
                <td>{r.customer_name ?? "—"}<div className="text-xs text-slate-500">{r.customer_phone}</div></td>
                <td className="text-end"><Rs v={r.total} /><div className="text-xs text-slate-500">{tr("heldItems", { n: r.items_count })}</div></td>
                <td>
                  {r.status === "open" && (r.expired ? <Badge color="amber">{tr("qs_expired")}</Badge> : <Badge color="blue">{tr("qs_open")}</Badge>)}
                  {r.status === "converted" && <><Badge color="green">{tr("qs_converted")}</Badge>{r.sale_id && <div><Link className="text-xs link" href={`/bills/${r.sale_id}`}>{r.bill_no}</Link></div>}</>}
                  {r.status === "cancelled" && <Badge color="red">{tr("qs_cancelled")}</Badge>}
                </td>
                <td className="whitespace-nowrap space-x-2">
                  <a className="text-sm link" href={`/quotation/${r.id}`} target="_blank"><Icon name="printer" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("print")}</a>
                  {r.status === "open" && mayBill && <Link className="btn-success !py-1 !px-2 text-sm" href={`/sale?quote=${r.id}`}><Icon name="receipt" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("makeBill")}</Link>}
                  {r.status === "open" && mayBill && <CancelQuotation id={r.id} />}
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="text-slate-500">{tr("noQuotes")}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
