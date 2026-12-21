/* Offline support for the installed app (not used inside Claude).
   Bump VERSION with every release so phones pick up the new files. */
const VERSION = "rp-v14.4";
const SHELL = [
  "./", "index.html", "contact.html", "manifest.webmanifest", "css/app.css",
  "js/util.js", "js/platform.js", "js/geo.js", "js/parse.js", "js/plan.js", "js/sources.js", "js/map.js", "js/debug.js", "js/app.js",
  "vendor/leaflet/leaflet.js", "vendor/leaflet/leaflet.css",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png",
  "map/index.json", "addr/index.json"
];
const DATA = "rp-data-v1";      // street data, built-in map, OCR files: big, rarely change
const TILES = "rp-tiles-v1";    // street map tiles
const FONTS = "rp-fonts-v1";

self.addEventListener("install", e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await c.addAll(SHELL);
    // The whole built-in Florida map (under 1 MB), so it works offline anywhere in the state.
    try {
      const idx = await (await fetch("map/index.json")).json();
      const data = await caches.open(DATA);
      await data.addAll((idx.tiles || []).map(k => `map/t_${k}.json`));
    } catch (err) {}
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", e => {
  const keep = new Set([VERSION, DATA, TILES, FONTS]);
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => !keep.has(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
async function networkFirst(req, cacheName, ms) {
  const cache = await caches.open(cacheName);
  try {
    const res = await timeout(fetch(req), ms);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (e) {
    const hit = await caches.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === "navigate") { const idx = await cache.match("index.html"); if (idx) return idx; }
    throw e;
  }
}
async function cacheFirst(req, cacheName, limit) {
  const cache = await caches.open(cacheName);
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && (res.ok || res.type === "opaque")) {
    cache.put(req, res.clone());
    if (limit) cache.keys().then(keys => { if (keys.length > limit) keys.slice(0, keys.length - limit).forEach(k => cache.delete(k)); });
  }
  return res;
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (/\/(addr|map|vendor)\//.test(url.pathname) && !/\/(addr|map)\/index\.json$/.test(url.pathname)) { e.respondWith(cacheFirst(req, DATA)); return; }
    e.respondWith(networkFirst(req, VERSION, 3500));
    return;
  }
  if (/(^|\.)tile\.openstreetmap\.org$|basemaps\.cartocdn\.com$/.test(url.hostname)) { e.respondWith(cacheFirst(req, TILES, 2500)); return; }
  if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) { e.respondWith(cacheFirst(req, FONTS, 40)); return; }
  // Everything else (address lookups, the database) goes straight to the network.
});
