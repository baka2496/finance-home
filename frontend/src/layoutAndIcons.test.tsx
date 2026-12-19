// @vitest-environment jsdom
// 2026-12-19 feedback on the icon-only version: "the layout is empty and scattered" and
// "I can't tell what the icons mean". These checks keep the fixes in place:
// page buttons live in the top bar (no page starts with a row holding one lonely button),
// money in / out use the same + / − as the amounts, the save tile is a ✓, and transaction
// rows show the category's own icon instead of an arrow.
import { readdirSync, readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { join } from "node:path";
import { type ReactNode, useState } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Minus, Plus } from "lucide-react";
import { afterEach, describe, expect, it, vi } from "vitest";
import QuickTransactionForm from "./QuickTransactionForm";
import { INCOME_TINT, categoryColors } from "./categoryIcons";
import { chartThemeFor } from "./chartTheme";
import { ExpenseIcon, IncomeIcon } from "./flowIcons";
import { APP_LOGO_DARK, APP_LOGO_LIGHT, AppLogo, Button, PageActionSlotsContext, PageHeader } from "./ui";
import type { Account, Category } from "./types";

const srcDir = __dirname;
const sourceFiles = [
  ...readdirSync(srcDir).filter((name) => name.endsWith(".tsx") || name.endsWith(".ts")).map((name) => join(srcDir, name)),
  ...readdirSync(join(srcDir, "pages")).filter((name) => name.endsWith(".tsx")).map((name) => join(srcDir, "pages", name)),
].filter((file) => !/\.test\.tsx?$/.test(file));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubScreenWidth(desktop: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: desktop,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function Shell({ children }: { children: ReactNode }) {
  const [mobile, setMobile] = useState<HTMLDivElement | null>(null);
  const [desktop, setDesktop] = useState<HTMLDivElement | null>(null);
  return (
    <>
      <header data-testid="phone-bar"><div ref={setMobile} /></header>
      <header data-testid="desktop-bar"><div ref={setDesktop} /></header>
      <main data-testid="page">
        <PageActionSlotsContext.Provider value={{ mobile, desktop }}>{children}</PageActionSlotsContext.Provider>
      </main>
    </>
  );
}

describe("page buttons sit in the top bar", () => {
  it("puts them in the phone top bar on a phone, not in an empty row on the page", () => {
    stubScreenWidth(false);
    render(<Shell><PageHeader title="帳戶" action={<Button icon={<Plus />} label="新增帳戶" />} /></Shell>);
    const button = screen.getByRole("button", { name: "新增帳戶" });
    expect(screen.getByTestId("phone-bar").contains(button)).toBe(true);
    expect(screen.getByTestId("page").querySelector("[data-page-actions]")).toBeNull();
  });

  it("puts them in the desktop top bar on a wide screen", () => {
    stubScreenWidth(true);
    render(<Shell><PageHeader title="帳戶" action={<Button icon={<Plus />} label="新增帳戶" />} /></Shell>);
    expect(screen.getByTestId("desktop-bar").contains(screen.getByRole("button", { name: "新增帳戶" }))).toBe(true);
  });

  it("keeps them on the page when there is no app shell (previews, tests)", () => {
    render(<PageHeader title="帳戶" action={<Button icon={<Plus />} label="新增帳戶" />} />);
    expect(screen.getByRole("button", { name: "新增帳戶" }).closest("[data-page-actions]")?.getAttribute("data-page-actions")).toBe("inline");
  });

  it("the app shell has a slot for page buttons in both bars", () => {
    const app = readFileSync(join(srcDir, "App.tsx"), "utf8");
    expect(app).toContain('data-page-actions-slot="mobile"');
    expect(app).toContain('data-page-actions-slot="desktop"');
    expect(app).toContain("PageActionSlotsContext.Provider");
  });
});

describe("icons can be understood without words", () => {
  it("money in is +, money out is −, like the amounts", () => {
    expect(IncomeIcon).toBe(Plus);
    expect(ExpenseIcon).toBe(Minus);
  });

  it("no page uses diagonal arrows for income or spending again", () => {
    const offenders = sourceFiles.filter((file) => /\bArrow(Up|Down)Right\b/.test(readFileSync(file, "utf8")));
    expect(offenders.map((file) => file.slice(srcDir.length + 1))).toEqual([]);
  });

  it("the four transaction types each keep their own colour", () => {
    const page = readFileSync(join(srcDir, "pages", "TransactionsPage.tsx"), "utf8");
    const block = page.slice(page.indexOf("const KIND_CHOICES"), page.indexOf("] as const;"));
    const tones = [...block.matchAll(/tone: "([^"]+)"/g)].map((match) => match[1]);
    expect(tones).toHaveLength(4);
    expect(new Set(tones).size).toBe(4);
  });

  it("transaction rows show the category's icon, not a direction arrow", () => {
    const page = readFileSync(join(srcDir, "pages", "TransactionsPage.tsx"), "utf8");
    // phone list and desktop table both
    expect(page.match(/<TransactionBadge /g)?.length).toBe(2);
  });

  it("the save-without-category tile is a ✓", () => {
    const accounts = [{ id: 1, name: "現金", currency: "TWD", owner_label: "我" }] as Account[];
    const categories = [{ id: 3, name: "餐飲", kind: "expense", essential: true, color: "#f97316", icon: "utensils" }] as Category[];
    render(<QuickTransactionForm kind="expense" accounts={accounts} categories={categories} owner="me" pending={false} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    const save = screen.getByRole("button", { name: "儲存支出" });
    expect(save.querySelector("svg.lucide-check")).toBeTruthy();
    expect(readFileSync(join(srcDir, "QuickTransactionForm.tsx"), "utf8")).not.toMatch(/\bSparkles\b/);
  });

  it("a category has the same colour in the record form, the list, the overview and Settings", () => {
    const accounts = [{ id: 1, name: "現金", currency: "TWD", owner_label: "我" }] as Account[];
    // color "#f97316" from the server must not override the shared rule
    const categories = [{ id: 3, name: "餐飲", kind: "expense", essential: true, color: "#f97316", icon: "utensils" }] as Category[];
    render(<QuickTransactionForm kind="expense" accounts={accounts} categories={categories} owner="me" pending={false} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    const badge = screen.getByRole("button", { name: "餐飲" }).querySelector("[data-category-icon]") as HTMLElement;
    const expected = categoryColors(categories, chartThemeFor("light").categoryTiles)("餐飲");
    const toRgb = (hex: string) => `rgb(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(", ")})`;
    expect(badge.style.color).toBe(toRgb(expected));
    for (const file of ["pages/TransactionsPage.tsx", "pages/DashboardPage.tsx", "pages/AnalysisPage.tsx", "CategoryIconSettings.tsx", "QuickTransactionForm.tsx"]) {
      expect(readFileSync(join(srcDir, file), "utf8"), file).toMatch(/useCategoryColors\(\)|categoryColors\(/);
    }
    // the analysis donut no longer colours categories by rank
    expect(readFileSync(join(srcDir, "pages", "AnalysisPage.tsx"), "utf8")).not.toMatch(/categorical\[index %/);
  });

  it("the twelve most common spending categories never share a colour", () => {
    const names = ["餐飲", "交通", "居住", "網路", "醫療", "教育", "購物", "娛樂", "訂閱", "保險", "金融", "稅"];
    const colorOf = categoryColors(names.map((name, index) => ({ id: index + 1, name, kind: "expense" })), chartThemeFor("light").categoryTiles);
    expect(new Set(names.map((name) => colorOf(name))).size).toBe(12);
    expect(colorOf("薪資", true)).toBe("#1a7f4b");
    expect(categoryColors([], chartThemeFor("dark").categoryTiles, chartThemeFor("dark").income)("薪資", true)).toBe("#9fd3a8");
    // spending tiles stay away from green, which means money coming in
    for (const mode of ["light", "dark"] as const) {
      for (const hex of chartThemeFor(mode).categoryTiles) {
        const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
        expect(g > r + 20 && g > b + 20, `${mode} ${hex} looks green`).toBe(false);
      }
    }
  });

  it("category colours stay easy to tell apart and readable in light and dark mode", () => {
    // 2026-12-19: in dark mode 居住 and 訂閱 were both salmon, and 餐飲 changed from indigo to gold.
    const light = chartThemeFor("light").categoryTiles;
    const dark = chartThemeFor("dark").categoryTiles;
    expect(dark).toHaveLength(light.length);
    for (const [mode, palette, card] of [["light", light, "#ffffff"], ["dark", dark, "#1c1b19"]] as const) {
      palette.forEach((a, i) => palette.slice(i + 1).forEach((b) => {
        expect(okDistance(a, b), `${mode}: ${a} and ${b} look alike`).toBeGreaterThanOrEqual(0.075);
      }));
      for (const hex of palette) {
        // the icon on its own pale tile (the tile is the colour at 16% over the card)
        expect(contrast(hex, mix(hex, card, 0.16)), `${mode}: ${hex} icon too faint`).toBeGreaterThanOrEqual(3);
      }
    }
    // the same category keeps its colour family when the theme switches
    light.forEach((hex, index) => {
      const [, la, lb] = oklab(hex);
      const [, da, db] = oklab(dark[index]);
      if (Math.hypot(la, lb) < 0.04) return; // greys have no hue
      const gap = Math.abs(((Math.atan2(lb, la) - Math.atan2(db, da)) * 180 / Math.PI + 540) % 360 - 180);
      expect(gap, `tile ${index}: ${hex} vs ${dark[index]}`).toBeLessThanOrEqual(15);
    });
  });

  it("income and spending colours follow dark mode (no fixed colour codes in the record form)", () => {
    // income tiles use the same green as income amounts (text-emerald-600 from tailwind.config.js)
    const config = readFileSync(join(srcDir, "..", "tailwind.config.js"), "utf8");
    const emerald600 = config.slice(config.indexOf("emerald: {")).match(/600: "(#[0-9a-f]{6})"/)?.[1];
    expect(chartThemeFor("light").income).toBe(emerald600);
    expect(INCOME_TINT).toBe(emerald600);
    expect(readFileSync(join(srcDir, "QuickTransactionForm.tsx"), "utf8")).not.toMatch(/#[0-9a-fA-F]{6}\b/);
    for (const mode of ["light", "dark"] as const) {
      const theme = chartThemeFor(mode);
      const card = mode === "light" ? "#ffffff" : "#1c1b19";
      expect(contrast(theme.income, card), `${mode} income`).toBeGreaterThanOrEqual(3);
      expect(contrast(theme.expense, card), `${mode} expense`).toBeGreaterThanOrEqual(3);
    }
  });

  it("the record form survives the first account being added (hooks run in the same order)", () => {
    const categories = [{ id: 3, name: "餐飲", kind: "expense", essential: true, color: "", icon: "utensils" }] as Category[];
    const props = { kind: "expense" as const, categories, owner: "me", pending: false, onSubmit: vi.fn(), onCancel: vi.fn() };
    const { rerender } = render(<MemoryRouter><QuickTransactionForm {...props} accounts={[]} /></MemoryRouter>);
    expect(() => rerender(<MemoryRouter><QuickTransactionForm {...props} accounts={[{ id: 1, name: "現金", currency: "TWD", owner_label: "我" }] as Account[]} /></MemoryRouter>)).not.toThrow();
    expect(screen.getByRole("button", { name: "餐飲" })).toBeTruthy();
  });

  it("every coloured text or pale background has a dark version", () => {
    // 2026-12-19: dark brown warning text (text-amber-900) was unreadable and pale amber / mint patches glowed;
    // the login card's border-white/70 showed as a bright white ring in dark mode.
    const css = readFileSync(join(srcDir, "index.css"), "utf8");
    const colours = "red|emerald|amber|blue|rose|orange|yellow|green|teal|cyan|sky|indigo|violet|purple|pink|fuchsia|lime";
    const pattern = new RegExp(`(?<![\\w-])(hover:)?((?:text-(?:${colours})-[5-9]00)|(?:bg-(?:${colours})-(?:50|100)(?:/\\d+)?)|(?:border-(?:${colours})-[1-3]00)|(?:border-white(?:/\\d+)?))(?![\\w/-])`, "g");
    const used = new Set<string>();
    for (const file of sourceFiles) for (const match of readFileSync(file, "utf8").matchAll(pattern)) used.add(match[0]);
    const missing = [...used].filter((name) => {
      const hover = name.startsWith("hover:");
      const escaped = name.replace(/[:/]/g, (char) => `\\${char}`);
      const selector = `.dark .${escaped}${hover ? ":hover" : ""}`;
      const at = css.indexOf(selector);
      return at < 0 || !/^[\s,{]/.test(css.slice(at + selector.length));
    });
    expect(missing.sort()).toEqual([]);
    expect(used.size).toBeGreaterThan(10);
  });

  it("the app icon is black in dark mode and cream in light mode, everywhere it is shown", async () => {
    // 2026-12-19: the cream icon tile stayed cream on the dark login screen.
    document.documentElement.classList.remove("dark");
    render(<AppLogo className="size-24" />);
    const logo = screen.getByRole("img", { name: "財務居" });
    expect(logo.getAttribute("src")).toBe(APP_LOGO_LIGHT);
    await act(async () => {
      document.documentElement.classList.add("dark");
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(logo.getAttribute("src")).toBe(APP_LOGO_DARK);
    document.documentElement.classList.remove("dark");
    // the image files really are cream / black behind the "g"
    const publicDir = join(srcDir, "..", "public");
    const [lr, lg, lb] = firstPixel(join(publicDir, APP_LOGO_LIGHT));
    const [dr, dg, db] = firstPixel(join(publicDir, APP_LOGO_DARK));
    expect(Math.min(lr, lg, lb)).toBeGreaterThan(230);
    expect(Math.max(dr, dg, db)).toBeLessThan(30);
    // no page shows the icon file directly, so none can miss the dark version
    const direct = sourceFiles.filter((file) => !file.endsWith("ui.tsx") && /finance-home-g-icon/.test(readFileSync(file, "utf8")));
    expect(direct.map((file) => file.slice(srcDir.length + 1))).toEqual([]);
  });

  it("adding an account or a holding is not a bare + (that one means a new transaction)", () => {
    const accounts = readFileSync(join(srcDir, "pages", "AccountsPage.tsx"), "utf8");
    const investments = readFileSync(join(srcDir, "pages", "InvestmentsPage.tsx"), "utf8");
    expect(accounts).toMatch(/<MarkedIcon icon=\{<Wallet size=\{\d+\} \/>\} mark="plus" \/>\} label="新增帳戶"/);
    expect(investments).toMatch(/mark="plus" \/>\} label="買入"/);
    expect(investments).toMatch(/mark="minus" \/>\} label="賣出"/);
  });
});

function oklab(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function okDistance(a: string, b: string) {
  const [x, y] = [oklab(a), oklab(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

function mix(fg: string, bg: string, alpha: number) {
  const channel = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16);
  return `#${[1, 3, 5].map((at) => Math.round(alpha * channel(fg, at) + (1 - alpha) * channel(bg, at)).toString(16).padStart(2, "0")).join("")}`;
}

/** RGB of a PNG's top-left pixel. Every PNG row filter leaves the first pixel of the first row unchanged. */
function firstPixel(file: string) {
  const png = readFileSync(file);
  const chunks: Buffer[] = [];
  let colourType = 0;
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    const type = png.toString("ascii", at + 4, at + 8);
    if (type === "IHDR") colourType = png[at + 8 + 9];
    if (type === "IDAT") chunks.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  expect([2, 6]).toContain(colourType); // truecolour, with or without alpha
  const raw = inflateSync(Buffer.concat(chunks));
  return [raw[1], raw[2], raw[3]];
}
