"use client";

import { useState, useTransition } from "react";
import { cancelPurchaseOrderAction, receivePurchaseAction } from "@/app/actions";
import { useT } from "@/components/I18n";
import { ErrorBox } from "@/components/ui";
import { methodLabel } from "@/lib/i18n";
import { toPaisa } from "@/lib/money";
import type { PaymentMethod } from "@/lib/services/sales";
import ItemPicker, { linesToItems, linesTotal, TransportFields, transportPaisa, type PickLine, type PickProduct } from "../ItemPicker";

const METHODS: PaymentMethod[] = ["cash", "card", "bank", "easypaisa", "jazzcash"];

export default function ReceiveForm({ purchaseId, products, initialLines }: { purchaseId: number; products: PickProduct[]; initialLines: PickLine[] }) {
  const tr = useT();
  const [lines, setLines] = useState(initialLines);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("cash");
  const [payAmount, setPayAmount] = useState("");
  const [tAmount, setTAmount] = useState("");
  const [tPaidBy, setTPaidBy] = useState<"supplier" | "shop">("supplier");
  const [tMethod, setTMethod] = useState<PaymentMethod>("cash");
  const [cancelReason, setCancelReason] = useState("");
  const [showCancel, setShowCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <div className="card space-y-4 border-amber-300">
      <h2 className="font-bold text-lg">{tr("receiveGoods")}</h2>
      <p className="text-sm text-slate-600">{tr("receiveInfo")}</p>
      <ItemPicker products={products} lines={lines} setLines={setLines} pricing transport={transportPaisa(tAmount)} />
      <TransportFields amount={tAmount} setAmount={setTAmount} paidBy={tPaidBy} setPaidBy={setTPaidBy} method={tMethod}
        setMethod={(m) => setTMethod(m as PaymentMethod)} methods={METHODS} methodName={(m) => methodLabel(tr, m as PaymentMethod)} goodsTotal={linesTotal(lines)} />
      <div className="grid sm:grid-cols-2 gap-4">
        <div><label className="label">{tr("invoiceNo")}</label><input className="input" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} /></div>
        <div>
          <label className="label">{tr("paidNow")}</label>
          <div className="flex gap-2">
            <select className="input !w-40" value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}>
              {METHODS.map((m) => <option key={m} value={m}>{methodLabel(tr, m)}</option>)}
            </select>
            <input className="input" inputMode="decimal" placeholder="0" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
          </div>
        </div>
      </div>
      <ErrorBox error={error} />
      <div className="flex flex-wrap gap-2">
        <button className="btn-success" disabled={pending || !lines.length} onClick={() => start(async () => {
          let amount = 0;
          try { amount = payAmount.trim() ? toPaisa(payAmount) : 0; } catch { return setError(tr("amount")); }
          const transport = transportPaisa(tAmount);
          if (transport < 0) return setError(tr("transportCost"));
          const r = await receivePurchaseAction(purchaseId, {
            items: linesToItems(lines), invoiceNo, payment: amount > 0 ? { method: payMethod, amount } : null,
            transport: transport > 0 ? { amount: transport, paidBy: tPaidBy, method: tPaidBy === "shop" ? tMethod : undefined } : null,
          });
          if (!r.ok) setError(r.error);
        })}>{pending ? tr("saving") : tr("confirmReceive")}</button>
        {!showCancel && <button className="btn-light text-red-700 ms-auto" onClick={() => setShowCancel(true)}>{tr("cancelOrder")}</button>}
      </div>
      {showCancel && (
        <div className="flex flex-wrap gap-2 items-center">
          <input className="input flex-1" placeholder={tr("reasonRequired")} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
          <button className="btn-danger" disabled={pending || !cancelReason.trim()} onClick={() => start(async () => {
            const r = await cancelPurchaseOrderAction(purchaseId, cancelReason);
            if (!r.ok) setError(r.error);
          })}>{tr("yesCancel")}</button>
          <button className="btn-light" onClick={() => setShowCancel(false)}>{tr("back")}</button>
        </div>
      )}
    </div>
  );
}
