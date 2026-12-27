import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { receiptData } from "@/lib/services/receipt";
import { makeT } from "@/lib/i18n";
import ReceiptPaper from "@/components/ReceiptPaper";
import PrintButtons from "./PrintButtons";

// 80 mm thermal receipt. Shows only what the customer may see: never purchase cost or profit.
export default async function ReceiptPage({ params, searchParams }: PageProps<"/receipt/[id]">) {
  const user = await requireUser("sale.view");
  const data = receiptData(getDb(), user, Number((await params).id));
  if (!data) notFound();
  // Shown inside another screen (after "Complete Sale", or printed from a list): that screen has the buttons.
  const embed = !!(await searchParams).embed;
  const tr = makeT(user.language);
  return (
    <div className="bg-white min-h-screen">
      <style>{`@page { size: 80mm auto; margin: 3mm; } @media print { .receipt { width: 74mm; } }`}</style>
      {!embed && <PrintButtons printLabel={tr("print")} closeLabel={tr("close")} />}
      <ReceiptPaper {...data} now={new Date().toISOString()} />
    </div>
  );
}
