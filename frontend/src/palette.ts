/**
 * Every colour the app uses, in one place. The look is modelled on Apple's own iPhone apps
 * (chosen by the user on 2027-01-01 out of five samples): grey page, white lists, one blue for
 * everything you can tap, green only for money coming in, red for money going out.
 * tailwind.config.js turns each name into a CSS variable, so classes such as `text-slate-500`
 * follow light and dark mode by themselves. Contrast is checked in palette.test.ts.
 */
export type ThemeMode = "light" | "dark";

const light = {
  canvas: "#f2f2f7", // the page
  card: "#ffffff", // lists and cards on the page
  surface: "#ffffff", // fields, dialogs and menus on top of those
  // Greys: 50-200 fills and lines, 300 quiet icons, 400-900 text.
  "slate-50": "#f7f7fa", "slate-100": "#eeeef3", "slate-200": "#e3e3e8", "slate-300": "#c7c7cc", "slate-400": "#6a6a6f",
  "slate-500": "#66666b", "slate-600": "#515154", "slate-700": "#3a3a3c", "slate-800": "#1d1d1f", "slate-900": "#1d1d1f",
  accent: "#0071e3", "accent-text": "#0066cc", "accent-soft": "#e5f1fd",
  pos: "#1f7a35", "pos-soft": "#e6f6ea", "pos-line": "#b1d0b9",
  neg: "#d70015", "neg-soft": "#ffebec", "neg-line": "#f1a6ad",
  amb: "#9a5b00", "amb-soft": "#fff3dc", "amb-line": "#dcc6a6",
};

export const palette: Record<ThemeMode, Record<keyof typeof light, string>> = {
  light,
  dark: {
    canvas: "#000000",
    card: "#1c1c1e",
    surface: "#2c2c2e",
    "slate-50": "#242426", "slate-100": "#2c2c2e", "slate-200": "#38383a", "slate-300": "#545458", "slate-400": "#98989f",
    "slate-500": "#a1a1a8", "slate-600": "#b6b6bc", "slate-700": "#d1d1d6", "slate-800": "#f5f5f7", "slate-900": "#ffffff",
    accent: "#0a84ff", "accent-text": "#4da6ff", "accent-soft": "#14304d",
    pos: "#30d158", "pos-soft": "#12351c", "pos-line": "#235b32",
    neg: "#ff6961", "neg-soft": "#3d1a19", "neg-line": "#6b3735",
    amb: "#ffb340", "amb-soft": "#3a2a10", "amb-line": "#6b512a",
  },
};

/** { "--canvas": "242 242 247", … }: bare channels, so Tailwind can add an opacity (`bg-canvas/90`). */
export function cssVariables(mode: ThemeMode): Record<string, string> {
  return Object.fromEntries(Object.entries(palette[mode]).map(([name, hex]) => [
    `--${name}`,
    [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(" "),
  ]));
}
