// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CategoryBadge, categoryIconComponent } from "./categoryIcons";

afterEach(cleanup);

// 2026-12-08: the user found the first-letter category tiles too plain and asked to pick icons themselves.
describe("category icons", () => {
  it("every built-in category icon from the backend can be drawn and picked", () => {
    const services = readFileSync(join(__dirname, "..", "..", "backend", "app", "services.py"), "utf8");
    const block = services.match(/DEFAULT_CATEGORIES = \[([\s\S]*?)\n\]/)![1];
    const slugs = [...block.matchAll(/"([a-z0-9-]+)"\),/g)].map((match) => match[1]);
    expect(slugs.length).toBeGreaterThanOrEqual(15);
    for (const slug of slugs) expect(categoryIconComponent(slug), slug).toBeDefined();
  });

  it("shows the icon, and only falls back to the first letter for an unknown icon", () => {
    const { container, rerender } = render(<CategoryBadge name="餐飲" icon="utensils" tint="#f97316" />);
    expect(container.querySelector("svg")).not.toBeNull();
    expect(container.textContent).toBe("");
    rerender(<CategoryBadge name="餐飲" icon="no-such-icon" tint="#f97316" />);
    expect(container.querySelector("svg")).toBeNull();
    expect(container.textContent).toBe("餐");
  });

  it("dashboard tiles use the category icon, not the first letter of the name", () => {
    const dashboard = readFileSync(join(__dirname, "pages", "DashboardPage.tsx"), "utf8");
    expect(dashboard).not.toMatch(/name[^\n]*\.slice\(0, 1\)/);
    expect(dashboard.match(/<CategoryBadge/g)?.length).toBe(2);
  });

  it("settings has a place to change category icons", () => {
    const settings = readFileSync(join(__dirname, "pages", "SettingsPage.tsx"), "utf8");
    expect(settings).toContain('title="分類圖示"');
    expect(settings).toContain("<CategoryIconSettings");
  });
});
