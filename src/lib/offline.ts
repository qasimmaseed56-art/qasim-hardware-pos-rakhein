// Offline bill queue (browser side). When the shop computer cannot be reached, a finished bill is
// stored on this device and sent later. Every bill carries a unique clientTxnId, so sending it
// twice never creates two bills.
import type { SaleInput } from "./services/sales";

export type QueuedSale = {
  input: SaleInput & { offline: { createdAt: string; prices: Record<string, number> } };
  tempNo: string;
  total: number;
  lastError?: string;
};

const KEY = "qh_offline_bills";
export const QUEUE_EVENT = "qh-offline-queue";

export function readQueue(): QueuedSale[] {
  if (typeof window === "undefined") return [];
  try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; }
}

function writeQueue(q: QueuedSale[]) {
  localStorage.setItem(KEY, JSON.stringify(q));
  window.dispatchEvent(new Event(QUEUE_EVENT));
}

export function enqueue(item: QueuedSale) {
  const q = readQueue().filter((x) => x.input.clientTxnId !== item.input.clientTxnId);
  writeQueue([...q, item]);
}

export function removeFromQueue(clientTxnId: string) {
  writeQueue(readQueue().filter((x) => x.input.clientTxnId !== clientTxnId));
}

export function markError(clientTxnId: string, error: string) {
  writeQueue(readQueue().map((x) => (x.input.clientTxnId === clientTxnId ? { ...x, lastError: error } : x)));
}

/** True when an error means "could not reach the server" rather than "the server said no". */
export function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const msg = e instanceof Error ? e.message : String(e);
  return /fetch|network|load failed|connection|timeout/i.test(msg) || e instanceof TypeError;
}

export function tempBillNo(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `OFF-${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
