import { palette, type ThemeMode } from "./palette";

export type AppTheme = ThemeMode;

export const THEME_STORAGE_KEY = "finance:theme";

export function getStoredTheme(): AppTheme {
  if (typeof window === "undefined") return "light";
  return window.localStorage.getItem(THEME_STORAGE_KEY) === "dark" ? "dark" : "light";
}

export function applyTheme(theme: AppTheme) {
  const { canvas } = palette[theme];
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.documentElement.style.colorScheme = theme;
  document.documentElement.style.backgroundColor = canvas;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute("content", canvas);
  document.querySelector<HTMLLinkElement>('link[data-theme-favicon]')?.setAttribute(
    "href",
    theme === "dark" ? "/finance-home-fg-favicon-dark-32.png" : "/finance-home-fg-favicon-32.png",
  );
  // The iPhone status bar style is left alone (always "black-translucent" in index.html):
  // iOS reads it only when the app is added to the home screen.
}

export function saveTheme(theme: AppTheme) {
  window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  applyTheme(theme);
}
