import { useEffect, useMemo, useState } from "react";
import { getAppStyle, STYLE_TOKENS, type AppStyle } from "./appStyle";

// Shared chart colors. Light mode is "A 清透卡片" (indigo main series, grey-lavender
// comparison, friendly category tints); dark mode is "C 深色高級" (champagne gold).
const light: {
  ink: string; muted: string; accent: string; danger: string; grid: string; categorical: string[]; categoryTiles: string[];
  income: string; expense: string; barRadius: [number, number, number, number]; barWidth: number;
  hero: { line: string; width: number; fill: number };
  /** Income and expense bars, when they differ from ink / muted. */
  bars?: [string, string];
} = {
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
  // Chart shapes a style may change: bar corners and width, the big line on the overview.
  barRadius: [8, 8, 8, 8] as [number, number, number, number],
  barWidth: 22,
  hero: { line: "#5b6cf0", width: 1.8, fill: 0.18 },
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
  barRadius: light.barRadius,
  barWidth: light.barWidth,
  hero: { ...light.hero, line: "#d9bf8c" },
};

type Look = Partial<Pick<typeof light, "barRadius" | "barWidth">> & { hero: Partial<typeof light.hero>; bars?: [string, string]; categorical: string[] };
const looks: Record<AppStyle, { light: Look; dark: Look }> = {
  apple: {
    light: { barRadius: [5, 5, 0, 0], barWidth: 16, bars: ["#248a3d", "#8e8e93"], hero: { width: 2.4, fill: 0.14 }, categorical: ["#007aff", "#d97400", "#248a3d", "#d30f45", "#0071a4", "#8944ab"] },
    dark: { barRadius: [5, 5, 0, 0], barWidth: 16, bars: ["#30d158", "#7c7c80"], hero: { width: 2.4, fill: 0.2 }, categorical: ["#0a84ff", "#ff9f0a", "#30d158", "#ff375f", "#64d2ff", "#bf5af2"] },
  },
  stripe: {
    light: { barRadius: [2, 2, 0, 0], barWidth: 14, bars: ["#12875a", "#8191a8"], hero: { width: 1.8, fill: 0 }, categorical: ["#533afd", "#0f9bb0", "#e5702a", "#d1438c", "#0a2540", "#8191a8"] },
    dark: { barRadius: [2, 2, 0, 0], barWidth: 14, bars: ["#4fd19c", "#64758f"], hero: { width: 1.8, fill: 0 }, categorical: ["#8f83ff", "#3fd0dd", "#ffae7a", "#f58cc0", "#d3dbe7", "#64758f"] },
  },
  wise: {
    light: { barRadius: [6, 6, 6, 6], barWidth: 20, bars: ["#4b9a24", "#163300"], hero: { line: "#9fe870", width: 3, fill: 0.12 }, categorical: ["#163300", "#4b9a24", "#d2691e", "#2b8c96", "#a67c00", "#b8528f"] },
    dark: { barRadius: [6, 6, 6, 6], barWidth: 20, bars: ["#9fe870", "#6f7a68"], hero: { line: "#9fe870", width: 3, fill: 0.12 }, categorical: ["#9fe870", "#ffc091", "#a0e1e1", "#ffeb69", "#ffd7ef", "#6f7a68"] },
  },
  robinhood: {
    light: { barRadius: [0, 0, 0, 0], barWidth: 12, bars: ["#0a9a28", "#918d84"], hero: { line: "#0a9a28", width: 2.2, fill: 0 }, categorical: ["#110e08", "#0a9a28", "#918d84", "#e0531a", "#1a5fb0", "#a08a00"] },
    dark: { barRadius: [0, 0, 0, 0], barWidth: 12, bars: ["#ccff00", "#6e6a62"], hero: { line: "#ccff00", width: 2.2, fill: 0 }, categorical: ["#ccff00", "#ffffff", "#8a877f", "#ff8a5c", "#8fbdf5", "#c79bff"] },
  },
  google: {
    light: { barRadius: [12, 12, 3, 3], barWidth: 18, bars: ["#1e8e3e", "#e8635a"], hero: { width: 2.6, fill: 0.1 }, categorical: ["#4285f4", "#c77c02", "#2b9a4a", "#ea4335", "#129eaf", "#a142f4"] },
    dark: { barRadius: [12, 12, 3, 3], barWidth: 18, bars: ["#81c995", "#c5635b"], hero: { width: 2.6, fill: 0.16 }, categorical: ["#8ab4f8", "#fdd663", "#81c995", "#f28b82", "#78d9ec", "#c58af9"] },
  },
};

function styled(style: AppStyle, mode: "light" | "dark"): typeof light {
  const base = mode === "dark" ? dark : light;
  const token = STYLE_TOKENS[style][mode];
  const look = looks[style][mode];
  const line = look.hero.line ?? token.accent;
  return {
    ...base, ink: line === token.canvas ? token.accent : style === "wise" && mode === "light" ? "#2a6a10" : line, muted: token.s[3],
    accent: mode === "dark" ? "#9aa0a6" : token.s[5], danger: token.neg, grid: token.s[1], income: token.pos, expense: token.neg,
    categorical: look.categorical, barRadius: look.barRadius ?? base.barRadius, barWidth: look.barWidth ?? base.barWidth,
    hero: { ...base.hero, line, ...look.hero }, bars: look.bars,
  } as typeof light;
}

export type ChartTheme = typeof light;

const isDark = () => typeof document !== "undefined" && document.documentElement.classList.contains("dark");

export function chartThemeFor(mode: "light" | "dark"): ChartTheme {
  const style = getAppStyle();
  if (style) return styled(style, mode);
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
