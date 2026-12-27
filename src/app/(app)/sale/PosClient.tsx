"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { completeSaleAction, editSaleAction, createCustomerAction, setCustomerPhoneAction, createQuotationAction, discardHeldBillAction, holdBillAction, resumeHeldBillAction, searchPosProductsAction, lookupPosProductAction, posProductsByIdsAction } from "@/app/actions";
import { useT } from "@/components/I18n";
import { Icon } from "@/components/Icon";
import QtyInput from "@/components/QtyInput";
import { ErrorBox, SectionIcon } from "@/components/ui";
import { SECTION_META, SECTIONS, saleHref, type Section } from "@/lib/sections";
import { methodLabel } from "@/lib/i18n";
import { billProfit, formatRs, lineTotal, toPaisa } from "@/lib/money";
import { enqueue, isNetworkError, tempBillNo } from "@/lib/offline";
import { roundQty } from "@/lib/qty";
import { makeMatcher, rankProducts } from "@/lib/search";
import type { PaymentMethod } from "@/lib/services/sales";
import type { PosProduct, PosSearchResult } from "@/lib/services/pos";

export type { PosProduct } from "@/lib/services/pos";
export type FromQuote = {
  id: number; quoteNo: string; customerId: number | null; discount: number; expired: boolean;
  lines: { productId: number; qty: number; price: number; mixNote: string | null }[];
};
/** A saved bill opened for editing by the Owner (owner's request, 15 Dec 2026). */
export type EditingBill = {
  id: number; billNo: string; customerId: number | null; discount: number; dueDays: number;
  lines: { productId: number; qty: number; price: number; mixNote: string | null }[];
  payments: { method: PaymentMethod; amount: number }[];
};
export type { Section } from "@/lib/sections";
type Customer = { id: number; name: string; phone: string | null; balance: number; type?: string };
export type HeldSummary = { id: number; createdAt: string; label: string; customerName: string | null; items: number };
type Line = { productId: number; qty: number; mixNote?: string; price?: number /* quoted price (FR-22) */ };
type PayRow = { method: PaymentMethod; amount: string };

const METHODS: PaymentMethod[] = ["cash", "card", "bank", "easypaisa", "jazzcash"];

const newTxnId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export default function PosClient({
  browse, onBill = [], customers: initialCustomers, canOverrideStock, canAddCustomer, showProfit = false, held = [], section = "A", fromQuote = null, editing = null,
}: {
  browse: PosSearchResult; onBill?: PosProduct[]; customers: Customer[]; canOverrideStock: boolean; canAddCustomer: boolean;
  showProfit?: boolean; held?: HeldSummary[]; section?: Section; fromQuote?: FromQuote | null; editing?: EditingBill | null;
}) {
  const paint = section === "paint";
  const tr = useT();
  const router = useRouter();
  const [holdOpen, setHoldOpen] = useState(false);
  const [holdLabel, setHoldLabel] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<Line[]>(() => (editing?.lines ?? fromQuote?.lines ?? []).map((l) => ({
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
  const [customerId, setCustomerId] = useState<number | null>(editing ? editing.customerId : fromQuote?.customerId ?? null);
  const [customerQuery, setCustomerQuery] = useState("");
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const initialDiscount = editing?.discount ?? fromQuote?.discount ?? 0;
  const [discount, setDiscount] = useState(initialDiscount ? String(initialDiscount / 100) : "");
  // Editing a bill starts with the money the customer already gave on it.
  const editPaid = editing?.payments.reduce((a, p) => a + p.amount, 0) ?? 0;
  const editTotal = editing ? editing.lines.reduce((a, l) => a + lineTotal(l.price, l.qty), 0) - editing.discount : 0;
  // A bill that was paid in full with one method: "paid in full" again, whatever the new total.
  const [pays, setPays] = useState<PayRow[]>(() => editing && editing.payments.length === 1 && editPaid >= editTotal
    ? [{ method: editing.payments[0].method, amount: "" }]
    : editing?.payments.length
    ? editing.payments.map((p) => ({ method: p.method, amount: String(p.amount / 100) }))
    : editing ? [{ method: "cash", amount: "0" }] : [{ method: "cash", amount: "" }]);
  // Owner's request (15 Dec 2026): pick how the customer paid — full, part now (rest goes to the khata), or all udhaar.
  const [payMode, setPayMode] = useState<"full" | "partial" | "credit">(() =>
    !editing ? "full" : editPaid === 0 ? "credit" : editPaid < editTotal ? "partial" : "full");
  const [editReason, setEditReason] = useState("");
  const paidInputRef = useRef<HTMLInputElement>(null);
  // Udhaar pay-back days: any number the owner chooses (1-365), with quick buttons.
  const [dueDaysText, setDueDaysText] = useState(String(editing?.dueDays ?? 15));
  const dueDays = Number(dueDaysText);
  const dueDaysOk = Number.isInteger(dueDays) && dueDays >= 1 && dueDays <= 365;
  const [error, setError] = useState<string | null>(null);
  const [stockWarning, setStockWarning] = useState<string | null>(null);
  const [negReason, setNegReason] = useState("");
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

  // Products are searched on the server (up to 10,000 in the shop). The screen keeps every product it has
  // been sent (search results, bill lines) so bill lines, prices and the profit panel work as before.
  const [byId, setById] = useState(() => new Map([...browse.items, ...onBill].map((p) => [p.id, p])));
  const remember = (list: PosProduct[]) => {
    if (!list.length) return;
    setById((m) => { const n = new Map(m); for (const p of list) n.set(p.id, p); return n; });
  };
  // Before anything is typed: the first page of products (by name). While typing: the server's answer for `forQuery`.
  const [browseList, setBrowseList] = useState({ items: browse.items, total: browse.total, hasMore: browse.hasMore });
  const [found, setFound] = useState<{ forQuery: string; items: PosProduct[]; total: number; hasMore: boolean }>(
    { forQuery: "", items: [], total: 0, hasMore: false },
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const queryRef = useRef("");
  const byIdRef = useRef(byId);
  useEffect(() => { queryRef.current = query; byIdRef.current = byId; });
  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    let stale = false;
    // A short wait so fast typing (or a barcode scanner) sends one request, not one per letter.
    const t = setTimeout(async () => {
      try {
        const r = await searchPosProductsAction({ section, q });
        if (stale || !r.ok) return;
        remember(r.data.items);
        setFound({ forQuery: q, items: r.data.items, total: r.data.total, hasMore: r.data.hasMore });
      } catch {
        // No connection: search the products this screen already has.
        if (!stale) setFound({ forQuery: q, items: rankProducts([...byIdRef.current.values()], q, 60), total: 0, hasMore: false });
      }
    }, 120);
    return () => { stale = true; clearTimeout(t); };
  }, [query, section]);

  const typedQ = query.trim();
  // Shown now. While the answer for new letters is on its way, the last answer is narrowed down on this screen.
  const view = !typedQ ? { forQuery: "", ...browseList }
    : found.forQuery === typedQ ? found
    : { forQuery: found.forQuery, total: 0, hasMore: false,
        items: found.forQuery && typedQ.startsWith(found.forQuery)
          ? found.items.filter((p) => makeMatcher(typedQ)?.(p.name, p.code, p.barcode, p.brand, p.size, p.shadeName, p.shadeCode, p.finish))
          : [] };
  const results = view.items;
  const searching = !!typedQ && found.forQuery !== typedQ;

  async function loadMore() {
    const forQuery = view.forQuery;
    setLoadingMore(true);
    try {
      const r = await searchPosProductsAction({ section, q: forQuery, offset: view.items.length });
      if (!r.ok || queryRef.current.trim() !== forQuery) return;
      remember(r.data.items);
      const add = <T extends { items: PosProduct[]; hasMore: boolean }>(f: T): T => ({ ...f, items: [...f.items, ...r.data.items], hasMore: r.data.hasMore });
      if (forQuery) setFound(add); else setBrowseList(add);
    } catch { /* offline: nothing more to show */ } finally { setLoadingMore(false); }
  }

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
    if (p.amount.trim() === "") return pays.length === 1 && payMode === "full" ? total : 0;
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

  /** Typing in the quantity box never removes the line: an unfinished number is 0 until it is complete. */
  function typeQty(productId: number, qty: number) {
    setError(null);
    setStockWarning(null);
    setLines((ls) => ls.map((l) => (l.productId === productId ? { ...l, qty } : l)));
  }
  const missingQty = lines.find((l) => !(l.qty > 0));
  const missingQtyError = () => tr("qtyMissing", { name: byId.get(missingQty!.productId)!.name });

  function setMix(productId: number, mixNote: string) {
    setLines((ls) => ls.map((l) => (l.productId === productId ? { ...l, mixNote } : l)));
  }

  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" && suggestions.length) { e.preventDefault(); setHi((h) => (h + 1) % suggestions.length); return; }
    if (e.key === "ArrowUp" && suggestions.length) { e.preventDefault(); setHi((h) => (h - 1 + suggestions.length) % suggestions.length); return; }
    if (e.key === "Escape") { setQuery(""); return; }
    if (e.key !== "Enter") return;
    e.preventDefault();
    const typed = query.trim();
    const q = typed.toLowerCase();
    if (!q) return;
    // Barcode scanners type the code and press Enter: add an exact match straight away.
    const known = [...byId.values()];
    const exact = known.find((p) => p.code.toLowerCase() === q || (p.barcode && p.barcode.toLowerCase() === q));
    if (exact) return pickProduct(exact);
    // The cashier moved to a suggestion with the arrow keys: that one.
    if (hi > 0 && view.forQuery === typed && suggestions[hi]) return pickProduct(suggestions[hi]);
    // Not on this screen yet: ask the server (exact code / barcode, or in Paints a shade code with one pack size).
    const shownForThis = view.forQuery === typed ? suggestions[hi] ?? null : null;
    // Empty the box at once so the next scan starts clean while the server answers.
    setQuery(""); setHi(0);
    const notFound = () => { if (!queryRef.current.trim()) setQuery(typed); };
    void (async () => {
      try {
        const r = await lookupPosProductAction(section, typed);
        if (r.ok && r.data) { remember([r.data]); return pickProduct(r.data, typed); }
        if (shownForThis) return pickProduct(shownForThis, typed);
        const s2 = await searchPosProductsAction({ section, q: typed });
        if (s2.ok && s2.data.items[0]) { remember(s2.data.items); pickProduct(s2.data.items[0], typed); } else notFound();
      } catch {
        // No connection: use what this screen already has.
        const local = (paint ? known.filter((p) => p.shadeCode && p.shadeCode.toLowerCase() === q) : []);
        const pick = local.length === 1 ? local[0] : shownForThis ?? rankProducts(known, typed, 1)[0];
        if (pick) pickProduct(pick, typed); else notFound();
      }
    })();
  }

  /** Adds a product and clears the search box (unless the cashier has already typed / scanned something new). */
  function pickProduct(p: PosProduct, forQuery?: string) {
    add(p);
    if (forQuery === undefined || queryRef.current.trim() === forQuery) { setQuery(""); setHi(0); }
    searchRef.current?.focus();
  }

  function reset() {
    setLines([]); setCustomerId(null); setCustomerQuery(""); setDiscount(""); setPays([{ method: "cash", amount: "" }]); setPayMode("full");
    setDueDaysText("15"); setFlashCustomer(false); setError(null); setStockWarning(null); setNegReason(""); setDone(null); setTxnId(newTxnId()); setQuery(""); setNotice(null);
    setQuotationId(null); setQuoteOpen(false); setQuoteDone(null); setQuoteName(""); setQuotePhone(""); setQuoteNote("");
    if (fromQuote || editing) router.replace(saleHref(section));
    setTimeout(() => searchRef.current?.focus(), 0);
  }

  // SRS FR-21: park this bill and start a new one; nothing is sold yet.
  function hold() {
    setError(null);
    if (missingQty) return setError(missingQtyError());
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
    if (missingQty) return setError(missingQtyError());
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
      // The held bill's products may not be on this screen yet: get them from the server.
      const got = await posProductsByIdsAction(section, r.data.lines.map((l) => l.productId));
      const have = new Set([...byId.keys(), ...(got.ok ? got.data.map((p) => p.id) : [])]);
      if (got.ok) remember(got.data);
      const kept = r.data.lines.filter((l) => have.has(l.productId))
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
    if (missingQty) return setError(missingQtyError());
    if (discountPaisa > subtotal) return setError(tr("discountTooBig"));
    if (editing && editReason.trim().length < 3) return setError(tr("editReasonNeeded"));
    if (allowNegativeStock && negReason.trim().length < 3) return setError(tr("belowZeroReason"));
    if (payMode === "partial" && pays.every((p) => p.amount.trim() === "")) { paidInputRef.current?.focus(); return setError(tr("paidNowMissing")); }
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
      negativeStockReason: allowNegativeStock ? negReason.trim() : null,
    };
    // No connection: keep the bill on this device; it is sent automatically later.
    const saveOffline = () => {
      const prices: Record<string, number> = {};
      for (const l of lines) prices[String(l.productId)] = linePrice(l);
      const tempNo = tempBillNo();
      enqueue({ input: { ...input, allowNegativeStock: false, offline: { createdAt: new Date().toISOString(), prices } }, tempNo, total });
      setDone({ saleId: null, billNo: tempNo, change, credit, total, offline: true });
    };
    if (editing) {
      // An edit needs the shop computer: it is never kept offline.
      if (typeof navigator !== "undefined" && !navigator.onLine) return setError(tr("editNeedsConnection"));
      return startTransition(async () => {
        const r = await editSaleAction(editing.id, input, editReason);
        // The old bill is now cancelled, so this screen cannot stay on it: open the new bill.
        if (r.ok) router.replace(`/bills/${r.data.saleId}?edited=1`);
        else if (r.code === "INSUFFICIENT_STOCK_OVERRIDABLE") setStockWarning(r.error);
        else setError(r.error);
      });
    }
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
      <div className="max-w-md mx-auto card !p-8 text-center space-y-4 mt-10">
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-brand-50 text-brand-600 ring-8 ring-brand-50/50"><Icon name="quote" className="size-7" /></span>
        <h1 className="page-title !mb-0">{tr("quoteSaved")}</h1>
        <div className="text-lg">{tr("quoteNo")}: <b>{quoteDone.quoteNo}</b></div>
        <div className="text-lg">{tr("total")}: <b>{formatRs(quoteDone.total)}</b></div>
        <p className="text-slate-600">{tr("quoteNoStock")}</p>
        <div className="flex gap-3 justify-center pt-2">
          <a className="btn-light" href={`/quotation/${quoteDone.id}`} target="_blank"><Icon name="printer" className="size-4" />{tr("printQuote")}</a>
          <button className="btn-primary" onClick={reset} autoFocus>{tr("nextBill")}</button>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="max-w-md mx-auto card !p-8 text-center space-y-4 mt-10">
        <span className={`mx-auto grid size-14 place-items-center rounded-full ring-8 ${done.offline ? "bg-amber-50 text-amber-600 ring-amber-50/50" : "bg-emerald-50 text-emerald-600 ring-emerald-50/50"}`}><Icon name={done.offline ? "wifiOff" : "checkCircle"} className="size-7" /></span>
        <h1 className="page-title !mb-0">{tr("billSaved")}</h1>
        {done.offline && <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-amber-900">{tr("offlineSaved")}</div>}
        <div className="text-lg">{done.offline ? tr("tempBillNo") : tr("billNo")}: <b>{done.billNo}</b></div>
        <div className="text-lg">{tr("total")}: <b>{formatRs(done.total)}</b></div>
        {done.change > 0 && <div className="text-2xl font-bold text-green-700">{tr("giveChange", { amt: formatRs(done.change) })}</div>}
        {done.credit > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
            <div>{tr("paidNowAmt")}: <b dir="ltr">{formatRs(done.total - done.credit)}</b></div>
            <div className="text-lg">{tr("restToKhata")}: <b dir="ltr">{formatRs(done.credit)}</b></div>
          </div>
        )}
        <div className="flex gap-3 justify-center pt-2">
          {done.saleId && <a className="btn-light" href={`/receipt/${done.saleId}`} target="_blank"><Icon name="printer" className="size-4" />{tr("printReceipt")}</a>}
          {done.saleId && <a className="btn-light" href={`/bills/${done.saleId}`}><Icon name="link" className="size-4" />{tr("shareBill")}</a>}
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
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <SectionIcon s={section} size="lg" />
          <div className="me-auto">
            <h1 className="text-[1.5rem] font-bold leading-tight tracking-tight">{tr("saleTitle")}</h1>
            <div className="text-sm text-slate-500">
              {tr(SECTION_META[section].label)}
              <span className="mx-1.5 text-slate-300">·</span>
              <Link href={`/bills?section=${section}`} className="link">{tr("oldBills")}</Link>
            </div>
          </div>
          <nav className="seg">
            {SECTIONS.map((s) => (
              <Link key={s} href={saleHref(s)} className="seg-item" data-active={s === section}>
                <Icon name={SECTION_META[s].icon} className={`size-4 ${SECTION_META[s].accent}`} />{tr(SECTION_META[s].label)}
              </Link>
            ))}
          </nav>
        </div>
        <div className="relative">
          <input
            ref={searchRef}
            autoFocus
            autoComplete="off"
            role="combobox"
            aria-expanded={suggestions.length > 0}
            className="input-search !h-14 !text-lg !ps-12 !shadow-card [background-size:1.3rem] [background-position:1rem_center] rtl:[background-position:calc(100%-1rem)_center]"
            placeholder={paint ? tr("paintSearchPlaceholder") : tr("searchPlaceholder")}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setHi(0); }}
            onKeyDown={onSearchKey}
          />
          {query.trim() !== "" && (
            <ul role="listbox" className="absolute z-20 mt-1.5 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-raised">
              {suggestions.map((p, i) => (
                <li key={p.id} role="option" aria-selected={i === hi}>
                  <button
                    type="button"
                    onMouseEnter={() => setHi(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pickProduct(p)}
                    className={`w-full text-start px-4 py-2.5 flex items-center gap-3 border-b border-slate-100 ${i === hi ? "bg-brand-50" : ""}`}
                  >
                    {paint && <Swatch color={p.shadeColor} />}
                    <span className="flex-1 min-w-0">
                      <span className="font-semibold block truncate">{p.name}</span>
                      {paint && <ShadeLine p={p} />}
                      <span className="text-xs text-slate-500">{p.code}{p.brand ? ` · ${p.brand}` : ""}{p.size ? ` · ${p.size}` : ""}{p.barcode ? ` · ${p.barcode}` : ""} · {p.unit}</span>
                    </span>
                    <span className="text-end whitespace-nowrap">
                      <span className="font-semibold text-slate-900 block tabular-nums" dir="ltr">{formatRs(priceFor(p))}</span>
                      <span className={`text-xs ${p.qty <= 0 ? "text-red-600 font-semibold" : "text-slate-500"}`}>{tr("stock")}: {p.qty}</span>
                    </span>
                  </button>
                </li>
              ))}
              {!suggestions.length && <li className="px-4 py-3 text-slate-500">{searching ? tr("searching") : tr("noProduct")}</li>}
            </ul>
          )}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
          {results.map((p) => (
            <button key={p.id} onClick={() => add(p)} className="card !p-3.5 text-start transition hover:border-brand-300 hover:shadow-raised active:scale-[0.99] flex gap-3 items-start">
              {paint && (p.shadeColor || !p.photo)
                ? <Swatch color={p.shadeColor} big />
                : p.photo ? <img src={p.photo} alt="" className="size-12 object-cover rounded-lg ring-1 ring-slate-200" /> : <div className="size-12 shrink-0 rounded-lg bg-slate-100 text-slate-400 grid place-items-center"><Icon name="package" className="size-5" /></div>}
              <div className="min-w-0 flex-1">
                <div className="font-semibold leading-snug text-slate-900">{p.name}</div>
                {paint && <ShadeLine p={p} />}
                <div className="mt-0.5 text-xs text-slate-500">{p.code}{p.brand ? ` · ${p.brand}` : ""}{p.size ? ` · ${p.size}` : ""} · {p.unit}</div>
                <div className="flex flex-wrap items-center justify-between gap-x-2 mt-2">
                  <span className="font-bold text-slate-900 whitespace-nowrap tabular-nums" dir="ltr">{formatRs(priceFor(p))}</span>
                  <span className={`rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${p.qty <= 0 ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-600"}`}>{tr("stock")}: {p.qty}</span>
                </div>
              </div>
            </button>
          ))}
          {!results.length && <div className="col-span-full rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500">{searching ? tr("searching") : tr("noProduct")}</div>}
        </div>
        {view.hasMore && view.forQuery === typedQ && (
          <div className="mt-4 text-center">
            <button type="button" className="btn-light" disabled={loadingMore} onClick={loadMore}>
              {tr("showMoreProducts", { shown: view.items.length, total: view.total })}
            </button>
          </div>
        )}
      </section>

      {/* On phones the bill is below the product list: a bottom bar jumps to it. */}
      {lines.length > 0 && (
        <a href="#bill" className="lg:hidden fixed bottom-3 left-3 right-3 z-20 btn-success !py-3 shadow-raised">
          {tr("viewBill", { n: lines.length, amt: formatRs(total) })}
        </a>
      )}

      {/* Current bill */}
      <section id="bill" className="card !p-5 lg:sticky lg:top-6 self-start space-y-5 scroll-mt-4">
        {held.length > 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
            <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-amber-900"><Icon name="clock" className="size-4" />{tr("heldBills", { n: held.length })}</div>
            <ul className="space-y-1">
              {held.map((h) => (
                <li key={h.id} className="flex items-center gap-2 text-sm">
                  <span className="flex-1 min-w-0 truncate">
                    <b>{h.label || h.customerName || `#${h.id}`}</b>{" "}
                    <span className="text-slate-600">· {tr("heldItems", { n: h.items })} · {new Date(h.createdAt).toLocaleTimeString("en-PK", { hour: "2-digit", minute: "2-digit" })}</span>
                  </span>
                  <button className="btn-primary !py-1 !px-2 text-sm" disabled={pending} onClick={() => resumeHeld(h.id)}>{tr("resume")}</button>
                  <button className="text-red-600 underline text-xs" disabled={pending} onClick={() => discardHeld(h.id)}>{tr("discardHeld")}</button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {notice && <div className="rounded-lg bg-green-50 border border-green-200 p-2 text-green-800">{notice}</div>}
        {editing && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 space-y-2">
            <div className="flex items-center gap-1.5 font-semibold"><Icon name="edit" className="size-4" />{tr("editingBill", { no: editing.billNo })}</div>
            <div className="text-xs">{tr("editingBillHint")}</div>
            <input className="input !py-1.5" placeholder={tr("editReasonPh")} value={editReason} onChange={(e) => setEditReason(e.target.value)} aria-label={tr("editReasonPh")} />
            <Link href={`/bills/${editing.id}`} className="inline-block text-xs font-medium underline">{tr("editCancel")}</Link>
          </div>
        )}
        {quotationId && fromQuote && (
          <div className="rounded-lg border border-brand-200 bg-brand-50 p-3 text-brand-900 text-sm">
            <div className="flex items-center gap-1.5"><Icon name="quote" className="size-4" />{tr("fromQuote", { no: fromQuote.quoteNo })}</div>
            {fromQuote.expired && <div className="mt-1 flex items-center gap-1.5 font-semibold text-amber-800"><Icon name="alert" className="size-4" />{tr("quoteExpiredNote")}</div>}
          </div>
        )}
        <div>
          <div className="mb-3 flex items-center gap-2">
            <Icon name="receipt" className="size-5 text-slate-400" />
            <h2 className="text-[1.05rem] font-semibold">{tr("billItems", { n: lines.length })}</h2>
          </div>
          {!lines.length && <p className="rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500">{tr("billEmptyHint")}</p>}
          <ul className="divide-y divide-slate-100">
            {lines.map((l) => {
              const p = byId.get(l.productId)!;
              // Editing: what the old bill took goes back to stock first.
              const avail = p.qty + (editing?.lines.find((o) => o.productId === l.productId)?.qty ?? 0);
              const over = l.qty > avail;
              return (
                <li key={l.productId} className="py-3">
                  <div className="flex justify-between gap-2">
                    <div className="font-semibold leading-tight flex items-center gap-2">{paint && <Swatch color={p.shadeColor} small />}{p.name}</div>
                    <button className="grid size-7 place-items-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600" onClick={() => setQty(p.id, 0)} aria-label={tr("remove")}><Icon name="x" className="size-4" /></button>
                  </div>
                  <div className="flex items-center gap-2 mt-2">
                    <button className="btn-light !size-8 !p-0 text-lg" onClick={() => setQty(p.id, roundQty(l.qty - 1))}>−</button>
                    <QtyInput className="!w-16 !px-1" qty={l.qty} onQty={(v) => typeQty(p.id, v)} label={`${tr("qty")} ${p.name}`} />
                    <button className="btn-light !size-8 !p-0 text-lg" onClick={() => setQty(p.id, roundQty(l.qty + 1))}>+</button>
                    <span className="text-xs text-slate-500" dir="ltr">{p.unit} × {formatRs(linePrice(l))}</span>
                    <span className="ms-auto font-semibold tabular-nums" dir="ltr">{formatRs(lineTotal(linePrice(l), l.qty))}</span>
                  </div>
                  {over && <div className="text-xs text-red-600 mt-1">{tr("onlyInStock", { n: avail })}</div>}
                  {/* SRS PT-04: custom mixing formula for this line (printed on the bill, kept in the customer's record). */}
                  {paint && (p.shadeName || p.shadeCode) && (
                    <label className="block mt-2">
                      <span className="text-xs text-slate-600">{tr("mixNote")}{p.formula ? ` · ${tr("fromSavedFormula")}` : ""}</span>
                      <input className="input !py-1 text-sm" placeholder={tr("mixNoteHint")} maxLength={500}
                        value={l.mixNote ?? ""} onChange={(e) => setMix(p.id, e.target.value)} />
                    </label>
                  )}
                  {l.price !== undefined
                    ? <div className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-brand-700"><Icon name={editing ? "edit" : "quote"} className="size-3.5" />{tr(editing ? "billPriceKept" : "quotedPrice")}</div>
                    : rateType && p.rates?.[rateType] !== undefined && <div className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-brand-700"><Icon name="star" className="size-3.5" />{tr(`rate_${rateType}`)}</div>}
                  {showProfit && p.cost !== undefined && linePrice(l) < p.cost && (
                    <div className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-red-700"><Icon name="alert" className="size-3.5" />{tr("belowCost")} ({formatRs(p.cost)})</div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        {/* Customer */}
        <div ref={customerBoxRef} className={credit > 0 && (!customer || !customer.phone?.trim()) ? `rounded-lg p-2 -m-2 border-2 ${flashCustomer ? "border-red-500 bg-red-50" : "border-amber-300"}` : ""}>
          <label className="label">{tr("customer")}</label>
          {credit > 0 && !customer && <div className="mb-2 flex items-start gap-1.5 text-sm font-semibold text-red-700"><Icon name="alert" className="mt-0.5 size-4" />{tr("creditNeedsCustomer")}</div>}
          {customer ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-brand-100 bg-brand-50/60 px-3 py-2.5">
              <div>
                <div className="font-semibold">{customer.name}</div>
                <div className="text-xs text-slate-600">{customer.phone} {customer.balance > 0 && `· ${tr("previousDue", { amt: formatRs(customer.balance) })}`}</div>
              </div>
              <button className="text-sm link" onClick={() => setCustomerId(null)}>{tr("change")}</button>
            </div>
          ) : null}
          {customer && credit > 0 && !customer.phone?.trim() && (
            <AddPhone customerId={customer.id} onSaved={(phone) => { setCustomers((cs) => cs.map((c) => (c.id === customer.id ? { ...c, phone } : c))); setFlashCustomer(false); setError(null); }} />
          )}
          {!customer && (
            <div className="relative">
              <input className="input-search" placeholder={tr("walkinSearch")} value={customerQuery} onChange={(e) => setCustomerQuery(e.target.value)} />
              {filteredCustomers.length > 0 && (
                <ul className="absolute z-10 mt-1.5 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-raised">
                  {filteredCustomers.map((c) => (
                    <li key={c.id}>
                      <button className="w-full text-start px-3 py-2.5 hover:bg-slate-50" onClick={() => { setCustomerId(c.id); setCustomerQuery(""); }}>
                        {c.name} <span className="text-slate-500 text-sm">{c.phone}</span>
                        {c.type && c.type !== "regular" && <span className="ms-1 text-xs rounded bg-slate-100 px-1">{tr(`ct_${c.type}` as "ct_regular")}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {canAddCustomer && !showNewCustomer && (
                <button className="text-sm link mt-2" onClick={() => setShowNewCustomer(true)}>{tr("newCustomer")}</button>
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

        {/* Payment: full / part now (rest to khata) / all udhaar */}
        <div>
          <label className="label">{tr("payHow")}</label>
          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={tr("payHow")}>
            {([
              ["full", "payFull", "banknote"],
              ["partial", "payPartial", "coins"],
              ["credit", "payCredit", "book"],
            ] as const).map(([m, label, icon]) => (
              <button key={m} type="button" role="radio" aria-checked={payMode === m}
                className={`flex flex-col items-center gap-1 rounded-lg border px-2 py-2.5 text-[0.82rem] font-semibold transition ${payMode === m
                  ? m === "full" ? "border-emerald-500 bg-emerald-50 text-emerald-800 ring-2 ring-emerald-100"
                    : "border-amber-500 bg-amber-50 text-amber-900 ring-2 ring-amber-100"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
                onClick={() => {
                  setPayMode(m);
                  if (m === "full") setPays([{ method: pays[0]?.method ?? "cash", amount: "" }]);
                  if (m === "partial") { setPays([{ method: pays[0]?.method ?? "cash", amount: "" }]); setTimeout(() => paidInputRef.current?.focus(), 0); }
                  if (m === "credit") { setPays([{ method: "cash", amount: "0" }]); if (!customer?.phone?.trim()) goToCustomer(); }
                }}>
                <Icon name={icon} className="size-[1.1rem]" />{tr(label)}
              </button>
            ))}
          </div>
          {payMode !== "credit" && (
            <div className="mt-3 space-y-2">
              {payMode === "partial" && <div className="text-sm font-medium text-slate-700">{tr("paidNowQ")}</div>}
              {pays.map((p, i) => (
                <div key={i} className="flex gap-2">
                  <select className="input !w-40" value={p.method} onChange={(e) => setPays((ps) => ps.map((x, j) => (j === i ? { ...x, method: e.target.value as PaymentMethod } : x)))}>
                    {METHODS.map((m) => <option key={m} value={m}>{methodLabel(tr, m)}</option>)}
                  </select>
                  <input
                    ref={i === 0 ? paidInputRef : undefined}
                    className="input"
                    inputMode="decimal"
                    placeholder={pays.length === 1 && payMode === "full" ? tr("fullAmount", { amt: formatRs(total) }) : tr("amount")}
                    value={p.amount}
                    onChange={(e) => {
                      const v = e.target.value;
                      setPays((ps) => ps.map((x, j) => (j === i ? { ...x, amount: v } : x)));
                      // Typing less than the total in "full" means part payment.
                      if (payMode === "full" && pays.length === 1) { try { if (v.trim() && toPaisa(v) < total) setPayMode("partial"); } catch { /* not a number yet */ } }
                    }}
                  />
                  {pays.length > 1 && <button className="grid w-9 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={tr("remove")} onClick={() => setPays((ps) => ps.filter((_, j) => j !== i))}><Icon name="x" className="size-4" /></button>}
                </div>
              ))}
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {payMode === "partial" && pays.length === 1 && total > 0 && (
                  <button className="font-medium text-amber-700 hover:underline" onClick={() => setPays([{ ...pays[0], amount: String(Math.floor(total / 2) / 100) }])}>
                    {tr("payHalf", { amt: formatRs(Math.floor(total / 2)) })}
                  </button>
                )}
                <button className="link" onClick={() => setPays((ps) => [...ps.map((x) => (x.amount === "" ? { ...x, amount: "0" } : x)), { method: "easypaisa", amount: "" }])}>{tr("addMethod")}</button>
              </div>
            </div>
          )}
          {payMode === "partial" && lines.length > 0 && credit === 0 && received >= total && (
            <div className="mt-2 text-sm text-emerald-700">{tr("partialIsFull")}</div>
          )}
          {credit > 0 && (
            <div className="mt-3 rounded-xl bg-amber-50 border border-amber-200 p-3">
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div><div className="text-slate-500">{tr("paidNowAmt")}</div><div className="font-semibold text-slate-900" dir="ltr">{formatRs(received)}</div></div>
                <div><div className="text-slate-500">{tr("restToKhata")}</div><div className="font-semibold text-amber-800" dir="ltr">{formatRs(credit)}</div></div>
              </div>
              {customer && customer.phone?.trim() && <div className="mt-1.5 text-xs text-amber-800">{tr("khataWillOpen", { name: customer.name })}</div>}
              <div className="flex flex-wrap gap-2 mt-2 items-center">
                <span className="text-sm">{tr("returnBy")}</span>
                <input className={`input !w-20 !py-1 text-center ${dueDaysOk ? "" : "!border-red-500"}`} inputMode="numeric" value={dueDaysText}
                  onChange={(e) => setDueDaysText(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))} aria-label={tr("returnBy")} />
                <span className="text-sm">{tr("daysWord")}</span>
                {[1, 7, 15, 30].map((d) => (
                  <button key={d} className={`btn btn-sm ${dueDays === d ? "bg-amber-600 text-white" : "border border-amber-200 bg-white text-amber-900 hover:bg-amber-100"}`} onClick={() => setDueDaysText(String(d))}>{tr("days", { n: d })}</button>
                ))}
              </div>
              {dueDaysOk && <div className="text-xs text-slate-600 mt-1">{tr("dueOn", { date: dueDateLabel(dueDays) })}</div>}
              {!customer && <button className="mt-2 flex items-center gap-1.5 text-sm font-medium text-red-700 hover:underline" onClick={goToCustomer}><Icon name="alert" className="size-4" />{tr("needCustomerForCredit")}</button>}
              {customer && !customer.phone?.trim() && <button className="mt-2 flex items-center gap-1.5 text-start text-sm font-medium text-red-700 hover:underline" onClick={goToCustomer}><Icon name="alert" className="size-4 shrink-0" />{tr("needPhoneForCredit")}</button>}
            </div>
          )}
        </div>

        {/* Summary */}
        <div className="rounded-xl bg-slate-50 px-4 py-3 space-y-1.5 ring-1 ring-inset ring-slate-200/70">
          <Row label={tr("subtotal")} value={formatRs(subtotal)} />
          {discountPaisa > 0 && <Row label={tr("discount")} value={"− " + formatRs(discountPaisa)} />}
          <Row label={tr("total")} value={formatRs(total)} big />
          <Row label={tr("received")} value={formatRs(received)} />
          {change > 0 && <Row label={tr("changeDue")} value={formatRs(change)} green />}
        </div>

        <ErrorBox error={error} />
        {stockWarning && (
          <div className="rounded-lg bg-amber-50 border border-amber-300 p-3 text-amber-900 space-y-2">
            <div>{stockWarning}</div>
            {canOverrideStock && <>
              <input className="input !py-1.5" placeholder={tr("belowZeroReason")} aria-label={tr("belowZeroReason")} value={negReason} onChange={(e) => setNegReason(e.target.value)} />
              <button className="btn-danger w-full" disabled={pending || negReason.trim().length < 3} onClick={() => submit(true)}>{tr("overrideStock")}</button>
            </>}
          </div>
        )}
        <button className="btn-success w-full !py-3.5 !text-[1.05rem] justify-between" disabled={pending || !lines.length} onClick={() => submit(false)}>
          {pending ? <span className="mx-auto">{tr("saving")}</span> : <>
            <span className="flex items-center gap-2"><Icon name="check" className="size-5" />{editing ? tr("saveEditedBill") : tr("completeSale")}</span>
            <span className="tabular-nums" dir="ltr">{formatRs(total)}</span>
          </>}
        </button>
        {lines.length > 0 && !holdOpen && (
          <div className="flex gap-2">
            {!quotationId && !editing && <button className="btn-light flex-1" disabled={pending} onClick={() => setHoldOpen(true)}><Icon name="clock" className="size-4" />{tr("holdBill")}</button>}
            <button className="btn-ghost flex-1 !text-red-600 hover:!bg-red-50" onClick={reset}><Icon name="x" className="size-4" />{tr("clearBill")}</button>
          </div>
        )}
        {lines.length > 0 && !quotationId && !quoteOpen && !editing && (
          <button className="btn-ghost w-full !text-brand-700 hover:!bg-brand-50" onClick={() => setQuoteOpen(true)}><Icon name="quote" className="size-4" />{tr("makeQuote")}</button>
        )}
        {lines.length > 0 && quoteOpen && (
          <div className="rounded-xl border border-brand-200 bg-brand-50/40 p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 font-semibold text-brand-900"><Icon name="quote" className="size-4" />{tr("makeQuote")}</div>
            {!customer && (
              <div className="flex gap-2">
                <input className="input" placeholder={tr("name")} value={quoteName} onChange={(e) => setQuoteName(e.target.value)} />
                <input className="input" placeholder={tr("phone")} value={quotePhone} onChange={(e) => setQuotePhone(e.target.value)} />
              </div>
            )}
            <div className="flex gap-2 items-center text-sm">
              <span>{tr("quoteValid")}</span>
              {[3, 7, 15, 30].map((d) => (
                <button key={d} className={`btn btn-sm ${quoteDays === d ? "bg-brand-600 text-white" : "border border-slate-300 bg-white text-slate-700"}`} onClick={() => setQuoteDays(d)}>{tr("days", { n: d })}</button>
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
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
            <input className="input" autoFocus placeholder={tr("holdLabel")} value={holdLabel}
              onChange={(e) => setHoldLabel(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") hold(); }} />
            <div className="flex gap-2">
              <button className="btn-primary flex-1" disabled={pending} onClick={hold}><Icon name="clock" className="size-4" />{tr("holdBill")}</button>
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
    return <button className="flex w-full items-center gap-1.5 text-sm link text-start" onClick={() => toggle(false)}><Icon name="eye" className="size-4" />{tr("showProfit")}</button>;
  }
  const b = billProfit(lines, discount);
  const loss = b.profitAfterDiscount < 0;
  return (
    <div className={`rounded-xl border p-4 space-y-1.5 text-sm ${loss ? "bg-red-50 border-red-200" : "bg-emerald-50/60 border-emerald-200"}`}>
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 font-semibold"><Icon name="coins" className="size-4 text-slate-500" />{tr("profitPanel")}</h3>
        <button className="text-xs font-medium text-slate-500 hover:text-slate-800 hover:underline" onClick={() => toggle(true)}>{tr("hideProfit")}</button>
      </div>
      <Row label={tr("costTotal")} value={formatRs(b.costTotal)} />
      <Row label={tr("saleTotal")} value={formatRs(b.saleTotal)} />
      <Row label={tr("profitBeforeDiscount")} value={formatRs(b.profitBeforeDiscount)} />
      {discount > 0 && <Row label={tr("discount")} value={"− " + formatRs(discount)} />}
      <div className={`flex justify-between text-base font-bold border-t border-black/10 pt-1.5 ${loss ? "text-red-700" : "text-emerald-700"}`}>
        <span>{tr("profitAfterDiscount")}</span>
        <span className="tabular-nums" dir="ltr">{formatRs(b.profitAfterDiscount)}{b.marginPct !== null ? ` (${b.marginPct}%)` : ""}</span>
      </div>
      {loss
        ? <div className="flex items-center gap-1.5 text-sm font-semibold text-red-700"><Icon name="alert" className="size-4" />{tr("lossWarning")}</div>
        : <div className="text-sm text-slate-700">{tr("maxDiscountNoLoss", { amt: formatRs(b.maxDiscountNoLoss) })}</div>}
      <div className="text-xs text-slate-500">{tr("profitPanelHint")}</div>
    </div>
  );
}

function Swatch({ color, big, small }: { color?: string | null; big?: boolean; small?: boolean }) {
  const size = big ? "size-12" : small ? "size-4" : "size-8";
  return color
    ? <span className={`${size} shrink-0 rounded-lg ring-1 ring-inset ring-black/10 inline-block`} style={{ backgroundColor: color }} aria-hidden />
    : <span className={`${size} shrink-0 rounded-lg border border-dashed border-slate-300 bg-slate-50 text-slate-400 inline-flex items-center justify-center`} aria-hidden>{small ? "" : <Icon name="palette" className={big ? "size-5" : "size-4"} />}</span>;
}

function ShadeLine({ p }: { p: PosProduct }) {
  if (!p.shadeName && !p.shadeCode) return null;
  return (
    <span className="block text-xs font-semibold text-rose-700">
      {[p.shadeName, p.shadeCode, p.finish].filter(Boolean).join(" · ")}
    </span>
  );
}

function Row({ label, value, big, green }: { label: string; value: string; big?: boolean; green?: boolean }) {
  return (
    <div className={`flex justify-between ${big ? "text-xl font-bold border-t border-slate-200 pt-2 mt-1 text-slate-900" : "text-sm text-slate-600"} ${green ? "!text-emerald-700 font-semibold" : ""}`}>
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
    <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
      <input className="input" placeholder={tr("name")} value={name} onChange={(e) => setName(e.target.value)} />
      <input className="input" placeholder={requirePhone ? `${tr("phone")} *` : tr("phone")} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      {requirePhone && <div className="text-xs text-slate-600">{tr("phoneNeededHint")}</div>}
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
    <div className="mt-2 rounded-xl border border-red-200 bg-red-50 p-3 space-y-2">
      <div className="flex items-start gap-1.5 text-sm font-semibold text-red-700"><Icon name="alert" className="mt-0.5 size-4 shrink-0" />{tr("needPhoneForCredit")}</div>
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
