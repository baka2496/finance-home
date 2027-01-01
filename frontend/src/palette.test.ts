// Every text, button and chart colour against every background it stands on, in light and dark.
// 2026-12-22: grey text was 2.2:1 on white, too faint to read, and expense bars were 1.4:1.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { chartThemeFor } from "./chartTheme";
import { cssVariables, palette } from "./palette";

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

it.each(["light", "dark"] as const)("%s mode is easy to read", (mode) => {
  const colors = palette[mode];
  const chart = chartThemeFor(mode);
  const faint: string[] = [];
  const need = (what: string, front: string, back: string, least: number) => {
    const ratio = contrast(front, back);
    if (ratio < least) faint.push(`${what}: ${front} on ${back} is ${ratio.toFixed(2)}, needs ${least}`);
  };
  const backgrounds = ["canvas", "card", "surface", "slate-50", "slate-100"] as const;
  for (const back of backgrounds) {
    for (const step of ["slate-400", "slate-500", "slate-600", "slate-700", "slate-800", "slate-900"] as const) need(`${step} on ${back}`, colors[step], colors[back], 4.5);
  }
  for (const back of ["canvas", "card", "surface"] as const) {
    for (const text of ["accent-text", "pos", "neg", "amb"] as const) need(`${text} on ${back}`, colors[text], colors[back], 4.5);
  }
  need("blue words on pale blue", colors["accent-text"], colors["accent-soft"], 4.5);
  for (const tone of ["pos", "neg", "amb"] as const) need(`${tone} on its pale fill`, colors[tone], colors[`${tone}-soft`], 4.5);
  need("white icon on a blue button", "#ffffff", colors.accent, 3);
  for (const [name, color] of Object.entries({ ink: chart.ink, incomeBar: chart.incomeBar, expenseBar: chart.expenseBar, danger: chart.danger, income: chart.income, expense: chart.expense })) need(`chart ${name}`, color, colors.card, 3);
  chart.categorical.forEach((color, index) => need(`chart part ${index}`, color, colors.card, 3));
  expect(faint).toEqual([]);
});

// 2027-01-01: in dark mode the record form's tiles had the same colour as the dialog, so their edges vanished.
it("a tile, field or selected button differs from what it stands on", () => {
  for (const [front, back] of [["card", "canvas"], ["surface", "card"], ["slate-50", "card"], ["slate-100", "card"], ["slate-300", "slate-100"]] as const) {
    expect(contrast(palette.dark[front], palette.dark[back]), `dark ${front} on ${back}`).toBeGreaterThan(1.05);
  }
  const ui = readFileSync(join(import.meta.dirname, "ui.tsx"), "utf8");
  expect(ui).toMatch(/motion-sheet [^"]*\bbg-card\b/); // dialogs are a card, the fields in them a surface
});

it("light and dark define the same names", () => {
  expect(Object.keys(cssVariables("dark"))).toEqual(Object.keys(cssVariables("light")));
  expect(cssVariables("light")["--canvas"]).toBe("242 242 247");
});
