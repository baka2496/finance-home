// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as workerModule from "../worker";
import worker from "../worker";
import { runCloudflareSync, scheduledRequestId, SYNC_BUDGET_MS, validRequestId } from "../sync";

const repository = resolve(import.meta.dirname, "../../..");
const backendUrl = "https://finance-api.example.com";
const token = "test-only-cf-secret-never-log";
const scheduledAt = Date.parse("2027-01-01T09:07:00.000Z");
const requestId = "cloudflare-hourly:2027-01-01T09:07:00.000Z";
const fetchMock = vi.fn<typeof fetch>();
const okHealth = () => Response.json({ status: "ok", mode: "personal" });
const accepted = () => Response.json({ accepted: true, status: "scheduled" }, { status: 202 });

function readWranglerConfig() {
  const raw = readFileSync(resolve(repository, "wrangler.jsonc"), "utf8")
    .replace(/^\s*\/\/.*$/gm, "");
  return JSON.parse(raw) as {
    name: string;
    main: string;
    assets: { directory: string; binding: string; not_found_handling: string; run_worker_first?: string[] };
    triggers: { crons: string[] };
    vars: { FINANCE_AUTOMATION_URL: string };
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(scheduledAt);
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(Math, "random").mockReturnValue(0);
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Cloudflare Workers deployment config", () => {
  it("hosts frontend/dist as an SPA and schedules only the hourly sync cron (no Render keep-warm ping)", () => {
    const config = readWranglerConfig();
    expect(config.name).toBe("caiwuju-finance-home");
    expect(config.main).toBe("frontend/cloudflare/worker.ts");
    expect(config.assets.directory).toBe("./frontend/dist");
    expect(config.assets.binding).toBe("ASSETS");
    expect(config.assets.not_found_handling).toBe("single-page-application");
    expect(config.assets.run_worker_first).toEqual(expect.arrayContaining(["/", "/index.html", "/settings"]));
    expect(config.triggers.crons).toEqual(["7 * * * *"]);
    expect(config.vars.FINANCE_AUTOMATION_URL).toMatch(/^https:\/\//);
  });

  it("ships security headers and cache rules in frontend/public/_headers", () => {
    const headers = readFileSync(resolve(repository, "frontend/public/_headers"), "utf8");
    expect(headers).toContain("X-Frame-Options: DENY");
    expect(headers).toContain("X-Content-Type-Options: nosniff");
    expect(headers).toContain("Referrer-Policy: strict-origin-when-cross-origin");
    expect(headers).toContain("Permissions-Policy: camera=(), microphone=(), geolocation=()");
    expect(headers).toContain("/sw.js");
    expect(headers).toContain("Cache-Control: no-cache");
    expect(headers).toContain("/assets/*");
    expect(headers).toContain("Cache-Control: public, max-age=31536000, immutable");
  });

  it("sync-secrets script reads DPAPI env.xml and never prints or hardcodes the token", () => {
    const script = readFileSync(resolve(repository, "deploy/cloudflare/sync-secrets.ps1"), "utf8");
    expect(script).toContain("Import-Clixml");
    expect(script).toContain("wrangler secret put FINANCE_AUTOMATION_TOKEN");
    expect(script).not.toMatch(/Write-(Host|Output)[^\n]*\$token/i);
    expect(script).not.toMatch(/FINANCE_AUTOMATION_TOKEN\s*=\s*["'][^"']+/);
  });
});

describe("Cloudflare Worker scheduled sync", () => {
  it("builds stable hourly IDs and unique manual IDs", () => {
    expect(scheduledRequestId(scheduledAt)).toBe(requestId);
    const manual = scheduledRequestId(undefined);
    expect(manual).toMatch(/^cloudflare-manual:/);
    expect(validRequestId(manual)).toBe(true);
    expect(scheduledRequestId(undefined)).not.toBe(manual);
  });

  it("dispatches waitUntil via scheduled() and accepts scheduled/already_running/already_accepted", async () => {
    fetchMock.mockResolvedValueOnce(okHealth()).mockResolvedValueOnce(accepted());
    const pending: Promise<unknown>[] = [];
    await worker.scheduled(
      { cron: "7 * * * *", scheduledTime: scheduledAt },
      { ASSETS: { fetch: vi.fn() }, FINANCE_AUTOMATION_URL: backendUrl, FINANCE_AUTOMATION_TOKEN: token },
      { waitUntil: (promise) => { pending.push(promise); } },
    );
    expect(pending).toHaveLength(1);
    expect(await pending[0]).toBe(true);
    expect(fetchMock).toHaveBeenNthCalledWith(1, `${backendUrl}/api/health`, expect.objectContaining({ method: "GET", redirect: "manual" }));
    expect(fetchMock).toHaveBeenNthCalledWith(2, `${backendUrl}/api/automation/sync`, expect.objectContaining({
      method: "POST",
      redirect: "manual",
      headers: { "X-Automation-Token": token, "X-Automation-Request-ID": requestId },
    }));
  });

  it("exports only default handler from worker.ts and never uses redirect:\"error\" (workerd runtime rules)", async () => {
    // 2027-01-01: two workerd-only failures passed Vitest/Node but broke real cron triggers:
    // 1) exporting a primitive constant from worker.ts crashed workerd at startup;
    // 2) redirect:"error" threw TypeError without fetch_redirect_error.
    expect(Object.keys(workerModule)).toEqual(["default"]);

    for (const rel of ["frontend/cloudflare/worker.ts", "frontend/cloudflare/sync.ts", "frontend/cloudflare/icon.ts"]) {
      const code = readFileSync(resolve(repository, rel), "utf8").replace(/\/\/.*$/gm, "");
      expect(code, rel).not.toMatch(/redirect:\s*["']error["']/);
    }

    fetchMock.mockResolvedValueOnce(okHealth())
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "https://evil.example" } }));
    expect(await runCloudflareSync(backendUrl, token, requestId)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(console.error).toHaveBeenCalledWith("finance_cf_sync_failed", expect.objectContaining({
      stage: "sync",
      status: 302,
      reason: "unexpected_redirect",
    }));
  });

  it.each(["http://insecure.example", "https://u:p@host.example", `${backendUrl}/extra`, ""])(
    "refuses invalid backend URL %s without fetching",
    async (url) => {
      expect(await runCloudflareSync(url, token, requestId)).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("refuses missing token without fetching", async () => {
    expect(await runCloudflareSync(backendUrl, "   ", requestId)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([400, 401, 403, 404, 500])("does not retry HTTP %s", async (status) => {
    fetchMock.mockResolvedValueOnce(okHealth()).mockResolvedValueOnce(new Response(token, { status }));
    expect(await runCloudflareSync(backendUrl, token, requestId)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(token);
  });

  it("retries transient 503/429 honoring Retry-After and redacting secrets", async () => {
    fetchMock
      .mockResolvedValueOnce(okHealth())
      .mockResolvedValueOnce(new Response(token, {
        status: 429,
        headers: { "retry-after": "20", "x-request-id": token, "cf-ray": "ray-123" },
      }))
      .mockResolvedValueOnce(Response.json({ accepted: false, status: "already_accepted" }, { status: 202 }));
    const run = runCloudflareSync(backendUrl, token, requestId);
    await vi.advanceTimersByTimeAsync(19_999);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(await run).toBe(true);
    expect(fetchMock.mock.calls[1][1]?.headers).toEqual(fetchMock.mock.calls[2][1]?.headers);
    const logs = JSON.stringify([...vi.mocked(console.info).mock.calls, ...vi.mocked(console.error).mock.calls]);
    expect(logs).not.toContain(token);
    expect(logs).toContain("ray-123");
    expect(logs).toContain("[redacted]");
  });

  it("bounds hung requests within SYNC_BUDGET_MS", async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));
    const run = runCloudflareSync(backendUrl, token, requestId);
    await vi.advanceTimersByTimeAsync(SYNC_BUDGET_MS);
    expect(await run).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("Cloudflare Worker self-selectable iOS home-screen icon", () => {
  const sampleHtml = [
    '<link rel="apple-touch-icon" sizes="180x180" href="/finance-home-fg-touch-icon.png" />',
    '<link rel="apple-touch-icon-precomposed" href="/finance-home-fg-touch-icon.png" />',
  ].join("\n");

  const assetEnv = () => ({
    ASSETS: {
      fetch: vi.fn(async () => new Response(sampleHtml, { headers: { "content-type": "text/html; charset=utf-8" } })),
    },
  });

  it("defaults to the light touch icon and re-applies all security headers on intercepted HTML", async () => {
    const res = await worker.fetch(new Request("https://caiwuju-finance-home.baka9881.workers.dev/"), assetEnv());
    const html = await res.text();
    expect(html).toContain("/finance-home-fg-touch-icon.png");
    expect(html).not.toContain("/finance-home-fg-touch-icon-dark.png");
    expect(res.headers.get("vary")).toContain("Cookie");
    expect(res.headers.get("cache-control")).toBe("private, no-cache");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(res.headers.get("permissions-policy")).toBe("camera=(), microphone=(), geolocation=()");
  });

  it("rewrites apple-touch-icon to dark when the finance_icon=dark cookie is present", async () => {
    const res = await worker.fetch(
      new Request("https://caiwuju-finance-home.baka9881.workers.dev/", {
        headers: { cookie: "other=1; finance_icon=dark" },
      }),
      assetEnv(),
    );
    const html = await res.text();
    expect(html).not.toContain('href="/finance-home-fg-touch-icon.png"');
    expect(html.match(/\/finance-home-fg-touch-icon-dark\.png/g)).toHaveLength(2);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("honors ?icon=dark and ?icon=light over cookies and persists the choice via Set-Cookie", async () => {
    const darkRes = await worker.fetch(
      new Request("https://caiwuju-finance-home.baka9881.workers.dev/?icon=dark"),
      assetEnv(),
    );
    expect(await darkRes.text()).toContain("/finance-home-fg-touch-icon-dark.png");
    expect(darkRes.headers.get("set-cookie")).toContain("finance_icon=dark");
    expect(darkRes.headers.get("set-cookie")).toContain("Secure");

    const lightRes = await worker.fetch(
      new Request("https://caiwuju-finance-home.baka9881.workers.dev/?icon=light", {
        headers: { cookie: "finance_icon=dark" },
      }),
      assetEnv(),
    );
    expect(await lightRes.text()).toContain("/finance-home-fg-touch-icon.png");
    expect(lightRes.headers.get("set-cookie")).toContain("finance_icon=light");
  });
});
