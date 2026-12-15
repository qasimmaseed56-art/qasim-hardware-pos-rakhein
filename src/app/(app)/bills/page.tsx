import { Icon } from "@/components/Icon";
import { parseSection, SECTION_META, SECTIONS } from "@/lib/sections";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { listSales, SALE_LIST_LIMIT, type SaleListFilter } from "@/lib/services/sales";
import { formatDateTime } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import LiveSearch from "@/components/LiveSearch";

export default async function BillsPage({ searchParams }: PageProps<"/bills">) {
  const user = await requireUser("sale.view");
  const tr = makeT(user.language);
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const q = str("q");
  const from = str("from");
  const to = str("to");
  const db = getDb();
  // Filters that the report totals link to (new SRS FR-36: click a total to see its bills).
  const filter: SaleListFilter = {
    q, from: from || undefined, to: to || undefined,
    section: parseSection(str("section"), undefined),
    status: str("status") === "cancelled" ? "cancelled" : str("status") === "completed" ? "completed" : undefined,
    udhaar: str("udhaar") === "1", discount: str("discount") === "1",
    userId: Number(str("user")) || undefined, productId: Number(str("product")) || undefined,
  };
  const rows = listSales(db, user, filter);
  const userName = filter.userId ? (db.prepare("SELECT name FROM users WHERE id = ?").get(filter.userId) as { name: string } | undefined)?.name : undefined;
  const productName = filter.productId ? (db.prepare("SELECT name FROM products WHERE id = ?").get(filter.productId) as { name: string } | undefined)?.name : undefined;
  const chips = [
    filter.status === "cancelled" && tr("cancelled"),
    filter.status === "completed" && tr("billsCompleted"),
    filter.udhaar && tr("udhaar"),
    filter.discount && tr("discount"),
    userName && userName,
    productName && productName,
  ].filter(Boolean) as string[];
  const done = rows.filter((r) => r.status === "completed");
  const sum = (f: (r: (typeof rows)[number]) => number) => done.reduce((a, r) => a + f(r), 0);
  return (
    <div className="max-w-6xl">
      <h1 className="page-title">{tr("billHistory")}</h1>
      {/* Each section's bills on its own tab; other filters stay. */}
      <div className="seg mb-4">
        {([undefined, ...SECTIONS] as const).map((s) => {
          const qs = new URLSearchParams();
          for (const k of ["q", "from", "to", "status", "udhaar", "discount", "user", "product"]) if (str(k)) qs.set(k, str(k));
          if (s) qs.set("section", s);
          return (
            <Link key={s ?? "all"} href={`/bills?${qs}`}
              className="seg-item" data-active={filter.section === s}>
              {s ? <><Icon name={SECTION_META[s].icon} className={`size-4 ${SECTION_META[s].accent}`} />{tr(SECTION_META[s].label)}</> : <><Icon name="store" className="size-4 text-slate-400" />{tr("allSections")}</>}
            </Link>
          );
        })}
      </div>
      <form className="flex flex-wrap gap-2 mb-4">
        <LiveSearch placeholder={tr("billSearchPh")} className="input-search !w-72" />
        <input type="date" name="from" defaultValue={from} className="input !w-44" aria-label={tr("from")} />
        <input type="date" name="to" defaultValue={to} className="input !w-44" aria-label={tr("to")} />
        {(["section", "status", "udhaar", "discount", "user", "product"] as const).map((k) => str(k) && <input key={k} type="hidden" name={k} value={str(k)} />)}
        <button className="btn-primary">{tr("search")}</button>
      </form>
      {rows.length >= SALE_LIST_LIMIT && <p className="mb-2 text-sm text-amber-700">{tr("tooManyBills", { n: SALE_LIST_LIMIT })}</p>}
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-3 text-sm">
          <span className="text-slate-600">{tr("filteredBy")}:</span>
          {chips.map((c) => <span key={c} className="rounded-full bg-brand-50 border border-brand-200 px-2 py-0.5">{c}</span>)}
          <Link className="link" href={`/bills?${new URLSearchParams({ ...(from && { from }), ...(to && { to }) })}`}>{tr("clearFilter")}</Link>
        </div>
      )}
      <div className="card !p-0 overflow-x-auto">
        <table className="table">
          <thead><tr><th>{tr("billNo")}</th><th>{tr("date")}</th><th>{tr("customer")}</th><th className="text-end">{tr("subtotal")}</th><th className="text-end">{tr("discount")}</th><th className="text-end">{tr("total")}</th><th>{tr("status")}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td><Link className="text-brand-700 font-semibold underline" href={`/bills/${r.id}`}>{r.bill_no}</Link></td>
                <td className="text-sm">{formatDateTime(r.created_at)}</td>
                <td>{r.customer_name}<span className="ms-1.5 inline-block align-[-0.15em]" title={tr(SECTION_META[r.section]?.label ?? "sectionA")}><Icon name={SECTION_META[r.section]?.icon ?? "wrench"} className={`size-3.5 ${SECTION_META[r.section]?.accent ?? ""}`} /></span></td>
                <td className="text-end"><Rs v={r.subtotal} /></td>
                <td className="text-end"><Rs v={r.discount} /></td>
                <td className="text-end font-semibold"><Rs v={r.total} /></td>
                <td>
                  {r.status === "cancelled" ? <Badge color="red">{tr("cancelled")}</Badge> : r.credit_amount > 0 ? <Badge color="amber">{tr("udhaar")}</Badge> : <Badge color="green">{tr("paid")}</Badge>}
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className="text-slate-500">{tr("noBills")}</td></tr>}
          </tbody>
          {done.length > 0 && (
            <tfoot>
              <tr className="font-bold border-t-2">
                <td colSpan={3}>{tr("totalOfBills", { n: done.length })}</td>
                <td className="text-end"><Rs v={sum((r) => r.subtotal)} /></td>
                <td className="text-end"><Rs v={sum((r) => r.discount)} /></td>
                <td className="text-end"><Rs v={sum((r) => r.total)} /></td>
                <td className="text-xs font-normal">{sum((r) => r.credit_amount) > 0 && <>{tr("udhaar")}: <Rs v={sum((r) => r.credit_amount)} /></>}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
