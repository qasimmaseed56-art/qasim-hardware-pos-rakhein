"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createPurchaseAction } from "@/app/actions";
import { useT } from "@/components/I18n";
import { ErrorBox } from "@/components/ui";
import { methodLabel } from "@/lib/i18n";
import { toPaisa } from "@/lib/money";
import type { PaymentMethod } from "@/lib/services/sales";
import ItemPicker, { linesToItems, linesTotal, TransportFields, transportPaisa, type PickLine, type PickProduct } from "../ItemPicker";

const METHODS: PaymentMethod[] = ["cash", "card", "bank", "easypaisa", "jazzcash"];

export default function NewPurchaseForm({ suppliers, products, initialSupplier }: { suppliers: { id: number; name: string }[]; products: PickProduct[]; initialSupplier: number | null }) {
  const tr = useT();
  const router = useRouter();
  const [supplierId, setSupplierId] = useState<number | "">(initialSupplier ?? "");
  const [lines, setLines] = useState<PickLine[]>([]);
  const [receiveNow, setReceiveNow] = useState(true);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [notes, setNotes] = useState("");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("cash");
  const [payAmount, setPayAmount] = useState("");
  const [tAmount, setTAmount] = useState("");
  const [tPaidBy, setTPaidBy] = useState<"supplier" | "shop">("supplier");
  const [tMethod, setTMethod] = useState<PaymentMethod>("cash");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit() {
    setError(null);
    if (!supplierId) return setError(tr("chooseSupplier"));
    let amount = 0;
    try { amount = payAmount.trim() ? toPaisa(payAmount) : 0; } catch { return setError(tr("amount")); }
    const transport = receiveNow ? transportPaisa(tAmount) : 0;
    if (transport < 0) return setError(tr("transportCost"));
    start(async () => {
      const r = await createPurchaseAction({
        supplierId: Number(supplierId), items: linesToItems(lines), invoiceNo, notes, receiveNow,
        payment: receiveNow && amount > 0 ? { method: payMethod, amount } : null,
        transport: transport > 0 ? { amount: transport, paidBy: tPaidBy, method: tPaidBy === "shop" ? tMethod : undefined } : null,
      });
      if (!r.ok) return setError(r.error);
      router.push(`/purchases/${r.data.id}`);
    });
  }

  return (
    <div className="card space-y-4">
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className="label">{tr("supplier")}</label>
          <select className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value ? Number(e.target.value) : "")}>
            <option value="">{tr("chooseSupplier")}</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div><label className="label">{tr("invoiceNo")}</label><input className="input" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} /></div>
      </div>
      <ItemPicker products={products} lines={lines} setLines={setLines} pricing={receiveNow} transport={receiveNow ? transportPaisa(tAmount) : 0} />
      <div className="space-y-2">
        <label className="flex items-center gap-2"><input type="radio" checked={receiveNow} onChange={() => setReceiveNow(true)} /> {tr("goodsArrived")}</label>
        <label className="flex items-center gap-2"><input type="radio" checked={!receiveNow} onChange={() => setReceiveNow(false)} /> {tr("onlyOrder")}</label>
      </div>
      {receiveNow && (
        <>
        <TransportFields amount={tAmount} setAmount={setTAmount} paidBy={tPaidBy} setPaidBy={setTPaidBy} method={tMethod}
          setMethod={(m) => setTMethod(m as PaymentMethod)} methods={METHODS} methodName={(m) => methodLabel(tr, m as PaymentMethod)} goodsTotal={linesTotal(lines)} />
        <div>
          <label className="label">{tr("paidNow")}</label>
          <div className="flex gap-2">
            <select className="input !w-44" value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}>
              {METHODS.map((m) => <option key={m} value={m}>{methodLabel(tr, m)}</option>)}
            </select>
            <input className="input" inputMode="decimal" placeholder="0" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
          </div>
        </div>
        </>
      )}
      <input className="input" placeholder={tr("note")} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <ErrorBox error={error} />
      <button className="btn-success text-lg" disabled={pending || !lines.length} onClick={submit}>{pending ? tr("saving") : tr("savePurchase")}</button>
    </div>
  );
}
