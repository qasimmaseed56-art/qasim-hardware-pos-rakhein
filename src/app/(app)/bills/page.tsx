import { getShop } from "@/lib/services/shop-profile";
import { shopFull } from "@/lib/shop";
import { Icon } from "@/components/Icon";
import { parseSection, SECTION_META, SECTIONS } from "@/lib/sections";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getDb } from "@/lib/db";
import { makeT } from "@/lib/i18n";
import { listSales, SALE_LIST_LIMIT, type SaleListFilter } from "@/lib/services/sales";
import { formatDateTime } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import LiveSearch from "@/components/LiveSearch";
import ShareBill from "@/components/ShareBill";
import { billText } from "@/lib/share";

// All bills in one place (owner's request, 15 Dec 2026): find any bill, see what was paid and what is still due,
// open it, print it, or send it to the customer on WhatsApp.
const PAY_TABS = [undefined, "paid", "partial", "credit", "due"] as const;
const PAY_LABEL = { paid: "payTabPaid", partial: "payTabPartial", credit: "payTabCredit", due: "payTabDue" } as const;

export default async function BillsPage({ searchParams }: PageProps<"/bills">) {
  const user = await requireUser("sale.view");
  const tr = makeT(user.language);
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const q = str("q");
  const from = str("from");
  const to = str("to");
  const db = getDb();
  const shop = shopFull(getShop(db));
  // Filters that the report totals link to (new SRS FR-36: click a total to see its bills).
  const filter: SaleListFilter = {
    q, from: from || undefined, to: to || undefined,
    section: parseSection(str("section"), undefined),
    status: str("status") === "cancelled" ? "cancelled" : str("status") === "completed" ? "completed" : undefined,
    udhaar: str("udhaar") === "1", discount: str("discount") === "1",
    userId: str("mine") === "1" ? user.id : Number(str("user")) || undefined, productId: Number(str("product")) || undefined,
    pay: (PAY_TABS as readonly (string | undefined)[]).includes(str("pay")) && str("pay") ? str("pay") as SaleListFilter["pay"] : undefined,
  };
  const rows = listSales(db, user, filter);
  const userName = filter.userId ? (db.prepare("SELECT name FROM users WHERE id = ?").get(filter.userId) as { name: string } | undefined)?.name : undefined;
  const productName = filter.productId ? (db.prepare("SELECT name FROM products WHERE id = ?").get(filter.productId) as { name: string } | undefined)?.name : undefined;
  const chips = [
    filter.status === "cancelled" && tr("cancelled"),
    filter.status === "completed" && tr("billsCompleted"),
    filter.udhaar && tr("udhaar"),
    filter.discount && tr("discount"),
    str("mine") === "1" ? tr("myBillsOnly") : userName && userName,
    productName && productName,
  ].filter(Boolean) as string[];
  const done = rows.filter((r) => r.status === "completed");
  const sum = (f: (r: (typeof rows)[number]) => number) => done.reduce((a, r) => a + f(r), 0);
  return (
    <div className="max-w-7xl">
      <h1 className="page-title">{tr("billsAll")}</h1>
      {!can(user.role, "sale.view_all") && <p className="-mt-3 mb-4 text-sm text-slate-500">{tr("cashierBillsHint")}</p>}
      {/* Each section's bills on its own tab; other filters stay. */}
      <div className="seg mb-4">
        {([undefined, ...SECTIONS] as const).map((s) => {
          const qs = new URLSearchParams();
          for (const k of ["q", "from", "to", "status", "udhaar", "discount", "user", "product", "pay", "mine"]) if (str(k)) qs.set(k, str(k));
          if (s) qs.set("section", s);
          return (
            <Link key={s ?? "all"} href={`/bills?${qs}`}
              className="seg-item" data-active={filter.section === s}>
              {s ? <><Icon name={SECTION_META[s].icon} className={`size-4 ${SECTION_META[s].accent}`} />{tr(SECTION_META[s].label)}</> : <><Icon name="store" className="size-4 text-slate-400" />{tr("allSections")}</>}
            </Link>
          );
        })}
      </div>
      {/* How the bill was paid */}
      <div className="mb-4 flex flex-wrap gap-1.5">
        {PAY_TABS.map((p) => {
          const qs = new URLSearchParams();
          for (const k of ["q", "from", "to", "section", "status", "udhaar", "discount", "user", "product", "mine"]) if (str(k)) qs.set(k, str(k));
          if (p) qs.set("pay", p);
          const active = filter.pay === p;
          return (
            <Link key={p ?? "all"} href={`/bills?${qs}`}
              className={`rounded-full border px-3 py-1 text-sm font-medium ${active ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
              {p ? tr(PAY_LABEL[p]) : tr("payTabAll")}
            </Link>
          );
        })}
      </div>
      <form className="flex flex-wrap gap-2 mb-4">
        <LiveSearch placeholder={tr("billSearchPh")} className="input-search !w-72" />
        <input type="date" name="from" defaultValue={from} className="input !w-44" aria-label={tr("from")} />
        <input type="date" name="to" defaultValue={to} className="input !w-44" aria-label={tr("to")} />
        {(["section", "status", "udhaar", "discount", "user", "product", "pay", "mine"] as const).map((k) => str(k) && <input key={k} type="hidden" name={k} value={str(k)} />)}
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
          <thead><tr><th>{tr("billNo")}</th><th>{tr("date")}</th><th>{tr("customer")}</th><th className="text-end">{tr("total")}</th><th className="text-end">{tr("paidCol")}</th><th className="text-end">{tr("remainingCol")}</th><th>{tr("status")}</th><th className="no-print">{tr("sendCol")}</th></tr></thead>
          <tbody>
            {rows.map((r) => {
              const remaining = r.status === "completed" ? r.credit_amount - r.credit_paid : 0;
              const paid = r.paid_amount + r.credit_paid;
              const text = billText({
                bill_no: r.bill_no, date: formatDateTime(r.created_at), customer_name: r.customer_name, total: r.total, discount: r.discount,
                paid, remaining, due_date: r.due_date, cancelled: r.status === "cancelled",
              }, shop);
              return (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap"><Link className="text-brand-700 font-semibold underline" href={`/bills/${r.id}`}>{r.bill_no}</Link></td>
                  <td className="whitespace-nowrap text-sm">{formatDateTime(r.created_at)}<div className="text-xs text-slate-400">{r.user_name}</div></td>
                  <td className="min-w-44">{r.customer_name}<span className="ms-1.5 inline-block align-[-0.15em]" title={tr(SECTION_META[r.section]?.label ?? "sectionA")}><Icon name={SECTION_META[r.section]?.icon ?? "wrench"} className={`size-3.5 ${SECTION_META[r.section]?.accent ?? ""}`} /></span>
                    {r.customer_phone && <div className="whitespace-nowrap text-xs text-slate-400" dir="ltr">{r.customer_phone}</div>}</td>
                  <td className="whitespace-nowrap text-end font-semibold"><Rs v={r.total} />{r.discount > 0 && <div className="text-xs font-normal text-slate-400">{tr("discount")} <Rs v={r.discount} /></div>}</td>
                  <td className="whitespace-nowrap text-end"><Rs v={paid} /></td>
                  <td className="whitespace-nowrap text-end">{remaining > 0 ? <span className="font-semibold text-amber-700"><Rs v={remaining} /></span> : <span className="text-slate-300">—</span>}</td>
                  <td>
                    {r.status === "cancelled" ? (r.replaced ? <Badge color="gray">{tr("editedBadge")}</Badge> : <Badge color="red">{tr("cancelled")}</Badge>)
                      : r.credit_amount === 0 ? <Badge color="green">{tr("paid")}</Badge>
                      : remaining === 0 ? <Badge color="green">{tr("udhaarCleared")}</Badge>
                      : r.paid_amount > 0 ? <Badge color="amber">{tr("payPartialShort")}</Badge>
                      : <Badge color="amber">{tr("udhaar")}</Badge>}
                  </td>
                  <td className="no-print whitespace-nowrap"><ShareBill compact text={text} phone={r.customer_phone} receiptHref={`/receipt/${r.id}`} /></td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={8} className="text-slate-500">{tr("noBills")}</td></tr>}
          </tbody>
          {done.length > 0 && (
            <tfoot>
              <tr className="font-bold border-t-2">
                <td colSpan={3}>{tr("totalOfBills", { n: done.length })}</td>
                <td className="whitespace-nowrap text-end"><Rs v={sum((r) => r.total)} /></td>
                <td className="whitespace-nowrap text-end"><Rs v={sum((r) => r.paid_amount + r.credit_paid)} /></td>
                <td className="whitespace-nowrap text-end text-amber-700"><Rs v={sum((r) => r.credit_amount - r.credit_paid)} /></td>
                <td colSpan={2}></td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
