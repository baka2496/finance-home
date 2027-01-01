// Run in frontend/: node scripts/generate-style-colors.mjs
// Writes src/styles.colors.css: one rule per Tailwind colour class the app really uses.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
const files = [...readdirSync("src").map((f) => "src/" + f), ...readdirSync("src/pages").map((f) => "src/pages/" + f)].filter((f) => f.endsWith(".tsx") && !f.includes(".test."));
const re = /(?<![\w-])((?:hover|focus|focus-visible|placeholder|disabled):)?(bg|text|border|ring|divide)-(white|slate|red|rose|amber|blue|emerald|accent|ink|forest|canvas)(-(?:\d{2,3}|soft|strong))?(\/\d+)?(?![\w-])/g;
const seen = new Set(); for (const f of files) for (const m of readFileSync(f, "utf8").matchAll(re)) seen.add(m[0]);
const family = { emerald: "pos", red: "neg", rose: "neg", amber: "amb", blue: "blue" };
const out = [];
for (const cls of [...seen].sort()) {
  const [, variant, util, color, stepRaw, alpha] = cls.match(new RegExp(re.source));
  const step = stepRaw?.slice(1);
  if (color === "slate" && step === "950") continue;
  let v;
  if (color === "slate") v = `--s${step}`;
  else if (color === "white") v = util === "text" ? "--onAccent" : "--surface";
  else if (color === "ink") v = "--ink";
  else if (color === "canvas") v = "--canvas";
  else if (color === "forest") v = util === "bg" ? "--primary" : "--ink";
  else if (color === "accent") v = step === "soft" ? "--accentSoft" : util === "text" || step === "strong" ? "--accentText" : "--accent";
  else { const n = Number(step); v = util === "bg" && n <= 100 ? `--${family[color]}Soft` : `--${family[color]}`; if (util !== "bg" && util !== "text" && n <= 300) v = `mix:${v}`; }
  let value = v.startsWith("mix:") ? `color-mix(in srgb, var(${v.slice(4)}) 35%, transparent)` : `var(${v})`;
  // A half-see-through pale tint stays a tint; see-through surfaces keep their alpha.
  if (alpha && !/Soft/.test(v)) value = `color-mix(in srgb, ${value} ${alpha.slice(1)}%, transparent)`;
  const esc = "." + cls.replace(/[:/]/g, "\\$&");
  const state = { "hover:": ":hover", "focus:": ":focus", "focus-visible:": ":focus-visible", "placeholder:": "::placeholder", "disabled:": ":disabled" }[variant] || "";
  const prop = { bg: "background-color", text: "color", border: "border-color", ring: "--tw-ring-color", divide: "border-color" }[util];
  const sel = `html[data-style] ${esc}${state}` + (util === "divide" ? " > :not([hidden]) ~ :not([hidden])" : "");
  out.push(`${sel} { ${prop}: ${value}; }`);
}
writeFileSync("src/styles.colors.css", "/* Generated: every colour class in use, pointed at the chosen style's colours (see appStyle.ts). */\n" + out.join("\n") + "\n");
console.log(out.length, "rules");
