const CACHE_NAME = "little-things-shell-v7";
const APP_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./friend-sharing.js",
  "./app.js",
  "./manifest.webmanifest",
  "./favicon.svg",
  "./assets/sunrise.svg",
  "./assets/coast.svg",
  "./assets/flowers.svg",
  "./assets/app-icon.svg",
  "./assets/app-icon-180.png",
  "./assets/app-icon-192.png",
  "./assets/app-icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME)
    .then((cache) => cache.addAll(APP_ASSETS.map((asset) => new Request(new URL(asset, self.registration.scope), { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys
      .filter((key) => key.startsWith("little-things-shell-") && key !== CACHE_NAME)
      .map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  event.respondWith(caches.match(request, { ignoreSearch: true }).then((cached) => {
    if (cached) return cached;
    return fetch(request).then((response) => {
      if (!response.ok || response.type !== "basic") return response;
      return caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone()).then(() => response));
    }).catch(() => request.mode === "navigate" ? caches.match("./index.html") : Response.error());
  }));
});
