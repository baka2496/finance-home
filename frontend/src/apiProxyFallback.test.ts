// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 2026-12-09: on the owner's PC (inside Tailscale) the browser blocked the direct call to the
// backend and the login page kept saying "雲端連線較慢". Reads now retry through Netlify's /api proxy.
const BACKEND = "https://backend.example.ts.net";

async function loadApi() {
  vi.resetModules();
  vi.stubEnv("VITE_API_BASE_URL", BACKEND);
  return import("./api");
}

describe("API proxy fallback", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    sessionStorage.clear();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("calls the backend directly when the browser allows it", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ status: "ok" })));
    const { api } = await loadApi();
    await api("/health");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([`${BACKEND}/api/health`]);
  });

  it("retries a blocked read through the same-site proxy and keeps using it", async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockImplementation(async () => new Response(JSON.stringify({ ok: true })));
    const { api } = await loadApi();
    await api("/health");
    await api("/auth/status");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([`${BACKEND}/api/health`, "/api/health", "/api/auth/status"]);
    expect(sessionStorage.getItem("finance:apiViaProxy")).toBe("1");
  });

  it("never resends a write after a network failure", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const { api } = await loadApi();
    await expect(api("/transactions", { method: "POST", body: "{}" })).rejects.toThrow("Failed to fetch");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("Netlify proxies /api to the backend (rule ships inside the site files)", () => {
    const rules = readFileSync(join(__dirname, "..", "public", "_redirects"), "utf8");
    expect(rules).toMatch(/^\/api\/\*\s+https:\/\/\S+\/api\/:splat\s+200!$/m);
  });
});
