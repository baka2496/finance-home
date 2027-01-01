// @vitest-environment jsdom
// 2026-12-19: the user asked for an interface that works without reading —
// no words on buttons, no explanation text, and recording an expense in about 3 seconds
// (type the amount, tap a category icon). These checks keep it that way.
import type { FormEvent } from "react";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import QuickTransactionForm, { quickDescription } from "./QuickTransactionForm";
import { Button, Dialog, EmptyState, FormActions, PageHeader } from "./ui";
import type { Account, Category } from "./types";

const srcDir = __dirname;
const sourceFiles = [
  ...readdirSync(srcDir).filter((name) => name.endsWith(".tsx")).map((name) => join(srcDir, name)),
  ...readdirSync(join(srcDir, "pages")).filter((name) => name.endsWith(".tsx")).map((name) => join(srcDir, "pages", name)),
].filter((file) => !/\.test\.tsx$/.test(file));

const CJK = /[一-鿿]/;
// Opening tag of a clickable element; attribute values may hold {…} with one level of nesting.
const CLICKABLE = /<(Button|button|Link|NavLink|summary)\b((?:[^>"'{]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*?)>/g;

/** Every button, link-button and fold-out row whose visible content contains Chinese words. */
function textButtons(file: string) {
  const source = readFileSync(file, "utf8");
  const found: string[] = [];
  let match: RegExpExecArray | null;
  CLICKABLE.lastIndex = 0;
  while ((match = CLICKABLE.exec(source))) {
    if (match[2].trimEnd().endsWith("/")) continue; // <Button icon={…} label="…" /> carries no children
    const close = source.indexOf(`</${match[1]}>`, CLICKABLE.lastIndex);
    const inner = source.slice(CLICKABLE.lastIndex, close)
      .replace(/<span className="sr-only">[\s\S]*?<\/span>/g, "") // read out to screen readers only
      .replace(/\b(aria-label|alt|label|title|placeholder)=("[^"]*"|\{`[^`]*`\}|\{[^{}]*\})/g, "");
    if (CJK.test(inner)) {
      const line = source.slice(0, match.index).split("\n").length;
      found.push(`${file.slice(srcDir.length + 1)}:${line} ${inner.replace(/\s+/g, " ").trim().slice(0, 60)}`);
    }
  }
  return found;
}

/** Text a sighted person would see: everything except screen-reader-only text and form values. */
function visibleText(root: HTMLElement) {
  const clone = root.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(".sr-only, option, select, script, style").forEach((node) => node.remove());
  // Folded-away rows (closed <details>) only show their summary.
  clone.querySelectorAll("details:not([open])").forEach((node) => [...node.children].forEach((child) => { if (child.tagName !== "SUMMARY") child.remove(); }));
  return (clone.textContent || "").replace(/\s+/g, "");
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
});

describe("buttons carry icons, not words", () => {
  it("no button, link-button or fold-out row in the app shows Chinese text", () => {
    expect(sourceFiles.length).toBeGreaterThan(10);
    expect(sourceFiles.flatMap(textButtons)).toEqual([]);
  });

  it("an icon button still has a name for screen readers and tests", () => {
    render(<Button icon={<span>+</span>} label="新增帳戶" badge={3} />);
    const button = screen.getByRole("button", { name: "新增帳戶" });
    expect(button.getAttribute("data-icon-button")).toBe("true");
    expect(visibleText(button)).toBe("+3");
  });

  it("forms save with a single ✓ icon and no cancel button", () => {
    render(<form><FormActions label="儲存餘額" /></form>);
    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(["儲存餘額"]);
    expect(visibleText(document.body)).toBe("");
  });
});

describe("explanations are not shown on screen", () => {
  it("only the page title shows; descriptions and empty states keep their words for screen readers", () => {
    render(<>
      <PageHeader eyebrow="收支" title="交易與現金流" description="說明文字" />
      <EmptyState icon={<span />} title="這個月份沒有交易" description="你可以手動新增交易" />
      <Dialog open title="新增交易" description="記錄一筆收入、支出或帳戶轉帳。" hideTitle onClose={vi.fn()}><span /></Dialog>
    </>);
    expect(screen.getByRole("heading", { name: "交易與現金流" })).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "新增交易" })).toBeTruthy();
    // 2027-01-01: the chosen Apple look names each page in large type on phones.
    expect(visibleText(document.body)).toBe("交易與現金流");
  });
});

describe("3-second expense", () => {
  const accounts = [{ id: 1, name: "現金", currency: "TWD", owner_label: "我" }] as Account[];
  const categories = [
    { id: 3, name: "餐飲", kind: "expense", essential: true, color: "#f97316", icon: "utensils" },
    { id: 4, name: "交通", kind: "expense", essential: true, color: "#3b82f6", icon: "bus" },
    { id: 1, name: "薪資", kind: "income", essential: false, color: "#22c55e", icon: "briefcase" },
  ] as Category[];

  function mount(onSubmit: (event: FormEvent<HTMLFormElement>) => void = vi.fn((event: FormEvent<HTMLFormElement>) => event.preventDefault())) {
    const view = render(<QuickTransactionForm kind="expense" accounts={accounts} categories={categories} owner="me" pending={false} onSubmit={onSubmit} onCancel={vi.fn()} />);
    return { view, onSubmit };
  }

  it("amount, then one tap on a category icon saves — two steps, nothing else to fill", async () => {
    let payload: FormData | undefined;
    mount((event) => { event.preventDefault(); payload = new FormData(event.currentTarget); });
    const user = userEvent.setup();
    expect(document.activeElement).toBe(screen.getByRole("spinbutton", { name: "花費金額" }));
    await user.keyboard("120");
    await user.click(screen.getByRole("button", { name: "交通" }));
    expect(payload?.get("amount")).toBe("120");
    expect(payload?.get("category_id")).toBe("4");
    expect(payload?.get("description")).toBe("交通");
    expect(payload?.get("account_id")).toBe("1");
  });

  it("the ✨ tile saves and leaves the category to automatic sorting", async () => {
    let payload: FormData | undefined;
    mount((event) => { event.preventDefault(); payload = new FormData(event.currentTarget); });
    const user = userEvent.setup();
    await user.keyboard("80");
    await user.click(screen.getByRole("button", { name: "儲存支出" }));
    expect(payload?.get("category_id")).toBe("");
    expect(payload?.get("description")).toBe("支出");
  });

  it("category first: the tap shows, asks for the amount, and ✓ keeps that category", async () => {
    let payload: FormData | undefined;
    const onSubmit = vi.fn((event: FormEvent<HTMLFormElement>) => { event.preventDefault(); payload = new FormData(event.currentTarget); });
    mount(onSubmit);
    const user = userEvent.setup();
    const food = screen.getByRole("button", { name: "餐飲" });
    await user.click(food);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(food.getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("spinbutton", { name: "花費金額" }));
    await user.keyboard("60");
    await user.click(screen.getByRole("button", { name: "儲存支出" }));
    expect(payload?.get("amount")).toBe("60");
    expect(payload?.get("category_id")).toBe("3");
    expect(payload?.get("description")).toBe("餐飲");
  });

  it("a second tap takes the mark off again", async () => {
    mount();
    const user = userEvent.setup();
    const food = screen.getByRole("button", { name: "餐飲" });
    await user.click(food);
    await user.click(food);
    expect(food.getAttribute("aria-pressed")).toBe("false");
  });

  it("shows only expense categories, as icons with no words", () => {
    const { view } = mount();
    const group = screen.getByRole("group", { name: "分類" });
    expect([...group.querySelectorAll("button")].map((button) => button.getAttribute("aria-label"))).toEqual(["儲存支出", "餐飲", "交通"]);
    // Only the sign and the data (currency code, account name) may show; no labels, hints or buttons with words.
    expect(visibleText(view.container)).toBe("−TWD現金（我）");
  });

  it("a typed description wins over the category name", () => {
    expect(quickDescription("  早餐 ", "餐飲", "expense")).toBe("早餐");
    expect(quickDescription("", "餐飲", "expense")).toBe("餐飲");
    expect(quickDescription("", undefined, "income")).toBe("收入");
  });
});
