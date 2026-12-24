// @vitest-environment jsdom
/**
 * 2026-12-24, about the exchange-rate card (two boxes inside a card, a lone round button under them):
 * "Doesn't this look bloated? Fix every place that looks bloated." These rules keep it from coming back.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "./api";
import SettingsPage from "./pages/SettingsPage";
import { EmptyState, Fact, InfoRow } from "./ui";

vi.mock("./api", async (original) => ({ ...(await original<typeof import("./api")>()), api: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const srcDir = import.meta.dirname;
const files = [
  ...readdirSync(join(srcDir, "pages")).map((name) => join("pages", name)),
  ...readdirSync(srcDir),
].filter((name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx") && !["App.tsx", "ui.tsx", "NetWorthTrendChart.tsx", "OfflineScreen.tsx"].includes(name));

function classNames(file: string) {
  const source = readFileSync(join(srcDir, file), "utf8");
  return [...source.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{cn\("([^"]*)")/g)]
    .map((match) => ({ where: `${file}:${source.slice(0, match.index).split("\n").length}`, names: match[1] ?? match[2] ?? match[3] ?? "" }));
}
const all = files.flatMap(classNames);

it("finds the class names it is meant to check", () => {
  expect(files.length).toBeGreaterThan(12);
  expect(all.length).toBeGreaterThan(500);
});

it("no box inside a card: a line and its label do the job (use InfoRow or Fact)", () => {
  // Not in a card: the dashed drop zone for a file and the message that floats over the page.
  const boxes = all.filter(({ names }) => !/border-dashed|(^|\s)sticky(\s|$)/.test(names) && /\brounded-(lg|xl|2xl)\b/.test(names) && (
    /(^|\s)border(\s|$)/.test(names)
    // a grey tile with padding around a label and a value
    || (/(^|\s)bg-slate-(50|100)(\/\d+)?(\s|$)/.test(names) && /(^|\s)p-[2-6](\s|$)/.test(names))
  ));
  expect(boxes.map((box) => `${box.where} ${box.names}`)).toEqual([]);
});

it("charts and empty places stay low on a phone", () => {
  const tall = all.flatMap(({ where, names }) => [...names.matchAll(/(^|\s)(?:min-)?h-\[(\d+)px\]/g)].map((match) => ({ where, height: Number(match[2]) })));
  expect(tall.length).toBeGreaterThan(3);
  expect(tall.filter((item) => item.height > 215)).toEqual([]);
  render(<EmptyState icon={<i />} title="空的" />);
  expect(screen.getByText("空的").parentElement!.className).toContain("min-h-32");
});

it("a line keeps its button beside the text, and a figure beside its name", () => {
  render(<><InfoRow title="1 美元 = 33.096 台幣" note="2026/12/23 · 期交所"><button>更新</button></InfoRow><dl><Fact label="平均成本">TWD 145</Fact></dl></>);
  const row = screen.getByRole("button").parentElement!.parentElement!;
  expect(row.className).toMatch(/(^|\s)flex(\s|$)/);
  expect(row.className).not.toMatch(/flex-(col|wrap)/);
  expect(row.textContent).toBe("1 美元 = 33.096 台幣2026/12/23 · 期交所更新");
  expect(screen.getByText("平均成本").parentElement!.className).toMatch(/(^|\s)flex(\s|$).*justify-between/);
});

it("settings say each fact once and stay quiet while everything works", async () => {
  const now = new Date().toISOString().slice(0, 19);
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === "/automation/status") return { enabled: true, schedule: "hourly", running: false, connected_exchanges: 1, email_connected: true, last_status: "success", last_started_at: now, last_run_at: now };
    if (path === "/exchanges/binance") return [{ account_id: 1, account_name: "幣安", owner: "me", owner_label: "我", connected: true, last_sync_at: now, last_cost_sync_at: now }];
    if (path === "/email/gmail/status") return { configured: true, connected: true, email: "owner@example.com", active_rules: 1, pending_bills: 0, last_sync_at: now };
    if (path === "/fx") return [{ currency: "USD", rate_date: "2026-12-23", rate_to_twd: 33.096, source: "TAIFEX", manual: false }];
    return [];
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={client}><SettingsPage /></QueryClientProvider></MemoryRouter>);
  await screen.findByText("owner@example.com");
  await waitFor(() => expect(screen.getByText("1 美元 = 33.096 台幣")).toBeTruthy());

  const part = (id: string) => document.getElementById(document.querySelector(`[aria-controls^='settings-${id}']`)!.getAttribute("aria-controls")!)!;
  const refresh = screen.getByRole("button", { name: "更新匯率", hidden: true });
  expect(refresh.parentElement!.parentElement!.textContent).toContain("1 美元 = 33.096 台幣");
  for (const id of ["exchange", "email"]) {
    expect(part(id).textContent!.match(/上次同步/g), id).toHaveLength(1);
    expect(part(id).textContent, id).not.toMatch(/自動同步|手動同步|每小時|最近完成|成本停在/);
    expect(part(id).querySelectorAll("button").length, id).toBeLessThanOrEqual(3);
  }
});
