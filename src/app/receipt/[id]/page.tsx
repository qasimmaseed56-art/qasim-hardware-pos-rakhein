import { parseSection, SECTION_META } from "@/lib/sections";
import { SHOP } from "@/lib/shop";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { formatRs } from "@/lib/money";
import { receiptData } from "@/lib/services/receipt";
import { formatDateTime } from "@/lib/time";
import { makeT, methodLabel } from "@/lib/i18n";
import PrintButtons from "./PrintButtons";

// 80 mm thermal receipt. Shows only what the customer may see: never purchase cost or profit.
export default async function ReceiptPage({ params, searchParams }: PageProps<"/receipt/[id]">) {
  const user = await requireUser("sale.view");
  const data = receiptData(getDb(), user, Number((await params).id));
  if (!data) notFound();
  const { sale, balance } = data;
  // Shown inside another screen (after "Complete Sale", or printed from a list): that screen has the buttons.
  const embed = !!(await searchParams).embed;
  const tr = makeT(user.language);
  return (
    <div className="bg-white min-h-screen">
      <style>{`@page { size: 80mm auto; margin: 3mm; } @media print { .receipt { width: 74mm; } }`}</style>
      {!embed && <PrintButtons printLabel={tr("print")} closeLabel={tr("close")} />}
      <div className="receipt mx-auto w-[300px] p-2 font-mono text-[12px] leading-tight text-black">
        <div className="text-center">
          <div className="text-[15px] font-bold">{SHOP.name.toUpperCase()}</div>
          <div>{SHOP.sub.toUpperCase()}</div>
          <div>Ph: {SHOP.phone}</div>
          <div className="font-bold mt-1">{SECTION_META[parseSection(sale.section, "A")].printName}</div>
        </div>
        <div className="border-t border-dashed border-black my-2" />
        <div>Bill: {sale.bill_no}</div>
        <div>Date: {formatDateTime(sale.created_at)}</div>
        <div>Customer: {sale.customer_name}</div>
        {sale.status === "cancelled" && <div className="font-bold text-center my-1">*** CANCELLED ***</div>}
        <div className="border-t border-dashed border-black my-2" />
        {sale.items.map((i) => (
          <div key={i.id} className="mb-1">
            <div>{i.product_name}</div>
            <div className="flex justify-between"><span>{i.quantity} {i.unit} x {formatRs(i.sale_price)}</span><span>{formatRs(i.line_total)}</span></div>
            {i.mix_note && <div className="text-[11px] whitespace-pre-wrap">Mix: {i.mix_note}</div>}
          </div>
        ))}
        <div className="border-t border-dashed border-black my-2" />
        <div className="flex justify-between"><span>Subtotal</span><span>{formatRs(sale.subtotal)}</span></div>
        {sale.discount > 0 && <div className="flex justify-between"><span>Discount</span><span>-{formatRs(sale.discount)}</span></div>}
        <div className="flex justify-between font-bold text-[14px]"><span>TOTAL</span><span>{formatRs(sale.total)}</span></div>
        {sale.payments.map((p, i) => <div key={i} className="flex justify-between"><span>{methodLabel(makeT("en"), p.method)}</span><span>{formatRs(p.amount)}</span></div>)}
        {sale.change_given > 0 && <div className="flex justify-between"><span>Change</span><span>{formatRs(sale.change_given)}</span></div>}
        {sale.credit_amount > 0 && <div className="flex justify-between font-bold"><span>Udhaar (due {sale.due_date})</span><span>{formatRs(sale.credit_amount)}</span></div>}
        {balance > 0 && (
          <>
            <div className="border-t border-dashed border-black my-2" />
            <div className="flex justify-between font-bold"><span>Kul baqi udhaar</span><span>{formatRs(balance)}</span></div>
            <div className="text-[10px]">(Total udhaar till {formatDateTime(new Date().toISOString())})</div>
          </>
        )}
        <div className="border-t border-dashed border-black my-2" />
        {sale.discount > 0 && <div className="text-center font-bold">Aap ko {formatRs(sale.discount)} discount mila!</div>}
        <div className="text-center">Shukriya! Dobara tashreef layein.</div>
      </div>
    </div>
  );
}
