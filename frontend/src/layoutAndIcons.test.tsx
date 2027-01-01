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
import resolveConfig from "tailwindcss/resolveConfig";
import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-expect-error -- the Tailwind config is plain JavaScript without types
import tailwindConfig from "../tailwind.config.js";
import QuickTransactionForm from "./QuickTransactionForm";
import { INCOME_TINT, categoryColors } from "./categoryIcons";
import { chartThemeFor } from "./chartTheme";
import { ExpenseIcon, IncomeIcon } from "./flowIcons";
import { palette } from "./palette";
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
    expect(badge.style.backgroundColor).toBe(toRgb(expected));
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
    expect(colorOf("薪資", true)).toBe(palette.light.pos);
    expect(categoryColors([], chartThemeFor("dark").categoryTiles, chartThemeFor("dark").income)("薪資", true)).toBe(palette.dark.pos);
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
    for (const [mode, tiles, icon] of [["light", light, "#ffffff"], ["dark", dark, palette.dark.card]] as const) {
      tiles.forEach((a, i) => tiles.slice(i + 1).forEach((b) => {
        expect(okDistance(a, b), `${mode}: ${a} and ${b} look alike`).toBeGreaterThanOrEqual(0.075);
      }));
      for (const hex of tiles) {
        // ON_TILE: a white icon on the full colour, near-black on the paler colours of dark mode
        expect(contrast(icon, hex), `${mode}: icon on ${hex} too faint`).toBeGreaterThanOrEqual(3);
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
    // income tiles use the same green as income amounts (emerald in tailwind.config.js is palette "pos")
    expect(readFileSync(join(srcDir, "..", "tailwind.config.js"), "utf8")).toContain('emerald: tone("pos")');
    expect(chartThemeFor("light").income).toBe(palette.light.pos);
    expect(INCOME_TINT).toBe(palette.light.pos);
    expect(readFileSync(join(srcDir, "QuickTransactionForm.tsx"), "utf8")).not.toMatch(/#[0-9a-fA-F]{6}\b/);
    for (const mode of ["light", "dark"] as const) {
      const theme = chartThemeFor(mode);
      const { card } = palette[mode];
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

  it("every colour class follows light and dark mode", () => {
    // 2026-12-19: dark brown warning text was unreadable in dark mode and pale patches glowed, because those
    // classes had no dark version. Now each one must lead to a variable from palette.ts.
    const theme = resolveConfig(tailwindConfig).theme as unknown as Record<string, Record<string, string | Record<string, string>>>;
    const utilities = { bg: "backgroundColor", text: "textColor", border: "borderColor", ring: "ringColor", "ring-offset": "ringOffsetColor", divide: "divideColor", accent: "accentColor", from: "gradientColorStops", via: "gradientColorStops", to: "gradientColorStops" } as const;
    const names = "white|black|gray|zinc|neutral|stone|slate|red|emerald|amber|blue|rose|orange|yellow|green|teal|cyan|sky|indigo|violet|purple|pink|fuchsia|lime|accent|ink|forest|canvas|card|surface";
    const pattern = new RegExp(`(?<![\\w-])(${Object.keys(utilities).sort((a, b) => b.length - a.length).join("|")})-(${names})(?:-(\\d{2,3}|soft|strong))?(?:/\\d+)?(?![\\w-])`, "g");
    // White words on a coloured button, and the black shade behind a dialog, are the same in both modes.
    const fixed = new Set(["text-white", "bg-slate-950"]);
    const used = new Set<string>();
    const wrong = new Set<string>();
    for (const file of sourceFiles) {
      for (const [whole, utility, name, step] of readFileSync(file, "utf8").matchAll(pattern)) {
        const key = whole.replace(/\/\d+$/, "");
        if (fixed.has(key)) continue;
        used.add(key);
        const family = theme[utilities[utility as keyof typeof utilities]][name];
        const value = typeof family === "string" ? family : family?.[step ?? "DEFAULT"];
        if (!String(value).includes("var(--")) wrong.add(`${file.slice(srcDir.length + 1)} ${key}`);
      }
    }
    expect([...wrong].sort()).toEqual([]);
    expect(used.size).toBeGreaterThan(40);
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
    const direct = sourceFiles.filter((file) => !file.endsWith("ui.tsx") && /finance-home-(?:f?g)-icon/.test(readFileSync(file, "utf8")));
    expect(direct.map((file) => file.slice(srcDir.length + 1))).toEqual([]);
  });

  it("adding an account or a holding is not a bare + (that one means a new transaction)", () => {
    const accounts = readFileSync(join(srcDir, "pages", "AccountsPage.tsx"), "utf8");
    const investments = readFileSync(join(srcDir, "pages", "InvestmentsPage.tsx"), "utf8");
    expect(accounts).toMatch(/<MarkedIcon icon=\{<Wallet size=\{\d+\} \/>\} mark="plus" \/>\} label="新增帳戶"/);
    expect(investments).toMatch(/mark="plus" \/>\} label="買入"/);
    expect(investments).toMatch(/mark="minus" \/>\} label="賣出"/);
  });

  // 2027-01-01: user's iPhone PWA screenshot showed the Dynamic Island / status bar covering the sidebar header.
  it("keeps the mobile header, sidebar drawer, full-screen dialogs, and lock/login screens clear of the iPhone Dynamic Island", () => {
    const css = readFileSync(join(srcDir, "index.css"), "utf8");
    const app = readFileSync(join(srcDir, "App.tsx"), "utf8");
    const ui = readFileSync(join(srcDir, "ui.tsx"), "utf8");
    const lock = readFileSync(join(srcDir, "AppLockOverlay.tsx"), "utf8");

    expect(css).toMatch(/\.mobile-app-header\s*\{[^}]*env\(safe-area-inset-top,\s*0px\)/);
    expect(css).toMatch(/\.app-sidebar\s*\{[^}]*padding-top:\s*env\(safe-area-inset-top,\s*0px\)/);
    expect(css).toMatch(/\.app-sidebar\s*\{[^}]*padding-bottom:\s*env\(safe-area-inset-bottom,\s*0px\)/);
    expect(css).toMatch(/\.mobile-dialog-header\s*\{[^}]*env\(safe-area-inset-top,\s*0px\)/);
    expect(css).toMatch(/\.safe-screen-pad\s*\{[^}]*env\(safe-area-inset-top,\s*0px\)/);
    expect(css).toMatch(/\.mobile-sticky-banner\s*\{[^}]*env\(safe-area-inset-top,\s*0px\)/);

    expect(app).toContain("app-sidebar fixed inset-y-0");
    expect(app).toContain("mobile-app-header");
    expect(app).toContain("safe-screen-pad");
    expect(ui).toContain("mobile-dialog-header");
    expect(lock).toContain("safe-screen-pad");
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
