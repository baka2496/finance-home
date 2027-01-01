// Builds the cloud bundle with the configured backend URL, deploys to Cloudflare Workers
// (SPA static assets + hourly sync cron), and verifies the live site headers, SW, and API URL.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const frontendDir = resolve(import.meta.dirname, "..");
const repoDir = resolve(frontendDir, "..");
const wranglerRaw = readFileSync(resolve(repoDir, "wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, "");
const wrangler = JSON.parse(wranglerRaw);
const apiBaseUrl = (process.env.VITE_API_BASE_URL || wrangler.vars?.FINANCE_AUTOMATION_URL || "").trim();

if (!apiBaseUrl.startsWith("https://")) {
  console.error("VITE_API_BASE_URL or wrangler.jsonc vars.FINANCE_AUTOMATION_URL must be an https:// URL.");
  process.exit(1);
}

const isWin = process.platform === "win32";
const env = {
  ...process.env,
  VITE_DEPLOYMENT: "cloud",
  VITE_AUTH_REQUIRED: "true",
  VITE_API_BASE_URL: apiBaseUrl,
};

function run(cmd, args, cwd = frontendDir) {
  const result = isWin
    ? spawnSync("cmd.exe", ["/d", "/s", "/c", cmd, ...args], { cwd, env, stdio: "inherit" })
    : spawnSync(cmd, args, { cwd, env, stdio: "inherit" });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run("npm", ["run", "build"]);
run("npx", ["wrangler", "deploy", "--config", "../wrangler.jsonc"]);
run("node", ["scripts/verify-cloudflare-deploy.mjs", "--built=dist/index.html"]);
