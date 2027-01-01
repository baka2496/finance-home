// Verifies a live Cloudflare Workers deployment of Finance Home:
// 1. Homepage & SPA deep-link return HTTP 200 HTML with required security headers.
// 2. /sw.js is served with no-cache and references the built entry bundle.
// 3. Built JS assets are immutable and point at the configured cloud API URL.
// 4. Right after a deploy (--built): the site serves the version that was just built.
// Usage: node scripts/verify-cloudflare-deploy.mjs [site origin] [--built=dist/index.html] [--wait=90]
//
// Cloudflare needs some seconds to bring a new version everywhere. On 2027-01-02 the check got the old homepage
// with the new /sw.js and said FAIL; with both still old it would have said OK about the old site. So with --built
// it repeats all checks until they pass on the new version, for at most --wait seconds. Without it: one look, no waiting.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const option = (name) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const origin = (args.find((arg) => !arg.startsWith("--")) || "https://caiwuju-finance-home.baka9881.workers.dev").replace(/\/$/, "");
const wranglerRaw = readFileSync(resolve(import.meta.dirname, "../../wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, "");
const wrangler = JSON.parse(wranglerRaw);
const expectedApiUrl = (process.env.VITE_API_BASE_URL || wrangler.vars?.FINANCE_AUTOMATION_URL || "").replace(/\/$/, "");

const entryIn = (html) => html.match(/src="(\/assets\/index-[^"]+\.js)"/)?.[1] || "";
const builtPage = option("built");
const builtEntry = builtPage && existsSync(builtPage) ? entryIn(readFileSync(builtPage, "utf8")) : "";
const waitMs = builtPage ? Number(option("wait") ?? 90) * 1000 : 0;

/** One look at the whole site: a line for every check. */
async function checkSite() {
  const lines = [];
  const report = (ok, name, detail) => lines.push({ ok, name, detail });

  const homeRes = await fetch(`${origin}/`, { headers: { Accept: "text/html" } });
  const homeHtml = await homeRes.text();
  const requiredHeaders = [
    ["x-frame-options", "DENY"],
    ["x-content-type-options", "nosniff"],
    ["referrer-policy", "strict-origin-when-cross-origin"],
    ["permissions-policy", "camera=(), microphone=(), geolocation=()"],
  ];
  const missingHeaders = requiredHeaders
    .filter(([key, val]) => (homeRes.headers.get(key) || "").toLowerCase() !== val.toLowerCase())
    .map(([key]) => key);
  report(
    homeRes.status === 200 && missingHeaders.length === 0,
    "homepage & security headers",
    missingHeaders.length ? `HTTP ${homeRes.status}, missing: ${missingHeaders.join(", ")}` : `HTTP 200, all 4 headers present`,
  );

  const darkQueryRes = await fetch(`${origin}/?icon=dark`, { headers: { Accept: "text/html" } });
  const darkQueryHtml = await darkQueryRes.text();
  const darkCookieRes = await fetch(`${origin}/`, { headers: { Accept: "text/html", Cookie: "finance_icon=dark" } });
  const darkCookieHtml = await darkCookieRes.text();
  const darkIconRes = await fetch(`${origin}/finance-home-fg-touch-icon-dark.png`);
  await darkIconRes.body?.cancel();
  const iconSwitchOk =
    homeHtml.includes('href="/finance-home-fg-touch-icon.png"') &&
    darkQueryRes.status === 200 &&
    darkQueryHtml.includes('href="/finance-home-fg-touch-icon-dark.png"') &&
    darkCookieRes.status === 200 &&
    darkCookieHtml.includes('href="/finance-home-fg-touch-icon-dark.png"') &&
    (darkCookieRes.headers.get("vary") || "").toLowerCase().includes("cookie") &&
    darkIconRes.status === 200;
  report(
    iconSwitchOk,
    "self-selectable iOS light/dark icon",
    `defaultLight=${homeHtml.includes('href="/finance-home-fg-touch-icon.png"')}, queryDark=${darkQueryHtml.includes('href="/finance-home-fg-touch-icon-dark.png"')}, cookieDark=${darkCookieHtml.includes('href="/finance-home-fg-touch-icon-dark.png"')}, darkPng=${darkIconRes.status}`,
  );

  const spaRes = await fetch(`${origin}/settings`, { headers: { Accept: "text/html" } });
  const spaType = spaRes.headers.get("content-type") || "";
  await spaRes.body?.cancel();
  report(
    spaRes.status === 200 && spaType.includes("text/html"),
    "SPA route fallback (/settings)",
    `HTTP ${spaRes.status} (${spaType})`,
  );

  const entryPath = entryIn(homeHtml);
  const uiMatch = homeHtml.match(/href="(\/assets\/ui-[^"]+\.js)"/);
  if (builtPage) {
    report(
      Boolean(builtEntry) && entryPath === builtEntry,
      "new version is live",
      entryPath === builtEntry ? `entry=${entryPath || "missing"}` : `the site still serves ${entryPath || "no entry"}, just built ${builtEntry || "no entry"}`,
    );
  }
  const uiPath = uiMatch?.[1] || "";

  const swRes = await fetch(`${origin}/sw.js`);
  const swText = await swRes.text();
  const swCache = swRes.headers.get("cache-control") || "";
  report(
    swRes.status === 200 && swCache.includes("no-cache") && Boolean(entryPath) && swText.includes(entryPath),
    "offline service worker (/sw.js)",
    `HTTP ${swRes.status}, cache=${swCache || "none"}, entry=${entryPath || "missing"}`,
  );

  if (entryPath) {
    const entryRes = await fetch(`${origin}${entryPath}`);
    const entryText = await entryRes.text();
    const uiText = uiPath ? await (await fetch(`${origin}${uiPath}`)).text() : "";
    const combined = `${entryText}\n${uiText}`;
    const assetCache = entryRes.headers.get("cache-control") || "";
    const hasApi = Boolean(expectedApiUrl) && combined.includes(expectedApiUrl);
    report(
      entryRes.status === 200 && assetCache.includes("immutable") && hasApi,
      "cloud bundle & API target",
      `HTTP ${entryRes.status}, cache=${assetCache || "none"}, apiBaked=${hasApi}`,
    );
  } else {
    report(false, "cloud bundle & API target", "could not locate /assets/index-*.js in HTML");
  }

  return lines;
}

const started = Date.now();
let lines;
for (;;) {
  try {
    lines = await checkSite();
  } catch (error) {
    lines = [{ ok: false, name: "site can be reached", detail: error.cause?.message || error.message }];
  }
  if (lines.every((line) => line.ok) || Date.now() - started >= waitMs) break;
  await new Promise((done) => setTimeout(done, Math.min(3000, waitMs / 10)));
}

for (const { ok, name, detail } of lines) console.log(`${ok ? "OK  " : "FAIL"} ${name}: ${detail}`);
const seconds = Math.round((Date.now() - started) / 1000);
if (builtPage) console.log(lines.every((line) => line.ok) ? `All checks passed after ${seconds} s.` : `Still failing after ${seconds} s, so this is not just a slow rollout.`);

process.exitCode = lines.every((line) => line.ok) ? 0 : 1;
