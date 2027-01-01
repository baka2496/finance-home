// @vitest-environment jsdom
// 2026-12-22: "is this UI the best it could be?" — no: headline numbers had no names, grey text
// was too faint, and the login page loaded a 2.7 MB picture. These checks keep the fixes in place.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { PiggyBank } from "lucide-react";
import { afterEach, describe, expect, it } from "vitest";
import { ChartLegend, Figure } from "./ui";

const srcDir = __dirname;
const css = readFileSync(join(srcDir, "index.css"), "utf8");
const pages = readdirSync(join(srcDir, "pages")).filter((name) => /(?<!\.test)\.tsx$/.test(name)).map((name) => join(srcDir, "pages", name));
const sources = [...readdirSync(srcDir).filter((name) => /(?<!\.test)\.tsx$/.test(name)).map((name) => join(srcDir, name)), ...pages];

function seen(root: HTMLElement) {
  const clone = root.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".sr-only").forEach((node) => node.remove());
  return clone.textContent;
}

afterEach(cleanup);

describe("a number always shows what it is", () => {
  it("a tile shows its name next to the icon", () => {
    const { container } = render(<Figure icon={<PiggyBank />} label="本月儲蓄" value="NT$29,095" />);
    expect(seen(container)).toContain("本月儲蓄");
  });

  it("shows the short name and reads out the full one", () => {
    const { container } = render(<Figure icon={<PiggyBank />} label="現貨與股票市值（折合台幣）" caption="市值" value="NT$1" />);
    expect(seen(container)).toContain("市值");
    expect(seen(container)).not.toContain("折合");
    expect(screen.getByText("現貨與股票市值（折合台幣）")).toBeTruthy();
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

describe("small words", () => {
  it("never use the pale amber or red", () => {
    for (const file of sources) {
      expect(readFileSync(file, "utf8").match(/\btext-(xs|sm|base)\b[^"`]*\btext-(amber-[4-6]00|red-[45]00)\b/g) ?? [], file).toEqual([]);
    }
  });
});

describe("small things", () => {
  it("the login picture is small", () => {
    const picture = /url\('\/([^'?]+)/.exec(readFileSync(join(srcDir, "App.tsx"), "utf8"))![1];
    expect(statSync(join(srcDir, "../public", picture)).size).toBeLessThan(200_000);
  });

  it("phone top-bar buttons are 44px", () => {
    expect(css).toMatch(/\.page-actions \[data-icon-button="true"\] \{\s*width: 2\.75rem;[^\n]*\s*height: 2\.75rem;/);
    expect(readFileSync(join(srcDir, "App.tsx"), "utf8")).toMatch(/size-11[^"]*"\s*onClick=\{\(\) => setMobileOpen\(true\)\}/);
  });

  it("top-bar buttons stay on one line (three of them wrapped off the bar on a phone)", () => {
    // 2027-01-01: with the lock button the investments bar was 338px wide on a 320px phone; the ☰ menu has it too.
    expect(readFileSync(join(srcDir, "App.tsx"), "utf8")).toMatch(/max-\[349px\]:hidden"\s*onClick=\{lockNow\}/);
    for (const file of pages) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/<PageHeader[^<]*action=\{\s*<div className="[^"]*flex-wrap/);
    }
  });
});
