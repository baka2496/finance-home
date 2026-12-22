// @vitest-environment jsdom
// 2026-12-22: "is this UI the best it could be?" — no: headline numbers had no names, grey text
// was too faint, and the login page loaded a 2.7 MB picture. These checks keep the fixes in place.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { PiggyBank } from "lucide-react";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error -- the Tailwind config is plain JavaScript without types
import tailwindConfig from "../tailwind.config.js";
import { chartThemeFor } from "./chartTheme";
import { ChartLegend, Figure } from "./ui";

const srcDir = __dirname;
const css = readFileSync(join(srcDir, "index.css"), "utf8");
const pages = readdirSync(join(srcDir, "pages")).filter((name) => /(?<!\.test)\.tsx$/.test(name)).map((name) => join(srcDir, "pages", name));
const sources = [...readdirSync(srcDir).filter((name) => /(?<!\.test)\.tsx$/.test(name)).map((name) => join(srcDir, name)), ...pages];

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** The colour a `.dark` rule in index.css gives a text class. */
function darkText(name: string) {
  const match = new RegExp(`\\.dark \\.${name}(?:,[^{]*)?\\s*\\{\\s*(?:color|fill): (#[0-9a-f]{6})`).exec(css);
  expect(match, `.dark .${name}`).toBeTruthy();
  return match![1];
}

function seen(root: HTMLElement) {
  const clone = root.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".sr-only").forEach((node) => node.remove());
  return clone.textContent;
}

afterEach(cleanup);

describe("a number always shows what it is", () => {
  it.each(["stack", "row"] as const)("%s tile shows its name next to the icon", (layout) => {
    const { container } = render(<Figure layout={layout} icon={<PiggyBank />} label="本月儲蓄" value="TWD 29,095" />);
    expect(seen(container)).toContain("本月儲蓄");
  });

  it("shows the short name and reads out the full one", () => {
    const { container } = render(<Figure layout="row" icon={<PiggyBank />} label="現貨與股票市值（折合 TWD）" caption="市值" value="TWD 1" />);
    expect(seen(container)).toContain("市值");
    expect(seen(container)).not.toContain("折合");
    expect(screen.getByText("現貨與股票市值（折合 TWD）")).toBeTruthy();
  });

  it("no page hides the name of the amount right below it", () => {
    for (const file of sources) {
      const source = readFileSync(file, "utf8");
      const hidden = source.split("\n").flatMap((line, index, lines) =>
        /<p className="sr-only">/.test(line) && /<Amount /.test(lines.slice(index + 1, index + 4).join("\n")) ? [`${file}:${index + 1}`] : []);
      expect(hidden).toEqual([]);
    }
  });

  it("every chart with income and expense bars has a legend", () => {
    render(<ChartLegend items={[{ name: "收入", color: "#000000" }, { name: "支出", color: "#ffffff" }]} />);
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["收入", "支出"]);
    for (const file of pages) {
      const source = readFileSync(file, "utf8");
      const charts = source.match(/<BarChart\b/g)?.length ?? 0;
      if (charts) expect(source.match(/<ChartLegend\b[^\n]*收入[^\n]*支出/g)?.length ?? 0, file).toBe(charts);
    }
  });
});

describe("text and bars are dark enough to read", () => {
  const { slate } = tailwindConfig.theme.extend.colors;

  it("grey text is at least 4.5:1 in light mode", () => {
    for (const shade of [400, 500, 600] as const) {
      for (const background of ["#ffffff", tailwindConfig.theme.extend.colors.canvas, slate[50], slate[100]]) {
        expect(contrast(slate[shade], background), `slate-${shade} on ${background}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(tailwindConfig.theme.extend.textColor.accent, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(tailwindConfig.theme.extend.textColor.accent, tailwindConfig.theme.extend.colors.accent.soft)).toBeGreaterThanOrEqual(4.5);
  });

  it("grey text and chart labels are at least 4.5:1 in dark mode", () => {
    for (const name of ["text-slate-400", "text-slate-500", "text-slate-600", "recharts-cartesian-axis-tick-value"]) {
      for (const background of ["#23211e", "#1a1917", "#0d0d0e"]) {
        expect(contrast(darkText(name), background), `${name} on ${background}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("small words never use the pale amber or red", () => {
    for (const file of sources) {
      expect(readFileSync(file, "utf8").match(/\btext-(xs|sm|base)\b[^"`]*\btext-(amber-[4-6]00|red-[45]00)\b/g) ?? [], file).toEqual([]);
    }
  });

  it("income and expense bars are at least 3:1 on the card", () => {
    for (const [mode, card] of [["light", "#ffffff"], ["dark", "#23211e"]] as const) {
      const theme = chartThemeFor(mode);
      expect(contrast(theme.ink, card)).toBeGreaterThanOrEqual(3);
      expect(contrast(theme.muted, card)).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("small things", () => {
  it("the login picture is small", () => {
    const picture = /url\('\/([^'?]+)/.exec(readFileSync(join(srcDir, "App.tsx"), "utf8"))![1];
    expect(statSync(join(srcDir, "../public", picture)).size).toBeLessThan(200_000);
  });

  it("phone top-bar buttons are 44px", () => {
    // 2026-12-23: the dark shadow used to wipe out the ring, leaving round buttons without an edge.
    expect(css).toMatch(/\.dark \.shadow-soft,\s*\.dark \.shadow-card \{\s*box-shadow: var\(--tw-ring-offset-shadow[^;]*var\(--tw-ring-shadow/);
    expect(css).toMatch(/\.page-actions \[data-icon-button="true"\] \{\s*width: 2\.75rem;[^\n]*\s*height: 2\.75rem;/);
    expect(readFileSync(join(srcDir, "App.tsx"), "utf8")).toMatch(/size-11[^"]*"\s*onClick=\{\(\) => setMobileOpen\(true\)\}/);
  });

  it("top-bar buttons stay on one line (three of them wrapped off the bar on a phone)", () => {
    for (const file of pages) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/<PageHeader[^<]*action=\{\s*<div className="[^"]*flex-wrap/);
    }
  });

  it("white rings and borders turn dark in dark mode", () => {
    for (const file of sources) {
      for (const name of new Set(readFileSync(file, "utf8").match(/(?<![\w:-])(?:ring|border)-white(?:\/\d+)?/g) ?? [])) {
        expect(css, name).toContain(`.dark .${name.replace("/", "\\/")}`);
      }
    }
  });
});
