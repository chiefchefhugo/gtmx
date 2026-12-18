/*
 * GTMx service worker (quality stream). Deliberately small and conservative:
 *  - Only same-origin GET requests are ever handled. Mutations (POST/PATCH/DELETE), /api/*,
 *    sign-in, the public request form (/r/*) and auth callbacks always go straight to the network.
 *  - /_next/static/* (content-hashed, immutable): cache first.
 *  - Page navigations: network first. The last good Today ("/") is kept as a read-only offline copy;
 *    any other page offline gets /offline.html.
 *  - Signing out deletes the Today copy (user-menu.tsx). Bump VERSION to drop everything.
 */
const VERSION = "v1";
const SHELL = `gtmx-shell-${VERSION}`;
const STATIC = `gtmx-static-${VERSION}`;
const PAGES = "gtmx-pages";
const PRECACHE = ["/offline.html", "/icon-192.png", "/icon.svg", "/manifest.webmanifest"];
const OFFLINE_PAGES = new Set(["/"]);
const STATIC_MAX = 200;

const bypass = (url) =>
  url.pathname.startsWith("/api/") ||
  url.pathname === "/signin" ||
  url.pathname.startsWith("/r/") ||
  url.pathname === "/sw.js";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => ![SHELL, STATIC, PAGES].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

async function staticFirst(req) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.type === "basic") {
    await cache.put(req, res.clone());
    trim(STATIC, STATIC_MAX);
  }
  return res;
}

async function page(req, url) {
  const keep = OFFLINE_PAGES.has(url.pathname) && url.search === "";
  try {
    const res = await fetch(req);
    // Only a real 200 page is kept: never a redirect to sign-in, never an error page.
    if (keep && res.ok && !res.redirected && res.type === "basic") {
      const cache = await caches.open(PAGES);
      await cache.put(url.pathname, res.clone());
    }
    return res;
  } catch (err) {
    if (keep) {
      const copy = await caches.match(url.pathname, { cacheName: PAGES });
      if (copy) return copy;
    }
    const offline = await caches.match("/offline.html", { cacheName: SHELL });
    if (offline) return offline;
    throw err;
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || bypass(url)) return;
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(staticFirst(req));
  } else if (req.mode === "navigate") {
    event.respondWith(page(req, url));
  }
});
