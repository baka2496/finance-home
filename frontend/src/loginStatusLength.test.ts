import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// 2026-12-09: the login status line wrapped and left "試。" alone on a second line on a phone.
// The box fits about 13 Chinese characters on a 320px-wide phone, so keep each line at 12 or fewer.
describe("login page status line", () => {
  it("each server status message fits on one line on a phone", () => {
    const app = readFileSync(join(__dirname, "App.tsx"), "utf8");
    const block = app.match(/\{serverStatus === "ready"\s*\?\s*"([^"]+)"\s*:\s*serverStatus === "error"\s*\?\s*"([^"]+)"\s*:\s*"([^"]+)"\}/);
    expect(block, "status messages not found").not.toBeNull();
    for (const message of block!.slice(1)) {
      expect([...message].length, message).toBeLessThanOrEqual(12);
      // 2026-12-09: the user asked to drop everything after the comma; keep them as a short status only.
      expect(message, message).not.toMatch(/[，,。]/);
    }
  });

  it("the line under the title fits on one line on a phone", () => {
    const app = readFileSync(join(__dirname, "App.tsx"), "utf8");
    const subtitle = app.match(/<h1[^>]*>登入財務居<\/h1>\s*<p[^>]*>([^<]+)<\/p>/);
    expect(subtitle, "subtitle not found").not.toBeNull();
    expect([...subtitle![1]].length).toBeLessThanOrEqual(16);
  });
});
