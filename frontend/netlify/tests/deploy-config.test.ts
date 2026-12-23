// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// 2026-12-10: "netlify deploy --prod --dir frontend/dist" was typed by hand. The CLI
// looked for the functions in <repository>/netlify/functions, did not find them,
// said so in one line and published the site without them. The hourly update then
// stayed off for 13 days.
const repository = resolve(import.meta.dirname, "../../..");
const config = readFileSync(resolve(repository, "netlify.toml"), "utf8");
const setting = (section: string, key: string) => config
  .split(/^(?=\[)/m).find((part) => part.startsWith(`[${section}]`))
  ?.match(new RegExp(`^\\s*${key}\\s*=\\s*"([^"]*)"`, "m"))?.[1];

describe("netlify.toml", () => {
  it("names the functions folder from the repository root, so no deploy command can miss it", () => {
    const folder = resolve(repository, setting("functions", "directory") ?? "missing");
    expect(existsSync(folder)).toBe(true);
    expect(readdirSync(folder).sort()).toEqual(["finance-keep-warm.mts", "finance-sync-worker.mts", "finance-sync.mts"]);
  });

  it("uses the same starting point for the build", () => {
    // The CLI ignores "base" for this site, so a base would give the paths two meanings.
    expect(setting("build", "base")).toBeUndefined();
    expect(setting("build", "publish")).toBe("frontend/dist");
    expect(setting("build", "command")).toBe("npm --prefix frontend run build");
  });
});
