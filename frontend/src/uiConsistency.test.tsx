// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { useState } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import QuickTransactionForm from "./QuickTransactionForm";
import { priceSourceLabel } from "./pages/InvestmentsPage";
import { chartThemeFor } from "./chartTheme";
import { palette } from "./palette";
import type { Account, Category } from "./types";
import { Amount, Button, Dialog, money } from "./ui";

afterEach(() => { cleanup(); sessionStorage.clear(); localStorage.clear(); });

const srcDir = __dirname;
const pageSources = readdirSync(join(srcDir, "pages"))
  .filter((name) => name.endsWith(".tsx") && !name.includes(".test."))
  .map((name) => ({ name, source: readFileSync(join(srcDir, "pages", name), "utf8") }));

describe("no grey explainer subtitles (user removed them all on 2026-12-01)", () => {
  it("page headers, card headings, settings sections and figure tiles carry no fixed explanation text", () => {
    for (const { name, source } of pageSources) {
      const headers = source.match(/<PageHeader[\s\S]*?\/>|<PageHeader[\s\S]*?action=/g) || [];
      for (const header of headers) expect(header, name).not.toContain("description=");
      // a heading followed by a one-line fixed grey sentence (the 指標說明 card's paragraph is content, not a subtitle)
      expect(source, name).not.toMatch(/<\/h[23]>\s*\n\s*<p className="[^"]*text-slate-(400|500)[^"]*">[^{<\n]+<\/p>/);
      // any bold label followed by a one-line fixed grey sentence
      expect(source, name).not.toMatch(/font-(bold|semibold)[^\n]*<\/(h[1-4]|p)>\s*\n\s*<p className="[^"]*text-slate-(400|500)[^"]*">[^{<\n]+<\/p>/);
      // fixed notes under a figure tile (data-driven subtext such as 儲蓄率 is fine)
      expect(source, name).not.toMatch(/subtext="/);
      // settings sections: a fixed description="…" right under the section title
      if (name === "SettingsPage.tsx") expect(source, name).not.toMatch(/title="[^"]*"\s*\n\s*description="/);
    }
  });
});

describe("income and spending arrows mean the same thing on every page", () => {
  it("pages use the shared IncomeIcon / ExpenseIcon instead of picking arrows themselves", () => {
    for (const { name, source } of pageSources) {
      expect(source, name).not.toMatch(/\bArrow(Up|Down)(Left|Right)\b/);
    }
    const transactions = pageSources.find((page) => page.name === "TransactionsPage.tsx")!.source;
    expect(transactions).toContain("IncomeIcon");
    expect(transactions).toContain("ExpenseIcon");
  });
});

describe("page labels are in Chinese", () => {
  it("no page header eyebrow is written in English", () => {
    for (const { name, source } of pageSources) {
      for (const [, eyebrow] of source.matchAll(/eyebrow="([^"]*)"/g)) {
        expect(eyebrow, `${name}: ${eyebrow}`).not.toMatch(/[A-Za-z]/);
      }
    }
  });

  it("price sources the app itself produces are shown in Chinese", () => {
    expect(priceSourceLabel("manual")).toBe("手動價格");
    expect(priceSourceLabel("missing")).toBe("尚無價格");
    expect(priceSourceLabel("demo")).toBe("示範資料");
    expect(priceSourceLabel("TWSE")).toBe("證交所");
    expect(priceSourceLabel("Binance")).toBe("Binance");
  });
});

describe("the floating bar never hides the last row on phones", () => {
  it("leaves the bar's height (58px) + its largest offset (24px on an iPhone) + a 1.5rem gap below the last row", () => {
    const app = readFileSync(join(srcDir, "App.tsx"), "utf8");
    const main = app.match(/<main className="mx-auto min-h-screen[^"]*"/)?.[0] ?? "";
    const padding = Number(main.match(/\bpb-(\d+)\b/)?.[1] ?? 0) * 4;
    expect(padding).toBeGreaterThanOrEqual(58 + 24 + 24);
  });
});

describe("the sidebar storage note", () => {
  it("does not repeat the same sentence twice", () => {
    const app = readFileSync(join(srcDir, "App.tsx"), "utf8");
    expect(app).not.toContain("資料庫位於這台電腦");
  });
});

describe("removed features and dead UI remnants do not creep back in", () => {
  const allFrontendFiles = [
    ...pageSources,
    ...["App.tsx", "appQueries.ts", "ownerFilter.ts", "types.ts", "ui.tsx"].map((name) => ({
      name,
      source: readFileSync(join(srcDir, name), "utf8"),
    })),
  ];

  it("does not reference removed plans/goals, budgets, overall health scores, or hidden engineering settings", () => {
    for (const { name, source } of allFrontendFiles) {
      expect(source, name).not.toMatch(/\bSHOW_ENGINEERING_SETTINGS\b/);
      expect(source, name).not.toMatch(/\bMobileWizard(Progress|Step|Actions)\b/);
      expect(source, name).not.toMatch(/\bvalidateWizardStep\b/);
      expect(source, name).not.toContain('path="/plans"');
      expect(source, name).not.toContain("超出整體預算");
      expect(source, name).not.toContain("設定預算");
      expect(source, name).not.toContain("共同");
      expect(source, name).not.toMatch(/\bexport interface Budget\b/);
    }
  });
});

describe("adding a transaction", () => {
  const accounts = [{ id: 1, name: "現金", currency: "TWD", owner_label: "我" }] as Account[];
  const categories = [
    { id: 3, name: "餐飲", kind: "expense", essential: true, color: "#f80", icon: "utensils" },
    { id: 1, name: "薪資", kind: "income", essential: false, color: "#0a0", icon: "briefcase" },
  ] as Category[];

  function Harness() {
    const [open, setOpen] = useState(false);
    return <>
      <Button onClick={() => setOpen(true)}>新增交易</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="新增交易">
        <QuickTransactionForm kind="expense" accounts={accounts} categories={categories} owner="me" pending={false} onSubmit={vi.fn()} onCancel={() => setOpen(false)} />
      </Dialog>
    </>;
  }

  it("puts the cursor in the amount field as soon as the dialog opens", async () => {
    render(<Harness />);
    await userEvent.setup().click(screen.getByRole("button", { name: "新增交易" }));
    expect(document.activeElement).toBe(screen.getByRole("spinbutton", { name: "花費金額" }));
  });

  it("shows the category icons without opening extra options", () => {
    render(<QuickTransactionForm kind="expense" accounts={accounts} categories={categories} owner="me" pending={false} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    const category = screen.getByRole("group", { name: "分類" });
    expect(category.closest("details")).toBeNull();
    expect([...category.querySelectorAll("button")].map((button) => button.getAttribute("aria-label"))).toEqual(["儲存支出", "餐飲"]);
  });
});

describe("every save and delete says so when it fails", () => {
  // 2027-01-02: deleting a holding failed without a word.
  const files = [...pageSources, ...["BatchClassification.tsx", "CategoryIconSettings.tsx", "PasskeySettings.tsx", "TransactionCategory.tsx", "TransactionCorrection.tsx"]
    .map((name) => ({ name, source: readFileSync(join(srcDir, name), "utf8") }))];
  const mutations = files.flatMap(({ name, source }) => [...source.matchAll(/const (\w+) = useMutation\(/g)].map((match) => ({ name, source, mutation: match[1] })));

  it("is checked for all of them", () => expect(mutations.length).toBeGreaterThan(35));
  it.each(mutations)("$name $mutation", ({ source, mutation }) => {
    const body = source.slice(source.indexOf(`const ${mutation} = useMutation(`)).split("\n  });")[0];
    const shown = new RegExp(`\\b${mutation}\\.(isError|error)\\b`).test(source);
    expect(shown || body.includes("onError")).toBe(true);
  });
});

describe("the text on the page cannot be selected, only what is typed (user, 2027-01-02)", () => {
  const css = readFileSync(join(srcDir, "index.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = (selector: RegExp) => css.match(new RegExp(`(?:^|\\})\\s*${selector.source}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

  it("turns selecting off for the whole page and on in the typing fields, on iPhones too", () => {
    expect(rule(/body/)).toMatch(/-webkit-user-select: none;\s*user-select: none;/);
    expect(rule(/input,\s*textarea/)).toMatch(/-webkit-user-select: text;\s*user-select: text;/);
    expect(readFileSync(join(srcDir, "main.tsx"), "utf8")).toContain('import "./index.css"');
  });

  it("is not turned back on anywhere", () => {
    expect(css.match(/[^-]user-select:/g)).toHaveLength(2);
    const sources = (readdirSync(srcDir, { recursive: true }) as string[]).filter((name) => /\.tsx?$/.test(name) && !/\.test\./.test(name));
    expect(sources.length).toBeGreaterThan(30);
    for (const name of sources) {
      expect(readFileSync(join(srcDir, name), "utf8"), name).not.toMatch(/\bselect-(text|all|auto)\b|userSelect/);
    }
  });
});

describe("the chosen look stays consistent", () => {
  // 2027-01-01: "the current style feels odd". Out of five samples modelled on big companies the user
  // picked Apple's, which replaced "A 清透卡片" (light) and "C 深色高級" (dark) of 2026-11-23.
  const css = readFileSync(join(srcDir, "index.css"), "utf8");
  const tailwind = readFileSync(join(srcDir, "..", "tailwind.config.js"), "utf8");
  const ui = readFileSync(join(srcDir, "ui.tsx"), "utf8");
  const page = (name: string) => pageSources.find((item) => item.name === name)!.source;

  it("pages and shared parts never hard-code the retired greens", () => {
    const sources = [...pageSources, { name: "ui.tsx", source: ui }];
    for (const { name, source } of sources) {
      expect(source, name).not.toMatch(/#(23845f|167a5a|4ecb9b|153b32|e8eeeb|f1a15b)/i);
    }
    expect(css).not.toMatch(/#(047857|ecfdf5|d7f75b)/i);
  });

  it("light and dark are the same design: Apple's greys and one blue", () => {
    expect(palette.light).toMatchObject({ canvas: "#f2f2f7", card: "#ffffff", accent: "#0071e3" });
    expect(palette.dark).toMatchObject({ canvas: "#000000", card: "#1c1c1e", accent: "#0a84ff" });
    expect(ui).toContain('"rounded-3xl bg-card"');
  });

  it("colours live in palette.ts only", () => {
    // The stylesheet and the config name variables, so no page can keep an old colour.
    expect(css.match(/#[0-9a-f]{3,8}\b/gi)).toEqual(["#fff"]); // white on selected text
    expect(tailwind.match(/#[0-9a-f]{6}\b/gi)).toEqual(["#000000"]); // the shade behind dialogs
    for (const { name, source } of pageSources) expect(source, name).not.toMatch(/#[0-9a-f]{6}\b/i);
    const html = readFileSync(join(srcDir, "..", "index.html"), "utf8");
    expect(html).toContain(`dark ? "${palette.dark.canvas}" : "${palette.light.canvas}"`);
    expect(html).toContain(`<meta name="theme-color" content="${palette.light.canvas}" />`);
  });

  it("green means money in or done, never just something you can tap", () => {
    for (const { name, source } of [...pageSources, { name: "ui.tsx", source: ui }]) {
      expect(source, name).not.toMatch(/hover:(bg|text|border|ring)-emerald|focus(-visible)?:(ring|border)-emerald|accent-emerald/);
    }
  });

  it("income bars are the same green and spending bars the same grey on every page", () => {
    for (const name of ["DashboardPage.tsx", "AnalysisPage.tsx"]) {
      expect(page(name), name).toMatch(/dataKey="income" name="收入" fill=\{chartTheme\.incomeBar\} \{\.\.\.BAR_SHAPE\}/);
      expect(page(name), name).toMatch(/dataKey="expense" name="支出" fill=\{chartTheme\.expenseBar\} \{\.\.\.BAR_SHAPE\}/);
      // one way to shorten amounts on an axis (萬), not k on one chart and 萬 on the next
      expect(page(name), name).not.toMatch(/\/ 1000\}k/);
    }
  });

  it("every part of a page is named in words, not by a lone icon", () => {
    const parts = [...pageSources, ...["AttentionReminders.tsx", "CreditCardCycles.tsx"].map((name) => ({ name, source: readFileSync(join(srcDir, name), "utf8") }))];
    const hidden = parts.flatMap(({ name, source }) => [...source.matchAll(/<h2[^>]*sr-only[^>]*>([^<{（]*)|<h2[^>]*><[A-Z]\w+ [^>]*\/><span className="sr-only">([^<]*)/g)].map((match) => `${name} ${match[1] ?? match[2]}`));
    // Its three figures carry their own names.
    expect(hidden).toEqual(["AnalysisPage.tsx 財務提醒"]);
  });

  it("phones have the four main pages and + in a bar at the bottom", () => {
    const app = readFileSync(join(srcDir, "App.tsx"), "utf8");
    const bar = app.slice(app.indexOf("function MobileTabBar"), app.indexOf("function Sidebar("));
    expect(bar).toContain("[home, transactions, investments, accounts]");
    expect(bar).toContain("<span>{item.label}</span>");
    expect(bar).toContain('aria-label="新增交易"');
    // inside the part that is blurred and switched off while the app is locked
    expect(app).toMatch(/<MobileTabBar \/>\s*<\/div>\s*\{locked \?/);
  });

  it("chart colors follow the mode and stay readable", () => {
    const light = chartThemeFor("light");
    const dark = chartThemeFor("dark");
    expect(light.ink).toBe(palette.light.accent);
    expect(dark.ink).toBe(palette.dark.accent);
    expect(new Set(light.categorical).size).toBe(light.categorical.length);
    expect(new Set(dark.categorical).size).toBe(dark.categorical.length);
  });

  it("uses the iPhone's own fonts there, Inter and Noto Sans TC on other computers", () => {
    for (const source of [tailwind, css]) expect(source).toMatch(/-apple-system"?, ["']*SF Pro Text["']*, "?Inter"?, ["']*PingFang TC["']*, ["']*Noto Sans TC/);
    expect(tailwind + css).not.toMatch(/Space.Grotesk|Chiron/);
  });

  it("the overview leads with a net-worth card, tinted figure tiles and recent transactions", () => {
    const dashboard = page("DashboardPage.tsx");
    expect(dashboard).toMatch(/<Card aria-label="淨資產"/);
    expect(dashboard).toMatch(/<FigureRow label="本月收支"[\s\S]*iconTone="green"[\s\S]*iconTone="red"/);
    expect(dashboard).toContain("<RecentTransactions owner={ownerFilter} />");
    expect(dashboard).toContain("本月支出重點");
    expect(dashboard).toContain("資產配置");
    // 2027-01-01: the second chart drew the net worth again; it now shows only assets and debts.
    expect(dashboard).toContain("資產與負債");
    expect(dashboard).not.toContain('dataKey="net_worth"');
    // The hero trend must be readable on its own: dates, amounts, change, high/low and a tooltip.
    expect(dashboard).toContain("<NetWorthTrendChart trend={data.net_worth_trend} />");
    const hero = readFileSync(join(srcDir, "NetWorthTrendChart.tsx"), "utf8");
    expect(hero).toMatch(/<XAxis[\s\S]*scale="time"[\s\S]*tickFormatter={shortDate}/);
    expect(hero).toMatch(/<YAxis[\s\S]*tickFormatter={compactAmount}/);
    expect(hero).toContain("<Tooltip content={<TrendTooltip />}");
    expect(readFileSync(join(srcDir, "netWorthTrend.ts"), "utf8")).toContain('{ key: "365", label: "365 天", days: 365 }');
    // Keep it a plain line chart (user, 2026-12-01: UI was getting too complex): one line, no extra views or markers.
    expect(hero.match(/<Area /g)).toHaveLength(1);
    // User removed the savings chip and the 總資產 − 負債 line under the big number (2026-12-01);
    // the tiles beside the card already show 本月儲蓄 and 總負債.
    expect(dashboard).not.toMatch(/本月存下|本月超支|本月收支持平|總資產 \{money\(data\.assets\)\}/);
    expect(hero).not.toMatch(/BarChart|ReferenceDot|ReferenceLine|CartesianGrid/);
    expect(hero).not.toContain("<YAxis hide");
  });

  it("investments use figure tiles and the spending chart uses the shared palette", () => {
    expect(page("InvestmentsPage.tsx")).toContain('<FigureRow label="投資摘要" className="figure-list sm:grid-cols-3">');
    // 2026-12-24: on a phone the figures are lines of one card (figure-list in index.css), here and on the overview.
    expect(page("InvestmentsPage.tsx").match(/<Figure\s/g)?.length).toBe(3);
    expect(page("DashboardPage.tsx")).toContain('<FigureRow label="本月收支" className="figure-list ');
    expect(page("AnalysisPage.tsx")).not.toContain("item.color");
  });

  it("the sidebar follows light and dark mode", () => {
    const app = readFileSync(join(srcDir, "App.tsx"), "utf8");
    expect(app).toContain('"app-sidebar fixed inset-y-0 left-0 z-40 flex flex-col border-r border-slate-200/70 bg-card/85');
    expect(app).not.toMatch(/text-emerald-(50|100)\//);
  });
});

describe("amounts show the currency a little smaller than the number", () => {
  // 2026-11-23: the user asked for a small currency mark in front of big numbers, then asked
  // why "$" was there and picked the bank-account style "TWD 12,345" / "USD 67,000.00".
  // 2027-01-01: with the Apple look Taiwan dollars became "NT$12,345"; other currencies keep their code.
  it.each([
    [1284560, "TWD", "NT$1,284,560"],
    [-12680, "TWD", "−NT$12,680"],
    [0, "TWD", "NT$0"],
    [67000, "USD", "USD 67,000.00"],
    [1500, "JPY", "JPY 1,500"],
  ])("money(%s, %s) is %s", (value, currency, expected) => {
    expect(money(value, currency)).toBe(expected);
  });

  it("pages never write NT$ or US$ by hand: money() does", () => {
    for (const { name, source } of pageSources) {
      expect(source, name).not.toMatch(/NT\$|US\$/);
    }
  });

  it("a plus sign only appears when asked for", () => {
    expect(money(5000)).toBe("NT$5,000");
    expect(money(5000, "TWD", { signed: true })).toBe("+NT$5,000");
  });

  it.each([
    ["NT$1,284,560", "NT$", "1,284,560"],
    ["−NT$12,680", "NT$", "−12,680"],
    ["USD 67,000.00", "USD", "67,000.00"],
  ])("%s", (value, currency, digits) => {
    const { container } = render(<Amount value={value} />);
    const mark = container.querySelector("span > span")!;
    expect(mark.textContent).toBe(currency);
    expect(mark.className).toContain("text-[0.6em]");
    // 2026-11-23: a big "+" in front of a small currency mark looked broken, so the sign sits next to the digits.
    expect(container.textContent).toBe(`${currency}${digits}`);
    expect(container.firstElementChild!.firstElementChild).toBe(mark);
  });

  it("green gains and income carry no plus sign, because the green already says it", () => {
    // 2026-11-23: the user said "綠色就是漲阿，為甚麼要+".
    for (const name of ["DashboardPage.tsx", "InvestmentsPage.tsx", "TransactionsPage.tsx"]) {
      const source = pageSources.find((p) => p.name === name)!.source;
      expect(source, name).not.toMatch(/(>= 0|income) \? "\+"/);
    }
  });

  it("big figures on the overview, tiles and account cards use it", () => {
    expect(readFileSync(join(srcDir, "ui.tsx"), "utf8")).toContain('typeof value === "string" ? <Amount value={value} /> : value');
    expect(pageSources.find((p) => p.name === "DashboardPage.tsx")!.source).toContain("<Amount value={money(data.net_worth)} />");
    expect(pageSources.find((p) => p.name === "AccountsPage.tsx")!.source).toContain("<Amount value={money(Math.abs(account.total_twd))} />");
  });
});

describe("the iPhone status bar", () => {
  // 2026-11-25: the home-screen app showed a white status bar in dark mode. iOS reads the style
  // only when the app is added to the home screen, so it is fixed to transparent and never switched.
  const html = readFileSync(join(srcDir, "..", "index.html"), "utf8");
  const theme = readFileSync(join(srcDir, "theme.ts"), "utf8");
  const manifest = JSON.parse(readFileSync(join(srcDir, "..", "public", "manifest.webmanifest"), "utf8"));
  const css = readFileSync(join(srcDir, "index.css"), "utf8");

  it("is always black-translucent and nothing rewrites it", () => {
    expect(html).toContain('<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />');
    expect(html).not.toMatch(/status-bar-style"\]'\)[\s\S]*setAttribute/);
    expect(theme).not.toMatch(/status-bar-style"\]'\)[\s\S]*setAttribute/);
    expect(html).toContain("viewport-fit=cover");
  });

  it("the app header reaches under the status bar and the manifest is dark", () => {
    expect(css).toMatch(/\.mobile-app-header \{\s*height: calc\(4rem \+ env\(safe-area-inset-top, 0px\)\);\s*padding-top: env\(safe-area-inset-top, 0px\);/);
    expect(manifest.theme_color).toBe(palette.dark.canvas);
    expect(manifest.background_color).toBe(palette.dark.canvas);
  });
});
