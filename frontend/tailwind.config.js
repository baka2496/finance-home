import plugin from "tailwindcss/plugin";
import { cssVariables } from "./src/palette.ts";

/** A colour from src/palette.ts. It is a CSS variable, so light and dark need no separate classes. */
const color = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** One meaning (money in, money out, warning) in Tailwind's numbering: pale fills, lines, then the colour itself. */
const tone = (name) => ({
  50: color(`${name}-soft`),
  100: color(`${name}-soft`),
  200: color(`${name}-line`),
  300: color(`${name}-line`),
  ...Object.fromEntries([400, 500, 600, 700, 800, 900].map((step) => [step, color(name)])),
});

/** @type {import('tailwindcss').Config} */
// The Apple look (2027-01-01). Colours live in src/palette.ts; the older class names
// (forest, emerald, slate) are kept and pointed at them.
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        // An iPhone or Mac uses its own system font, like every built-in app; other computers use Inter.
        sans: ["-apple-system", '"SF Pro Text"', "Inter", '"PingFang TC"', '"Noto Sans TC"', "system-ui", "sans-serif"],
        display: ["-apple-system", '"SF Pro Display"', "Inter", '"PingFang TC"', '"Noto Sans TC"', "sans-serif"],
      },
      colors: {
        ink: color("slate-900"),
        canvas: color("canvas"),
        card: color("card"),
        surface: color("surface"),
        forest: color("accent"), // the main button
        accent: { DEFAULT: color("accent"), soft: color("accent-soft") },
        emerald: tone("pos"),
        red: tone("neg"),
        rose: tone("neg"),
        amber: tone("amb"),
        blue: { 50: color("accent-soft"), 600: color("accent") },
        slate: {
          ...Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900].map((step) => [step, color(`slate-${step}`)])),
          950: "#000000", // the shade behind dialogs
        },
      },
      // White text on a coloured button stays white; white areas and edges follow the theme.
      backgroundColor: { white: color("surface") },
      borderColor: { white: color("surface") },
      ringColor: { white: color("surface") },
      // Words need a slightly deeper (light) or paler (dark) blue than fills to be easy to read.
      textColor: { accent: color("accent-text"), blue: { 600: color("accent-text") }, forest: color("slate-900") },
      borderRadius: {
        xl: "0.875rem",
        "2xl": "1.25rem",
        "3xl": "1.375rem",
      },
    },
  },
  plugins: [plugin(({ addBase }) => addBase({ ":root": cssVariables("light"), ".dark": cssVariables("dark") }))],
};
