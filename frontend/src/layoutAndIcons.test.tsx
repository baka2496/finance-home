// @vitest-environment jsdom
// 2026-12-19 feedback on the icon-only version: "the layout is empty and scattered" and
// "I can't tell what the icons mean". These checks keep the fixes in place:
// page buttons live in the top bar (no page starts with a row holding one lonely button),
// money in / out use the same + / − as the amounts, the save tile is a ✓, and transaction
// rows show the category's own icon instead of an arrow.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type ReactNode, useState } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { Minus, Plus } from "lucide-react";
import { afterEach, describe, expect, it, vi } from "vitest";
import QuickTransactionForm from "./QuickTransactionForm";
import { categoryColors } from "./categoryIcons";
import { chartThemeFor } from "./chartTheme";
import { ExpenseIcon, IncomeIcon } from "./flowIcons";
import { Button, PageActionSlotsContext, PageHeader } from "./ui";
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
    expect(colorOf("薪資", true)).toBe("#059669");
    // spending tiles stay away from green, which means money coming in
    for (const mode of ["light", "dark"] as const) {
      for (const hex of chartThemeFor(mode).categoryTiles) {
        const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
        expect(g > r + 20 && g > b + 20, `${mode} ${hex} looks green`).toBe(false);
      }
    }
  });

  it("adding an account or a holding is not a bare + (that one means a new transaction)", () => {
    const accounts = readFileSync(join(srcDir, "pages", "AccountsPage.tsx"), "utf8");
    const investments = readFileSync(join(srcDir, "pages", "InvestmentsPage.tsx"), "utf8");
    expect(accounts).toMatch(/<MarkedIcon icon=\{<Wallet size=\{\d+\} \/>\} mark="plus" \/>\} label="新增帳戶"/);
    expect(investments).toMatch(/mark="plus" \/>\} label="買入"/);
    expect(investments).toMatch(/mark="minus" \/>\} label="賣出"/);
  });
});
