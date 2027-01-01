// @vitest-environment node
// 2027-01-02: the check after a deploy said FAIL although all was well (it got the old homepage with the new
// /sw.js while Cloudflare was still handing out the new version). These tests run the real script against a small
// stand-in for the site. SCRIPT can point at another copy, to see the tests fail on it.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = process.env.SCRIPT || join(__dirname, "..", "scripts", "verify-cloudflare-deploy.mjs");
const API = "https://api.example.test";
const page = (version: string, icon = "") =>
  `<link rel="apple-touch-icon" href="/finance-home-fg-touch-icon${icon}.png"><link href="/assets/ui-${version}.js"><script src="/assets/index-${version}.js"></script>`;

// What the stand-in serves; `homeUntil` / `swUntil`: how many looks still get the old version.
let site = { homeUntil: 0, swUntil: 0, headers: true, api: API };
let looks = { home: 0, sw: 0 };
let server: Server;
let origin = "";
let folder = "";
let builtPage = "";

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "deploy-check-"));
  builtPage = join(folder, "index.html");
  writeFileSync(builtPage, page("new"));
  server = createServer((request, response) => {
    const url = new URL(request.url || "/", "http://site");
    if (site.headers) {
      response.setHeader("x-frame-options", "DENY");
      response.setHeader("x-content-type-options", "nosniff");
      response.setHeader("referrer-policy", "strict-origin-when-cross-origin");
      response.setHeader("permissions-policy", "camera=(), microphone=(), geolocation=()");
    }
    if (url.pathname === "/sw.js") {
      response.setHeader("cache-control", "no-cache");
      response.end(`["/assets/index-${++looks.sw > site.swUntil ? "new" : "old"}.js"]`);
    } else if (url.pathname.startsWith("/assets/")) {
      response.setHeader("cache-control", "public, max-age=31536000, immutable");
      response.end(`fetch("${site.api}")`);
    } else if (url.pathname.endsWith(".png")) {
      response.end("png");
    } else {
      const dark = url.searchParams.get("icon") === "dark" || (request.headers.cookie || "").includes("finance_icon=dark");
      if (url.pathname === "/" && !dark) looks.home += 1;
      response.setHeader("content-type", "text/html");
      response.setHeader("vary", "Cookie");
      response.end(page(looks.home > site.homeUntil ? "new" : "old", dark ? "-dark" : ""));
    }
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((closed) => { server.close(closed); server.closeAllConnections(); });
  unlinkSync(builtPage);
  rmdirSync(folder);
});

beforeEach(() => {
  site = { homeUntil: 0, swUntil: 0, headers: true, api: API };
  looks = { home: 0, sw: 0 };
});

const check = (...options: string[]) =>
  new Promise<{ code: number | null; text: string }>((done) => {
    const run = spawn(process.execPath, [SCRIPT, origin, ...options], { env: { ...process.env, VITE_API_BASE_URL: API } });
    let text = "";
    run.stdout.on("data", (part) => (text += part));
    run.stderr.on("data", (part) => (text += part));
    run.on("close", (code) => done({ code, text }));
  });
const afterDeploy = (wait: number) => check(`--built=${builtPage}`, `--wait=${wait}`);

describe("the check after a deploy", () => {
  it("waits while the old homepage is still handed out with the new offline file", async () => {
    site.homeUntil = 2;
    const { code, text } = await afterDeploy(10);
    expect(text).not.toContain("FAIL");
    expect(text).toContain("OK   new version is live: entry=/assets/index-new.js");
    expect(code).toBe(0);
    expect(looks.home).toBe(3);
  }, 20_000);

  it("does not call the old version a success when everything is still old", async () => {
    site.homeUntil = site.swUntil = Infinity;
    const { code, text } = await afterDeploy(1);
    expect(text).toContain("FAIL new version is live: the site still serves /assets/index-old.js, just built /assets/index-new.js");
    expect(code).toBe(1);
  }, 20_000);

  it.each([
    ["an offline file that never changes", { swUntil: Infinity }, "FAIL offline service worker"],
    ["missing security headers", { headers: false }, "FAIL homepage & security headers"],
    ["the wrong back-end address", { api: "https://wrong.example.test" }, "FAIL cloud bundle & API target"],
  ])("still reports a real fault: %s", async (_name, fault, line) => {
    Object.assign(site, fault);
    const { code, text } = await afterDeploy(1);
    expect(text).toContain(line);
    expect(code).toBe(1);
  }, 20_000);

  it("looks once, without waiting, when run on its own", async () => {
    expect((await check()).code).toBe(0);
    site.swUntil = Infinity;
    looks.home = 0;
    expect((await check()).code).toBe(1);
    expect(looks.home).toBe(1);
  }, 20_000);

  it("is told by the deploy command which version was just built", () => {
    const deploy = readFileSync(join(__dirname, "..", "scripts", "deploy-cloudflare.mjs"), "utf8");
    expect(deploy).toContain('run("node", ["scripts/verify-cloudflare-deploy.mjs", "--built=dist/index.html"]);');
  });
});
