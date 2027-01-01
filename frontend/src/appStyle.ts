/**
 * Style samples (2027-01-01: "the current style feels odd, give me more choices, modelled on big companies").
 * `finance:style` in localStorage picks one; without it the app looks exactly as before.
 * Colours marked "site" were read from the company's own public pages on 2027-01-01.
 */
export const APP_STYLES = ["apple", "stripe", "wise", "robinhood", "google"] as const;
export type AppStyle = (typeof APP_STYLES)[number];
export const STYLE_STORAGE_KEY = "finance:style";

type Tokens = {
  canvas: string; card: string; surface: string;
  /** Neutral steps 50…900: pale fills, lines, then text. */
  s: [string, string, string, string, string, string, string, string, string, string];
  primary: string; onPrimary: string;
  accent: string; onAccent: string; accentText: string; accentSoft: string;
  pos: string; posSoft: string; neg: string; negSoft: string; amb: string; ambSoft: string; blue: string; blueSoft: string;
};

export const STYLE_TOKENS: Record<AppStyle, { light: Tokens; dark: Tokens }> = {
  // site: #1d1d1f, #6e6e73, #0071e3, #0066cc, pill buttons. iOS grouped-list greys.
  apple: {
    light: {
      canvas: "#f2f2f7", card: "#ffffff", surface: "#ffffff",
      s: ["#f7f7fa", "#eeeef3", "#e3e3e8", "#c7c7cc", "#6a6a6f", "#66666b", "#515154", "#3a3a3c", "#1d1d1f", "#1d1d1f"],
      primary: "#0071e3", onPrimary: "#ffffff", accent: "#0071e3", onAccent: "#ffffff", accentText: "#0066cc", accentSoft: "#e5f1fd",
      pos: "#1f7a35", posSoft: "#e6f6ea", neg: "#d70015", negSoft: "#ffebec", amb: "#9a5b00", ambSoft: "#fff3dc", blue: "#0066cc", blueSoft: "#e5f1fd",
    },
    dark: {
      canvas: "#000000", card: "#1c1c1e", surface: "#2c2c2e",
      s: ["#242426", "#2c2c2e", "#38383a", "#545458", "#98989f", "#a1a1a8", "#b6b6bc", "#d1d1d6", "#f5f5f7", "#ffffff"],
      primary: "#0a84ff", onPrimary: "#ffffff", accent: "#0a84ff", onAccent: "#ffffff", accentText: "#4da6ff", accentSoft: "#14304d",
      pos: "#30d158", posSoft: "#12351c", neg: "#ff6961", negSoft: "#3d1a19", amb: "#ffb340", ambSoft: "#3a2a10", blue: "#4da6ff", blueSoft: "#14304d",
    },
  },
  // site: #0a2540 text, #425466, #533afd links, #f6f9fc fills, 4–8px corners, medium weights.
  stripe: {
    light: {
      canvas: "#ffffff", card: "#ffffff", surface: "#ffffff",
      s: ["#f6f9fc", "#eef3f8", "#e1e8ef", "#c4cfda", "#5d6b80", "#55647a", "#425466", "#2b4058", "#0a2540", "#0a2540"],
      primary: "#533afd", onPrimary: "#ffffff", accent: "#533afd", onAccent: "#ffffff", accentText: "#533afd", accentSoft: "#eeecff",
      pos: "#0b7a4b", posSoft: "#e3f7ec", neg: "#c5163c", negSoft: "#fdeaef", amb: "#99540a", ambSoft: "#fdf1dc", blue: "#0b67c2", blueSoft: "#e6f1fd",
    },
    dark: {
      canvas: "#0b1423", card: "#0b1423", surface: "#142036",
      s: ["#111c30", "#1a2740", "#24334f", "#40506e", "#94a3bb", "#a1afc4", "#b7c3d4", "#d3dbe7", "#f3f6fb", "#ffffff"],
      primary: "#7a6bff", onPrimary: "#ffffff", accent: "#7a6bff", onAccent: "#ffffff", accentText: "#aaa0ff", accentSoft: "#231f54",
      pos: "#4fd19c", posSoft: "#0f3329", neg: "#ff8ba0", negSoft: "#3d1926", amb: "#f5b65a", ambSoft: "#3a2a12", blue: "#7fb8f5", blueSoft: "#152f4c",
    },
  },
  // site: #9fe870, #163300, #0e0f0c, #454745, #e2f6d5, round buttons, 800-weight headlines, Inter for text.
  wise: {
    light: {
      canvas: "#ffffff", card: "#f1f3ee", surface: "#ffffff",
      s: ["#f6f8f4", "#e6eae2", "#dbe0d6", "#bcc4b6", "#5c5f5a", "#555853", "#454745", "#33352f", "#0e0f0c", "#0e0f0c"],
      primary: "#163300", onPrimary: "#9fe870", accent: "#9fe870", onAccent: "#163300", accentText: "#235200", accentSoft: "#e2f6d5",
      pos: "#2a6a10", posSoft: "#dcf3cd", neg: "#a8200d", negSoft: "#fbe6e2", amb: "#7d5200", ambSoft: "#fdf0cf", blue: "#1f5f7a", blueSoft: "#dff1f5",
    },
    dark: {
      canvas: "#121511", card: "#1e221c", surface: "#262b24",
      s: ["#1a1e18", "#2c322a", "#373e34", "#575f53", "#a3aa9f", "#aeb5a9", "#c2c9bd", "#dbe1d6", "#f2f5ef", "#ffffff"],
      primary: "#9fe870", onPrimary: "#163300", accent: "#9fe870", onAccent: "#163300", accentText: "#9fe870", accentSoft: "#263d17",
      pos: "#9fe870", posSoft: "#263d17", neg: "#ff9d8f", negSoft: "#43201a", amb: "#f2c65c", ambSoft: "#3c2f10", blue: "#a0e1e1", blueSoft: "#1b3a3c",
    },
  },
  // site: #ccff00, #110e08, #35322d, #4d4a46, regular-weight headlines.
  robinhood: {
    light: {
      canvas: "#ffffff", card: "#ffffff", surface: "#ffffff",
      s: ["#f7f7f4", "#f0efeb", "#e4e2dc", "#c6c3bb", "#6a6760", "#625f58", "#4d4a46", "#35322d", "#110e08", "#110e08"],
      primary: "#110e08", onPrimary: "#ccff00", accent: "#ccff00", onAccent: "#110e08", accentText: "#110e08", accentSoft: "#f0efeb",
      pos: "#0a7a1f", posSoft: "#e5f6e6", neg: "#cf3200", negSoft: "#fef1ec", amb: "#8a5a00", ambSoft: "#fbf1d9", blue: "#1a5fb0", blueSoft: "#e7f0fb",
    },
    dark: {
      canvas: "#000000", card: "#000000", surface: "#1a1814",
      s: ["#12110e", "#1f1d19", "#2b2924", "#55524b", "#9d9a92", "#a9a69e", "#c0bdb5", "#dad8d2", "#ffffff", "#ffffff"],
      primary: "#ccff00", onPrimary: "#110e08", accent: "#ccff00", onAccent: "#110e08", accentText: "#ccff00", accentSoft: "#1f1d19",
      pos: "#ccff00", posSoft: "#252c08", neg: "#ff7a50", negSoft: "#3a1a0e", amb: "#f5c04a", ambSoft: "#382a0c", blue: "#8fbdf5", blueSoft: "#152a42",
    },
  },
  // site (wallet.google): #202124, #5f6368, #1a73e8, #1967d2, #e8f0fe, #f8f9fa, Google Sans.
  google: {
    light: {
      canvas: "#f0f4f9", card: "#ffffff", surface: "#ffffff",
      s: ["#f8f9fa", "#eff1f4", "#e1e4e8", "#bdc1c6", "#5f6368", "#5a5e63", "#4a4e52", "#3c4043", "#202124", "#202124"],
      primary: "#1a73e8", onPrimary: "#ffffff", accent: "#1a73e8", onAccent: "#ffffff", accentText: "#1967d2", accentSoft: "#e8f0fe",
      pos: "#137333", posSoft: "#e6f4ea", neg: "#c5221f", negSoft: "#fce8e6", amb: "#9a5200", ambSoft: "#fef7e0", blue: "#1967d2", blueSoft: "#e8f0fe",
    },
    dark: {
      canvas: "#131314", card: "#1e1f20", surface: "#28292a",
      s: ["#232425", "#2d2f31", "#3a3d40", "#5f6368", "#9aa0a6", "#a7acb1", "#bdc1c6", "#dadce0", "#e8eaed", "#ffffff"],
      primary: "#8ab4f8", onPrimary: "#062e6f", accent: "#8ab4f8", onAccent: "#062e6f", accentText: "#8ab4f8", accentSoft: "#1f3350",
      pos: "#81c995", posSoft: "#1c3525", neg: "#f28b82", negSoft: "#41211f", amb: "#fdd663", ambSoft: "#3a3014", blue: "#8ab4f8", blueSoft: "#1f3350",
    },
  },
};

export function getAppStyle(): AppStyle | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = window.localStorage.getItem(STYLE_STORAGE_KEY) as AppStyle | null;
    return stored && APP_STYLES.includes(stored) ? stored : null;
  } catch {
    return null;
  }
}

/** Sets the style's colours as CSS variables on <html>; styles.css does the rest. */
export function applyAppStyle(style: AppStyle | null, mode: "light" | "dark") {
  const root = document.documentElement;
  if (!style) {
    delete root.dataset.style;
    return;
  }
  root.dataset.style = style;
  const { s, ...tokens } = STYLE_TOKENS[style][mode];
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(`--${name}`, value);
  [50, 100, 200, 300, 400, 500, 600, 700, 800, 900].forEach((step, index) => root.style.setProperty(`--s${step}`, s[index]));
  root.style.setProperty("--ink", s[9]);
  root.style.backgroundColor = tokens.canvas;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute("content", tokens.canvas);
}
