// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyTheme,
  getStoredTheme,
  ICON_COOKIE_NAME,
  ICON_SYNC_STORAGE_KEY,
  saveTheme,
  THEME_STORAGE_KEY,
  TOUCH_ICON_DARK,
  TOUCH_ICON_LIGHT,
} from "./theme";

function setNavigator(props: { userAgent: string; platform?: string; maxTouchPoints?: number; standalone?: boolean }) {
  vi.stubGlobal("navigator", {
    userAgent: props.userAgent,
    platform: props.platform ?? "iPhone",
    maxTouchPoints: props.maxTouchPoints ?? 5,
    standalone: props.standalone,
  });
}

function setMatchMedia(matches: Record<string, boolean>) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: Boolean(matches[query]),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  document.cookie = `${ICON_COOKIE_NAME}=; Path=/; Max-Age=0`;
  document.documentElement.className = "";
  delete document.documentElement.dataset.serverIcon;
  document.head.innerHTML = [
    '<meta name="theme-color" content="#f2f2f7" />',
    `<link rel="apple-touch-icon" sizes="180x180" href="${TOUCH_ICON_LIGHT}" />`,
    `<link rel="apple-touch-icon-precomposed" href="${TOUCH_ICON_LIGHT}" />`,
  ].join("");
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  document.cookie = `${ICON_COOKIE_NAME}=; Path=/; Max-Age=0`;
});

describe("theme & zero-typing iOS home-screen icon sync", () => {
  it("follows device dark mode when no preference was saved yet, and respects explicit saved choice", () => {
    setMatchMedia({ "(prefers-color-scheme: dark)": true });
    expect(getStoredTheme()).toBe("dark");

    localStorage.setItem(THEME_STORAGE_KEY, "light");
    expect(getStoredTheme()).toBe("light");
  });

  it("writes the finance_icon cookie and updates touch-icon links without reloading on desktop", () => {
    setNavigator({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0", platform: "Win32", maxTouchPoints: 0 });
    setMatchMedia({});
    document.documentElement.dataset.serverIcon = "light";
    const reload = vi.fn();

    saveTheme("dark", reload);

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.cookie).toContain(`${ICON_COOKIE_NAME}=dark`);
    expect(document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href")).toBe(TOUCH_ICON_DARK);
    expect(document.querySelector('link[rel="apple-touch-icon-precomposed"]')?.getAttribute("href")).toBe(TOUCH_ICON_DARK);
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads once on iPhone Safari browser tab so server HTML serves the chosen dark touch icon, but never reloads inside installed PWA", () => {
    const reload = vi.fn();
    setMatchMedia({});
    document.documentElement.dataset.serverIcon = "light";

    // In Safari browser tab on iPhone -> reloads to fetch server HTML with dark apple-touch-icon
    setNavigator({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1", standalone: false });
    saveTheme("dark", reload);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(ICON_SYNC_STORAGE_KEY)).toBe("dark");

    // Inside already-installed standalone Home Screen PWA -> smooth switch with zero reload
    reload.mockClear();
    document.documentElement.dataset.serverIcon = "dark";
    setNavigator({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15", standalone: true });
    saveTheme("light", reload);
    expect(reload).not.toHaveBeenCalled();
    expect(document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href")).toBe(TOUCH_ICON_LIGHT);

    // Calling applyTheme directly never reloads
    applyTheme("dark");
    expect(reload).not.toHaveBeenCalled();
  });
});
