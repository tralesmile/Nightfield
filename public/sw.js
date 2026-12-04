// Nightfield service worker: lets the game install to the home screen and opens the
// home screen offline. Network first, so a new version is always picked up when online;
// the cache is only a fallback. The game itself needs the server (WebSocket), so it is never cached.
const CACHE = "nightfield-v2";
const SHELL = ["./", "index.html", "style.css", "manifest.webmanifest", "icons/icon-192.png", "fonts/nightfield-pixel.ttf"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/") || url.pathname === "/ws") return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit ?? caches.match("index.html"))),
  );
});
