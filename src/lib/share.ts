// Sending a bill to a customer (owner's request, 15 Dec 2026): a plain-text bill for WhatsApp / SMS / copy.
// Pure functions, used on the server and in the browser.
import { formatRs } from "./money";
import { SHOP } from "./shop";

/** WhatsApp number from a Pakistani phone: 0300-1234567 / +92 300 1234567 / 3001234567 → 923001234567. Null if it does not look like one. */
export function waNumber(phone: string | null | undefined): string | null {
  const d = String(phone ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("92") && d.length === 12) return d;
  if (d.startsWith("0092") && d.length === 14) return d.slice(2);
  if (d.startsWith("03") && d.length === 11) return "92" + d.slice(1);
  if (d.startsWith("3") && d.length === 10) return "92" + d;
  return null;
}

/** wa.me link that opens WhatsApp with the text ready; without a number WhatsApp asks whom to send it to. */
export function waLink(text: string, phone?: string | null): string {
  const n = waNumber(phone);
  return `https://wa.me/${n ?? ""}?text=${encodeURIComponent(text)}`;
}

export type ShareBill = {
  bill_no: string; date: string; customer_name: string; total: number; discount: number;
  paid: number; remaining: number; due_date?: string | null; cancelled?: boolean;
  items?: { name: string; qty: number; unit: string; total: number }[];
};

/** The bill as WhatsApp text (Roman Urdu / English mix that customers read easily). */
export function billText(b: ShareBill, shop: string = SHOP.full): string {
  const lines = [`*${shop}*`, `Bill: ${b.bill_no}`, `Date: ${b.date}`, `Customer: ${b.customer_name}`];
  if (b.cancelled) lines.push("*(Ye bill cancel ho chuka hai)*");
  if (b.items?.length) {
    lines.push("");
    for (const i of b.items) lines.push(`${i.name} × ${i.qty} ${i.unit} = ${formatRs(i.total)}`);
  }
  lines.push("");
  if (b.discount > 0) lines.push(`Discount: ${formatRs(b.discount)}`);
  lines.push(`*Total: ${formatRs(b.total)}*`);
  lines.push(`Ada kiye: ${formatRs(b.paid)}`);
  if (b.remaining > 0) lines.push(`*Baqi (udhaar): ${formatRs(b.remaining)}*${b.due_date ? ` · wapsi ${b.due_date} tak` : ""}`);
  lines.push("", "Shukriya!");
  return lines.join("\n");
}
