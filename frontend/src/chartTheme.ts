import { useEffect, useState } from "react";

// Shared chart colors. Light mode is "A 清透卡片" (indigo main series, grey-lavender
// comparison, friendly category tints); dark mode is "C 深色高級" (champagne gold).
const light = {
  ink: "#5b6cf0",
  muted: "#868db3", // the expense bars: at least 3:1 on the card (was #d3d7f6, 1.4:1)
  accent: "#1a7f4b",
  danger: "#d4553f",
  grid: "#ececf0",
  categorical: ["#5b6cf0", "#f29a3a", "#2fb36f", "#ef6f8e", "#30a9c4", "#a07be8"],
  // Twelve tile colours, handed to spending categories in order, so common ones never share a colour.
  // No green here: green means money coming in. Index n is the same colour family in light and dark
  // (dark is the lighter shade), so 餐飲 stays indigo when the theme switches. Every pair is at least
  // 0.075 apart in OKLab and each icon has 3:1 contrast on its tile (checked in layoutAndIcons.test).
  categoryTiles: ["#5165e2", "#c66b01", "#0c8fa7", "#d0457c", "#9860d0", "#c83b32", "#0167ab", "#a18304", "#953490", "#657383", "#884b35", "#1e3a71"],
  // Money in / money out, the same shades as text-emerald-600 / text-red-600 in each theme
  // (emerald is remapped in tailwind.config.js, so 600 is #1a7f4b, not Tailwind's stock green).
  income: "#1a7f4b",
  expense: "#dc2626",
};

const dark: typeof light = {
  ink: "#d9bf8c",
  muted: "#7d7568",
  accent: "#9fd3a8",
  danger: "#f08a74",
  grid: "#2a2825",
  categorical: ["#d9bf8c", "#9fd3a8", "#8fb3e0", "#e59b8c", "#b9a3d9", "#e0c46c"],
  categoryTiles: ["#96acfe", "#feb073", "#76dbf3", "#f89fbb", "#ceacf7", "#e8796c", "#56a4eb", "#f4d576", "#d179ca", "#8f9aa4", "#b88472", "#cddfff"],
  income: "#9fd3a8",
  expense: "#f08a74",
};

export type ChartTheme = typeof light;

const isDark = () => typeof document !== "undefined" && document.documentElement.classList.contains("dark");

export function chartThemeFor(mode: "light" | "dark"): ChartTheme {
  return mode === "dark" ? dark : light;
}

/** True while the app is in dark mode (the `dark` class on <html>); updates when the theme switches. */
export function useDarkMode(): boolean {
  const [darkMode, setDarkMode] = useState(isDark);
  useEffect(() => {
    const observer = new MutationObserver(() => setDarkMode(isDark()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return darkMode;
}

/** Chart palette that follows the app's light/dark switch. */
export function useChartTheme(): ChartTheme {
  return useDarkMode() ? dark : light;
}
