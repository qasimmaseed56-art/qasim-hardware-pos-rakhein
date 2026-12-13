// Minimal service worker: keeps a copy of the billing screen and app files so the
// New Sale page can be reopened when the connection to the shop computer drops.
// Data changes always go to the server; bills made offline are queued by the page itself.
const CACHE = "qh-pos-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isStatic = url.pathname.startsWith("/_next/static/");
  const isSalePage = req.mode === "navigate" && url.pathname === "/sale";
  if (!isStatic && !isSalePage) return;

  if (isStatic) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      })),
    );
    return;
  }
  // Billing page: always try the network first so prices and stock are fresh.
  event.respondWith(
    fetch(req).then((res) => {
      if (res.ok && !res.redirected) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put("/sale", copy));
      }
      return res;
    }).catch(() => caches.match("/sale").then((hit) => hit || Response.error())),
  );
});
