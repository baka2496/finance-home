// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");

describe("hosting stays inside the free plans", () => {
  // 2026-11-29: the user's Netlify credits were running out. Netlify functions
  // cost credits, so anything that runs on a timer belongs on GitHub Actions.
  it("Netlify only carries the two sync functions", () => {
    const functions = readdirSync(join(root, "frontend", "netlify", "functions")).map((name) => name.replace(/\.m?[jt]s$/, ""));
    expect(functions.sort()).toEqual(["finance-sync", "finance-sync-worker"]);
  });

  it("the backend is kept awake from GitHub Actions with no secret", () => {
    const workflow = readFileSync(join(root, ".github", "workflows", "keep-backend-awake.yml"), "utf8");
    expect(workflow).toContain('cron: "*/10 0-16,23 * * *"');
    expect(workflow).toContain("https://finance-home-api-sg.onrender.com/api/health");
    expect(workflow).not.toMatch(/secrets\./);
    expect(workflow).toContain("permissions: {}");
    // 18 waking hours a day stays under Render's 750 free hours a month.
    expect(18 * 31).toBeLessThan(750);
  });
});
