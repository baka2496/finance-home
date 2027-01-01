import { palette, type ThemeMode } from "./palette";

export type AppTheme = ThemeMode;

export const THEME_STORAGE_KEY = "finance:theme";
export const ICON_COOKIE_NAME = "finance_icon";
export const ICON_SYNC_STORAGE_KEY = "finance:icon-sync";
export const TOUCH_ICON_LIGHT = "/finance-home-fg-touch-icon.png";
export const TOUCH_ICON_DARK = "/finance-home-fg-touch-icon-dark.png";

export function isIosBrowserTab(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  if (nav.standalone === true) return false;
  if (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches) {
    return false;
  }
  return (
    /iPhone|iPad|iPod/i.test(navigator.userAgent || "") ||
    (navigator.platform === "MacIntel" && (navigator.maxTouchPoints ?? 0) > 1)
  );
}

export function getStoredTheme(): AppTheme {
  if (typeof window === "undefined") return "light";
  try {
    const query = new URLSearchParams(window.location.search).get("icon");
    if (query === "dark" || query === "light") return query;
  } catch {
    // Ignore malformed URLs in test environments.
  }
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
  if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

export function syncTouchIconCookie(theme: AppTheme): boolean {
  if (typeof document === "undefined") return false;
  try {
    const secure = typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${ICON_COOKIE_NAME}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    return document.cookie.includes(`${ICON_COOKIE_NAME}=${theme}`);
  } catch {
    return false;
  }
}

export function applyTheme(theme: AppTheme) {
  const { canvas } = palette[theme];
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.documentElement.style.colorScheme = theme;
  document.documentElement.style.backgroundColor = canvas;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute("content", canvas);
  const touchHref = theme === "dark" ? TOUCH_ICON_DARK : TOUCH_ICON_LIGHT;
  document
    .querySelectorAll<HTMLLinkElement>('link[rel="apple-touch-icon"], link[rel="apple-touch-icon-precomposed"]')
    .forEach((link) => link.setAttribute("href", touchHref));
  syncTouchIconCookie(theme);
  // The iPhone status bar style is left alone (always "black-translucent" in index.html):
  // iOS reads it only when the app is added to the home screen.
}

function reloadForIconSync() {
  const url = new URL(window.location.href);
  if (url.searchParams.has("icon")) {
    url.searchParams.delete("icon");
    window.location.replace(url.toString());
    return;
  }
  window.location.reload();
}

export function saveTheme(theme: AppTheme, reload: () => void = reloadForIconSync) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors and still apply visually for this session.
  }
  const serverIcon = document.documentElement.dataset.serverIcon;
  applyTheme(theme);
  // On iPhone Safari (before Add to Home Screen), reload once after updating the cookie so
  // Cloudflare serves raw HTML with the chosen light/dark apple-touch-icon.
  if (isIosBrowserTab() && serverIcon && serverIcon !== theme && syncTouchIconCookie(theme)) {
    try {
      window.sessionStorage.setItem(ICON_SYNC_STORAGE_KEY, theme);
    } catch {
      // Ignore sessionStorage restrictions.
    }
    reload();
  }
}
