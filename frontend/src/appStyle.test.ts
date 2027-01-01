import { expect, it } from "vitest";
import { APP_STYLES, STYLE_TOKENS, STYLE_STORAGE_KEY } from "./appStyle";
import { chartThemeFor } from "./chartTheme";
const lum = (h: string) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
it("every style sample is readable in light and dark", () => {
  const store = new Map<string, string>(); (globalThis as any).window = { localStorage: { getItem: (k: string) => store.get(k) ?? null } };
  const bad: string[] = [];
  const need = (who: string, a: string, b: string, min: number) => { const r = ratio(a, b); if (r < min) bad.push(`${who}: ${a} on ${b} = ${r.toFixed(2)} < ${min}`); };
  for (const style of APP_STYLES) for (const mode of ["light", "dark"] as const) {
    store.set(STYLE_STORAGE_KEY, style);
    const t = STYLE_TOKENS[style][mode], w = `${style} ${mode}`;
    for (const bg of [t.canvas, t.card, t.surface, t.s[1]]) for (const i of [4, 5, 6, 7, 8]) need(`${w} text s${i}`, t.s[i], bg, 4.5);
    for (const k of ["pos", "neg", "amb", "blue"] as const) { need(`${w} ${k} on card`, t[k], t.card, 4.5); need(`${w} ${k} on soft`, t[k], t[`${k}Soft`], 4.5); }
    need(`${w} accentText card`, t.accentText, t.card, 4.5); need(`${w} accentText soft`, t.accentText, t.accentSoft, 4.5); need(`${w} accentText canvas`, t.accentText, t.canvas, 4.5);
    need(`${w} onAccent`, t.onAccent, t.accent, 3); need(`${w} onPrimary`, t.onPrimary, t.primary, 3);
    const c = chartThemeFor(mode);
    for (const [n, v] of [["ink", c.ink], ["accent", c.accent], ["danger", c.danger], ["bar0", c.bars![0]], ["bar1", c.bars![1]], ...c.categorical.slice(0, 4).map((v, i) => [`cat${i}`, v])] as [string, string][]) need(`${w} chart ${n}`, v, t.card, 3);
    need(`${w} hero`, c.hero.line, style === "wise" ? "#163300" : t.card, 3);
    for (const v of c.categoryTiles) if (style === "apple") need(`${w} tile`, mode === "light" ? "#ffffff" : "#1c1c1e", v, 3);
  }
  expect(bad).toEqual([]);
});
