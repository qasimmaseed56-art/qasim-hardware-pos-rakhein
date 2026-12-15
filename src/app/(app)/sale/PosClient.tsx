"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { completeSaleAction, createCustomerAction, setCustomerPhoneAction, createQuotationAction, discardHeldBillAction, holdBillAction, resumeHeldBillAction } from "@/app/actions";
import { useT } from "@/components/I18n";
import { SECTION_META, SECTIONS, saleHref, type Section } from "@/lib/sections";
import { methodLabel } from "@/lib/i18n";
import { billProfit, formatRs, lineTotal, toPaisa } from "@/lib/money";
import { enqueue, isNetworkError, tempBillNo } from "@/lib/offline";
import { makeMatcher, rankProducts } from "@/lib/search";
import type { PaymentMethod } from "@/lib/services/sales";

export type PosProduct = {
  id: number; name: string; code: string; barcode: string | null; brand?: string | null; size?: string | null;
  unit: string; price: number; qty: number;
  category: string; photo: string | null;
  cost?: number;   // purchase price, only sent when the profit panel may be shown
  // Paints section only (new SRS section 4)
  shadeName?: string | null; shadeCode?: string | null; shadeColor?: string | null; finish?: string | null;
  formula?: string | null;  // saved tinting formula for this shade/pack, used to prefill the mixing note
  rates?: Partial<Record<"contractor" | "shopkeeper" | "regular", number>>; // FR-25 special rates
};
export type FromQuote = {
  id: number; quoteNo: string; customerId: number | null; discount: number; expired: boolean;
  lines: { productId: number; qty: number; price: number; mixNote: string | null }[];
};
export type { Section } from "@/lib/sections";
type Customer = { id: number; name: string; phone: string | null; balance: number; type?: string };
export type HeldSummary = { id: number; createdAt: string; label: string; customerName: string | null; items: number };
type Line = { productId: number; qty: number; mixNote?: string; price?: number /* quoted price (FR-22) */ };
type PayRow = { method: PaymentMethod; amount: string };

const METHODS: PaymentMethod[] = ["cash", "card", "bank", "easypaisa", "jazzcash"];

const newTxnId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export default function PosClient({
  products, customers: initialCustomers, canOverrideStock, canAddCustomer, showProfit = false, held = [], section = "A", fromQuote = null,
}: {
  products: PosProduct[]; customers: Customer[]; canOverrideStock: boolean; canAddCustomer: boolean;
  showProfit?: boolean; held?: HeldSummary[]; section?: Section; fromQuote?: FromQuote | null;
}) {
  const paint = section === "paint";
  const tr = useT();
  const router = useRouter();
  const [holdOpen, setHoldOpen] = useState(false);
  const [holdLabel, setHoldLabel] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<Line[]>(() => (fromQuote?.lines ?? []).map((l) => ({
    productId: l.productId, qty: l.qty, price: l.price, ...(l.mixNote ? { mixNote: l.mixNote } : {}),
  })));
  const [quotationId, setQuotationId] = useState<number | null>(fromQuote?.id ?? null);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [quoteDays, setQuoteDays] = useState(7);
  const [quoteName, setQuoteName] = useState("");
  const [quotePhone, setQuotePhone] = useState("");
  const [quoteNote, setQuoteNote] = useState("");
  const [quoteDone, setQuoteDone] = useState<{ id: number; quoteNo: string; total: number } | null>(null);
  const [customers, setCustomers] = useState(initialCustomers);
  const [customerId, setCustomerId] = useState<number | null>(fromQuote?.customerId ?? null);
  const [customerQuery, setCustomerQuery] = useState("");
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [discount, setDiscount] = useState(fromQuote?.discount ? String(fromQuote.discount / 100) : "");
  const [pays, setPays] = useState<PayRow[]>([{ method: "cash", amount: "" }]);
  // Udhaar pay-back days: any number the owner chooses (1-365), with quick buttons.
  const [dueDaysText, setDueDaysText] = useState("15");
  const dueDays = Number(dueDaysText);
  const dueDaysOk = Number.isInteger(dueDays) && dueDays >= 1 && dueDays <= 365;
  const [error, setError] = useState<string | null>(null);
  const [stockWarning, setStockWarning] = useState<string | null>(null);
  const [done, setDone] = useState<{ saleId: number | null; billNo: string; change: number; credit: number; total: number; offline?: boolean } | null>(null);
  const [txnId, setTxnId] = useState(newTxnId);
  const [pending, startTransition] = useTransition();
  const searchRef = useRef<HTMLInputElement>(null);
  const customerBoxRef = useRef<HTMLDivElement>(null);
  const [flashCustomer, setFlashCustomer] = useState(false);
  /** Owner's rule: udhaar only to a saved customer with a phone number. Takes the cashier up to the customer box. */
  const goToCustomer = () => {
    setFlashCustomer(true);
    customerBoxRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => customerBoxRef.current?.querySelector<HTMLInputElement>("input")?.focus(), 350);
  };

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const results = useMemo(() => (query.trim() ? rankProducts(products, query, 60) : products.slice(0, 40)), [query, products]);
  // Suggestions shown right under the search box while typing (arrow keys + Enter, or click).
  const suggestions = query.trim() ? results.slice(0, 8) : [];
  const [hi, setHi] = useState(0);

  const customerForRate = customers.find((c) => c.id === customerId) ?? null;
  const rateType = customerForRate?.type && customerForRate.type !== "walkin" ? customerForRate.type as "contractor" | "shopkeeper" | "regular" : null;
  // FR-25 / FR-22: quoted price > the customer's special rate > normal sale price. The server works it out the same way.
  const priceFor = (p: PosProduct) => (rateType && p.rates?.[rateType] !== undefined ? p.rates[rateType]! : p.price);
  const linePrice = (l: Line) => l.price ?? priceFor(byId.get(l.productId)!);
  const subtotal = lines.reduce((s, l) => s + lineTotal(linePrice(l), l.qty), 0);
  let discountPaisa = 0;
  try { discountPaisa = discount.trim() ? toPaisa(discount) : 0; } catch { discountPaisa = 0; }
  const total = Math.max(0, subtotal - discountPaisa);
  // A single empty cash row means "customer pays the full amount in cash".
  const payPaisa = pays.map((p) => {
    if (p.amount.trim() === "") return pays.length === 1 ? total : 0;
    try { return toPaisa(p.amount); } catch { return 0; }
  });
  const received = payPaisa.reduce((a, b) => a + b, 0);
  const credit = Math.max(0, total - received);
  const change = Math.max(0, received - total);
  const customer = customers.find((c) => c.id === customerId) ?? null;

  function add(p: PosProduct) {
    setError(null);
    setStockWarning(null);
    setLines((ls) => {
      const i = ls.findIndex((l) => l.productId === p.id);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l));
      return [...ls, { productId: p.id, qty: 1, ...(paint && p.formula ? { mixNote: p.formula } : {}) }];
    });
  }

  function setQty(productId: number, qty: number) {
    setStockWarning(null);
    setLines((ls) => (qty <= 0 ? ls.filter((l) => l.productId !== productId) : ls.map((l) => (l.productId === productId ? { ...l, qty } : l))));
  }

  function setMix(productId: number, mixNote: string) {
    setLines((ls) => ls.map((l) => (l.productId === productId ? { ...l, mixNote } : l)));
  }

  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" && suggestions.length) { e.preventDefault(); setHi((h) => (h + 1) % suggestions.length); return; }
    if (e.key === "ArrowUp" && suggestions.length) { e.preventDefault(); setHi((h) => (h - 1 + suggestions.length) % suggestions.length); return; }
    if (e.key === "Escape") { setQuery(""); return; }
    if (e.key !== "Enter") return;
    e.preventDefault();
    const q = query.trim().toLowerCase();
    // Barcode scanners type the code and press Enter: add an exact match straight away.
    const exact = products.find((p) => p.code.toLowerCase() === q || (p.barcode && p.barcode.toLowerCase() === q));
    // In Paints, an exact shade code with only one pack size is added straight away too.
    if (!exact && paint) {
      const sameShade = products.filter((p) => p.shadeCode && p.shadeCode.toLowerCase() === q);
      if (sameShade.length === 1) return pickProduct(sameShade[0]);
    }
    const pick = exact ?? suggestions[hi] ?? null;
    if (pick) pickProduct(pick);
  }

  function pickProduct(p: PosProduct) {
    add(p);
    setQuery("");
    setHi(0);
    searchRef.current?.focus();
  }

  function reset() {
    setLines([]); setCustomerId(null); setCustomerQuery(""); setDiscount(""); setPays([{ method: "cash", amount: "" }]);
    setDueDaysText("15"); setFlashCustomer(false); setError(null); setStockWarning(null); setDone(null); setTxnId(newTxnId()); setQuery(""); setNotice(null);
    setQuotationId(null); setQuoteOpen(false); setQuoteDone(null); setQuoteName(""); setQuotePhone(""); setQuoteNote("");
    if (fromQuote) router.replace(saleHref(section));
    setTimeout(() => searchRef.current?.focus(), 0);
  }

  // SRS FR-21: park this bill and start a new one; nothing is sold yet.
  function hold() {
    setError(null);
    startTransition(async () => {
      const r = await holdBillAction({ label: holdLabel, data: { lines, discount, customerId, section } });
      if (!r.ok) return setError(r.error);
      reset();
      setHoldOpen(false); setHoldLabel("");
      setNotice(tr("heldSaved"));
      router.refresh();
    });
  }

  // FR-22: save the current items as a quotation (stock does not change) and print it.
  function saveQuotation() {
    setError(null);
    if (!lines.length) return setError(tr("addProductsFirst"));
    if (discountPaisa > subtotal) return setError(tr("discountTooBig"));
    startTransition(async () => {
      const r = await createQuotationAction({
        section, customerId, customerName: quoteName, customerPhone: quotePhone, notes: quoteNote, validDays: quoteDays, discount: discountPaisa,
        items: lines.map((l) => ({ productId: l.productId, quantity: l.qty, ...(l.mixNote?.trim() ? { mixNote: l.mixNote.trim() } : {}) })),
      });
      if (!r.ok) return setError(r.error);
      setQuoteDone(r.data);
    });
  }

  function resumeHeld(id: number) {
    setError(null); setNotice(null);
    if (lines.length) return setError(tr("finishCurrentFirst"));
    startTransition(async () => {
      const r = await resumeHeldBillAction(id);
      if (!r.ok) return setError(r.error);
      const kept = r.data.lines.filter((l) => byId.has(l.productId))
        .map((l) => ({ productId: l.productId, qty: l.qty, ...(l.mixNote ? { mixNote: l.mixNote } : {}) }));
      setLines(kept);
      setDiscount(r.data.discount ?? "");
      setCustomerId(r.data.customerId && customers.some((c) => c.id === r.data.customerId) ? r.data.customerId : null);
      if (kept.length < r.data.lines.length) setNotice(tr("heldMissing"));
      router.refresh();
    });
  }

  function discardHeld(id: number) {
    setError(null); setNotice(null);
    startTransition(async () => {
      const r = await discardHeldBillAction(id);
      if (!r.ok) return setError(r.error);
      router.refresh();
    });
  }

  function submit(allowNegativeStock = false) {
    setError(null);
    if (!lines.length) return setError(tr("addProductsFirst"));
    if (discountPaisa > subtotal) return setError(tr("discountTooBig"));
    if (credit > 0 && !customer) { goToCustomer(); return setError(tr("remainingNeedCustomer", { amt: formatRs(credit) })); }
    if (credit > 0 && !customer?.phone?.trim()) { goToCustomer(); return setError(tr("needPhoneForCredit")); }
    if (credit > 0 && !dueDaysOk) return setError(tr("dueDaysInvalid"));
    const input = {
      clientTxnId: txnId,
      items: lines.map((l) => ({ productId: l.productId, quantity: l.qty, ...(l.mixNote?.trim() ? { mixNote: l.mixNote.trim() } : {}) })),
      section,
      quotationId,
      discount: discountPaisa,
      customerId,
      payments: pays.map((p, i) => ({ method: p.method, amount: payPaisa[i] })),
      dueDays: credit > 0 ? dueDays : null,
      allowNegativeStock,
    };
    // No connection: keep the bill on this device; it is sent automatically later.
    const saveOffline = () => {
      const prices: Record<string, number> = {};
      for (const l of lines) prices[String(l.productId)] = linePrice(l);
      const tempNo = tempBillNo();
      enqueue({ input: { ...input, allowNegativeStock: false, offline: { createdAt: new Date().toISOString(), prices } }, tempNo, total });
      setDone({ saleId: null, billNo: tempNo, change, credit, total, offline: true });
    };
    if (typeof navigator !== "undefined" && !navigator.onLine) return saveOffline();
    startTransition(async () => {
      try {
        const r = await completeSaleAction(input);
        if (r.ok) setDone({ saleId: r.data.saleId, billNo: r.data.billNo, change: r.data.change, credit: r.data.credit, total: r.data.total });
        else if (r.code === "INSUFFICIENT_STOCK_OVERRIDABLE") setStockWarning(r.error);
        else setError(r.error);
      } catch (e) {
        if (isNetworkError(e)) saveOffline();
        else setError(e instanceof Error ? e.message : String(e));
      }
    });
  }

  if (quoteDone) {
    return (
      <div className="max-w-lg mx-auto card text-center space-y-4 mt-8">
        <div className="text-5xl">📝</div>
        <h1 className="text-2xl font-bold">{tr("quoteSaved")}</h1>
        <div className="text-lg">{tr("quoteNo")}: <b>{quoteDone.quoteNo}</b></div>
        <div className="text-lg">{tr("total")}: <b>{formatRs(quoteDone.total)}</b></div>
        <p className="text-gray-600">{tr("quoteNoStock")}</p>
        <div className="flex gap-3 justify-center pt-2">
          <a className="btn-light" href={`/quotation/${quoteDone.id}`} target="_blank">🖨️ {tr("printQuote")}</a>
          <button className="btn-primary" onClick={reset} autoFocus>{tr("nextBill")}</button>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="max-w-lg mx-auto card text-center space-y-4 mt-8">
        <div className="text-5xl">{done.offline ? "📴" : "✅"}</div>
        <h1 className="text-2xl font-bold">{tr("billSaved")}</h1>
        {done.offline && <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-amber-900">{tr("offlineSaved")}</div>}
        <div className="text-lg">{done.offline ? tr("tempBillNo") : tr("billNo")}: <b>{done.billNo}</b></div>
        <div className="text-lg">{tr("total")}: <b>{formatRs(done.total)}</b></div>
        {done.change > 0 && <div className="text-2xl font-bold text-green-700">{tr("giveChange", { amt: formatRs(done.change) })}</div>}
        {done.credit > 0 && <div className="text-lg text-amber-700">{tr("udhaarAmt", { amt: formatRs(done.credit) })}</div>}
        <div className="flex gap-3 justify-center pt-2">
          {done.saleId && <a className="btn-light" href={`/receipt/${done.saleId}`} target="_blank">{tr("printReceipt")}</a>}
          <button className="btn-primary" onClick={reset} autoFocus>{tr("nextBill")}</button>
        </div>
      </div>
    );
  }

  const filteredCustomers = customerQuery.trim()
    ? customers.filter((c) => makeMatcher(customerQuery)!(c.name, c.phone)).slice(0, 8)
    : [];

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_440px]">
      {/* Product finder */}
      <section className="min-w-0">
        {/* Three separate bills (Hardware & Sanitary, Electric, Paints), each with its own colour and products. */}
        <div className={`flex flex-wrap items-center gap-3 mb-3 rounded-xl px-4 py-3 text-white ${SECTION_META[section].hero}`}>
          <span className="text-3xl" aria-hidden>{SECTION_META[section].icon}</span>
          <div>
            <h1 className="text-2xl font-bold leading-tight">{tr("saleTitle")}</h1>
            <div className="text-sm opacity-90">{tr(SECTION_META[section].label)}</div>
          </div>
          <div className="ms-auto flex flex-wrap gap-2">
            {SECTIONS.filter((s) => s !== section).map((s) => (
              <Link key={s} href={saleHref(s)} className="rounded-lg bg-white/20 hover:bg-white/30 px-3 py-1.5 text-sm font-semibold">
                {SECTION_META[s].icon} {tr(SECTION_META[s].label)}
              </Link>
            ))}
          </div>
          <Link href={`/bills?section=${section}`} className="underline text-sm">{tr("oldBills")}</Link>
        </div>
        <div className="relative">
          <input
            ref={searchRef}
            autoFocus
            autoComplete="off"
            role="combobox"
            aria-expanded={suggestions.length > 0}
            className="input text-xl py-4"
            placeholder={paint ? tr("paintSearchPlaceholder") : tr("searchPlaceholder")}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setHi(0); }}
            onKeyDown={onSearchKey}
          />
          {query.trim() !== "" && (
            <ul role="listbox" className="absolute z-20 mt-1 w-full rounded-lg border border-gray-200 bg-white shadow-lg overflow-hidden">
              {suggestions.map((p, i) => (
                <li key={p.id} role="option" aria-selected={i === hi}>
                  <button
                    type="button"
                    onMouseEnter={() => setHi(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pickProduct(p)}
                    className={`w-full text-start px-4 py-2.5 flex items-center gap-3 ${i === hi ? "bg-brand-50" : ""}`}
                  >
                    {paint && <Swatch color={p.shadeColor} />}
                    <span className="flex-1 min-w-0">
                      <span className="font-semibold block truncate">{p.name}</span>
                      {paint && <ShadeLine p={p} />}
                      <span className="text-xs text-gray-500">{p.code}{p.brand ? ` · ${p.brand}` : ""}{p.size ? ` · ${p.size}` : ""}{p.barcode ? ` · ${p.barcode}` : ""} · {p.unit}</span>
                    </span>
                    <span className="text-end whitespace-nowrap">
                      <span className="font-bold text-brand-700 block" dir="ltr">{formatRs(priceFor(p))}</span>
                      <span className={`text-xs ${p.qty <= 0 ? "text-red-600 font-semibold" : "text-gray-500"}`}>{tr("stock")}: {p.qty}</span>
                    </span>
                  </button>
                </li>
              ))}
              {!suggestions.length && <li className="px-4 py-3 text-gray-500">{tr("noProduct")}</li>}
            </ul>
          )}
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 2xl:grid-cols-3">
          {results.map((p) => (
            <button key={p.id} onClick={() => add(p)} className="card !p-3 text-start hover:border-brand-600 hover:shadow flex gap-3 items-start">
              {paint && (p.shadeColor || !p.photo)
                ? <Swatch color={p.shadeColor} big />
                : p.photo ? <img src={p.photo} alt="" className="w-14 h-14 object-cover rounded" /> : <div className="w-14 h-14 rounded bg-gray-100 flex items-center justify-center text-2xl">📦</div>}
              <div className="min-w-0 flex-1">
                <div className="font-semibold leading-tight">{p.name}</div>
                {paint && <ShadeLine p={p} />}
                <div className="text-xs text-gray-500">{p.code}{p.brand ? ` · ${p.brand}` : ""}{p.size ? ` · ${p.size}` : ""} · {p.unit}</div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 mt-1">
                  <span className="font-bold text-brand-700 whitespace-nowrap">{formatRs(priceFor(p))}</span>
                  <span className={`text-sm whitespace-nowrap ${p.qty <= 0 ? "text-red-600 font-semibold" : "text-gray-500"}`}>{tr("stock")}: {p.qty}</span>
                </div>
              </div>
            </button>
          ))}
          {!results.length && <div className="text-gray-500 p-4">{tr("noProduct")}</div>}
        </div>
      </section>

      {/* On phones the bill is below the product list: a bottom bar jumps to it. */}
      {lines.length > 0 && (
        <a href="#bill" className="lg:hidden fixed bottom-3 left-3 right-3 z-20 btn-success text-lg shadow-lg">
          {tr("viewBill", { n: lines.length, amt: formatRs(total) })}
        </a>
      )}

      {/* Current bill */}
      <section id="bill" className="card !p-4 lg:sticky lg:top-4 self-start space-y-4 scroll-mt-4">
        {held.length > 0 && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-2">
            <div className="font-semibold text-amber-900 mb-1">⏸ {tr("heldBills", { n: held.length })}</div>
            <ul className="space-y-1">
              {held.map((h) => (
                <li key={h.id} className="flex items-center gap-2 text-sm">
                  <span className="flex-1 min-w-0 truncate">
                    <b>{h.label || h.customerName || `#${h.id}`}</b>{" "}
                    <span className="text-gray-600">· {tr("heldItems", { n: h.items })} · {new Date(h.createdAt).toLocaleTimeString("en-PK", { hour: "2-digit", minute: "2-digit" })}</span>
                  </span>
                  <button className="btn-primary !py-1 !px-2 text-sm" disabled={pending} onClick={() => resumeHeld(h.id)}>{tr("resume")}</button>
                  <button className="text-red-600 underline text-xs" disabled={pending} onClick={() => discardHeld(h.id)}>{tr("discardHeld")}</button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {notice && <div className="rounded-lg bg-green-50 border border-green-200 p-2 text-green-800">{notice}</div>}
        {quotationId && fromQuote && (
          <div className="rounded-lg border border-indigo-300 bg-indigo-50 p-2 text-indigo-900 text-sm">
            📝 {tr("fromQuote", { no: fromQuote.quoteNo })}
            {fromQuote.expired && <div className="font-semibold text-amber-800">⚠ {tr("quoteExpiredNote")}</div>}
          </div>
        )}
        <div>
          <h2 className="font-bold text-lg mb-2">{tr("billItems", { n: lines.length })}</h2>
          {!lines.length && <p className="text-gray-500">{tr("billEmptyHint")}</p>}
          <ul className="divide-y">
            {lines.map((l) => {
              const p = byId.get(l.productId)!;
              const over = l.qty > p.qty;
              return (
                <li key={l.productId} className="py-2">
                  <div className="flex justify-between gap-2">
                    <div className="font-semibold leading-tight flex items-center gap-2">{paint && <Swatch color={p.shadeColor} small />}{p.name}</div>
                    <button className="text-red-600 text-sm" onClick={() => setQty(p.id, 0)} aria-label={tr("remove")}>✕</button>
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                    <button className="btn-light !px-3 !py-1 text-lg" onClick={() => setQty(p.id, Math.round((l.qty - 1) * 1000) / 1000)}>−</button>
                    <input
                      className="input !w-20 !py-1 text-center"
                      inputMode="decimal"
                      value={l.qty}
                      onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setQty(p.id, v); }}
                    />
                    <button className="btn-light !px-3 !py-1 text-lg" onClick={() => setQty(p.id, l.qty + 1)}>+</button>
                    <span className="text-sm text-gray-500">{p.unit} × {formatRs(linePrice(l))}</span>
                    <span className="ms-auto font-bold">{formatRs(lineTotal(linePrice(l), l.qty))}</span>
                  </div>
                  {over && <div className="text-xs text-red-600 mt-1">{tr("onlyInStock", { n: p.qty })}</div>}
                  {/* SRS PT-04: custom mixing formula for this line (printed on the bill, kept in the customer's record). */}
                  {paint && (p.shadeName || p.shadeCode) && (
                    <label className="block mt-1">
                      <span className="text-xs text-gray-600">🎨 {tr("mixNote")}{p.formula ? ` · ${tr("fromSavedFormula")}` : ""}</span>
                      <input className="input !py-1 text-sm" placeholder={tr("mixNoteHint")} maxLength={500}
                        value={l.mixNote ?? ""} onChange={(e) => setMix(p.id, e.target.value)} />
                    </label>
                  )}
                  {l.price !== undefined
                    ? <div className="text-xs text-indigo-700 mt-1">📝 {tr("quotedPrice")}</div>
                    : rateType && p.rates?.[rateType] !== undefined && <div className="text-xs text-blue-700 mt-1">★ {tr(`rate_${rateType}`)}</div>}
                  {showProfit && p.cost !== undefined && linePrice(l) < p.cost && (
                    <div className="text-xs font-semibold text-red-700 mt-1">⚠ {tr("belowCost")} ({formatRs(p.cost)})</div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        {/* Customer */}
        <div ref={customerBoxRef} className={credit > 0 && (!customer || !customer.phone?.trim()) ? `rounded-lg p-2 -m-2 border-2 ${flashCustomer ? "border-red-500 bg-red-50" : "border-amber-300"}` : ""}>
          <label className="label">{tr("customer")}</label>
          {credit > 0 && !customer && <div className="mb-2 text-sm font-semibold text-red-700">⚠ {tr("creditNeedsCustomer")}</div>}
          {customer ? (
            <div className="flex items-center justify-between rounded-lg bg-brand-50 px-3 py-2">
              <div>
                <div className="font-semibold">{customer.name}</div>
                <div className="text-xs text-gray-600">{customer.phone} {customer.balance > 0 && `· ${tr("previousDue", { amt: formatRs(customer.balance) })}`}</div>
              </div>
              <button className="text-sm text-brand-700 underline" onClick={() => setCustomerId(null)}>{tr("change")}</button>
            </div>
          ) : null}
          {customer && credit > 0 && !customer.phone?.trim() && (
            <AddPhone customerId={customer.id} onSaved={(phone) => { setCustomers((cs) => cs.map((c) => (c.id === customer.id ? { ...c, phone } : c))); setFlashCustomer(false); setError(null); }} />
          )}
          {!customer && (
            <div className="relative">
              <input className="input" placeholder={tr("walkinSearch")} value={customerQuery} onChange={(e) => setCustomerQuery(e.target.value)} />
              {filteredCustomers.length > 0 && (
                <ul className="absolute z-10 mt-1 w-full rounded-lg border bg-white shadow">
                  {filteredCustomers.map((c) => (
                    <li key={c.id}>
                      <button className="w-full text-start px-3 py-2 hover:bg-gray-50" onClick={() => { setCustomerId(c.id); setCustomerQuery(""); }}>
                        {c.name} <span className="text-gray-500 text-sm">{c.phone}</span>
                        {c.type && c.type !== "regular" && <span className="ms-1 text-xs rounded bg-gray-100 px-1">{tr(`ct_${c.type}` as "ct_regular")}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {canAddCustomer && !showNewCustomer && (
                <button className="text-sm text-brand-700 underline mt-1" onClick={() => setShowNewCustomer(true)}>{tr("newCustomer")}</button>
              )}
              {showNewCustomer && (
                <NewCustomer
                  requirePhone={credit > 0}
                  initialName={customerQuery}
                  onCancel={() => setShowNewCustomer(false)}
                  onCreated={(c) => { setCustomers((cs) => [...cs, c]); setCustomerId(c.id); setShowNewCustomer(false); setCustomerQuery(""); setFlashCustomer(false); setError(null); }}
                />
              )}
            </div>
          )}
        </div>

        {/* Profit panel: helps decide the discount. Never printed on the receipt. */}
        {showProfit && lines.length > 0 && (
          <ProfitPanel
            lines={lines.map((l) => { const p = byId.get(l.productId)!; return { price: linePrice(l), cost: p.cost ?? 0, qty: l.qty }; })}
            discount={discountPaisa}
          />
        )}

        {/* Discount */}
        <div>
          <label className="label" htmlFor="discount">{tr("discountLabel")}</label>
          <input id="discount" className="input" inputMode="decimal" placeholder="0" value={discount} onChange={(e) => setDiscount(e.target.value)} />
        </div>

        {/* Payment */}
        <div>
          <label className="label">{tr("payment")}</label>
          <div className="space-y-2">
            {pays.map((p, i) => (
              <div key={i} className="flex gap-2">
                <select className="input !w-40" value={p.method} onChange={(e) => setPays((ps) => ps.map((x, j) => (j === i ? { ...x, method: e.target.value as PaymentMethod } : x)))}>
                  {METHODS.map((m) => <option key={m} value={m}>{methodLabel(tr, m)}</option>)}
                </select>
                <input
                  className="input"
                  inputMode="decimal"
                  placeholder={pays.length === 1 ? tr("fullAmount", { amt: formatRs(total) }) : tr("amount")}
                  value={p.amount}
                  onChange={(e) => setPays((ps) => ps.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                />
                {pays.length > 1 && <button className="text-red-600 px-2" onClick={() => setPays((ps) => ps.filter((_, j) => j !== i))}>✕</button>}
              </div>
            ))}
          </div>
          <div className="flex gap-3 mt-2 text-sm">
            <button className="text-brand-700 underline" onClick={() => setPays((ps) => [...ps.map((x) => (x.amount === "" ? { ...x, amount: "0" } : x)), { method: "easypaisa", amount: "" }])}>{tr("addMethod")}</button>
            <button className="text-amber-700 underline" onClick={() => { setPays([{ method: "cash", amount: "0" }]); if (!customer?.phone?.trim()) goToCustomer(); }}>{tr("fullCredit")}</button>
          </div>
          {credit > 0 && (
            <div className="mt-2 rounded-lg bg-amber-50 border border-amber-200 p-3">
              <div className="font-semibold text-amber-800">{tr("udhaarAmt", { amt: formatRs(credit) })}</div>
              <div className="flex flex-wrap gap-2 mt-2 items-center">
                <span className="text-sm">{tr("returnBy")}</span>
                <input className={`input !w-20 !py-1 text-center ${dueDaysOk ? "" : "!border-red-500"}`} inputMode="numeric" value={dueDaysText}
                  onChange={(e) => setDueDaysText(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))} aria-label={tr("returnBy")} />
                <span className="text-sm">{tr("daysWord")}</span>
                {[1, 7, 15, 30].map((d) => (
                  <button key={d} className={`btn !py-1 !px-2 text-sm ${dueDays === d ? "bg-amber-600 text-white" : "bg-white border"}`} onClick={() => setDueDaysText(String(d))}>{tr("days", { n: d })}</button>
                ))}
              </div>
              {dueDaysOk && <div className="text-xs text-gray-600 mt-1">{tr("dueOn", { date: dueDateLabel(dueDays) })}</div>}
              {!customer && <button className="text-sm text-red-700 underline mt-1" onClick={goToCustomer}>⚠ {tr("needCustomerForCredit")}</button>}
              {customer && !customer.phone?.trim() && <button className="text-sm text-red-700 underline mt-1" onClick={goToCustomer}>⚠ {tr("needPhoneForCredit")}</button>}
            </div>
          )}
        </div>

        {/* Summary */}
        <div className="rounded-lg bg-gray-50 p-3 space-y-1">
          <Row label={tr("subtotal")} value={formatRs(subtotal)} />
          {discountPaisa > 0 && <Row label={tr("discount")} value={"− " + formatRs(discountPaisa)} />}
          <Row label={tr("total")} value={formatRs(total)} big />
          <Row label={tr("received")} value={formatRs(received)} />
          {change > 0 && <Row label={tr("changeDue")} value={formatRs(change)} green />}
        </div>

        {error && <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-red-800">{error}</div>}
        {stockWarning && (
          <div className="rounded-lg bg-amber-50 border border-amber-300 p-3 text-amber-900 space-y-2">
            <div>{stockWarning}</div>
            {canOverrideStock && <button className="btn-danger w-full" disabled={pending} onClick={() => submit(true)}>{tr("overrideStock")}</button>}
          </div>
        )}
        <button className="btn-success w-full text-xl py-4" disabled={pending || !lines.length} onClick={() => submit(false)}>
          {pending ? tr("saving") : `✔ ${tr("completeSale")} — ${formatRs(total)}`}
        </button>
        {lines.length > 0 && !holdOpen && (
          <div className="flex gap-2">
            {!quotationId && <button className="btn-light flex-1" disabled={pending} onClick={() => setHoldOpen(true)}>⏸ {tr("holdBill")}</button>}
            <button className="flex-1 text-sm text-gray-500 underline" onClick={reset}>{tr("clearBill")}</button>
          </div>
        )}
        {lines.length > 0 && !quotationId && !quoteOpen && (
          <button className="w-full text-sm text-indigo-700 underline" onClick={() => setQuoteOpen(true)}>📝 {tr("makeQuote")}</button>
        )}
        {lines.length > 0 && quoteOpen && (
          <div className="rounded-lg border border-indigo-300 p-2 space-y-2">
            <div className="font-semibold text-indigo-900">📝 {tr("makeQuote")}</div>
            {!customer && (
              <div className="flex gap-2">
                <input className="input" placeholder={tr("name")} value={quoteName} onChange={(e) => setQuoteName(e.target.value)} />
                <input className="input" placeholder={tr("phone")} value={quotePhone} onChange={(e) => setQuotePhone(e.target.value)} />
              </div>
            )}
            <div className="flex gap-2 items-center text-sm">
              <span>{tr("quoteValid")}</span>
              {[3, 7, 15, 30].map((d) => (
                <button key={d} className={`btn !py-1 !px-2 ${quoteDays === d ? "bg-indigo-600 text-white" : "bg-white border"}`} onClick={() => setQuoteDays(d)}>{tr("days", { n: d })}</button>
              ))}
            </div>
            <input className="input" placeholder={tr("notes")} value={quoteNote} onChange={(e) => setQuoteNote(e.target.value)} />
            <div className="flex gap-2">
              <button className="btn-primary flex-1" disabled={pending} onClick={saveQuotation}>{tr("saveQuote")}</button>
              <button className="btn-light" onClick={() => setQuoteOpen(false)}>{tr("cancel")}</button>
            </div>
          </div>
        )}
        {lines.length > 0 && holdOpen && (
          <div className="rounded-lg border p-2 space-y-2">
            <input className="input" autoFocus placeholder={tr("holdLabel")} value={holdLabel}
              onChange={(e) => setHoldLabel(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") hold(); }} />
            <div className="flex gap-2">
              <button className="btn-primary flex-1" disabled={pending} onClick={hold}>⏸ {tr("holdBill")}</button>
              <button className="btn-light" onClick={() => { setHoldOpen(false); setHoldLabel(""); }}>{tr("cancel")}</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function ProfitPanel({ lines, discount }: { lines: { price: number; cost: number; qty: number }[]; discount: number }) {
  const tr = useT();
  // The panel can be hidden (e.g. when a customer is looking at the screen); the choice is remembered on this device.
  const [hidden, setHidden] = useState(() => typeof window !== "undefined" && localStorage.getItem("qh_hide_profit") === "1");
  const toggle = (h: boolean) => { setHidden(h); try { localStorage.setItem("qh_hide_profit", h ? "1" : "0"); } catch { /* ignore */ } };
  if (hidden) {
    return <button className="w-full text-sm text-brand-700 underline text-start" onClick={() => toggle(false)}>👁 {tr("showProfit")}</button>;
  }
  const b = billProfit(lines, discount);
  const loss = b.profitAfterDiscount < 0;
  return (
    <div className={`rounded-lg border p-3 space-y-1 ${loss ? "bg-red-50 border-red-300" : "bg-green-50 border-green-200"}`}>
      <div className="flex items-center justify-between">
        <h3 className="font-bold">💰 {tr("profitPanel")}</h3>
        <button className="text-sm text-gray-600 underline" onClick={() => toggle(true)}>{tr("hideProfit")}</button>
      </div>
      <Row label={tr("costTotal")} value={formatRs(b.costTotal)} />
      <Row label={tr("saleTotal")} value={formatRs(b.saleTotal)} />
      <Row label={tr("profitBeforeDiscount")} value={formatRs(b.profitBeforeDiscount)} />
      {discount > 0 && <Row label={tr("discount")} value={"− " + formatRs(discount)} />}
      <div className={`flex justify-between text-xl font-bold border-t pt-1 ${loss ? "text-red-700" : "text-green-700"}`}>
        <span>{tr("profitAfterDiscount")}</span>
        <span className="tabular-nums" dir="ltr">{formatRs(b.profitAfterDiscount)}{b.marginPct !== null ? ` (${b.marginPct}%)` : ""}</span>
      </div>
      {loss
        ? <div className="text-sm font-semibold text-red-700">⚠ {tr("lossWarning")}</div>
        : <div className="text-sm text-gray-700">{tr("maxDiscountNoLoss", { amt: formatRs(b.maxDiscountNoLoss) })}</div>}
      <div className="text-xs text-gray-500">{tr("profitPanelHint")}</div>
    </div>
  );
}

function Swatch({ color, big, small }: { color?: string | null; big?: boolean; small?: boolean }) {
  const size = big ? "w-14 h-14" : small ? "w-4 h-4" : "w-8 h-8";
  return color
    ? <span className={`${size} shrink-0 rounded border border-gray-300 inline-block`} style={{ backgroundColor: color }} aria-hidden />
    : <span className={`${size} shrink-0 rounded border border-dashed border-gray-300 bg-gray-50 inline-flex items-center justify-center ${big ? "text-2xl" : "text-xs"}`} aria-hidden>{small ? "" : "🎨"}</span>;
}

function ShadeLine({ p }: { p: PosProduct }) {
  if (!p.shadeName && !p.shadeCode) return null;
  return (
    <span className="block text-xs font-semibold text-fuchsia-800">
      {[p.shadeName, p.shadeCode, p.finish].filter(Boolean).join(" · ")}
    </span>
  );
}

function Row({ label, value, big, green }: { label: string; value: string; big?: boolean; green?: boolean }) {
  return (
    <div className={`flex justify-between ${big ? "text-xl font-bold border-t pt-1" : ""} ${green ? "text-green-700 font-bold" : ""}`}>
      <span>{label}</span><span className="tabular-nums" dir="ltr">{value}</span>
    </div>
  );
}

function NewCustomer({ initialName, onCreated, onCancel, requirePhone = false }: { initialName: string; onCreated: (c: Customer) => void; onCancel: () => void; requirePhone?: boolean }) {
  const [name, setName] = useState(initialName);
  const [phone, setPhone] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const tr = useT();
  return (
    <div className="mt-2 rounded-lg border p-3 space-y-2">
      <input className="input" placeholder={tr("name")} value={name} onChange={(e) => setName(e.target.value)} />
      <input className="input" placeholder={requirePhone ? `${tr("phone")} *` : tr("phone")} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      {requirePhone && <div className="text-xs text-gray-600">{tr("phoneNeededHint")}</div>}
      {err && <div className="text-sm text-red-700">{err}</div>}
      <div className="flex gap-2">
        <button className="btn-primary !py-1.5" disabled={pending} onClick={() => start(async () => {
          if (requirePhone && phone.replace(/\D/g, "").length < 7) return setErr(tr("needPhoneForCredit"));
          const r = await createCustomerAction({ name, phone });
          if (r.ok) onCreated({ id: r.data, name, phone, balance: 0 }); else setErr(r.error);
        })}>{tr("save")}</button>
        <button className="btn-light !py-1.5" onClick={onCancel}>{tr("cancel")}</button>
      </div>
    </div>
  );
}

/** Udhaar to a saved customer who has no phone number: add it right here, then the bill can be completed. */
function AddPhone({ customerId, onSaved }: { customerId: number; onSaved: (phone: string) => void }) {
  const tr = useT();
  const [phone, setPhone] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="mt-2 rounded-lg border border-red-300 bg-red-50 p-2 space-y-2">
      <div className="text-sm font-semibold text-red-700">⚠ {tr("needPhoneForCredit")}</div>
      <div className="flex gap-2">
        <input className="input" inputMode="tel" placeholder={`${tr("phone")} *`} value={phone} onChange={(e) => setPhone(e.target.value)} />
        <button className="btn-primary !py-1.5" disabled={pending} onClick={() => start(async () => {
          const r = await setCustomerPhoneAction(customerId, phone);
          if (r.ok) onSaved(phone.trim()); else setErr(r.error);
        })}>{tr("save")}</button>
      </div>
      {err && <div className="text-sm text-red-700">{err}</div>}
    </div>
  );
}

function dueDateLabel(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
