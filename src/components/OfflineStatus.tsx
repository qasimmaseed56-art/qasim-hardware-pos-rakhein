"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { completeSaleAction } from "@/app/actions";
import { isNetworkError, markError, QUEUE_EVENT, readQueue, removeFromQueue, type QueuedSale } from "@/lib/offline";
import { useT } from "./I18n";

/** Shows connection state and sends bills saved offline as soon as the shop computer is reachable. */
export default function OfflineStatus() {
  const tr = useT();
  const browserOnline = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const queueRaw = useSyncExternalStore(subscribeQueue, () => localStorage.getItem("qh_offline_bills") ?? "[]", () => "[]");
  const queue = useMemo(() => { try { return JSON.parse(queueRaw) as QueuedSale[]; } catch { return []; } }, [queueRaw]);
  const [serverDown, setServerDown] = useState(false);
  const online = browserOnline && !serverDown;
  const [syncing, setSyncing] = useState(false);
  const busy = useRef(false);

  const sync = useCallback(async () => {
    if (busy.current) return;
    const q = readQueue();
    if (!q.length) return;
    busy.current = true;
    setSyncing(true);
    try {
      for (const item of q) {
        try {
          const r = await completeSaleAction(item.input);
          setServerDown(false);
          if (r.ok) removeFromQueue(item.input.clientTxnId);
          else markError(item.input.clientTxnId, r.error);
        } catch (e) {
          if (isNetworkError(e)) { setServerDown(true); break; }
          markError(item.input.clientTxnId, e instanceof Error ? e.message : String(e));
        }
      }
    } finally {
      busy.current = false;
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    const goOnline = () => void sync();
    window.addEventListener("online", goOnline);
    const first = setTimeout(() => void sync(), 0);
    const timer = setInterval(() => { if (readQueue().length) void sync(); }, 30000);
    // Cache the billing screen so it can be reopened without a connection (works on the shop PC itself).
    if ("serviceWorker" in navigator && window.isSecureContext) navigator.serviceWorker.register("/sw.js").catch(() => {});
    return () => {
      window.removeEventListener("online", goOnline);
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [sync]);

  if (online && !queue.length) return null;
  const errors = queue.filter((q) => q.lastError);
  return (
    <div className={`no-print mb-5 rounded-xl px-4 py-3 border text-sm ${online ? "bg-amber-50 border-amber-200 text-amber-900" : "bg-red-50 border-red-200 text-red-900"}`}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-2 font-semibold"><span className={`size-2 rounded-full ${online ? "bg-emerald-500" : "bg-red-500"}`} />{online ? tr("online") : tr("offline")}</span>
        {queue.length > 0 && <span>{tr("unsynced", { n: queue.length })}</span>}
        {queue.length > 0 && online && (
          <button className="btn-light btn-sm ms-auto" disabled={syncing} onClick={() => void sync()}>{syncing ? "..." : tr("syncNow")}</button>
        )}
      </div>
      {errors.length > 0 && (
        <ul className="mt-2 text-sm text-red-800 list-disc ps-5">
          {errors.map((e) => <li key={e.input.clientTxnId}>{e.tempNo}: {e.lastError}</li>)}
        </ul>
      )}
    </div>
  );
}

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); };
}

function subscribeQueue(cb: () => void) {
  window.addEventListener(QUEUE_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => { window.removeEventListener(QUEUE_EVENT, cb); window.removeEventListener("storage", cb); };
}
