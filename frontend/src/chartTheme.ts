import { useEffect, useMemo, useState } from "react";
import { palette, type ThemeMode } from "./palette";

// Chart colours that are not already in palette.ts. Income is green and spending grey in every chart.
const light = {
  ink: palette.light.accent, // the main line
  incomeBar: "#248a3d",
  expenseBar: "#8e8e93",
  danger: palette.light.neg,
  grid: palette.light["slate-100"],
  cursor: palette.light["slate-300"],
  // Parts of a whole (no green: that means money coming in).
  categorical: ["#007aff", "#d97400", "#8944ab", "#d30f45", "#0071a4", "#657383"],
  // Twelve tile colours, handed to spending categories in order, so common ones never share a colour.
  // No green here: green means money coming in. Index n is the same colour family in light and dark
  // (dark is the lighter shade), so 餐飲 stays indigo when the theme switches. Every pair is at least
  // 0.075 apart in OKLab, and the icon on top has 3:1 contrast (checked in layoutAndIcons.test).
  categoryTiles: ["#5165e2", "#c66b01", "#0c8fa7", "#d0457c", "#9860d0", "#c83b32", "#0167ab", "#a18304", "#953490", "#657383", "#884b35", "#1e3a71"],
  // Money in / money out, the same shades as text-emerald-600 / text-red-600.
  income: palette.light.pos,
  expense: palette.light.neg,
};

export type ChartTheme = typeof light;

const dark: ChartTheme = {
  ink: palette.dark.accent,
  incomeBar: palette.dark.pos,
  expenseBar: "#7c7c80",
  danger: palette.dark.neg,
  grid: palette.dark["slate-100"],
  cursor: palette.dark["slate-300"],
  categorical: ["#0a84ff", "#ff9f0a", "#bf5af2", "#ff375f", "#64d2ff", "#8f9aa4"],
  categoryTiles: ["#96acfe", "#feb073", "#76dbf3", "#f89fbb", "#ceacf7", "#e8796c", "#56a4eb", "#f4d576", "#d179ca", "#8f9aa4", "#b88472", "#cddfff"],
  income: palette.dark.pos,
  expense: palette.dark.neg,
};

/** Every income / expense bar has the same shape. */
export const BAR_SHAPE = { radius: [5, 5, 0, 0] as [number, number, number, number], maxBarSize: 16 };

const isDark = () => typeof document !== "undefined" && document.documentElement.classList.contains("dark");

export function chartThemeFor(mode: ThemeMode): ChartTheme {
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
  const darkMode = useDarkMode();
  return useMemo(() => chartThemeFor(darkMode ? "dark" : "light"), [darkMode]);
}
