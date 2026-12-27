import { parseSection, SECTION_META } from "@/lib/sections";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { formatRs } from "@/lib/money";
import { getShop } from "@/lib/services/shop-profile";
import { getQuotation } from "@/lib/services/quotations";
import { formatDateTime } from "@/lib/time";
import { makeT } from "@/lib/i18n";
import PrintButtons from "../../receipt/[id]/PrintButtons";

// New SRS FR-22: printable quotation (A4 / A5). Shows only prices for the customer, never cost or profit.
export default async function QuotationPrint({ params }: PageProps<"/quotation/[id]">) {
  const user = await requireUser("sale.view");
  const q = getQuotation(getDb(), user, Number((await params).id));
  if (!q) notFound();
  const shop = getShop(getDb());
  const tr = makeT(user.language);
  return (
    <div className="bg-white min-h-screen text-black">
      <style>{`@page { size: A4; margin: 12mm; }`}</style>
      <PrintButtons printLabel={tr("print")} closeLabel={tr("close")} />
      <div className="mx-auto max-w-[720px] p-6 text-[14px]">
        <div className="flex justify-between items-start border-b-2 border-black pb-3">
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- a small picture from this PC, printed as it is */}
            {shop.logo && <img src={shop.logo} alt="" className="max-h-[80px] max-w-[140px] object-contain" />}
            <div>
              <div className="text-2xl font-bold">{shop.name.toUpperCase()}</div>
              <div>{shop.sub && `${shop.sub.toUpperCase()} — `}{SECTION_META[parseSection(q.section, "A")].printName}</div>
              {shop.address && <div>{shop.address}</div>}
              {shop.phone && <div>Ph: {shop.phone}</div>}
            </div>
          </div>
          <div className="text-end">
            <div className="text-xl font-bold">QUOTATION / ESTIMATE</div>
            <div>No: <b>{q.quote_no}</b></div>
            <div>Date: {formatDateTime(q.created_at)}</div>
            <div>Valid until: <b>{q.valid_until}</b></div>
          </div>
        </div>
        <div className="mt-3">
          <div>Customer: <b>{q.customer_name ?? "-"}</b>{q.customer_phone ? ` · ${q.customer_phone}` : ""}</div>
        </div>
        {q.status !== "open" && <div className="mt-2 font-bold text-center">*** {q.status === "converted" ? `BILL MADE: ${q.bill_no}` : "CANCELLED"} ***</div>}
        <table className="w-full mt-4 border-collapse">
          <thead>
            <tr className="border-b border-black text-left">
              <th className="py-1 w-8">#</th><th>Item</th><th className="text-end">Qty</th><th className="text-end">Rate</th><th className="text-end">Amount</th>
            </tr>
          </thead>
          <tbody>
            {q.items.map((i, k) => (
              <tr key={i.id} className="border-b border-gray-300 align-top">
                <td className="py-1">{k + 1}</td>
                <td>{i.product_name}{i.mix_note && <div className="text-[12px]">Mix: {i.mix_note}</div>}</td>
                <td className="text-end whitespace-nowrap">{i.quantity} {i.unit}</td>
                <td className="text-end whitespace-nowrap">{formatRs(i.price)}</td>
                <td className="text-end whitespace-nowrap">{formatRs(i.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 ms-auto w-64 space-y-1">
          <div className="flex justify-between"><span>Subtotal</span><span>{formatRs(q.subtotal)}</span></div>
          {q.discount > 0 && <div className="flex justify-between"><span>Discount</span><span>- {formatRs(q.discount)}</span></div>}
          <div className="flex justify-between text-lg font-bold border-t border-black pt-1"><span>TOTAL</span><span>{formatRs(q.total)}</span></div>
        </div>
        {q.notes && <div className="mt-4">Note: {q.notes}</div>}
        <div className="mt-8 text-[12px]">
          Ye sirf andaza (estimate) hai, bill nahi. Qeematein {q.valid_until} tak hain; stock maujood hone par.
          <br />This is an estimate, not a bill. Prices valid until {q.valid_until}, subject to stock.
        </div>
      </div>
    </div>
  );
}
