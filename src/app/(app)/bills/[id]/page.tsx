import { getShop } from "@/lib/services/shop-profile";
import { shopFull } from "@/lib/shop";
import { parseSection, SECTION_META } from "@/lib/sections";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { makeT, methodLabel } from "@/lib/i18n";
import { can } from "@/lib/permissions";
import { getSale, saleHistory, type SaleHistoryRow } from "@/lib/services/sales";
import { listReturnsForSale } from "@/lib/services/returns";
import { daysBetween, formatDateTime, localDate } from "@/lib/time";
import { Badge, Rs } from "@/components/ui";
import CancelBill from "./CancelBill";
import { ProfitButton, ProfitCover, WhenProfitShown } from "./ProfitCover";
import { Icon, type IconName } from "@/components/Icon";
import ShareBill from "@/components/ShareBill";
import { billText } from "@/lib/share";

/**
 * One bill, laid out like an invoice (owner's request, 16 Dec 2026): the bill number on top, a header with
 * customer / date / cashier / due date, the items table, a payment summary (paid, remaining, due date), the payment
 * history, the full edit and cancel record (who, when, why), and every action in one row. Cost and profit are shown to
 * whoever has product.view_cost (Owner and Cashier), but only after they press the eye button, because customers look
 * at this screen too (owner's request, 30 Dec 2026). Editing needs sale.edit (Owner and Cashier, reason required);
 * cancelling needs sale.cancel (Owner only).
 */
export default async function BillPage({ params, searchParams }: PageProps<"/bills/[id]">) {
  const user = await requireUser("sale.view");
  const tr = makeT(user.language);
  const db = getDb();
  const sale = getSale(db, user, Number((await params).id));
  if (!sale) notFound();
  const showCost = can(user.role, "product.view_cost");
  const returns = listReturnsForSale(db, user, sale.id);
  const history = saleHistory(db, user, sale.id);
  const money = history.filter((h) => h.kind === "sale_payment" || h.kind === "khata_payment" || h.kind === "return_cut");
  const record = history.filter((h) => h.kind === "edited_from" || h.kind === "edited_into" || h.kind === "edit_chain" || h.kind === "cancelled");

  const section = SECTION_META[parseSection(sale.section, "A")];
  const live = sale.status === "completed";
  const remaining = live ? sale.credit_amount - sale.credit_paid : 0;
  const paidLater = money.filter((h) => h.kind === "khata_payment").reduce((a, h) => a + h.amount, 0);
  const cutByReturn = money.filter((h) => h.kind === "return_cut").reduce((a, h) => a + h.amount, 0);
  const today = localDate();
  const lateDays = remaining > 0 && sale.due_date && sale.due_date < today ? daysBetween(sale.due_date, today) : 0;
  const pay: { label: string; tone: "green" | "amber" | "red" } | null = !live ? null
    : sale.credit_amount === 0 ? { label: tr("payFull"), tone: "green" }
    : remaining === 0 ? { label: tr("udhaarCleared"), tone: "green" }
    : sale.paid_amount > 0 ? { label: tr("payPartial"), tone: "amber" }
    : { label: tr("payCredit"), tone: "red" };
  const itemsProfit = sale.items.reduce((a, i) => a + (i.profit ?? 0), 0);
  const canEdit = live && can(user.role, "sale.edit") && returns.length === 0 && sale.credit_paid === 0;
  const canCollect = remaining > 0 && !sale.is_walkin && can(user.role, "khata.receive_payment");

  return (
    <div className="max-w-6xl space-y-4">
      <Link className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900" href="/bills">
        <Icon name="chevronRight" className="size-4 rotate-180 rtl:rotate-0" />{tr("billsAll")}
      </Link>

      {sale.editedFromNo && (await searchParams).edited === "1" && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800">
          <Icon name="checkCircle" className="size-4" />{tr("billEditedNote", { old: sale.editedFromNo, now: sale.bill_no })}
        </div>
      )}
      {sale.replacedBy && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <Icon name="alert" className="size-4" />{tr("billWasEdited")} <Link className="font-semibold underline" href={`/bills/${sale.replacedBy.id}`}>{sale.replacedBy.bill_no}</Link>
        </div>
      )}

      {/* Invoice header: number, status, total, and the four facts that tell two similar bills apart. */}
      <section className="card !p-0 overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4 px-6 py-5">
          <div className="min-w-0">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">{tr("invoiceLabel")}</div>
            <h1 className="mt-0.5 font-mono text-[2rem] font-bold leading-tight tracking-tight text-slate-900" dir="ltr">{sale.bill_no}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Badge color={section.badge}><Icon name={section.icon} className="size-3.5" />{tr(section.label)}</Badge>
              {live ? <Badge color="gray">{tr("completed")}</Badge> : <Badge color="red">{tr("cancelled")}</Badge>}
              {pay && <Badge color={pay.tone}>{pay.label}</Badge>}
              {sale.editedFromNo && <Badge color="blue"><Icon name="edit" className="size-3.5" />{tr("editOfBill")} {sale.editedFromNo}</Badge>}
            </div>
          </div>
          <div className="text-end">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">{tr("billTotalLabel")}</div>
            <Rs v={sale.total} className={`block text-[2rem] font-bold leading-tight ${live ? "text-slate-900" : "text-slate-400 line-through"}`} />
            {remaining > 0
              ? <div className="mt-1 text-sm font-semibold text-amber-700"><Rs v={remaining} /> {tr("remainingShort")}</div>
              : live && <div className="mt-1 text-sm font-semibold text-emerald-700">{tr("payFull")}</div>}
          </div>
        </div>
        <dl className="grid grid-cols-2 border-t border-slate-200 bg-slate-50/70 lg:grid-cols-4">
          <Fact icon="user" label={tr("customer")}>
            {sale.is_walkin ? <span>{sale.customer_name}</span> : <Link className="link" href={`/customers/${sale.customer_id}`}>{sale.customer_name}</Link>}
            <div className="text-xs font-normal text-slate-500" dir="ltr">{sale.customer_phone || tr("noPhone")}</div>
          </Fact>
          <Fact icon="calendar" label={tr("dateTime")}>{formatDateTime(sale.created_at)}</Fact>
          <Fact icon="user" label={tr("madeBy")}>{sale.user_name}</Fact>
          <Fact icon="clock" label={tr("dueDateLabel")}>
            {/* Owner's request (16 Dec 2026): a fully paid bill says "Paid" here instead of an empty due date. */}
            {live && remaining === 0 ? <span className="text-emerald-700">{tr("paidWord")}</span>
              : remaining > 0 && sale.due_date ? <span dir="ltr">{sale.due_date}</span> : <span className="text-slate-400">—</span>}
            {lateDays > 0 && <div className="mt-0.5"><Badge color="red">{tr("overdueBadge", { n: lateDays })}</Badge></div>}
          </Fact>
        </dl>
        {/* Actions: send / print first, then the money and change actions. */}
        <div className="no-print flex flex-wrap items-center gap-2 border-t border-slate-200 px-6 py-3">
          <ShareBill phone={sale.customer_phone} receiptHref={`/receipt/${sale.id}`} pdfHref={`/api/bill-pdf/${sale.id}`} text={billText({
            bill_no: sale.bill_no, date: formatDateTime(sale.created_at), customer_name: sale.customer_name,
            total: sale.total, discount: sale.discount, paid: sale.paid_amount + sale.credit_paid,
            remaining, due_date: sale.due_date, cancelled: !live,
            items: sale.items.map((i) => ({ name: i.product_name, qty: i.quantity, unit: i.unit, total: i.line_total })),
          }, shopFull(getShop(getDb())))} />
          <span className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" />
          {canCollect && <Link className="btn-success" href={`/customers/${sale.customer_id}#collect`}><Icon name="banknote" className="size-4" />{tr("receivePaymentBtn")}</Link>}
          {live && can(user.role, "sale.return") && (
            <Link className="btn-light" href={`/bills/${sale.id}/return`}><Icon name="undo" className="size-4" />{tr("returnExchange")}</Link>
          )}
          {canEdit && <Link className="btn-light" href={`/sale?edit=${sale.id}`}><Icon name="edit" className="size-4" />{tr("editBill")}</Link>}
        </div>
      </section>

      <ProfitCover key={sale.id}>
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          {/* Items */}
          <section className="card !p-0 overflow-hidden">
            <div className="flex items-center justify-between px-5 pt-4 pb-3">
              <h2 className="section-title">{tr("product")}</h2>
              <div className="flex items-center gap-2">
                {showCost && <ProfitButton />}
                <span className="text-sm text-slate-500">{tr("itemsN", { n: sale.items.length })}</span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="table whitespace-nowrap">
                <thead>
                  <tr>
                    <th className="w-10">#</th><th>{tr("product")}</th><th className="text-end">{tr("qty")}</th>
                    <th className="text-end">{tr("unitPrice")}</th><th className="text-end">{tr("total")}</th>
                    {showCost && <WhenProfitShown><th className="text-end">{tr("cost")}</th><th className="text-end">{tr("profit")}</th></WhenProfitShown>}
                  </tr>
                </thead>
                <tbody>
                  {sale.items.map((i, n) => (
                    <tr key={i.id}>
                      <td className="text-slate-400 tabular-nums">{n + 1}</td>
                      <td className="whitespace-normal font-medium text-slate-900">
                        {i.product_name}
                        {i.mix_note && <div className="text-xs font-normal text-rose-800 whitespace-pre-wrap"><Icon name="palette" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{i.mix_note}</div>}
                      </td>
                      <td className="text-end tabular-nums">{i.quantity} <span className="text-slate-500">{i.unit}</span></td>
                      <td className="text-end"><Rs v={i.sale_price} /></td>
                      <td className="text-end font-semibold text-slate-900"><Rs v={i.line_total} /></td>
                      {showCost && <WhenProfitShown><td className="text-end text-slate-500"><Rs v={Math.round((i.cost_price ?? 0) * i.quantity)} /></td><td className={`text-end ${(i.profit ?? 0) < 0 ? "text-red-700" : "text-emerald-700"}`}><Rs v={i.profit ?? 0} /></td></WhenProfitShown>}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="text-sm"><td colSpan={4} className="text-end font-normal text-slate-500">{tr("subtotal")}</td><td className="text-end"><Rs v={sale.subtotal} /></td>{showCost && <WhenProfitShown><td colSpan={2} /></WhenProfitShown>}</tr>
                  {sale.discount > 0 && <tr className="text-sm"><td colSpan={4} className="text-end font-normal text-slate-500">{tr("discount")}</td><td className="text-end text-red-700">−<Rs v={sale.discount} /></td>{showCost && <WhenProfitShown><td colSpan={2} /></WhenProfitShown>}</tr>}
                  <tr><td colSpan={4} className="text-end">{tr("total")}</td><td className="text-end text-base"><Rs v={sale.total} /></td>{showCost && <WhenProfitShown><td colSpan={2} /></WhenProfitShown>}</tr>
                </tfoot>
              </table>
            </div>
          </section>

          {/* Payment history */}
          <section className="card !p-0 overflow-hidden">
            <h2 className="section-title px-5 pt-4 pb-3">{tr("paymentHistory")}</h2>
            {money.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-slate-500">{tr("histNoPayment")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="table whitespace-nowrap">
                  <thead><tr><th>{tr("date")}</th><th>{tr("reason")}</th><th>{tr("method")}</th><th>{tr("by")}</th><th className="text-end">{tr("paidCol")}</th></tr></thead>
                  <tbody>
                    {money.map((h, k) => (
                      <tr key={k}>
                        <td className="text-sm text-slate-600">{formatDateTime(h.at)}</td>
                        <td className="whitespace-normal">
                          {h.kind === "sale_payment" ? tr("paidAtCounter") : h.kind === "khata_payment" ? tr("histKhata") : tr("histReturnCut", { no: h.ref ?? "" })}
                          {h.note && <div className="text-xs text-slate-500">{h.note}</div>}
                        </td>
                        <td className="text-sm">{h.method ? methodLabel(tr, h.method) : "—"}</td>
                        <td className="text-sm">{h.by ?? "—"}</td>
                        <td className={`text-end font-semibold ${h.kind === "return_cut" ? "text-slate-600" : "text-emerald-700"}`}><Rs v={h.amount} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {returns.length > 0 && (
            <section className="card !p-0 overflow-hidden">
              <h2 className="section-title px-5 pt-4 pb-3">{tr("returnsOnBill")}</h2>
              <div className="overflow-x-auto">
                <table className="table">
                  <thead><tr><th>{tr("date")}</th><th>{tr("product")}</th><th className="text-end">{tr("returnValue")}</th><th className="text-end">{tr("udhaarCut")}</th><th className="text-end">{tr("refundToCustomer")}</th><th>{tr("reason")}</th></tr></thead>
                  <tbody>
                    {returns.map((r) => (
                      <tr key={r.id}>
                        <td><b>{r.return_no}</b><div className="text-xs text-slate-500">{formatDateTime(r.created_at)} · {r.user_name}</div></td>
                        <td className="text-sm">
                          {r.items.map((i, k) => <div key={k}>{i.product_name} × {i.quantity} {i.unit}</div>)}
                          {r.exchange_sale_id && <div className="text-xs"><Icon name="refresh" className="me-1.5 inline size-[1.05em] align-[-0.15em]" />{tr("newBill")}: <Link className="link" href={`/bills/${r.exchange_sale_id}`}>{r.exchange_bill_no}</Link></div>}
                        </td>
                        <td className="text-end"><Rs v={r.total} /></td>
                        <td className="text-end"><Rs v={r.udhaar_adjusted} /></td>
                        <td className="text-end"><Rs v={r.refund_amount} />{r.refund_method && <div className="text-xs text-slate-500">{methodLabel(tr, r.refund_method)}</div>}</td>
                        <td className="text-sm">{r.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>

        <div className="min-w-0 space-y-4">
          {/* Payment summary */}
          <section className="card">
            <h2 className="section-title mb-3">{tr("paymentSummary")}</h2>
            <dl className="space-y-2 text-sm">
              <Row label={tr("billTotalLabel")}><Rs v={sale.total} className="font-semibold text-slate-900" /></Row>
              <Row label={tr("paidAtCounter")}><Rs v={sale.paid_amount} /></Row>
              {sale.payments.length > 1 && sale.payments.map((p, i) => (
                <Row key={i} label={<span className="ps-3 text-slate-500">{methodLabel(tr, p.method)}</span>}><Rs v={p.amount} className="text-slate-500" /></Row>
              ))}
              {sale.payments.length === 1 && <div className="-mt-1 text-end text-xs text-slate-500">{methodLabel(tr, sale.payments[0].method)}</div>}
              {sale.change_given > 0 && <Row label={tr("changeGiven")}><Rs v={sale.change_given} className="text-slate-500" /></Row>}
              {sale.credit_amount > 0 && (
                <>
                  <Row label={tr("udhaarOnBill")}><Rs v={sale.credit_amount} /></Row>
                  {paidLater > 0 && <Row label={tr("paidLaterKhata")}><span className="text-emerald-700">−<Rs v={paidLater} /></span></Row>}
                  {cutByReturn > 0 && <Row label={tr("lessByReturn")}><span className="text-slate-600">−<Rs v={cutByReturn} /></span></Row>}
                </>
              )}
            </dl>
            {sale.returned > 0 && (
              <dl className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-sm" data-testid="after-return">
                <Row label={tr("returnedGoods")}><span className="text-slate-600">−<Rs v={sale.returned} /></span></Row>
                <Row label={<b className="text-slate-900">{tr("saleAfterReturn")}</b>}><Rs v={sale.netTotal} className="text-base font-bold text-slate-900" /></Row>
              </dl>
            )}
            <div className={`mt-3 flex items-center justify-between rounded-lg px-3 py-2.5 ${remaining > 0 ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-900"}`}>
              <span className="font-semibold">{tr("remainingCol")}</span>
              <Rs v={remaining} className="text-lg font-bold" />
            </div>
            {sale.credit_amount > 0 && sale.due_date && (
              <div className="mt-2 flex items-center justify-between text-sm">
                <span className="text-slate-500">{tr("dueDateLabel")}</span>
                <span className={`font-medium ${lateDays > 0 ? "text-red-700" : "text-slate-900"}`} dir="ltr">{sale.due_date}</span>
              </div>
            )}
          </section>

          {/* Profit: only for logins with product.view_cost; getSale leaves cost and profit out for the rest. */}
          {showCost && sale.profit !== undefined && (
            <WhenProfitShown>
            <section className="card">
              <h2 className="section-title mb-1">{tr("profitPanel")}</h2>
              <p className="mb-3 text-xs text-slate-500">{tr("notOnReceipt")}</p>
              <dl className="space-y-2 text-sm">
                <Row label={tr("itemsProfit")}><Rs v={itemsProfit} /></Row>
                {sale.discount > 0 && <Row label={tr("discount")}><span className="text-red-700">−<Rs v={sale.discount} /></span></Row>}
                {sale.returned > 0 ? (
                  <>
                    <Row label={tr("profitAfterDiscount")}><Rs v={sale.profit} /></Row>
                    <Row label={tr("profitOnReturned")}><span className="text-red-700">−<Rs v={sale.returned - (sale.returnedCost ?? 0)} /></span></Row>
                    <Row label={<b className="text-slate-900">{tr("profitAfterReturns")}</b>}><Rs v={sale.profitAfterReturns ?? 0} className={`text-base font-bold ${(sale.profitAfterReturns ?? 0) < 0 ? "text-red-700" : "text-emerald-700"}`} /></Row>
                    {sale.marginAfterReturns != null && <Row label={tr("marginPct")}><span className="tabular-nums">{sale.marginAfterReturns}%</span></Row>}
                  </>
                ) : (
                  <>
                    <Row label={<b className="text-slate-900">{tr("profitAfterDiscount")}</b>}><Rs v={sale.profit} className={`text-base font-bold ${sale.profit < 0 ? "text-red-700" : "text-emerald-700"}`} /></Row>
                    {sale.total > 0 && <Row label={tr("marginPct")}><span className="tabular-nums">{Math.round((sale.profit / sale.total) * 1000) / 10}%</span></Row>}
                  </>
                )}
              </dl>
            </section>
            </WhenProfitShown>
          )}

          {/* Edit and cancel record */}
          <section className="card">
            <h2 className="section-title mb-3">{tr("recordTitle")}</h2>
            {record.length === 0 ? <p className="text-sm text-slate-500">{tr("recordNone")}</p> : (
              <ol className="space-y-3">
                {record.map((h, k) => <RecordItem key={k} h={h} tr={tr} />)}
              </ol>
            )}
            {live && can(user.role, "sale.cancel") && <div className="no-print mt-4 border-t border-slate-100 pt-3"><CancelBill saleId={sale.id} /></div>}
          </section>
        </div>
      </div>
      </ProfitCover>
    </div>
  );
}

function Fact({ icon, label, children }: { icon: IconName; label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 border-slate-200 px-6 py-3.5 [&:not(:first-child)]:border-s max-lg:[&:nth-child(3)]:border-s-0 max-lg:[&:nth-child(n+3)]:border-t">
      <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-500"><Icon name={icon} className="size-3.5" />{label}</dt>
      <dd className="mt-1 truncate font-semibold text-slate-900">{children}</dd>
    </div>
  );
}

function Row({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return <div className="flex items-baseline justify-between gap-3"><dt className="text-slate-600">{label}</dt><dd className="text-end">{children}</dd></div>;
}

function RecordItem({ h, tr }: { h: SaleHistoryRow; tr: ReturnType<typeof makeT> }) {
  const tone = h.kind === "cancelled" ? "bg-red-500" : "bg-brand-500";
  const title = h.kind === "edited_from" ? tr("histEditedFrom", { no: h.ref ?? "" })
    : h.kind === "edited_into" ? tr("histEditedInto", { no: h.ref ?? "" })
    : h.kind === "edit_chain" ? tr("histEditChain", { no: h.ref ?? "" }) : tr("histCancelled");
  return (
    <li className="flex gap-3">
      <span className={`mt-1.5 size-2 shrink-0 rounded-full ${tone}`} />
      <div className="min-w-0 text-sm">
        <div className="font-semibold text-slate-900">
          {h.refId ? <Link className="link" href={`/bills/${h.refId}`}>{title}</Link> : title}
        </div>
        <div className="text-xs text-slate-500">{formatDateTime(h.at)}{h.by ? ` · ${h.by}` : ""}</div>
        {h.note && <div className="mt-1 rounded-md bg-slate-50 px-2 py-1 text-slate-700">{tr("reason")}: {h.note.replace(/^Edit:\s*/, "")}</div>}
      </div>
    </li>
  );
}
