// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../api";
import type { AutomationStatus } from "../automationStatus";
import SettingsPage from "./SettingsPage";

vi.mock("../api", () => ({ api: vi.fn(), apiBlob: vi.fn() }));

const status: AutomationStatus = {
  enabled: true,
  schedule: "hourly",
  running: false,
  connected_exchanges: 1,
  email_connected: true,
  last_status: "success",
  last_started_at: "2026-10-07T00:07:00",
  last_run_at: "2026-10-07T00:10:19",
};

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-08T08:38:00Z"));
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === "/automation/status") return status;
    if (path === "/exchanges/binance") return [{ account_id: 1, account_name: "幣安", owner: "me", owner_label: "我", connected: true }];
    if (path === "/email/gmail/status") return { configured: true, connected: true, email: "owner@example.com", active_rules: 1, pending_bills: 0, last_sync_at: "2026-10-07T00:10:19" };
    return [];
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

function show(cachedStatus?: AutomationStatus) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (cachedStatus) client.setQueryData(["automation-status"], cachedStatus);
  render(<MemoryRouter><QueryClientProvider client={client}><SettingsPage /></QueryClientProvider></MemoryRouter>);
}

it("shows delayed synchronization in both connected services and preserves the previous completion time", async () => {
  show();
  expect((await screen.findAllByText("同步延遲")).length).toBeGreaterThanOrEqual(2);
  expect(screen.queryByText("自動更新中")).toBeNull();
  expect(screen.queryByText("每小時同步")).toBeNull();
  expect(screen.getByText(/最近完成 10\/7/)).toBeTruthy();
  expect(screen.getAllByText(/上次同步 10\/7/)).toHaveLength(1);
  expect(vi.mocked(api).mock.calls.every(([, options]) => !options?.method || options.method === "GET")).toBe(true);
});

it("replaces a cached green synchronization badge when the current status check fails", async () => {
  const defaultApi = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation(async (path, options) => {
    if (path === "/automation/status") throw new Error("網路失敗");
    return defaultApi(path, options);
  });
  show({ ...status, last_started_at: "2026-10-08T08:07:00", last_run_at: "2026-10-08T08:10:00" });
  expect((await screen.findAllByText("無法確認同步")).length).toBeGreaterThanOrEqual(2);
  expect(screen.queryByText("每小時更新")).toBeNull();
  expect(screen.queryByText("自動更新中")).toBeNull();
});

// 2026-12-24 feedback: "why is it written twice?" The row that opens a section is its title already.
it("every section says its title once: not again, nor its icon, inside the opened part", async () => {
  show();
  await screen.findAllByText("同步延遲");
  const rows = [...document.querySelectorAll<HTMLElement>("h2 > button[aria-controls^='settings-']")];
  expect(rows.map((row) => row.querySelector(".font-bold")?.textContent)).toEqual(["外觀模式", "自動上鎖與防窺", "資料備份", "匯率", "交易所同步", "信用卡自動記帳", "自動分類", "分類圖示"]);
  const iconName = (svg: Element) => [...svg.classList].find((name) => /^lucide-./.test(name));
  for (const row of rows) {
    const title = row.querySelector(".font-bold")!.textContent!;
    const content = document.getElementById(row.getAttribute("aria-controls")!)!;
    expect([...content.querySelectorAll("h1, h2")].map((heading) => heading.textContent), title).toEqual([]);
    expect([...content.querySelectorAll("*")].filter((node) => node.textContent?.trim() === title), title).toEqual([]);
    const decorations = [...content.querySelectorAll("svg")].filter((svg) => !svg.closest("button")).map(iconName);
    expect(decorations, title).not.toContain(iconName(row.querySelector("svg")!));
  }
});

// 2026-12-24: the page said "尚未更新" until the button was pressed, while the rate in use was 24 days old.
it("shows the exchange rate in use with its day, and the new one after an update", async () => {
  const defaultApi = vi.mocked(api).getMockImplementation()!;
  let usd = { currency: "USD", rate_date: "2026-11-30", rate_to_twd: 32.946, source: "CBC", manual: false };
  let errors: string[] = [];
  vi.mocked(api).mockImplementation(async (path, options) => {
    if (path === "/fx") return [{ ...usd, currency: "KRW", rate_date: "2026-10-01" }, usd];
    if (path === "/fx/refresh") {
      usd = { ...usd, rate_date: "2026-12-23", rate_to_twd: 33.096, source: "TAIFEX" };
      return { saved: 6512, latest_date: "2026-12-23", errors };
    }
    return defaultApi(path, options);
  });
  show();
  const row = document.querySelector<HTMLElement>("[aria-controls='settings-market-content'], [aria-controls^='settings-market']")!;
  await waitFor(() => expect(row.textContent).toContain("2026/11/30"));
  expect(screen.getByText("1 美元 = 32.946 台幣")).toBeTruthy();
  expect(screen.getByText("2026/11/30 · 央行")).toBeTruthy();

  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "更新匯率", hidden: true }));
  expect(await screen.findByText("匯率已更新到 2026/12/23。")).toBeTruthy();
  expect(await screen.findByText("1 美元 = 33.096 台幣")).toBeTruthy();
  expect(screen.getByText("2026/12/23 · 期交所")).toBeTruthy();
  expect(row.textContent).toContain("2026/12/23");

  errors = ["央行匯率暫時無法取得（ConnectError）"];
  await user.click(screen.getByRole("button", { name: "更新匯率", hidden: true }));
  expect(await screen.findByText("匯率已更新到 2026/12/23；央行匯率暫時無法取得（ConnectError）。")).toBeTruthy();
});
