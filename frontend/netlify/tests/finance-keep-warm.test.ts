// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import keepWarmHandler, { config } from "../functions/finance-keep-warm.mts";
import { keepBackendWarm, KEEP_WARM_TIMEOUT_MS } from "../lib/sync-runtime.mts";

// 2026-11-29: the user said every open took a long time. Render's free backend
// sleeps after 15 idle minutes, so a scheduled ping keeps it awake by day.
const backendUrl = "https://finance-api.example.com";
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("Netlify", { env: { get: (name: string) => ({ FINANCE_AUTOMATION_URL: backendUrl })[name] } });
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("keeping the backend awake", () => {
  it("runs every 10 minutes from 07:00 to 00:59 Taiwan time", () => {
    expect(config.schedule).toBe("*/10 0-16,23 * * *");
    // 18 waking hours x 31 days stays under Render's 750 free hours a month.
    expect(18 * 31).toBeLessThan(750);
  });

  it("only asks the public health check, with no token and no body", async () => {
    fetchMock.mockResolvedValue(Response.json({ status: "ok" }));
    await keepWarmHandler();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${backendUrl}/api/health`);
    expect(init?.method).toBe("GET");
    expect(init?.body).toBeUndefined();
    expect(new Headers(init?.headers).has("X-Automation-Token")).toBe(false);
  });

  it("reports a healthy backend", async () => {
    fetchMock.mockResolvedValue(Response.json({ status: "ok" }));
    await expect(keepBackendWarm(backendUrl)).resolves.toBe(true);
  });

  it("gives up quietly inside the scheduled-function limit while the backend wakes", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(() => new Promise(() => {}));
    const result = keepBackendWarm(backendUrl);
    await vi.advanceTimersByTimeAsync(KEEP_WARM_TIMEOUT_MS);
    await expect(result).resolves.toBe(false);
    expect(KEEP_WARM_TIMEOUT_MS).toBeLessThan(30_000);
  });

  it("refuses an unsafe backend address", async () => {
    await expect(keepBackendWarm("http://finance-api.example.com")).resolves.toBe(false);
    await expect(keepBackendWarm(undefined)).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
