// The bill being made, kept in this browser tab until it is saved, held or cleared (owner's request, 29 Dec 2026):
// opening another section or screen, or reloading the page, must not lose it. Each section has its own bill.
import { SECTIONS, type Section } from "./sections";

export type DraftLine = { productId: number; qty: number; mixNote?: string; price?: number; manual?: boolean };
export type BillDraft<P extends { id: number }> = {
  lines: DraftLine[];
  /** The products of the lines. Products of the shop are refreshed from the server when the bill is opened again. */
  products: P[];
  discount: string;
  customerId: number | null;
  pays: { method: string; amount: string }[];
  payMode: "full" | "partial" | "credit";
  dueDays: string;
  /** Only once saving was tried: trying again must then never make a second bill. */
  txnId?: string;
};

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const key = (userId: number, section: Section) => `qh_bill_${userId}_${section}`;

export function readDraft<P extends { id: number }>(store: Store, userId: number, section: Section): BillDraft<P> | null {
  try {
    const d = JSON.parse(store.getItem(key(userId, section)) ?? "null") as BillDraft<P> | null;
    if (!d || !Array.isArray(d.lines) || !Array.isArray(d.products) || !Array.isArray(d.pays) || !d.pays.length) return null;
    const have = new Set(d.products.map((p) => p.id));
    return { ...d, lines: d.lines.filter((l) => have.has(l.productId)) };
  } catch { return null; }
}

/** An empty bill is not kept. */
export function writeDraft<P extends { id: number }>(store: Store, userId: number, section: Section, d: BillDraft<P>) {
  if (!d.lines.length && d.customerId === null) return clearDraft(store, userId, section);
  try { store.setItem(key(userId, section), JSON.stringify(d)); } catch { /* storage full or blocked: the bill stays on this screen only */ }
}

export function clearDraft(store: Store, userId: number, section: Section) {
  try { store.removeItem(key(userId, section)); } catch { /* blocked */ }
}

/** Number of items waiting in each section's bill. */
export function draftCounts(store: Store, userId: number): Record<Section, number> {
  return Object.fromEntries(SECTIONS.map((s) => [s, readDraft(store, userId, s)?.lines.length ?? 0])) as Record<Section, number>;
}
