import { existsSync, readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

function pngMeta(file: string) {
  const png = readFileSync(file);
  const chunks: Buffer[] = [];
  let colourType = 0;
  let width = 0;
  let height = 0;
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    const type = png.toString("ascii", at + 4, at + 8);
    if (type === "IHDR") {
      width = png.readUInt32BE(at + 8);
      height = png.readUInt32BE(at + 12);
      colourType = png[at + 8 + 9];
    }
    if (type === "IDAT") chunks.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  return { width, height, colourType, r: raw[1], g: raw[2], b: raw[3], a: colourType === 6 ? raw[4] : 255 };
}

function pngFirstPixelAlpha(file: string) {
  const meta = pngMeta(file);
  expect(meta.colourType).toBe(6); // RGBA truecolour with alpha
  return meta.a;
}

// 2027-01-01: upgraded the single "g" icon to the matching "Fg" 3D ribbon icon (paired with JuJian's "Hg"),
// with transparent light/dark browser-tab favicons so dark tabs no longer show a white box.
describe("app icon", () => {
  const sources = { "index.html": read("index.html"), "manifest": read("public/manifest.webmanifest"), "App.tsx": read("src/App.tsx"), "ui.tsx": read("src/ui.tsx"), "theme.ts": read("src/theme.ts") };

  it("every icon the app points to exists in public/", () => {
    for (const [name, source] of Object.entries(sources)) {
      for (const [, file] of source.matchAll(/["(]\/([\w-]+\.png)/g)) {
        if (file.includes("cover")) continue;
        expect(existsSync(join(root, "public", file)), `${name} → ${file}`).toBe(true);
      }
    }
  });

  it("uses the new gradient Fg icon everywhere, not the old g or legacy icons", () => {
    for (const [name, source] of Object.entries(sources)) {
      expect(source, name).not.toMatch(/finance-home-(icon|touch-icon|favicon)-?\d*\.png/);
      expect(source, name).not.toMatch(/finance-home-g-/);
    }
    expect(sources["index.html"]).toContain("/finance-home-fg-favicon-32.png");
    expect(sources["index.html"]).toContain("/finance-home-fg-favicon-dark-32.png");
    expect(sources["index.html"]).toContain("/finance-home-fg-touch-icon.png");
    expect(sources["manifest"]).toContain("/finance-home-fg-icon-512.png");
    // in-app logos go through <AppLogo>, which holds the light and the dark (black tile) versions
    expect(sources["ui.tsx"]).toContain("/finance-home-fg-icon-192.png");
    expect(sources["ui.tsx"]).toContain("/finance-home-fg-icon-dark-192.png");
    expect(sources["App.tsx"]).toContain("<AppLogo ");
  });

  // 2027-01-01: dark browser tabs used to show an opaque white box around the favicon,
  // and an un-media'd third <link rel="icon"> after media="(prefers-color-scheme: dark)" overrode dark tabs in Chrome.
  it("uses transparent-background favicons for both light and dark browser tabs without an overriding fallback", () => {
    for (const file of ["finance-home-fg-favicon-32.png", "finance-home-fg-favicon-dark-32.png"]) {
      expect(pngFirstPixelAlpha(join(root, "public", file)), file).toBe(0);
    }
    const iconLinks = sources["index.html"].match(/<link[^>]+rel="icon"[^>]*>/g) ?? [];
    expect(iconLinks).toHaveLength(2);
    expect(iconLinks[0]).toContain('media="(prefers-color-scheme: light)"');
    expect(iconLinks[1]).toContain('media="(prefers-color-scheme: dark)"');
  });

  // 2027-01-01: user wants to choose Light or Dark iPhone home-screen icons without typing URLs.
  // Both 180x180 opaque touch icons must exist, and index.html must place touch icon links BEFORE
  // the startup script so iPhone Safari can detect and sync the server-rendered icon immediately.
  it("ships both light and dark 180x180 opaque touch icons and puts them before the startup script", () => {
    const light = pngMeta(join(root, "public", "finance-home-fg-touch-icon.png"));
    const dark = pngMeta(join(root, "public", "finance-home-fg-touch-icon-dark.png"));
    expect([light.width, light.height]).toEqual([180, 180]);
    expect([dark.width, dark.height]).toEqual([180, 180]);
    expect(light.a).toBe(255);
    expect(dark.a).toBe(255);
    expect(Math.min(light.r, light.g, light.b)).toBeGreaterThan(230);
    expect(Math.max(dark.r, dark.g, dark.b)).toBeLessThan(30);
    expect(sources["index.html"].indexOf('rel="apple-touch-icon"')).toBeLessThan(sources["index.html"].indexOf("<script>"));
  });

  // 2026-12-24: the README showed the July cover drawing where the icon belongs.
  it("shows the same Fg icon in the README, light and dark", () => {
    const readme = read("../README.md");
    const pictures = [...readme.matchAll(/frontend\/public\/([\w-]+\.\w+)/g)].map(([, file]) => file);
    expect(pictures).toContain("finance-home-fg-icon-512.png");
    expect(pictures).toContain("finance-home-fg-icon-dark-1024.png");
    for (const file of pictures) {
      expect(file).toMatch(/^finance-home-fg-/);
      expect(existsSync(join(root, "public", file)), `README → ${file}`).toBe(true);
    }
  });
});
