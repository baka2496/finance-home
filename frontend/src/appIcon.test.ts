import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

// 2026-12-09: the user replaced the old textured "g" with their gradient script "g".
describe("app icon", () => {
  const sources = { "index.html": read("index.html"), "manifest": read("public/manifest.webmanifest"), "App.tsx": read("src/App.tsx"), "ui.tsx": read("src/ui.tsx") };

  it("every icon the app points to exists in public/", () => {
    for (const [name, source] of Object.entries(sources)) {
      for (const [, file] of source.matchAll(/["(]\/([\w-]+\.png)/g)) {
        if (file.includes("cover")) continue;
        expect(existsSync(join(root, "public", file)), `${name} → ${file}`).toBe(true);
      }
    }
  });

  it("uses the new gradient g icon everywhere, not the old one", () => {
    for (const [name, source] of Object.entries(sources)) {
      expect(source, name).not.toMatch(/finance-home-(icon|touch-icon|favicon)-?\d*\.png/);
    }
    expect(sources["index.html"]).toContain("/finance-home-g-favicon-32.png");
    expect(sources["index.html"]).toContain("/finance-home-g-touch-icon.png");
    expect(sources["manifest"]).toContain("/finance-home-g-icon-512.png");
    // in-app logos go through <AppLogo>, which holds the light and the dark (black tile) versions
    expect(sources["ui.tsx"]).toContain("/finance-home-g-icon-192.png");
    expect(sources["ui.tsx"]).toContain("/finance-home-g-icon-dark-192.png");
    expect(sources["App.tsx"]).toContain("<AppLogo ");
  });

  // 2026-12-24: the README showed the July cover drawing where the icon belongs.
  it("shows the same g icon in the README, light and dark", () => {
    const readme = read("../README.md");
    const pictures = [...readme.matchAll(/frontend\/public\/([\w-]+\.\w+)/g)].map(([, file]) => file);
    expect(pictures).toContain("finance-home-g-icon-512.png");
    expect(pictures).toContain("finance-home-g-icon-dark-1024.png");
    for (const file of pictures) {
      expect(file).toMatch(/^finance-home-g-/);
      expect(existsSync(join(root, "public", file)), `README → ${file}`).toBe(true);
    }
  });
});
