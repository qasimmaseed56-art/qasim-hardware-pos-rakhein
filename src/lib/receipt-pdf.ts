import path from "node:path";
import PDFDocument from "pdfkit";
import { makeT, methodLabel } from "./i18n";
import { formatRs } from "./money";
import { parseSection, SECTION_META } from "./sections";
import type { receiptData } from "./services/receipt";
import { shopFull } from "./shop";
import { formatDateTime } from "./time";

// The bill as a PDF: the same 80 mm receipt as src/app/receipt, drawn without a browser so the shop PC can save it by itself.

const MM = 72 / 25.4;
const WIDTH = 80 * MM;
const MARGIN = 4 * MM;
const INNER = WIDTH - 2 * MARGIN;

type Style = { size?: number; bold?: boolean; align?: "left" | "center" };
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LETTER = /\p{L}/u;

/** The built-in PDF letters cover English and Western European signs; anything else would come out as a wrong sign. */
const plain = (word: string) => word.replace(/[\u2010-\u2015\u2212]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF\u2018\u2019\u201C\u201D\u2022]/gu, "?");

class Pen {
  y = MARGIN;
  constructor(private doc: PDFKit.PDFDocument) {
    const urdu = (w: number) => path.join(process.cwd(), "node_modules", "@fontsource", "noto-nastaliq-urdu", "files", `noto-nastaliq-urdu-arabic-${w}-normal.woff`);
    doc.registerFont("urdu", urdu(400));
    doc.registerFont("urdu-bold", urdu(700));
  }

  private use(word: string, s: Style) {
    const isUrdu = ARABIC.test(word);
    return this.doc.font(isUrdu ? (s.bold ? "urdu-bold" : "urdu") : s.bold ? "Helvetica-Bold" : "Helvetica").fontSize(s.size ?? 9);
  }
  private width(word: string, s: Style) { return this.use(word, s).widthOfString(word); }

  /** Splits text into lines that fit. A word longer than a whole line is cut. */
  private wrap(text: string, width: number, s: Style): string[][] {
    const space = this.width(" ", s);
    if (!text.trim()) return [];
    const lines: string[][] = [[]];
    let used = 0;
    const queue = text.split(/\s+/).filter(Boolean).map((w) => (ARABIC.test(w) ? w : plain(w)));
    while (queue.length) {
      let word = queue.shift()!;
      if (this.width(word, s) > width) {
        let n = word.length - 1;
        while (n > 1 && this.width(word.slice(0, n), s) > width) n--;
        if (word.length > n) { queue.unshift(word.slice(n)); word = word.slice(0, n); }
      }
      const w = this.width(word, s);
      if (lines.at(-1)!.length && used + space + w > width) { lines.push([]); used = 0; }
      used += (lines.at(-1)!.length ? space : 0) + w;
      lines.at(-1)!.push(word);
    }
    return lines;
  }

  /** Draws one line of words. Urdu words run from right to left, English words from left to right, also when they are mixed. */
  private line(words: string[], x: number, width: number, baseline: number, s: Style, rtl: boolean) {
    const space = this.width(" ", s);
    const runs: string[][] = [];
    for (const w of words) {
      const last = runs.at(-1);
      if (last && ARABIC.test(w) === ARABIC.test(last[0])) last.push(w); else runs.push([w]);
    }
    for (const r of runs) if (ARABIC.test(r[0])) r.reverse();
    const order = (rtl ? runs.reverse() : runs).flat();
    const total = order.reduce((a, w) => a + this.width(w, s), 0) + space * (order.length - 1);
    let at = s.align === "center" ? x + (width - total) / 2 : rtl ? x + width - total : x;
    for (const w of order) {
      this.use(w, s).text(w, at, baseline, { lineBreak: false, baseline: "alphabetic" });
      at += this.width(w, s) + space;
    }
  }

  text(text: string, s: Style = {}, width = INNER) {
    const size = s.size ?? 9;
    const rtl = ARABIC.test([...text].find((c) => LETTER.test(c)) ?? "");
    for (const words of this.wrap(text, width, s)) {
      // Nastaliq letters hang far above and below the line.
      const tall = words.some((w) => ARABIC.test(w));
      this.line(words, MARGIN, width, this.y + size * (tall ? 1.5 : 0.95), s, rtl);
      this.y += size * (tall ? 2.4 : 1.25);
    }
  }

  /** A label on the left and an amount on the right. */
  row(label: string, amount: string, s: Style = {}) {
    const w = this.width(amount, s);
    const size = s.size ?? 9;
    const top = this.y;
    this.text(label, s, INNER - w - 6);
    this.line([amount], WIDTH - MARGIN - w, w + 1, top + size * 0.95, s, false);
  }

  rule() {
    this.y += 4;
    this.doc.moveTo(MARGIN, this.y).lineTo(WIDTH - MARGIN, this.y).lineWidth(0.6).dash(2, { space: 2 }).stroke().undash();
    this.y += 5;
  }
  /** A picture in the middle, no larger than the given size. A picture that cannot be read is left out, the bill is still made. */
  picture(png: Buffer, maxW: number, maxH: number) {
    try {
      // A PNG starts with its size.
      const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
      const k = Math.min(maxW / width, maxH / height);
      this.doc.image(png, (WIDTH - width * k) / 2, this.y, { width: width * k });
      this.y += height * k + 4;
    } catch (e) { console.error("[bill pdf] logo", e instanceof Error ? e.message : e); }
  }
  gap(n: number) { this.y += n; }
}

function draw(pen: Pen, { sale, balance, shop }: NonNullable<ReturnType<typeof receiptData>>, logo: Buffer | null, now: Date) {
  const en = makeT("en");
  if (logo) pen.picture(logo, 48 * MM, 19 * MM);
  pen.text(shop.name.toUpperCase(), { size: 13, bold: true, align: "center" });
  pen.text(shop.sub.toUpperCase(), { align: "center" });
  pen.text(shop.address, { align: "center" });
  if (shop.phone) pen.text(`Ph: ${shop.phone}`, { align: "center" });
  pen.text(SECTION_META[parseSection(sale.section, "A")].printName, { bold: true, align: "center" });
  pen.rule();
  pen.text(`Bill: ${sale.bill_no}`);
  pen.text(`Date: ${formatDateTime(sale.created_at)}`);
  pen.text(`Customer: ${sale.customer_name}`);
  if (sale.status === "cancelled") pen.text("*** CANCELLED ***", { bold: true, align: "center", size: 11 });
  pen.rule();
  for (const i of sale.items) {
    pen.text(i.product_name, { bold: true });
    pen.row(`${i.quantity} ${i.unit} x ${formatRs(i.sale_price)}`, formatRs(i.line_total));
    if (i.mix_note) pen.text(`Mix: ${i.mix_note}`, { size: 8 });
    pen.gap(2);
  }
  pen.rule();
  pen.row("Subtotal", formatRs(sale.subtotal));
  if (sale.discount > 0) pen.row("Discount", `-${formatRs(sale.discount)}`);
  pen.row("TOTAL", formatRs(sale.total), { size: 12, bold: true });
  for (const p of sale.payments) pen.row(methodLabel(en, p.method), formatRs(p.amount));
  if (sale.change_given > 0) pen.row("Change", formatRs(sale.change_given));
  if (sale.credit_amount > 0) pen.row(`Udhaar (due ${sale.due_date})`, formatRs(sale.credit_amount), { bold: true });
  if (balance > 0) {
    pen.rule();
    pen.row("Kul baqi udhaar", formatRs(balance), { bold: true });
    pen.text(`(Total udhaar till ${formatDateTime(now.toISOString())})`, { size: 7 });
  }
  pen.rule();
  if (sale.discount > 0) pen.text(`Aap ko ${formatRs(sale.discount)} discount mila!`, { bold: true, align: "center" });
  for (const l of shop.footer.split("\n")) pen.text(l, { align: "center" });
}

export function receiptPdf(data: NonNullable<ReturnType<typeof receiptData>>, logo: Buffer | null, now = new Date()): Promise<Buffer> {
  const make = (height: number) => new PDFDocument({
    size: [WIDTH, height], margin: 0, info: { Title: `Bill ${data.sale.bill_no}`, Author: shopFull(data.shop) },
  });
  // Drawn once only to measure it: the page is as long as the bill, like the paper roll.
  const measure = new Pen(make(14400));
  draw(measure, data, logo, now);
  return new Promise((resolve, reject) => {
    const doc = make(Math.min(14400, measure.y + MARGIN));
    const parts: Buffer[] = [];
    doc.on("data", (b: Buffer) => parts.push(b));
    doc.on("end", () => resolve(Buffer.concat(parts)));
    doc.on("error", reject);
    draw(new Pen(doc), data, logo, now);
    doc.end();
  });
}
