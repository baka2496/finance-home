// Checks a Netlify production deploy after `npm run deploy`.
// 2026-11-29: the hourly sync moved to GitHub Actions to save Netlify credits,
// so the site must load and the old Netlify sync functions must be gone
// (a leftover scheduled function would keep spending credits every hour).
// Usage: node scripts/verify-deploy.mjs [site origin]
import { existsSync } from "node:fs";

const origin = (process.argv[2] || "https://caiwuju-finance-home.netlify.app").replace(/\/$/, "");
let failed = false;

if (existsSync(new URL("../netlify/functions/", import.meta.url))) {
  console.error("FAIL frontend/netlify/functions 又出現了；定時工作請放到 GitHub Actions");
  failed = true;
}

const page = await fetch(`${origin}/`);
await page.body?.cancel();
console.log(`${page.ok ? "OK  " : "FAIL"} 網站首頁: HTTP ${page.status}`);
failed ||= !page.ok;

for (const name of ["finance-sync", "finance-sync-worker"]) {
  const response = await fetch(`${origin}/.netlify/functions/${name}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  });
  await response.body?.cancel();
  // A deployed scheduled function answers 403 and a background one 202.
  const gone = ![202, 403].includes(response.status);
  failed ||= !gone;
  console.log(`${gone ? "OK  " : "FAIL"} ${name} 已移除: HTTP ${response.status}`);
}
process.exitCode = failed ? 1 : 0;
