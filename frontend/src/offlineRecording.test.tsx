// @vitest-environment jsdom
// 2026-12-22: recording must work without a network. An entry may never get lost, and never be
// recorded twice.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { api, ApiError, NetworkError } from "./api";
import { type NewTransaction, pendingTransactions, recordTransaction, retryPending, SAVE_TIMEOUT_MS, uploadPending } from "./offlineQueue";
import { accountsFor, readOfflineReference, saveOfflineReference } from "./offlineReference";
import PendingUploads from "./PendingUploads";
import type { Account, Category } from "./types";

vi.mock("./api", async (importOriginal) => ({
  ...await importOriginal<typeof import("./api")>(),
  CLOUD_AUTH_EXPECTED: true,
  api: vi.fn(),
}));
vi.mock("./pages/DashboardPage", () => ({ default: () => <div>登入後總覽</div> }));

const accounts = [
  { id: 1, name: "現金", currency: "TWD", owner: "me", owner_label: "我", balance: 987654, total_twd: 987654 },
  { id: 2, name: "小居現金", currency: "TWD", owner: "partner", owner_label: "小居", balance: 5, total_twd: 5 },
] as Account[];
const categories = [
  { id: 3, name: "餐飲", kind: "expense", essential: true, color: "#f97316", icon: "utensils" },
  { id: 4, name: "交通", kind: "expense", essential: true, color: "#3b82f6", icon: "bus" },
] as Category[];
const lunch: NewTransaction = {
  account_id: 1, transaction_date: "2026-12-22", description: "午餐", amount: -85, currency: "TWD",
  fx_rate: null, transaction_kind: "expense", category_id: 3, note: null,
};
const server = vi.mocked(api);
const uploads = () => server.mock.calls.filter(([path, options]) => path === "/transactions" && options?.method === "POST").map(([, options]) => JSON.parse(String(options!.body)));

function setOnline(online: boolean) {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
}

/** A login token as the server makes it: base64url(JSON with the expiry) + signature. */
function login(expiresInSeconds: number) {
  localStorage.setItem("finance:authToken", `${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + expiresInSeconds })).replace(/=+$/, "")}.signature`);
}

function showApp() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter><App /></MemoryRouter></QueryClientProvider>);
}

/** A working server; `transactions` decides what saving an entry does. */
function answer(transactions: () => unknown = () => ({ id: 1 })) {
  server.mockImplementation(async (path, options) => {
    if (path === "/auth/status") return { required: true, authenticated: true, session_expires_at: null, data_location: "cloud" } as never;
    if (path === "/activity") return { revision: "one" } as never;
    if (path.startsWith("/accounts")) return accounts as never;
    if (path === "/categories") return categories as never;
    if (path === "/transactions" && options?.method === "POST") return transactions() as never;
    if (path.startsWith("/transactions/page")) return { items: [], total: 0, page: 1, page_size: 50, matched_total: 0, transfer_count: 0, unclassified_count: 0 } as never;
    return [] as never;
  });
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  server.mockReset();
  setOnline(true);
  answer();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("saving an entry", () => {
  it("goes straight to the server when online and leaves nothing on the phone", async () => {
    await expect(recordTransaction(lunch, "現金")).resolves.toBe("saved");
    expect(uploads()).toEqual([{ ...lunch, client_id: expect.stringMatching(/^[A-Za-z0-9-]{8,64}$/) }]);
    expect(pendingTransactions()).toEqual([]);
  });

  it("stays on the phone without a network, then uploads once with the same id and the original date", async () => {
    setOnline(false);
    await expect(recordTransaction(lunch, "現金")).resolves.toBe("queued");
    expect(server).not.toHaveBeenCalled();
    const [entry] = pendingTransactions();
    setOnline(true);
    await expect(uploadPending()).resolves.toBe(1);
    expect(uploads()).toEqual([{ ...lunch, client_id: entry.clientId }]);
    expect(pendingTransactions()).toEqual([]);
  });

  it.each([
    ["the server cannot be reached", () => { throw new NetworkError("offline"); }],
    ["the server has a hiccup", () => { throw new ApiError(502, "bad gateway"); }],
    ["the login ran out", () => { throw new ApiError(401, "登入已失效"); }],
  ])("is kept when %s, and repeats the same id", async (_name, fail) => {
    answer(fail);
    await expect(recordTransaction(lunch, "現金")).resolves.toBe("queued");
    await expect(uploadPending()).resolves.toBe(0);
    expect(pendingTransactions()).toHaveLength(1);
    answer();
    await expect(uploadPending()).resolves.toBe(1);
    expect(new Set(uploads().map((body) => body.client_id)).size).toBe(1);
  });

  it("does not keep the form waiting: an answer that takes too long means kept on the phone", async () => {
    vi.useFakeTimers();
    server.mockImplementation((_path, options) => new Promise((_resolve, reject) => {
      options?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));
    const saving = recordTransaction(lunch, "現金");
    expect(JSON.parse(localStorage.getItem("finance:pending-transactions.v1")!)).toHaveLength(1); // survives closing the app now
    await vi.advanceTimersByTimeAsync(SAVE_TIMEOUT_MS);
    await expect(saving).resolves.toBe("queued");
    expect(pendingTransactions()).toHaveLength(1);
  });

  it("an entry the server refuses is reported in the form and not kept", async () => {
    answer(() => { throw new ApiError(422, "此帳戶已封存，請先到帳戶頁恢復"); });
    await expect(recordTransaction(lunch, "現金")).rejects.toThrow("此帳戶已封存");
    expect(pendingTransactions()).toEqual([]);
  });

  it("two uploads at the same time send each entry once", async () => {
    setOnline(false);
    await recordTransaction(lunch, "現金");
    await recordTransaction({ ...lunch, description: "晚餐" }, "現金");
    setOnline(true);
    await Promise.all([uploadPending(), uploadPending()]);
    expect(uploads().map((body) => body.description)).toEqual(["午餐", "晚餐"]);
  });
});

describe("entries the server refuses later", () => {
  async function refused(status: number, message: string) {
    setOnline(false);
    await recordTransaction(lunch, "現金");
    await recordTransaction({ ...lunch, description: "晚餐" }, "現金");
    setOnline(true);
    server.mockImplementation(async (_path, options) => {
      const body = JSON.parse(String(options!.body));
      if (body.description === "午餐" && !body.allow_duplicate) throw new ApiError(status, message);
      return { id: 1 } as never;
    });
    await uploadPending();
  }

  it("do not block the ones after them and are not retried on their own", async () => {
    await refused(422, "此帳戶已封存");
    expect(pendingTransactions().map((item) => [item.payload.description, item.error])).toEqual([["午餐", "此帳戶已封存"]]);
    server.mockClear();
    await uploadPending();
    expect(server).not.toHaveBeenCalled();
    retryPending(pendingTransactions()[0].clientId);
    await uploadPending();
    expect(server).toHaveBeenCalledTimes(1);
  });

  it("a second identical purchase can be kept with one tap", async () => {
    await refused(409, "這筆交易已經存在");
    render(<PendingUploads />);
    expect(screen.getByRole("alert").textContent).toBe("這筆交易已經存在");
    await userEvent.setup().click(screen.getByRole("button", { name: "午餐 是另一筆，仍要記錄" }));
    await act(async () => { await uploadPending(); });
    expect(uploads().at(-1)).toMatchObject({ description: "午餐", allow_duplicate: true });
    expect(screen.queryByText("午餐")).toBeNull();
  });

  it("deleting one asks first", async () => {
    setOnline(false);
    await recordTransaction(lunch, "現金");
    render(<PendingUploads />);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "刪除待上傳的 午餐" }));
    expect(pendingTransactions()).toHaveLength(1);
    confirm.mockReturnValue(true);
    await user.click(screen.getByRole("button", { name: "刪除待上傳的 午餐" }));
    expect(pendingTransactions()).toHaveLength(0);
  });
});

describe("opening the app without a network", () => {
  it("records on the phone, shows it, and uploads it once the network is back", async () => {
    login(3600);
    saveOfflineReference(accounts, categories);
    setOnline(false);
    showApp();
    const user = userEvent.setup();
    expect(screen.getByRole("heading", { name: "離線記帳" })).toBeTruthy();
    await user.keyboard("120");
    await user.click(screen.getByRole("button", { name: "交通" }));
    const waiting = await screen.findByRole("region", { name: "待上傳" });
    expect(screen.getByText("待上傳 1")).toBeTruthy();
    expect(within(waiting).getByText("交通")).toBeTruthy();
    expect((screen.getByRole("spinbutton", { name: "花費金額" }) as HTMLInputElement).value).toBe(""); // ready for the next one
    expect(server).not.toHaveBeenCalled();

    setOnline(true);
    await user.click(screen.getByRole("button", { name: "重新連線" }));
    expect(await screen.findByText("登入後總覽")).toBeTruthy();
    await waitFor(() => expect(uploads()).toHaveLength(1));
    expect(uploads()[0]).toMatchObject({ account_id: 1, amount: -120, category_id: 4, description: "交通" });
    await waitFor(() => expect(screen.queryByRole("region", { name: "待上傳" })).toBeNull());
  });

  it("offers recording after 6 seconds without an answer and keeps the half-typed amount", async () => {
    login(3600);
    saveOfflineReference(accounts, categories);
    let connect!: () => void;
    const working = server.getMockImplementation()!;
    server.mockImplementation((path, options) => path === "/auth/status"
      ? new Promise((resolve) => { connect = () => resolve({ required: true, authenticated: true, session_expires_at: null, data_location: "cloud" } as never); })
      : working(path, options));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    showApp();
    expect(screen.queryByRole("heading", { name: "離線記帳" })).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(6_000); });
    const amount = screen.getByRole("spinbutton", { name: "花費金額" });
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).type(amount, "45");
    vi.useRealTimers();
    await act(async () => { connect(); });
    const reopened = await screen.findByRole("spinbutton", { name: "花費金額" }, { timeout: 10_000 });
    await waitFor(() => expect((reopened as HTMLInputElement).value).toBe("45"));
    expect(screen.queryByRole("heading", { name: "離線記帳" })).toBeNull();
  });

  it.each([
    ["the login has run out", () => { login(-10); saveOfflineReference(accounts, categories); }],
    ["this phone has never been online with it", () => login(3600)],
  ])("does not open when %s", (_name, prepare) => {
    prepare();
    setOnline(false);
    showApp();
    expect(screen.queryByRole("heading", { name: "離線記帳" })).toBeNull();
    expect(screen.getByRole("heading", { name: "暫時無法確認登入狀態" })).toBeTruthy();
  });
});

describe("what stays on the phone", () => {
  it("account names and categories, but no balances", async () => {
    login(3600);
    showApp();
    await screen.findByText("登入後總覽");
    await waitFor(() => expect(readOfflineReference()?.accounts.map((account) => account.name)).toEqual(["現金", "小居現金"]));
    expect(JSON.stringify(localStorage)).not.toContain("987654");
  });

  it("the record form lists the accounts of the chosen person", () => {
    expect(accountsFor("partner", accounts).map((account) => account.id)).toEqual([2]);
    expect(accountsFor("all", accounts)).toHaveLength(2);
    expect(accountsFor("partner", [accounts[0]])).toHaveLength(1);
  });

  it("logging out removes the names, warns about entries not uploaded yet, and keeps those", async () => {
    login(3600);
    answer(() => { throw new NetworkError("offline"); });
    await recordTransaction(lunch, "現金");
    showApp();
    await screen.findByText("登入後總覽");
    await waitFor(() => expect(readOfflineReference()).toBeTruthy());
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "登出" }));
    expect(confirm.mock.calls[0][0]).toContain("還有 1 筆沒上傳");
    expect(localStorage.getItem("finance:authToken")).toBeTruthy();
    confirm.mockReturnValue(true);
    await user.click(screen.getByRole("button", { name: "登出" }));
    expect(await screen.findByRole("heading", { name: "登入財務居" })).toBeTruthy();
    expect(readOfflineReference()).toBeNull();
    expect(pendingTransactions()).toHaveLength(1);
    expect(screen.getByText(/待上傳 1/)).toBeTruthy();
  });
});

it("builds use vite.config.ts, not a leftover vite.config.js that would skip the offline copy", () => {
  const { scripts } = JSON.parse(readFileSync(join(__dirname, "../package.json"), "utf8"));
  expect(scripts.build).toContain("vite build --config vite.config.ts");
});

it("the offline copy of the app never holds money data", () => {
  const worker = readFileSync(join(__dirname, "../sw.template.js"), "utf8");
  expect(worker).toMatch(/url\.origin !== self\.location\.origin \|\| url\.pathname\.startsWith\("\/api\/"\)\) return;/);
  expect(worker.match(/cache\.put/g)).toHaveLength(1); // only the build's own files, at install
});
