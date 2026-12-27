"use client";

import { useState } from "react";
import { canPrintFrame, printReceipt } from "@/lib/print";
import { waLink, waNumber } from "@/lib/share";
import { useT } from "./I18n";
import { Icon } from "./Icon";

/**
 * Send a bill (owner's request, 15 Dec 2026): WhatsApp with the bill text ready (to the customer's number when the
 * bill has one), copy the text, or open the receipt to print / save as PDF.
 */
export default function ShareBill({ text, phone, receiptHref, pdfHref, compact = false }: {
  text: string; phone?: string | null; receiptHref: string; pdfHref?: string; compact?: boolean;
}) {
  const tr = useT();
  const [copied, setCopied] = useState(false);
  const hasNumber = !!waNumber(phone);
  // On a computer it prints right here; a phone opens the receipt.
  const print = (e: React.MouseEvent) => {
    if (!canPrintFrame()) return;
    e.preventDefault();
    printReceipt(`${receiptHref}?embed=1`);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Older browsers / plain http: fall back to a hidden text box.
      const ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand("copy"); ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  if (compact) {
    const btn = "grid size-8 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900";
    return (
      <span className="inline-flex items-center gap-0.5">
        <a className="me-1 inline-flex h-7 items-center gap-1 rounded-md bg-emerald-50 px-2 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200 hover:bg-emerald-100"
          href={waLink(text, phone)} target="_blank" rel="noreferrer"
          title={hasNumber ? tr("sendWhatsappTo", { phone: phone ?? "" }) : tr("sendWhatsapp")}>
          <Icon name="phone" className="size-3.5" />{tr("sendWhatsapp")}
        </a>
        <button className={btn} onClick={copy} title={copied ? tr("copied") : tr("copyBill")} aria-label={tr("copyBill")}>
          <Icon name={copied ? "check" : "file"} className="size-4" />
        </button>
        <a className={btn} href={receiptHref} onClick={print} target="_blank" title={tr("print")} aria-label={tr("print")}>
          <Icon name="printer" className="size-4" />
        </a>
      </span>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <a className="btn bg-emerald-600 text-white shadow-sm hover:bg-emerald-700" href={waLink(text, phone)} target="_blank" rel="noreferrer">
        <Icon name="phone" className="size-4" />{hasNumber ? tr("sendWhatsappTo", { phone: phone ?? "" }) : tr("sendWhatsapp")}
      </a>
      <button className="btn-light" onClick={copy}><Icon name={copied ? "check" : "file"} className="size-4" />{copied ? tr("copied") : tr("copyBill")}</button>
      <a className="btn-light" href={receiptHref} onClick={print} target="_blank"><Icon name="printer" className="size-4" />{tr("print")}</a>
      {pdfHref && <a className="btn-light" href={pdfHref} target="_blank"><Icon name="download" className="size-4" />PDF</a>}
    </div>
  );
}
