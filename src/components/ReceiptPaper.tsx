import { makeT, methodLabel } from "@/lib/i18n";
import { formatRs } from "@/lib/money";
import { parseSection, SECTION_META } from "@/lib/sections";
import type { SaleView } from "@/lib/services/sales";
import type { ShopView } from "@/lib/shop";
import { formatDateTime } from "@/lib/time";

export type ReceiptSale = Pick<SaleView, "section" | "bill_no" | "created_at" | "customer_name" | "status" | "subtotal" | "discount" | "total"
  | "change_given" | "credit_amount" | "due_date"> & {
    items: Pick<SaleView["items"][number], "id" | "product_name" | "quantity" | "unit" | "sale_price" | "line_total" | "mix_note">[];
    payments: { method: string; amount: number }[];
  };

/** The 80 mm receipt itself: on the receipt page, and as the example in Settings. The PDF (lib/receipt-pdf.ts) shows the same. */
export default function ReceiptPaper({ shop, sale, balance, now }: { shop: ShopView; sale: ReceiptSale; balance: number; now: string }) {
  const rule = <div className="border-t border-dashed border-black my-2" />;
  return (
    <div className="receipt mx-auto w-[300px] p-2 font-mono text-[12px] leading-tight text-black [overflow-wrap:anywhere]" dir="ltr" lang="en">
      <div className="text-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small picture from this PC, printed as it is */}
        {shop.logo && <img src={shop.logo} alt="" className="mx-auto mb-1 max-h-[72px] max-w-[180px] object-contain" />}
        <div className="text-[15px] font-bold">{shop.name.toUpperCase()}</div>
        {shop.sub && <div>{shop.sub.toUpperCase()}</div>}
        {shop.address && <div>{shop.address}</div>}
        {shop.phone && <div>Ph: {shop.phone}</div>}
        <div className="font-bold mt-1">{SECTION_META[parseSection(sale.section, "A")].printName}</div>
      </div>
      {rule}
      <div>Bill: {sale.bill_no}</div>
      <div>Date: {formatDateTime(sale.created_at)}</div>
      <div>Customer: {sale.customer_name}</div>
      {sale.status === "cancelled" && <div className="font-bold text-center my-1">*** CANCELLED ***</div>}
      {rule}
      {sale.items.map((i) => (
        <div key={i.id} className="mb-1">
          <div>{i.product_name}</div>
          <div className="flex justify-between"><span>{i.quantity} {i.unit} x {formatRs(i.sale_price)}</span><span>{formatRs(i.line_total)}</span></div>
          {i.mix_note && <div className="text-[11px] whitespace-pre-wrap">Mix: {i.mix_note}</div>}
        </div>
      ))}
      {rule}
      <div className="flex justify-between"><span>Subtotal</span><span>{formatRs(sale.subtotal)}</span></div>
      {sale.discount > 0 && <div className="flex justify-between"><span>Discount</span><span>-{formatRs(sale.discount)}</span></div>}
      <div className="flex justify-between font-bold text-[14px]"><span>TOTAL</span><span>{formatRs(sale.total)}</span></div>
      {sale.payments.map((p, i) => <div key={i} className="flex justify-between"><span>{methodLabel(makeT("en"), p.method)}</span><span>{formatRs(p.amount)}</span></div>)}
      {sale.change_given > 0 && <div className="flex justify-between"><span>Change</span><span>{formatRs(sale.change_given)}</span></div>}
      {sale.credit_amount > 0 && <div className="flex justify-between font-bold"><span>Udhaar (due {sale.due_date})</span><span>{formatRs(sale.credit_amount)}</span></div>}
      {balance > 0 && (
        <>
          {rule}
          <div className="flex justify-between font-bold"><span>Kul baqi udhaar</span><span>{formatRs(balance)}</span></div>
          <div className="text-[10px]">(Total udhaar till {formatDateTime(now)})</div>
        </>
      )}
      {rule}
      {sale.discount > 0 && <div className="text-center font-bold">Aap ko {formatRs(sale.discount)} discount mila!</div>}
      {shop.footer && <div className="text-center whitespace-pre-line">{shop.footer}</div>}
    </div>
  );
}
