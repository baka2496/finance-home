// Service worker: keeps the app's own files on the phone so it opens without a network.
// vite.config.ts fills in the version and the file list at build time.
// It never touches /api: money data always comes from the server, never from this cache.
const CACHE_PREFIX = "finance-shell-";
const CACHE = CACHE_PREFIX + "__VERSION__";
const FILES = ["__FILES__"];
const PAGE_TIMEOUT_MS = 4000;

/** A missing file is answered with the start page (HTML); that must never be stored as a script. */
function usable(path, response) {
  const html = (response.headers.get("content-type") || "").includes("text/html");
  return response.ok && html === (path === "/");
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(FILES.map(async (path) => {
      const response = await fetch(path, { cache: path.startsWith("/assets/") ? "default" : "no-cache" });
      if (!usable(path, response)) throw new Error(`cannot store ${path}`);
      await cache.put(path, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    // Keep the previous version too: a page that is still open may load the rest of its files from it.
    const names = (await caches.keys()).filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE);
    await Promise.all(names.slice(0, -1).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

/** The newest page when the network answers in time, else the one stored on the phone. */
async function page(request) {
  const stored = await (await caches.open(CACHE)).match("/");
  if (!stored) return fetch(request);
  try {
    const response = await Promise.race([
      fetch(request),
      new Promise((_, reject) => setTimeout(() => reject(new Error("slow")), PAGE_TIMEOUT_MS)),
    ]);
    return response.status >= 500 ? stored : response;
  } catch {
    return stored;
  }
}

async function file(request) {
  return (await caches.match(request, { ignoreSearch: true })) || fetch(request);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") event.respondWith(page(request));
  else if (url.pathname.startsWith("/assets/") || (url.pathname !== "/" && FILES.includes(url.pathname))) event.respondWith(file(request));
});
