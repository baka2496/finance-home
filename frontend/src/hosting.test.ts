// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");

describe("hosting stays inside the free plans", () => {
  // 2026-11-29: the user's Netlify credits were running out. Netlify functions
  // cost credits, so anything that runs on a timer belongs on GitHub Actions.
  it("Netlify carries no functions at all", () => {
    expect(existsSync(join(root, "frontend", "netlify", "functions"))).toBe(false);
    expect(readFileSync(join(root, "netlify.toml"), "utf8")).not.toContain("[functions]");
    expect(readFileSync(join(root, "frontend", "package.json"), "utf8")).not.toContain("--functions");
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

describe("the hourly sync runs on GitHub Actions", () => {
  // 2026-11-29: the user asked to save more Netlify credits, so the hourly sync
  // moved off Netlify functions too.
  const workflow = readFileSync(join(root, ".github", "workflows", "hourly-sync.yml"), "utf8");

  it("runs at minute 7 every hour and can be started by hand", () => {
    expect(workflow).toContain('cron: "7 * * * *"');
    expect(workflow).toContain("workflow_dispatch:");
  });

  it("takes the token only from a repository secret and never prints it", () => {
    expect(workflow).toContain("FINANCE_AUTOMATION_TOKEN: ${{ secrets.FINANCE_AUTOMATION_TOKEN }}");
    expect(workflow).not.toMatch(/echo[^\n]*\$FINANCE_AUTOMATION_TOKEN/);
    expect(workflow).not.toMatch(/set -x/);
    expect(workflow).toContain("permissions: {}");
  });

  it("uses one request id per hour so a retry cannot run the update twice", () => {
    expect(workflow).toContain('request_id="github-hourly:$(date -u +%Y-%m-%dT%H)"');
    expect(workflow).toContain("X-Automation-Request-ID: $request_id");
  });
});
