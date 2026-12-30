"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition, type ComponentProps } from "react";
import { completeSaleAction, editSaleAction, createCustomerAction, setCustomerPhoneAction, createQuotationAction, discardHeldBillAction, holdBillAction, resumeHeldBillAction, searchPosProductsAction, lookupPosProductAction, posProductsByIdsAction } from "@/app/actions";
import { useShop, useT } from "@/components/I18n";
import { Icon } from "@/components/Icon";
import BillDone, { type DoneBill } from "@/components/BillDone";
import PriceInput, { parsePrice } from "@/components/PriceInput";
import SoundToggle from "@/components/SoundToggle";
import QtyInput from "@/components/QtyInput";
import { ErrorBox } from "@/components/ui";
import { SECTION_META, SECTIONS, saleHref, type Section } from "@/lib/sections";
import { methodLabel } from "@/lib/i18n";
import { billProfit, discountPaisa as discountOf, formatRs, lineTotal, toPaisa } from "@/lib/money";
import { clearDraft, draftCounts, readDraft, writeDraft } from "@/lib/draft";
import { enqueue, isNetworkError, tempBillNo } from "@/lib/offline";
import { roundQty } from "@/lib/qty";
import { shopFull } from "@/lib/shop";
import { billText } from "@/lib/share";
import { formatDateTime } from "@/lib/time";
import { playSound } from "@/lib/sound";
import { makeMatcher, rankProducts } from "@/lib/search";
import type { CustomItem } from "@/lib/services/custom";
import type { PaymentMethod } from "@/lib/services/sales";
import type { PosProduct, PosSearchResult } from "@/lib/services/pos";

export type { PosProduct } from "@/lib/services/pos";
type SavedLine = { productId: number; qty: number; price: number; mixNote: string | null; custom?: CustomItem | null };
export type FromQuote = {
  id: number; quoteNo: string; customerId: number | null; discount: number; expired: boolean;
  lines: SavedLine[];
};
/** A saved bill opened for editing by the Owner (owner's request, 15 Dec 2026). */
export type EditingBill = {
  id: number; billNo: string; customerId: number | null; discount: number; dueDays: number;
  lines: SavedLine[];
  payments: { method: PaymentMethod; amount: number }[];
};
export type { Section } from "@/lib/sections";
type Customer = { id: number; name: string; phone: string | null; balance: number; type?: string };
export type HeldSummary = { id: number; createdAt: string; label: string; customerName: string | null; items: number };
type Line = { productId: number; qty: number; mixNote?: string; price?: number /* quoted price (FR-22) */; manual?: boolean /* price typed on this bill */ };
/** Products get their number from the database; custom items (not in the product list) get -1, -2 … on this screen. */
type ScreenProduct = PosProduct & { custom?: true; costKnown?: boolean };
let lastCustomId = 0;
const customToProduct = (c: CustomItem): ScreenProduct => ({
  id: --lastCustomId, name: c.name, code: "", barcode: null, unit: c.unit, price: c.price, qty: Infinity, category: "", photo: null,
  custom: true, cost: c.cost ?? c.price, costKnown: c.cost != null,
});
/** The lines of a saved bill, quotation or held bill as lines of this screen, with a product for every custom item. */
function openLines(saved: { productId: number; qty: number; price?: number; mixNote?: string | null; custom?: CustomItem | null }[]) {
  const customs: ScreenProduct[] = [];
  const lines = saved.map((l): Line => {
    const c = l.custom ? customToProduct(l.custom) : null;
    if (c) customs.push(c);
    return { productId: c?.id ?? l.productId, qty: l.qty, ...(l.price !== undefined ? { price: l.price } : {}), ...(l.mixNote ? { mixNote: l.mixNote } : {}) };
  });
  return { lines, customs };
}
type PayRow = { method: PaymentMethod; amount: string };

const METHODS: PaymentMethod[] = ["cash", "card", "bank", "easypaisa", "jazzcash"];

const newTxnId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

const noSubscribe = () => () => {};

/** The bill kept in this browser tab can only be read in the browser, so the screen starts again once after a page load. */
export default function PosClient(props: Omit<ComponentProps<typeof Pos>, "inBrowser">) {
  const inBrowser = useSyncExternalStore(noSubscribe, () => true, () => false);
  return <Pos key={String(inBrowser)} {...props} inBrowser={inBrowser} />;
}

function Pos({
  browse, categories = [], onBill = [], customers: initialCustomers, canOverrideStock, canAddCustomer, showProfit = false, held = [], section: openedSection = "A", fromQuote = null, editing = null, openError = null,
  canChangePrice = false, discountLimit = null, customNeedsOwner = false, userId, inBrowser,
}: {
  userId: number; inBrowser: boolean;
  browse: PosSearchResult; categories?: string[]; onBill?: PosProduct[]; customers: Customer[]; canOverrideStock: boolean; canAddCustomer: boolean;
  showProfit?: boolean; held?: HeldSummary[]; section?: Section; fromQuote?: FromQuote | null; editing?: EditingBill | null; openError?: string | null;
  canChangePrice?: boolean; /** Largest discount (%) without the Owner; null = no limit. */ discountLimit?: number | null; customNeedsOwner?: boolean;
}) {
  // Both stay as they were when the screen opened: a quotation is closed as soon as its bill is saved.
  const [section] = useState(openedSection);
  const [openedBill] = useState(!!(fromQuote || editing || openError));
  // A new bill stays in this tab when another section or screen is opened (lib/draft.ts). A quotation or a saved bill does not.
  const keepDraft = inBrowser && !openedBill;
  const [draft] = useState(() => {
    const d = keepDraft ? readDraft<ScreenProduct>(sessionStorage, userId, openedSection) : null;
    if (!d) return null;
    // Custom items keep their numbers (-1, -2 …): the next one must not get the same. JSON has no Infinity.
    lastCustomId = Math.min(lastCustomId, ...d.products.map((p) => p.id));
    return { ...d, products: d.products.map((p) => (p.custom ? { ...p, qty: Infinity } : p)) };
  });
  const [waiting] = useState(() => (inBrowser ? draftCounts(sessionStorage, userId) : null));
  const paint = section === "paint";
  const tr = useT();
  const shop = useShop();
  const [category, setCategory] = useState<string | null>(null);
  const [allCats, setAllCats] = useState(false);
  const [heldOpen, setHeldOpen] = useState(false);
  const router = useRouter();
  const [holdOpen, setHoldOpen] = useState(false);
  const [holdLabel, setHoldLabel] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [opened] = useState(() => openLines(editing?.lines ?? fromQuote?.lines ?? []));
  const [lines, setLines] = useState<Line[]>(draft?.lines ?? opened.lines);
  const [customForm, setCustomForm] = useState<string | null>(null); // open: the name it starts with
  // The Owner approves this one bill with their password (a Cashier went beyond the limit in Settings).
  const [approval, setApproval] = useState<string | null>(null);
  const [ownerPw, setOwnerPw] = useState("");
  const [quotationId, setQuotationId] = useState<number | null>(fromQuote?.id ?? null);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [quoteDays, setQuoteDays] = useState(7);
  const [quoteName, setQuoteName] = useState("");
  const [quotePhone, setQuotePhone] = useState("");
  const [quoteNote, setQuoteNote] = useState("");
  const [quoteDone, setQuoteDone] = useState<{ id: number; quoteNo: string; total: number } | null>(null);
  const [customers, setCustomers] = useState(initialCustomers);
  const [customerId, setCustomerId] = useState<number | null>(() => {
    const id = editing ? editing.customerId : fromQuote?.customerId ?? draft?.customerId ?? null;
    return draft && !initialCustomers.some((c) => c.id === id) ? null : id;
  });
  const [customerQuery, setCustomerQuery] = useState("");
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const initialDiscount = editing?.discount ?? fromQuote?.discount ?? 0;
  const [discount, setDiscount] = useState(initialDiscount ? String(initialDiscount / 100) : draft?.discount ?? "");
  // Editing a bill starts with the money the customer already gave on it.
  const editPaid = editing?.payments.reduce((a, p) => a + p.amount, 0) ?? 0;
  const editTotal = editing ? editing.lines.reduce((a, l) => a + lineTotal(l.price, l.qty), 0) - editing.discount : 0;
  // A bill that was paid in full with one method: "paid in full" again, whatever the new total.
  const [pays, setPays] = useState<PayRow[]>(() => editing && editing.payments.length === 1 && editPaid >= editTotal
    ? [{ method: editing.payments[0].method, amount: "" }]
    : editing?.payments.length
    ? editing.payments.map((p) => ({ method: p.method, amount: String(p.amount / 100) }))
    : editing ? [{ method: "cash", amount: "0" }] : draft ? draft.pays as PayRow[] : [{ method: "cash", amount: "" }]);
  // Owner's request (15 Dec 2026): pick how the customer paid — full, part now (rest goes to the khata), or all udhaar.
  const [payMode, setPayMode] = useState<"full" | "partial" | "credit">(() =>
    !editing ? draft?.payMode ?? "full" : editPaid === 0 ? "credit" : editPaid < editTotal ? "partial" : "full");
  const [editReason, setEditReason] = useState("");
  const paidInputRef = useRef<HTMLInputElement>(null);
  // Udhaar pay-back days: any number the owner chooses (1-365), with quick buttons.
  const [dueDaysText, setDueDaysText] = useState(draft?.dueDays ?? String(editing?.dueDays ?? 15));
  const dueDays = Number(dueDaysText);
  const dueDaysOk = Number.isInteger(dueDays) && dueDays >= 1 && dueDays <= 365;
  const [error, setError] = useState<string | null>(null);
  const [stockWarning, setStockWarning] = useState<string | null>(null);
  useEffect(() => { if (error || stockWarning || approval) playSound("error"); }, [error, stockWarning, approval]);
  const [negReason, setNegReason] = useState("");
  const [done, setDone] = useState<DoneBill | null>(null);
  const [txnId, setTxnId] = useState(() => draft?.txnId ?? newTxnId());
  const [tried, setTried] = useState(!!draft?.txnId); // saving this bill was tried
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
  const [byId, setById] = useState(() => new Map<number, ScreenProduct>([...(draft?.products ?? []), ...browse.items, ...onBill, ...opened.customs].map((p) => [p.id, p])));
  const remember = (list: ScreenProduct[]) => {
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
        if (!stale) setFound({ forQuery: q, items: rankProducts([...byIdRef.current.values()].filter((p) => !p.custom), q, 60), total: 0, hasMore: false });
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
  // The newest copy of each product: its stock changes after every bill.
  const results = view.items.map((p) => byId.get(p.id) ?? p);
  const searching = !!typedQ && found.forQuery !== typedQ;

  async function loadMore() {
    const forQuery = view.forQuery;
    const forCategory = category;
    setLoadingMore(true);
    try {
      const r = await searchPosProductsAction({ section, q: forQuery, category, offset: view.items.length });
      if (!r.ok || queryRef.current.trim() !== forQuery || categoryRef.current !== forCategory) return;
      remember(r.data.items);
      const add = <T extends { items: PosProduct[]; hasMore: boolean }>(f: T): T => ({ ...f, items: [...f.items, ...r.data.items], hasMore: r.data.hasMore });
      if (forQuery) setFound(add); else setBrowseList(add);
    } catch { /* offline: nothing more to show */ } finally { setLoadingMore(false); }
  }

  const categoryRef = useRef<string | null>(null);
  /** Shows one category's products (null = all). A typed search is cleared: it always looks in every category. */
  async function chooseCategory(c: string | null) {
    setQuery(""); setHi(0); setCategory(c);
    categoryRef.current = c;
    searchRef.current?.focus();
    try {
      const r = await searchPosProductsAction({ section, category: c });
      if (!r.ok || categoryRef.current !== c) return;
      remember(r.data.items);
      setBrowseList({ items: r.data.items, total: r.data.total, hasMore: r.data.hasMore });
    } catch {
      // No connection: the products of this category that are already on this screen.
      if (categoryRef.current !== c) return;
      const items = [...byIdRef.current.values()].filter((p) => !p.custom && (!c || p.category === c));
      setBrowseList({ items, total: items.length, hasMore: false });
    }
  }
  /** After a bill: the new stock of the products on this screen, so the next bill does not show the old number. */
  async function refreshStock(ids: number[]) {
    try {
      const r = await posProductsByIdsAction(section, ids);
      if (r.ok) remember(r.data);
    } catch { /* offline: the numbers are refreshed after the next bill */ }
  }

  const finished = !!(done || quoteDone);
  useEffect(() => {
    if (!keepDraft) return;
    if (finished) return clearDraft(sessionStorage, userId, section);
    writeDraft<ScreenProduct>(sessionStorage, userId, section, {
      lines, products: lines.map((l) => ({ ...byId.get(l.productId)!, photo: null })), discount, customerId, pays, payMode, dueDays: dueDaysText,
      ...(tried ? { txnId } : {}),
    });
  }, [keepDraft, finished, userId, section, lines, byId, discount, customerId, pays, payMode, dueDaysText, tried, txnId]);
  /** Also when the answer comes after this screen was left. */
  const forgetDraft = () => { if (keepDraft) clearDraft(sessionStorage, userId, section); };
  // A bill that comes back: its products with today's stock and price.
  useEffect(() => {
    const ids = draft?.lines.map((l) => l.productId).filter((id) => id > 0) ?? [];
    if (!ids.length) return;
    posProductsByIdsAction(openedSection, ids).then((r) => { if (r.ok) remember(r.data); }, () => { /* offline: as they were */ });
  }, [draft, openedSection]);

  // Suggestions shown right under the search box while typing (arrow keys + Enter, or click).
  const suggestions = query.trim() ? results.slice(0, 8) : [];
  const [hi, setHi] = useState(0);

  const customerForRate = customers.find((c) => c.id === customerId) ?? null;
  const rateType = customerForRate?.type && customerForRate.type !== "walkin" ? customerForRate.type as "contractor" | "shopkeeper" | "regular" : null;
  // FR-25 / FR-22: quoted price > the customer's special rate > normal sale price. The server works it out the same way.
  const priceFor = (p: PosProduct) => (rateType && p.rates?.[rateType] !== undefined ? p.rates[rateType]! : p.price);
  const linePrice = (l: Line) => l.price ?? priceFor(byId.get(l.productId)!);
  const subtotal = lines.reduce((s, l) => s + Math.max(0, lineTotal(linePrice(l), l.qty)), 0);
  const discountPaisa = discountOf(discount, subtotal);
  const discountIsPct = discount.trim().endsWith("%");
  const discountNumber = discountIsPct ? discount.trim().slice(0, -1) : discount;
  // (On a quotation or a corrected bill only the server knows what the Owner already agreed to.)
  const overLimit = discountLimit !== null && !openedBill && discountPaisa > Math.ceil((subtotal * discountLimit) / 100 / 100) * 100;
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

  // The items list scrolls inside the bill: bring the item that was just added or scanned again into view.
  const listRef = useRef<HTMLDivElement>(null);
  const [lastAdded, setLastAdded] = useState<{ id: number } | null>(null);
  useEffect(() => {
    const list = listRef.current;
    const row = lastAdded && list?.querySelector<HTMLElement>(`[data-line="${lastAdded.id}"]`);
    // On a low screen the items scroll together with the payment.
    const box = list && getComputedStyle(list).overflowY === "auto" ? list : list?.parentElement;
    if (!box || !row) return;
    const b = box.getBoundingClientRect(), l = row.getBoundingClientRect();
    if (l.bottom > b.bottom) box.scrollTop += l.bottom - b.bottom;
    else if (l.top < b.top) box.scrollTop -= b.top - l.top;
  }, [lastAdded]);

  function add(p: PosProduct) {
    playSound("add");
    forgetApproval();
    setLastAdded({ id: p.id });
    setError(null);
    setStockWarning(null);
    setLines((ls) => {
      const i = ls.findIndex((l) => l.productId === p.id);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l));
      return [...ls, { productId: p.id, qty: 1, price: savedPrice(p.id), ...(paint && p.formula ? { mixNote: p.formula } : {}) }];
    });
  }

  function setQty(productId: number, qty: number) {
    forgetApproval();
    setStockWarning(null);
    setLines((ls) => (qty <= 0 ? ls.filter((l) => l.productId !== productId) : ls.map((l) => (l.productId === productId ? { ...l, qty } : l))));
  }

  /** Typing in the quantity box never removes the line: an unfinished number is 0 until it is complete. */
  function typeQty(productId: number, qty: number) {
    forgetApproval();
    setError(null);
    setStockWarning(null);
    setLines((ls) => ls.map((l) => (l.productId === productId ? { ...l, qty } : l)));
  }
  /** A changed bill is a new question for the Owner. */
  const forgetApproval = () => { setApproval(null); setOwnerPw(""); };
  const missingQty = lines.find((l) => !(l.qty > 0));
  const missingQtyError = () => tr("qtyMissing", { name: byId.get(missingQty!.productId)!.name });

  /** The price an item has on the quotation or the bill being corrected; the server keeps it, so this screen does too. */
  const savedPrice = (productId: number) => opened.lines.find((l) => l.productId === productId)?.price;

  /** The price of one line on this bill only (Owner); a custom item's own price can be corrected by whoever adds it. */
  function setPrice(productId: number, price: number) {
    forgetApproval();
    setError(null);
    const p = byId.get(productId)!;
    if (p.custom) remember([{ ...p, price, cost: p.costKnown ? p.cost : Math.max(0, price) }]);
    setLines((ls) => ls.map((l) => (l.productId === productId ? { ...l, price: p.custom ? undefined : price, manual: !p.custom } : l)));
  }
  const resetPrice = (productId: number) => setLines((ls) => ls.map((l) => (l.productId === productId ? { ...l, price: savedPrice(productId), manual: false } : l)));
  const missingPrice = lines.find((l) => { const x = linePrice(l); return x < 0 || (x === 0 && byId.get(l.productId)!.custom); });
  const missingPriceError = () => tr("priceMissing", { name: byId.get(missingPrice!.productId)!.name });

  function addCustom(c: CustomItem) {
    const p = customToProduct(c);
    remember([p]);
    setCustomForm(null);
    setQuery(""); setHi(0);
    add(p);
    searchRef.current?.focus();
  }
  const customOf = (p: ScreenProduct, l: Line): CustomItem => ({ name: p.name, unit: p.unit, price: linePrice(l), cost: p.costKnown ? p.cost! : null });
  /** The lines as the server wants them. A price is sent only when it was typed on this bill. */
  const itemsForServer = () => lines.map((l) => {
    const p = byId.get(l.productId)!;
    if (p.custom) return { productId: 0, quantity: l.qty, custom: customOf(p, l) };
    return { productId: l.productId, quantity: l.qty, ...(l.mixNote?.trim() ? { mixNote: l.mixNote.trim() } : {}), ...(l.manual ? { price: l.price } : {}) };
  });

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
    const known = [...byId.values()].filter((p) => !p.custom);
    const exact = known.find((p) => p.code.toLowerCase() === q || (p.barcode && p.barcode.toLowerCase() === q));
    if (exact) return pickProduct(exact);
    // The cashier moved to a suggestion with the arrow keys: that one.
    if (hi > 0 && view.forQuery === typed && suggestions[hi]) return pickProduct(suggestions[hi]);
    // Not on this screen yet: ask the server (exact code / barcode, or in Paints a shade code with one pack size).
    const shownForThis = view.forQuery === typed ? suggestions[hi] ?? null : null;
    // Empty the box at once so the next scan starts clean while the server answers.
    setQuery(""); setHi(0);
    const notFound = () => { playSound("error"); if (!queryRef.current.trim()) setQuery(typed); };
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
    if (done && !done.offline) void refreshStock(lines.map((l) => l.productId).filter((id) => id > 0));
    setHoldOpen(false); setHoldLabel(""); setHeldOpen(false); setCustomForm(null); setApproval(null); setOwnerPw("");
    setLines([]); setCustomerId(null); setCustomerQuery(""); setDiscount(""); setPays([{ method: "cash", amount: "" }]); setPayMode("full");
    setDueDaysText("15"); setFlashCustomer(false); setError(null); setStockWarning(null); setNegReason(""); setDone(null); setTxnId(newTxnId()); setTried(false); setQuery(""); setNotice(null);
    setQuotationId(null); setQuoteOpen(false); setQuoteDone(null); setQuoteName(""); setQuotePhone(""); setQuoteNote("");
    if (openedBill) router.replace(saleHref(section));
    setTimeout(() => searchRef.current?.focus(), 0);
  }

  // SRS FR-21: park this bill and start a new one; nothing is sold yet.
  function hold() {
    setError(null);
    if (missingQty) return setError(missingQtyError());
    if (missingPrice) return setError(missingPriceError());
    startTransition(async () => {
      const heldLines = lines.map((l) => {
        const p = byId.get(l.productId)!;
        return p.custom ? { productId: 0, qty: l.qty, custom: customOf(p, l) }
          : { productId: l.productId, qty: l.qty, mixNote: l.mixNote, ...(l.manual ? { price: l.price } : {}) };
      });
      const r = await holdBillAction({ label: holdLabel, data: { lines: heldLines, discount, customerId, section } });
      if (!r.ok) return setError(r.error);
      forgetDraft();
      reset();
      setNotice(tr("heldSaved"));
      router.refresh();
    });
  }

  // FR-22: save the current items as a quotation (stock does not change) and print it.
  function saveQuotation() {
    setError(null);
    if (!lines.length) return setError(tr("addProductsFirst"));
    if (missingQty) return setError(missingQtyError());
    if (missingPrice) return setError(missingPriceError());
    if (discountPaisa > subtotal) return setError(tr("discountTooBig"));
    startTransition(async () => {
      const r = await createQuotationAction({
        section, customerId, customerName: quoteName, customerPhone: quotePhone, notes: quoteNote, validDays: quoteDays, discount: discountPaisa,
        items: itemsForServer(),
      });
      if (!r.ok) return setError(r.error);
      forgetDraft();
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
      const got = await posProductsByIdsAction(section, r.data.lines.filter((l) => !l.custom).map((l) => l.productId));
      const have = new Set([...byId.keys(), ...(got.ok ? got.data.map((p) => p.id) : [])]);
      if (got.ok) remember(got.data);
      // A price the Owner typed before holding stays only when the Owner continues the bill.
      const priceDropped = !canChangePrice && r.data.lines.some((l) => l.price !== undefined);
      const back = openLines(r.data.lines.filter((l) => l.custom || have.has(l.productId)).map((l) => ({ ...l, price: undefined })));
      remember(back.customs);
      const kept = back.lines.map((l) => {
        const price = r.data.lines.find((x) => !x.custom && x.productId === l.productId)?.price;
        return canChangePrice && price !== undefined ? { ...l, price, manual: true } : l;
      });
      setLines(kept);
      setHeldOpen(false);
      setDiscount(r.data.discount ?? "");
      setCustomerId(r.data.customerId && customers.some((c) => c.id === r.data.customerId) ? r.data.customerId : null);
      if (kept.length < r.data.lines.length) setNotice(tr("heldMissing"));
      else if (priceDropped) setNotice(tr("heldPriceDropped"));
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
    if (missingPrice) return setError(missingPriceError());
    if (discountPaisa > subtotal) return setError(tr("discountTooBig"));
    if (editing && editReason.trim().length < 3) return setError(tr("editReasonNeeded"));
    if (allowNegativeStock && negReason.trim().length < 3) return setError(tr("belowZeroReason"));
    if (payMode === "partial" && pays.every((p) => p.amount.trim() === "")) { paidInputRef.current?.focus(); return setError(tr("paidNowMissing")); }
    if (credit > 0 && !customer) { goToCustomer(); return setError(tr("remainingNeedCustomer", { amt: formatRs(credit) })); }
    if (credit > 0 && !customer?.phone?.trim()) { goToCustomer(); return setError(tr("needPhoneForCredit")); }
    if (credit > 0 && !dueDaysOk) return setError(tr("dueDaysInvalid"));
    const input = {
      clientTxnId: txnId,
      items: itemsForServer(),
      section,
      quotationId,
      discount: discountPaisa,
      customerId,
      payments: pays.map((p, i) => ({ method: p.method, amount: payPaisa[i] })),
      dueDays: credit > 0 ? dueDays : null,
      allowNegativeStock,
      negativeStockReason: allowNegativeStock ? negReason.trim() : null,
    };
    /** The Owner's password can only be checked by the shop computer. */
    const needsOwner = overLimit || (customNeedsOwner && lines.some((l) => l.productId < 0));
    const failed = (r: { error: string; code?: string }) => {
      if (r.code === "INSUFFICIENT_STOCK_OVERRIDABLE") setStockWarning(r.error);
      else if (r.code === "NEEDS_OWNER") { setApproval(r.error); setOwnerPw(""); }
      else setError(r.error);
    };
    const share = (billNo: string) => ({
      phone: customer?.phone ?? null,
      text: billText({
        bill_no: billNo, date: formatDateTime(new Date().toISOString()), customer_name: customer?.name ?? "Walk-in Customer", total, discount: discountPaisa,
        paid: total - credit, remaining: credit, due_date: credit > 0 ? dueDateLabel(dueDays) : null,
        items: lines.map((l) => { const p = byId.get(l.productId)!; return { name: p.name, qty: l.qty, unit: p.unit, total: lineTotal(linePrice(l), l.qty) }; }),
      }, shopFull(shop)),
    });
    // No connection: keep the bill on this device; it is sent automatically later.
    const saveOffline = () => {
      if (needsOwner) return setError(tr("approvalNeedsConnection"));
      const prices: Record<string, number> = {};
      for (const l of lines) if (l.productId > 0) prices[String(l.productId)] = linePrice(l);
      const tempNo = tempBillNo();
      enqueue({ input: { ...input, allowNegativeStock: false, offline: { createdAt: new Date().toISOString(), prices } }, tempNo, total });
      forgetDraft();
      setDone({ saleId: null, billNo: tempNo, change, credit, total, offline: true, ...share(tempNo) });
    };
    if (editing) {
      // An edit needs the shop computer: it is never kept offline.
      if (typeof navigator !== "undefined" && !navigator.onLine) return setError(tr("editNeedsConnection"));
      return startTransition(async () => {
        const r = await editSaleAction(editing.id, input, editReason, ownerPw || undefined);
        // The old bill is now cancelled, so this screen cannot stay on it: open the new bill.
        if (r.ok) router.replace(`/bills/${r.data.saleId}?edited=1`);
        else failed(r);
      });
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) return saveOffline();
    setTried(true);
    startTransition(async () => {
      try {
        const r = await completeSaleAction(input, ownerPw || undefined);
        if (r.ok) forgetDraft();
        if (r.ok) setDone({ saleId: r.data.saleId, billNo: r.data.billNo, change: r.data.change, credit: r.data.credit, total: r.data.total, ...share(r.data.billNo) });
        else failed(r);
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

  if (done) return <BillDone done={done} onNext={reset} />;

  const filteredCustomers = customerQuery.trim()
    ? customers.filter((c) => makeMatcher(customerQuery)!(c.name, c.phone)).slice(0, 8)
    : [];

  // Categories as chips: the biggest ones first, the rest behind "More".
  const CHIPS = 7;
  const chips = allCats || categories.length <= CHIPS + 1 ? categories : categories.slice(0, CHIPS);
  if (category && !chips.includes(category)) chips.push(category);
  const shownCategory = typedQ ? null : category;
  const chipCls = (on: boolean) => `h-9 rounded-full border px-3.5 text-[0.82rem] font-semibold whitespace-nowrap transition-colors ${on ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:border-slate-400"}`;
  const inBill = new Map(lines.map((l) => [l.productId, l.qty]));

  return (
    <>
    {openError && <div className="mb-7 rounded-lg bg-amber-50 border border-amber-200 px-4 py-3">{openError}</div>}
    {/* On a computer the screen is two columns as tall as the window: the products scroll on their own and the bill
    keeps its total and "Complete Sale" in sight, however long the bill is. On a phone everything is one long page. */}
    <div className="grid gap-4 lg:-my-4 lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_420px]">
      {/* Product finder */}
      <section className="flex min-w-0 flex-col gap-3 lg:h-[calc(100dvh-1.5rem)] lg:min-h-[26rem]">
        <h1 className="sr-only">{tr("saleTitle")} · {tr(SECTION_META[section].label)}</h1>
        {/* Three separate bills (Hardware & Sanitary, Electric, Paints), each with its own colour and products. */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <nav className="seg">
            {SECTIONS.map((s) => {
              const n = s === section ? lines.length : waiting?.[s] ?? 0;
              return <Link key={s} href={saleHref(s)} className="seg-item !px-2.5 2xl:!px-3.5" data-active={s === section}>
                <Icon name={SECTION_META[s].icon} className={`size-4 ${SECTION_META[s].accent}`} />{tr(SECTION_META[s].label)}
                {/* Items waiting in that section's bill. */}
                {n > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-xs font-bold leading-5 text-white" aria-label={tr("heldItems", { n })}>{n}</span>}
              </Link>;
            })}
          </nav>
          <span className="flex items-center gap-2"><SoundToggle /><Link href={`/bills?section=${section}`} className="link text-sm">{tr("oldBills")}</Link></span>
        </div>
        <div className="relative">
          <input
            ref={searchRef}
            autoFocus
            autoComplete="off"
            role="combobox"
            aria-expanded={suggestions.length > 0}
            className="input-search !h-12 !text-base !ps-12 !shadow-card [background-size:1.3rem] [background-position:1rem_center] rtl:[background-position:calc(100%-1rem)_center]"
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
              {!suggestions.length && (
                <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-slate-500">
                  {searching ? tr("searching") : <>{tr("noProduct")}
                    <button type="button" className="link" onClick={() => { setCustomForm(query.trim()); setQuery(""); }}>{tr("customFromSearch", { name: query.trim() })}</button></>}
                </li>
              )}
            </ul>
          )}
        </div>
        {categories.length > 1 && (
          <div className="flex flex-wrap gap-1.5 lg:max-h-32 lg:shrink-0 lg:overflow-y-auto" role="group" aria-label={tr("allCategories")}>
            <button type="button" className={chipCls(!shownCategory)} aria-pressed={!shownCategory} onClick={() => chooseCategory(null)}>{tr("all")}</button>
            {chips.map((c) => (
              <button key={c} type="button" className={chipCls(c === shownCategory)} aria-pressed={c === shownCategory} onClick={() => chooseCategory(c)}>{c}</button>
            ))}
            {categories.length > CHIPS + 1 && (
              <button type="button" className="link h-9 px-2 text-[0.82rem]" aria-expanded={allCats} onClick={() => setAllCats(!allCats)}>
                {allCats ? tr("fewerCategories") : tr("moreCategories", { n: categories.length - CHIPS })}
              </button>
            )}
          </div>
        )}
        <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:-m-1 lg:p-1">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,11.5rem),1fr))] gap-2.5">
            {results.map((p) => {
              const count = inBill.get(p.id);
              return (
                <button key={p.id} onClick={() => add(p)} className={`flex min-h-28 flex-col rounded-xl border-[1.5px] bg-white p-3 text-start transition hover:-translate-y-0.5 hover:shadow-raised active:scale-[0.98] ${count !== undefined ? "border-brand-600" : "border-slate-200 hover:border-brand-200"}`}>
                  <span className="flex w-full items-start gap-2">
                    {p.photo ? <img src={p.photo} alt="" className="size-10 shrink-0 rounded-lg object-cover ring-1 ring-slate-200" /> : paint && <Swatch color={p.shadeColor} />}
                    <span className="min-w-0 flex-1 break-words text-[0.9rem] font-semibold leading-snug text-slate-900">{p.name}</span>
                    {count !== undefined && <span className="shrink-0 rounded-full bg-brand-600 px-2 text-xs font-bold leading-5 text-white" aria-label={tr("inBill", { n: count })}>{count}</span>}
                  </span>
                  {paint && <ShadeLine p={p} />}
                  <span className="mt-0.5 text-xs text-slate-500">{p.code}{p.brand ? ` · ${p.brand}` : ""}{p.size ? ` · ${p.size}` : ""} · {p.unit}</span>
                  <span className="mt-auto flex w-full flex-wrap items-center justify-between gap-x-2 pt-2">
                    <span className="whitespace-nowrap font-bold tabular-nums text-slate-900" dir="ltr">{formatRs(priceFor(p))}</span>
                    <span className={`whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium ${p.qty <= 0 ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-600"}`}>{tr("stock")}: {p.qty}</span>
                  </span>
                </button>
              );
            })}
            {!results.length && <div className="col-span-full rounded-xl border border-dashed border-slate-300 p-8 text-center text-slate-500">{searching ? tr("searching") : tr("noProduct")}</div>}
          </div>
          {view.hasMore && view.forQuery === typedQ && (
            <div className="mt-4 text-center">
              <button type="button" className="btn-light" disabled={loadingMore} onClick={loadMore}>
                {tr("showMoreProducts", { shown: view.items.length, total: view.total })}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* On phones the bill is below the product list: a bottom bar jumps to it. */}
      {lines.length > 0 && (
        <a href="#bill" className="lg:hidden fixed bottom-3 left-3 right-3 z-20 btn-success !py-3 shadow-raised">
          {tr("viewBill", { n: lines.length, amt: formatRs(total) })}
        </a>
      )}

      {/* Current bill: name and customer on top, items in the middle (they scroll), payment, then the total. */}
      <section id="bill" className="mb-16 flex scroll-mt-16 flex-col rounded-xl border border-slate-200/80 bg-white shadow-card lg:mb-0 lg:h-[calc(100dvh-1.5rem)] lg:min-h-[26rem]">
        <div className="shrink-0 space-y-2 border-b border-slate-200 px-4 pb-2.5 pt-2.5">
          <div className="flex items-center gap-1.5">
            <h2 className="me-auto text-[1.05rem] font-bold">{tr("bill")} <span className="font-medium text-slate-500">· {lines.length}</span></h2>
            <button className="btn-light btn-sm !px-2.5" aria-expanded={customForm !== null} onClick={() => setCustomForm(customForm === null ? "" : null)}><Icon name="plus" className="size-4" />{tr("customItem")}</button>
            {(held.length > 0 || (lines.length > 0 && !quotationId && !editing)) && (
              <button className={`btn btn-sm border ${held.length ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
                aria-expanded={heldOpen || holdOpen} disabled={pending}
                onClick={() => { const open = !(heldOpen || holdOpen); setHeldOpen(open && held.length > 0); setHoldOpen(open && lines.length > 0 && !quotationId && !editing); }}>
                <Icon name="clock" className="size-4" />{held.length ? tr("heldBills", { n: held.length }) : tr("holdBill")}
              </button>
            )}
            {lines.length > 0 && <button className="btn-ghost btn-sm !px-2 !text-red-600 hover:!bg-red-50" disabled={pending} title={tr("clearBill")} aria-label={tr("clearBill")} onClick={reset}><Icon name="x" className="size-4" /></button>}
          </div>
          {customForm !== null && <CustomForm key={customForm} initialName={customForm} showCost={showProfit} needsOwner={customNeedsOwner} onAdd={addCustom} onCancel={() => setCustomForm(null)} />}
          {lines.length > 0 && holdOpen && (
            <div className="flex gap-2">
              <input className="input !py-1.5" autoFocus placeholder={tr("holdLabel")} value={holdLabel}
                onChange={(e) => setHoldLabel(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") hold(); }} />
              <button className="btn-primary btn-sm" disabled={pending} onClick={hold}>{tr("holdBill")}</button>
            </div>
          )}
          {held.length > 0 && heldOpen && (
            <div className="max-h-40 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50 p-2.5">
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
        <div ref={customerBoxRef} className={credit > 0 && (!customer || !customer.phone?.trim()) ? `rounded-lg p-1.5 -m-1.5 border-2 ${flashCustomer ? "border-red-500 bg-red-50" : "border-amber-300"}` : ""}>
          {credit > 0 && !customer && <div className="mb-2 flex items-start gap-1.5 text-sm font-semibold text-red-700"><Icon name="alert" className="mt-0.5 size-4" />{tr("creditNeedsCustomer")}</div>}
          {customer ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-brand-100 bg-brand-50/60 px-3 py-1.5">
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
              <div className="flex gap-2">
                <input className="input-search" aria-label={tr("customer")} placeholder={tr("walkinSearch")} value={customerQuery} onChange={(e) => setCustomerQuery(e.target.value)} />
                {canAddCustomer && !showNewCustomer && (
                  <button className="btn-light !w-10 shrink-0 !p-0" title={tr("newCustomer")} aria-label={tr("newCustomer")} onClick={() => setShowNewCustomer(true)}><Icon name="plus" className="size-4" /></button>
                )}
              </div>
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
        </div>

        {/* On a low screen (a small laptop, or Windows zoom) the items and the payment scroll as one, not as two tiny boxes. */}
        <div className="lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:short:block lg:short:overflow-y-auto">
        <div ref={listRef} className="px-4 lg:min-h-[8.5rem] lg:flex-1 lg:overflow-y-auto lg:short:min-h-0 lg:short:overflow-visible">
          {(notice || editing || (quotationId && fromQuote)) && <div className="space-y-2 pt-2.5">
        {notice && <div className="rounded-lg bg-green-50 border border-green-200 p-2 text-sm text-green-800">{notice}</div>}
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
          </div>}
          {!lines.length && <p className="my-6 px-4 text-center text-sm text-slate-500">{tr("billEmptyHint")}</p>}
          <ul className="divide-y divide-slate-100">
            {lines.map((l) => {
              const p = byId.get(l.productId)!;
              // Editing: what the old bill took goes back to stock first.
              const avail = p.qty + (editing?.lines.find((o) => o.productId === l.productId)?.qty ?? 0);
              const over = l.qty > avail;
              return (
                <li key={l.productId} data-line={l.productId} className="line-in py-2.5">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex min-w-0 items-center gap-2 text-[0.92rem] font-semibold leading-snug">{paint && <Swatch color={p.shadeColor} small />}{p.name}</div>
                    <span className="whitespace-nowrap font-bold tabular-nums" dir="ltr"><Bump value={formatRs(Math.max(0, lineTotal(linePrice(l), l.qty)))} /></span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <button className="btn-light !size-9 !p-0 text-lg" aria-label={`${tr("qty")} −1`} onClick={() => setQty(p.id, roundQty(l.qty - 1))}>−</button>
                    <QtyInput className="!w-16 !px-1 !py-1.5 font-semibold" qty={l.qty} onQty={(v) => typeQty(p.id, v)} label={`${tr("qty")} ${p.name}`} />
                    <button className="btn-light !size-9 !p-0 text-lg" aria-label={`${tr("qty")} +1`} onClick={() => setQty(p.id, roundQty(l.qty + 1))}>+</button>
                    {canChangePrice || p.custom ? (
                      <span className="flex min-w-0 flex-1 items-center gap-1.5 ps-1" dir="ltr">
                        <span className="min-w-0 truncate text-xs text-slate-500">{p.unit} × Rs</span>
                        <PriceInput className="!w-[5.5rem] shrink-0 !px-2 !py-1.5 font-semibold" price={linePrice(l)} onPrice={(v) => setPrice(p.id, v)} label={`${tr("price")} ${p.name}`} />
                      </span>
                    ) : <span className="min-w-0 flex-1 truncate ps-1 text-xs text-slate-500" dir="ltr">{p.unit} × {formatRs(linePrice(l))}</span>}
                    <button className="grid size-9 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600" onClick={() => setQty(p.id, 0)} aria-label={tr("remove")}><Icon name="x" className="size-4" /></button>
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
                  {p.custom && <div className="mt-1 text-xs font-medium text-slate-500">{tr("customItem")}{p.costKnown || !showProfit ? "" : ` · ${tr("customCostUnknown")}`}</div>}
                  {l.manual
                    ? l.price !== (savedPrice(p.id) ?? priceFor(p)) && <div className="mt-1 flex items-center gap-2 text-xs font-medium text-brand-700">{tr("priceChanged", { amt: formatRs(savedPrice(p.id) ?? priceFor(p)) })}<button className="underline" onClick={() => resetPrice(p.id)}>{tr("priceReset")}</button></div>
                    : l.price !== undefined
                    ? <div className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-brand-700"><Icon name={editing ? "edit" : "quote"} className="size-3.5" />{tr(editing ? "billPriceKept" : "quotedPrice")}</div>
                    : rateType && p.rates?.[rateType] !== undefined && <div className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-brand-700"><Icon name="star" className="size-3.5" />{tr(`rate_${rateType}`)}</div>}
                  {showProfit && p.cost !== undefined && linePrice(l) >= 0 && linePrice(l) < p.cost && (
                    <div className="mt-1.5 flex items-center gap-1 text-xs font-semibold text-red-700"><Icon name="alert" className="size-3.5" />{tr("belowCost")} ({formatRs(p.cost)})</div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        <div className="space-y-2.5 border-t border-slate-200 px-4 py-2.5 lg:min-h-0 lg:overflow-y-auto lg:short:overflow-visible">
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
          {/* Discount */}
          <div className="flex items-center gap-2 text-sm">
            <label className="me-auto text-slate-600" htmlFor="discount">{tr("discount")}</label>
            {discountPaisa > 0 && <span className="whitespace-nowrap text-slate-500 tabular-nums" dir="ltr">{formatRs(subtotal)} − {formatRs(discountPaisa)}</span>}
            <input id="discount" className="input !w-20 !py-1.5 text-end font-semibold" inputMode="decimal" placeholder="0" value={discountNumber}
              onChange={(e) => { forgetApproval(); const v = e.target.value; setDiscount(v.trim().endsWith("%") || !discountIsPct ? v : `${v}%`); }} />
            <span className="flex gap-0.5 rounded-lg bg-slate-200/70 p-0.5" role="group" aria-label={tr("discount")}>
              {([["Rs", false], ["%", true]] as const).map(([label, pct]) => (
                <button key={label} type="button" aria-pressed={discountIsPct === pct} onClick={() => { forgetApproval(); setDiscount(pct ? `${discountNumber}%` : discountNumber); }}
                  className={`h-8 w-9 rounded-md text-xs font-bold ${discountIsPct === pct ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}>{label}</button>
              ))}
            </span>
          </div>

          {overLimit && <div className="text-xs font-medium text-amber-800">{tr("overDiscountLimit", { n: discountLimit! })}</div>}

          {/* Payment: full / part now (rest to khata) / all udhaar */}
          <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={tr("payHow")}>
            {([
              ["full", "payFull", "banknote"],
              ["partial", "payPartial", "coins"],
              ["credit", "payCredit", "book"],
            ] as const).map(([m, label, icon]) => (
              <button key={m} type="button" role="radio" aria-checked={payMode === m}
                className={`flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-1.5 text-[0.82rem] font-semibold transition ${payMode === m
                  ? m === "full" ? "border-emerald-600 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-600"
                    : "border-amber-500 bg-amber-50 text-amber-900 ring-1 ring-amber-500"
                  : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"}`}
                onClick={() => {
                  setPayMode(m);
                  if (m === "full") setPays([{ method: pays[0]?.method ?? "cash", amount: "" }]);
                  if (m === "partial") { setPays([{ method: pays[0]?.method ?? "cash", amount: "" }]); setTimeout(() => paidInputRef.current?.focus(), 0); }
                  if (m === "credit") { setPays([{ method: "cash", amount: "0" }]); if (!customer?.phone?.trim()) goToCustomer(); }
                }}>
                <Icon name={icon} className="size-4 shrink-0" />{tr(label)}
              </button>
            ))}
          </div>
          {payMode !== "credit" && (
            <div className="space-y-2">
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
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.82rem]">
                {payMode === "partial" && pays.length === 1 && total > 0 && (
                  <button className="font-medium text-amber-700 hover:underline" onClick={() => setPays([{ ...pays[0], amount: String(Math.floor(total / 2) / 100) }])}>
                    {tr("payHalf", { amt: formatRs(Math.floor(total / 2)) })}
                  </button>
                )}
                <button className="link" onClick={() => setPays((ps) => [...ps.map((x) => (x.amount === "" ? { ...x, amount: "0" } : x)), { method: "easypaisa", amount: "" }])}>{tr("addMethod")}</button>
                {payMode === "partial" && lines.length > 0 && credit === 0 && received >= total && (
                  <span className="text-emerald-700">{tr("partialIsFull")}</span>
                )}
              </div>
            </div>
          )}
          {credit > 0 && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5">
              {customer && customer.phone?.trim() && <div className="text-xs text-amber-800">{tr("khataWillOpen", { name: customer.name })}</div>}
              <div className="flex flex-wrap gap-1.5 mt-1.5 items-center">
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

        </div>

        {/* Profit: one line, always in sight, details on click. Helps decide the discount. Never printed on the receipt. */}
        {showProfit && inBrowser && (
          <div className="shrink-0 border-t border-slate-200 px-4 py-1.5">
            <ProfitPanel
              lines={lines.map((l) => { const p = byId.get(l.productId)!; return { price: Math.max(0, linePrice(l)), cost: p.cost ?? 0, qty: l.qty }; })}
              discount={discountPaisa}
            />
          </div>
        )}

        {/* Always in sight: problems to fix, the total and "Complete Sale". */}
        <div className="shrink-0 space-y-2.5 rounded-b-xl bg-slate-900 px-4 pb-3.5 pt-2.5 text-white lg:sticky lg:bottom-0">
          <ErrorBox error={error} />
          {approval && (
            <form className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" onSubmit={(e) => { e.preventDefault(); submit(!!stockWarning); }}>
              <div className="flex items-start gap-1.5 font-semibold"><Icon name="lock" className="mt-0.5 size-4 shrink-0" />{approval}</div>
              <div className="flex gap-2">
                <input className="input !py-1.5" type="password" autoFocus autoComplete="off" placeholder={tr("ownerPassword")} aria-label={tr("ownerPassword")} value={ownerPw} onChange={(e) => setOwnerPw(e.target.value)} />
                <button className="btn-primary btn-sm" disabled={pending || !ownerPw}>{tr("approve")}</button>
              </div>
            </form>
          )}
        {stockWarning && (
          <div className="rounded-lg bg-amber-50 border border-amber-300 p-3 text-amber-900 space-y-2">
            <div>{stockWarning}</div>
            {canOverrideStock && <>
              <input className="input !py-1.5" placeholder={tr("belowZeroReason")} aria-label={tr("belowZeroReason")} value={negReason} onChange={(e) => setNegReason(e.target.value)} />
              <button className="btn-danger w-full" disabled={pending || negReason.trim().length < 3} onClick={() => submit(true)}>{tr("overrideStock")}</button>
            </>}
          </div>
        )}
          <div className="flex items-end justify-between gap-3">
            <div className="pb-1 text-sm text-slate-300">
              <div>{tr("total")}</div>
              {change > 0 && <div className="font-semibold text-emerald-300">{tr("changeDue")}: <span dir="ltr">{formatRs(change)}</span></div>}
              {credit > 0 && lines.length > 0 && <div className="font-semibold text-amber-300">{tr("restToKhata")}: <span className="whitespace-nowrap" dir="ltr">{formatRs(credit)}</span></div>}
            </div>
            <span className="whitespace-nowrap text-[2.1rem] font-extrabold leading-tight tracking-tight tabular-nums" dir="ltr"><Bump value={formatRs(total)} /></span>
          </div>
          <div className="flex gap-2">
            {lines.length > 0 && !quotationId && !editing && (
              <button className="btn !px-3.5 border border-slate-600 text-white hover:bg-white/10" aria-expanded={quoteOpen} disabled={pending} onClick={() => setQuoteOpen(!quoteOpen)}><Icon name="quote" className="size-4" />{tr("quoteShort")}</button>
            )}
            <button className="btn-success flex-1 !py-3 !text-[1.02rem]" disabled={pending || !lines.length} onClick={() => submit(false)}>
              {pending ? tr("saving") : <><Icon name="check" className="size-5" />{editing ? tr("saveEditedBill") : tr("completeSale")}</>}
            </button>
          </div>
        </div>
      </section>
    </div>
    </>
  );
}

/** Replays a very small "pop" whenever the amount changes, so a new total is noticed. */
function Bump({ value }: { value: string }) {
  return <span key={value} className="bump inline-block">{value}</span>;
}

function ProfitPanel({ lines, discount }: { lines: { price: number; cost: number; qty: number }[]; discount: number }) {
  const tr = useT();
  // The amount can be hidden (e.g. when a customer is looking at the screen); the choice is remembered on this device.
  const [hidden, setHidden] = useState(() => typeof window !== "undefined" && localStorage.getItem("qh_hide_profit") === "1");
  const [open, setOpen] = useState(false);
  const toggle = (h: boolean) => { setHidden(h); try { localStorage.setItem("qh_hide_profit", h ? "1" : "0"); } catch { /* ignore */ } };
  if (hidden) {
    return <button className="flex w-full items-center gap-1.5 text-sm link text-start" onClick={() => toggle(false)}><Icon name="eye" className="size-4" />{tr("showProfit")}</button>;
  }
  const b = billProfit(lines, discount);
  const loss = b.profitAfterDiscount < 0;
  return (
    <div className="text-sm">
      <div className="flex items-center gap-2">
        <button className="me-auto flex items-center gap-1 text-slate-600 hover:text-slate-900" aria-expanded={open} onClick={() => setOpen(!open)}>
          {tr("profitPanel")}<Icon name="chevronRight" className={`size-4 transition-transform ${open ? "rotate-90" : "rtl:rotate-180"}`} />
        </button>
        <span className={`font-bold tabular-nums ${loss ? "text-red-700" : "text-emerald-700"}`} dir="ltr">{formatRs(b.profitAfterDiscount)}{b.marginPct !== null ? ` (${b.marginPct}%)` : ""}</span>
        <button className="text-xs font-medium text-slate-500 hover:text-slate-800 hover:underline" onClick={() => toggle(true)}>{tr("hideProfit")}</button>
      </div>
      {loss && <div className="mt-1 flex items-center gap-1.5 font-semibold text-red-700"><Icon name="alert" className="size-4 shrink-0" />{tr("lossWarning")}</div>}
      {open && (
        <div className={`mt-1.5 space-y-1 rounded-lg border p-2.5 ${loss ? "bg-red-50 border-red-200" : "bg-emerald-50/60 border-emerald-200"}`}>
          <Row label={tr("costTotal")} value={formatRs(b.costTotal)} />
          <Row label={tr("saleTotal")} value={formatRs(b.saleTotal)} />
          <Row label={tr("profitBeforeDiscount")} value={formatRs(b.profitBeforeDiscount)} />
          {discount > 0 && <Row label={tr("discount")} value={"− " + formatRs(discount)} />}
          {!loss && <div className="text-slate-700">{tr("maxDiscountNoLoss", { amt: formatRs(b.maxDiscountNoLoss) })}</div>}
          <div className="text-xs text-slate-500">{tr("profitPanelHint")}</div>
        </div>
      )}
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

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-slate-600"><span>{label}</span><span className="tabular-nums" dir="ltr">{value}</span></div>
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

/** "Bahar ki cheez": an item that is not in the product list, billed by name and price. */
function CustomForm({ initialName, showCost, needsOwner, onAdd, onCancel }: {
  initialName: string; showCost: boolean; needsOwner: boolean; onAdd: (c: CustomItem) => void; onCancel: () => void;
}) {
  const tr = useT();
  const [name, setName] = useState(initialName);
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [unit, setUnit] = useState("piece");
  const p = parsePrice(price), c = cost.trim() ? parsePrice(cost) : null;
  const ok = name.trim().length >= 2 && p > 0 && c !== -1;
  return (
    <form className="space-y-2 rounded-lg border border-brand-200 bg-brand-50/50 p-2.5" onSubmit={(e) => { e.preventDefault(); if (ok) onAdd({ name: name.trim(), unit: unit.trim() || "piece", price: p, cost: c }); }}>
      <input className="input !py-1.5" autoFocus={!initialName} maxLength={80} placeholder={tr("customName")} aria-label={tr("customName")} value={name} onChange={(e) => setName(e.target.value)} />
      <div className="flex gap-2">
        <input className="input !py-1.5" autoFocus={!!initialName} inputMode="decimal" placeholder={tr("customPrice")} aria-label={tr("customPrice")} value={price} onChange={(e) => setPrice(e.target.value)} />
        {showCost && <input className="input !py-1.5" inputMode="decimal" placeholder={tr("customCost")} title={tr("customCostHint")} aria-label={tr("customCost")} value={cost} onChange={(e) => setCost(e.target.value)} />}
        <input className="input !w-24 !py-1.5" maxLength={20} aria-label={tr("unit")} value={unit} onChange={(e) => setUnit(e.target.value)} />
      </div>
      {needsOwner && <div className="text-xs text-amber-800">{tr("customNeedsOwner")}</div>}
      <div className="flex gap-2">
        <button className="btn-primary btn-sm flex-1" disabled={!ok}>{tr("customAdd")}</button>
        <button type="button" className="btn-light btn-sm" onClick={onCancel}>{tr("cancel")}</button>
      </div>
    </form>
  );
}

function dueDateLabel(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
