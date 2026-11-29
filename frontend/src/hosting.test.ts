// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");
const functionsDir = join(root, "frontend", "netlify", "functions");

describe("scheduled work runs on Netlify, not GitHub Actions", () => {
  // 2026-11-29: GitHub's scheduled workflows never fired on their own, so the
  // user asked to run the hourly sync and the keep-awake ping on Netlify.
  it("Netlify carries the sync functions and the keep-awake ping", () => {
    const functions = readdirSync(functionsDir).map((name) => name.replace(/\.m?[jt]s$/, ""));
    expect(functions.sort()).toEqual(["finance-keep-warm", "finance-sync", "finance-sync-worker"]);
  });

  it("the hourly sync and keep-awake schedules are set on Netlify", () => {
    expect(readFileSync(join(functionsDir, "finance-sync.mts"), "utf8")).toMatch(/schedule:\s*"@hourly"|schedule:\s*"\d+ \* \* \* \*"/);
    const keepWarm = readFileSync(join(functionsDir, "finance-keep-warm.mts"), "utf8");
    expect(keepWarm).toContain('schedule: "*/10 0-16,23 * * *"');
    // 18 waking hours a day stays under Render's 750 free hours a month.
    expect(18 * 31).toBeLessThan(750);
  });

  it("no GitHub workflow runs on a schedule", () => {
    const dir = join(root, ".github", "workflows");
    const workflows = existsSync(dir) ? readdirSync(dir) : [];
    for (const name of workflows) {
      expect(readFileSync(join(dir, name), "utf8"), name).not.toMatch(/^\s*schedule:/m);
    }
  });
});
