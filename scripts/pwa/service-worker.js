/* Build template; emitted to public/sw.js by scripts/pwa/build.mjs. */
/* global __CACHE_VERSION__, __BRAND_ASSETS__ */
const CACHE = "namjaithai-public-" + __CACHE_VERSION__;

// ปุ่ม SOS บนหน้าแรกพาไป /request ตรงๆ (TF-66 เลือกประเภทเหตุในขั้นที่ 1) ต้องเปิดได้ตอนออฟไลน์ด้วย
// TF-63: หน้าภาษาอังกฤษของผู้แจ้งต้องเปิดได้ตอนออฟไลน์ด้วย
// TF-80: หน้ารหัสเคสหลังส่งสำเร็จ (อ่านรหัสจาก sessionStorage) ต้องเปิดได้แม้เน็ตหลุดพอดีตอนเปลี่ยนหน้า
const PAGES = [
  "/",
  "/request",
  "/sos",
  "/sos/sent",
  "/hotlines",
  "/survival",
  "/en/request",
  "/en/sos",
  "/en/sos/sent",
  "/en/hotlines",
  "/en/survival",
];
// TF-90: path ที่ redirect ตอนออนไลน์ — ห้ามใส่ใน PAGES (install ปฏิเสธ response ที่ redirect)
// ตอนออฟไลน์คืน redirect ไปหน้าเป้าหมายที่ precache ไว้แล้วแทน
const OFFLINE_REDIRECTS = {
  "/en": "/en/request",
  "/en/": "/en/request",
};
const PUBLIC_ASSETS = [
  "/favicon.ico",
  "/manifest.webmanifest",
  "/pwa/icon-192.png",
  "/pwa/icon-512.png",
  "/pwa/apple-touch-icon.png",
  "/geo/admin-areas.json",
];

self.addEventListener("sync", (event) => {
  if (event.tag !== "namjaithai-sos-queue") return;
  event.waitUntil(
    (async () => {
      try {
        await processOfflineSos();
      } finally {
        const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        for (const client of clients) client.postMessage({ type: "sos-queue-changed" });
      }
    })(),
  );
});

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const downloads = new Map();
      function download(url) {
        if (!downloads.has(url)) {
          downloads.set(
            url,
            (async () => {
              const response = await fetch(
                new Request(url, { credentials: "omit", cache: "reload" }),
              );
              if (!response.ok || response.redirected)
                throw new Error("Offline cache unavailable: " + url);
              await cache.put(url, response.clone());
              return response;
            })(),
          );
        }
        return downloads.get(url);
      }

      const pages = await Promise.all(PAGES.map(async (url) => (await download(url)).text()));
      // TF-68: ไอคอนที่วาดหลัง hydrate ไม่อยู่ใน HTML — เก็บทั้งโฟลเดอร์ /brand
      const assets = new Set(__BRAND_ASSETS__);
      for (const html of pages) {
        for (const match of html.matchAll(/(?:src|href)="(\/(?:_next\/static|brand)\/[^"?#]+)"/g)) {
          assets.add(match[1]);
        }
      }
      await Promise.all(
        [...assets].map(async (url) => {
          const response = await download(url);
          if (!url.endsWith(".css")) return;
          const css = await response.text();
          await Promise.all(
            [...css.matchAll(/url\(["']?(\/_next\/static\/media\/[^)"'\s]+)["']?\)/g)]
              // The offline pages can use fallback fonts without downloading every variant.
              .filter((match) => !/\.(?:woff2?|ttf|otf)$/i.test(match[1]))
              .map((match) => download(match[1]).catch(() => undefined)),
          );
        }),
      );
      await Promise.all(PUBLIC_ASSETS.map((url) => download(url).catch(() => undefined)));

      // Do not force an update over open tabs: their JS must match their cached build.
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("namjaithai-public-") && key !== CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  // Never cache API responses, auth routes, tracking tokens, or authenticated pages.
  if (/^\/(?:_next\/static|brand)\//.test(url.pathname) || PUBLIC_ASSETS.includes(url.pathname)) {
    event.respondWith(
      (async () =>
        (await caches.open(CACHE))
          .match(url.pathname)
          .then((cached) => cached || fetch(request)))(),
    );
    return;
  }
  if (request.mode === "navigate" && !url.search) {
    if (PAGES.includes(url.pathname)) {
      event.respondWith(
        (async () => {
          try {
            return await fetch(request);
          } catch {
            const cached = await (await caches.open(CACHE)).match(url.pathname);
            return cached || Response.error();
          }
        })(),
      );
      return;
    }
    const redirectTarget = OFFLINE_REDIRECTS[url.pathname];
    if (redirectTarget) {
      event.respondWith(
        (async () => {
          try {
            return await fetch(request);
          } catch {
            const cached = await (await caches.open(CACHE)).match(redirectTarget);
            return cached
              ? Response.redirect(new URL(redirectTarget, self.location.origin).href, 302)
              : Response.error();
          }
        })(),
      );
      return;
    }
  }
  // RSC fetches remain network-only. Next falls back to a full navigation when
  // these fail offline, which uses the matching cached HTML above.
});
