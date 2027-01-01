// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import AppLockSettings from "./AppLockSettings";
import { api, ApiError, type AuthStatus } from "./api";
import {
  AUTO_LOCK_STORAGE_KEY,
  PRIVACY_SHIELD_STORAGE_KEY,
  defaultAutoLockSeconds,
  getAutoLockSeconds,
  getPrivacyShieldEnabled,
  setAutoLockSeconds,
  setPrivacyShieldEnabled,
  shouldAutoLock,
} from "./appLock";
import { askPasskeyQuestion, logInWithPasskey, passkeysSupported, rememberPasskeyHere } from "./passkey";

vi.mock("./api", async (importOriginal) => ({
  ...await importOriginal<typeof import("./api")>(),
  CLOUD_AUTH_EXPECTED: true,
  api: vi.fn(),
}));

vi.mock("./passkey", async (importOriginal) => ({
  ...await importOriginal<typeof import("./passkey")>(),
  passkeysSupported: vi.fn(() => true),
  askPasskeyQuestion: vi.fn(),
  logInWithPasskey: vi.fn(),
}));

vi.mock("./pages/DashboardPage", () => ({
  default: () => <div>資產總覽 1,234,567</div>,
}));

const authenticatedStatus: AuthStatus = {
  required: true,
  authenticated: true,
  session_expires_at: "2027-02-01T00:00:00Z",
  data_location: "cloud",
};

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

function mountApp() {
  localStorage.setItem("finance:authToken", "valid-token");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => "visible",
  });
  vi.mocked(passkeysSupported).mockReturnValue(true);
  vi.mocked(askPasskeyQuestion).mockResolvedValue({
    options: { challenge: "abc", rpId: "example.com" },
    askedAt: Date.now(),
  });
  vi.mocked(logInWithPasskey).mockResolvedValue("refreshed-face-token");
  vi.mocked(api).mockImplementation(async (path) => {
    if (path === "/auth/status") return authenticatedStatus as never;
    if (path === "/health") return { status: "ok" } as never;
    if (path === "/activity") return { revision: "r1" } as never;
    if (path === "/accounts?owner=all" || path === "/categories") return [] as never;
    if (path === "/market/refresh") return { updated: 0 } as never;
    return {} as never;
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  localStorage.clear();
});

describe("appLock timing & device defaults", () => {
  it("evaluates auto-lock boundaries accurately", () => {
    expect(shouldAutoLock(1_000, 1_000, 0)).toBe(true);
    expect(shouldAutoLock(1_000, 60_999, 60)).toBe(false);
    expect(shouldAutoLock(1_000, 61_000, 60)).toBe(true);
    expect(shouldAutoLock(1_000, 301_000, 300)).toBe(true);
    expect(shouldAutoLock(1_000, 999_999, -1)).toBe(false);
    expect(shouldAutoLock(null, 999_999, 0)).toBe(false);
  });

  it("defaults auto-lock to off on every device so iPhone users are not locked out on every app switch", () => {
    expect(defaultAutoLockSeconds("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5)).toBe(-1);
    expect(defaultAutoLockSeconds("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe(-1);
    expect(defaultAutoLockSeconds("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 0)).toBe(-1);

    rememberPasskeyHere(42);
    expect(defaultAutoLockSeconds("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 0)).toBe(-1);
  });

  it("persists auto-lock and privacy-shield settings safely", () => {
    setAutoLockSeconds(60);
    expect(localStorage.getItem(AUTO_LOCK_STORAGE_KEY)).toBe("60");
    expect(getAutoLockSeconds()).toBe(60);

    setPrivacyShieldEnabled(false);
    expect(localStorage.getItem(PRIVACY_SHIELD_STORAGE_KEY)).toBe("0");
    expect(getPrivacyShieldEnabled()).toBe(false);
  });
});

describe("PWA auto-lock and privacy shield in FinanceApp", () => {
  it("locks immediately on background switch when set to 0s and unlocks via Face ID", async () => {
    setAutoLockSeconds(0);
    rememberPasskeyHere(7);
    mountApp();

    expect(await screen.findByText("資產總覽 1,234,567")).toBeTruthy();

    act(() => {
      setVisibility("hidden");
    });

    const lockDialog = screen.getByRole("dialog", { name: "解鎖財務居" });
    expect(lockDialog).toBeTruthy();
    expect(screen.getByText("資產總覽 1,234,567").closest('[aria-hidden="true"]')).toBeTruthy();

    act(() => {
      setVisibility("visible");
    });
    expect(screen.getByRole("dialog", { name: "解鎖財務居" })).toBeTruthy();

    const faceButton = await screen.findByRole("button", { name: "用 Face ID 解鎖" });
    fireEvent.click(faceButton);

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "解鎖財務居" })).toBeNull();
    });
    expect(logInWithPasskey).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("finance:authToken")).toBe("refreshed-face-token");
  });

  it("respects a 1-minute delay before locking and uses privacy shield on blur/focus", async () => {
    setAutoLockSeconds(60);
    setPrivacyShieldEnabled(true);
    mountApp();
    expect(await screen.findByText("資產總覽 1,234,567")).toBeTruthy();

    // Blur shows frosted privacy veil; focus removes it without locking.
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(document.querySelector('[data-privacy-shield="true"]')).toBeTruthy();

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(document.querySelector('[data-privacy-shield="true"]')).toBeNull();

    // Short background switch (< 60s) should NOT lock.
    const nowSpy = vi.spyOn(Date, "now");
    nowSpy.mockReturnValue(10_000);
    act(() => {
      setVisibility("hidden");
    });
    expect(document.querySelector('[data-privacy-shield="true"]')).toBeTruthy();
    nowSpy.mockReturnValue(40_000);
    act(() => {
      setVisibility("visible");
    });
    expect(screen.queryByRole("dialog", { name: "解鎖財務居" })).toBeNull();

    // Background switch >= 60s locks automatically on return.
    nowSpy.mockReturnValue(50_000);
    act(() => {
      setVisibility("hidden");
    });
    nowSpy.mockReturnValue(115_000);
    act(() => {
      setVisibility("visible");
    });
    expect(screen.getByRole("dialog", { name: "解鎖財務居" })).toBeTruthy();
    nowSpy.mockRestore();
  });

  it("supports manual instant lock and rejects wrong password before unlocking with valid password", async () => {
    setAutoLockSeconds(-1);
    vi.mocked(askPasskeyQuestion).mockResolvedValue(null);
    vi.mocked(api).mockImplementation(async (path, options) => {
      if (path === "/auth/status") return authenticatedStatus as never;
      if (path === "/auth/login") {
        const parsed = JSON.parse(String(options?.body || "{}"));
        if (parsed.password !== "correct-secret") {
          throw new ApiError(401, "密碼不正確");
        }
        return { token: "fresh-password-token", session_expires_at: "2027-02-01T00:00:00Z" } as never;
      }
      if (path === "/activity") return { revision: "r1" } as never;
      if (path === "/accounts?owner=all" || path === "/categories") return [] as never;
      return {} as never;
    });

    mountApp();
    expect(await screen.findByText("資產總覽 1,234,567")).toBeTruthy();

    // Tap manual lock button
    const lockButtons = screen.getAllByRole("button", { name: "立即上鎖" });
    fireEvent.click(lockButtons[0]);
    expect(screen.getByRole("dialog", { name: "解鎖財務居" })).toBeTruthy();

    const input = screen.getByLabelText("解鎖密碼");
    fireEvent.change(input, { target: { value: "wrong-pass" } });
    fireEvent.click(screen.getByRole("button", { name: "用密碼解鎖" }));

    expect((await screen.findByRole("alert")).textContent).toContain("密碼不正確");
    expect(screen.getByRole("dialog", { name: "解鎖財務居" })).toBeTruthy();

    fireEvent.change(input, { target: { value: "correct-secret" } });
    fireEvent.click(screen.getByRole("button", { name: "用密碼解鎖" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "解鎖財務居" })).toBeNull();
    });
    expect(localStorage.getItem("finance:authToken")).toBe("fresh-password-token");
  });
});

describe("AppLockSettings UI", () => {
  it("updates auto-lock timing and privacy shield toggle in Settings", () => {
    setAutoLockSeconds(-1);
    setPrivacyShieldEnabled(true);
    const notify = vi.fn();

    render(<AppLockSettings authRequired notify={notify} />);

    const select = screen.getByRole("combobox", { name: "離開後自動上鎖" }) as HTMLSelectElement;
    expect(select.value).toBe("-1");

    fireEvent.change(select, { target: { value: "0" } });
    expect(getAutoLockSeconds()).toBe(0);
    expect(notify).toHaveBeenCalledWith("已設為離開後「立即」自動上鎖");

    const toggle = screen.getByRole("button", { name: "關閉切背景模糊防窺" });
    fireEvent.click(toggle);
    expect(getPrivacyShieldEnabled()).toBe(false);
    expect(notify).toHaveBeenCalledWith("已關閉切背景模糊防窺");
  });
});
