const CACHE = "ai-asistan-v2";
const ASSETS = ["./", "./index.html", "./manifest.webmanifest", "./icon-180.png", "./icon-192.png", "./icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const FLAG = "./__updated__";
async function setFlag(on) {
  const c = await caches.open(CACHE);
  if (on) await c.put(FLAG, new Response("1")); else await c.delete(FLAG);
}
async function notifyUpdated() {
  const all = await self.clients.matchAll({ type: "window" });
  all.forEach((c) => c.postMessage({ type: "UPDATED" }));
}

// Sayfa açıldıktan sonra "yeni sürüm var mı?" diye sorar (açılış anındaki mesaj kaçabilir).
self.addEventListener("message", (e) => {
  if (!e.data || e.data.type !== "STATUS") return;
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    const f = await c.match(FLAG);
    if (e.source) e.source.postMessage({ type: f ? "UPDATED" : "OK" });
  })());
});

const isDoc = (req) => req.mode === "navigate" || /\/(index\.html)?$/.test(new URL(req.url).pathname);

// Önce önbellekten hızlı aç, arkadan güncelle. Sayfa değiştiyse kullanıcıya haber ver.
// Başka origin'e (Gemini API) giden istekler hiç yakalanmaz.
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  if (new URL(req.url).origin !== self.location.origin) return;

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req);
    const cachedCopy = cached ? cached.clone() : null; // cached hemen sayfaya verilir; karşılaştırma için kopya ayır

    const network = fetch(req.url, { cache: "no-cache" })
      .then(async (res) => {
        if (res && res.ok) {
          if (cached && isDoc(req)) {
            const [a, b] = await Promise.all([cachedCopy.text(), res.clone().text()]);
            if (a !== b) { await setFlag(true); notifyUpdated(); } else await setFlag(false);
          }
          await cache.put(req, res.clone());
        }
        return res;
      })
      .catch(() => null);

    if (cached) { e.waitUntil(network); return cached; }
    return (await network) || (await cache.match("./index.html")) || Response.error();
  })());
});
