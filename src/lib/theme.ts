// The colours of the software. The Owner picks one colour for the buttons and one for the menu (Settings); every other
// shade is worked out here, so any colour can be chosen and the words on it stay readable.

export type Theme = { color: string; menu: string };
export const DEFAULT_THEME: Theme = { color: "#2554e0", menu: "#020617" };

export const THEMES = [
  { key: "colorBlue", ...DEFAULT_THEME },
  { key: "colorGreen", color: "#0b7a4b", menu: "#062c1c" },
  { key: "colorTeal", color: "#0f6e84", menu: "#07303a" },
  { key: "colorRed", color: "#b42318", menu: "#2b0a08" },
  { key: "colorBlack", color: "#1e293b", menu: "#0f172a" },
  { key: "colorPurple", color: "#6d28d9", menu: "#1e1038" },
  { key: "colorPink", color: "#be185d", menu: "#3b0a22" },
  { key: "colorOrange", color: "#c2410c", menu: "#2b1206" },
  { key: "colorBrown", color: "#7c4a1e", menu: "#2a1a0d" },
  { key: "colorOlive", color: "#4d7c0f", menu: "#1a2a08" },
  { key: "colorGold", color: "#a16207", menu: "#1f2937" },
  { key: "colorWhiteMenu", color: "#2554e0", menu: "#ffffff" },
] as const satisfies readonly (Theme & { key: string })[];

/** Colours saved before any colour could be chosen (step 6). */
const OLD_NAMES: Record<string, string> = { blue: "#2554e0", green: "#0b7a4b", teal: "#0f6e84", red: "#b42318", black: "#1e293b" };

export const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
export const readColor = (v: unknown, fallback: string): string => (isHex(v) ? v.toLowerCase() : OLD_NAMES[String(v)] ?? fallback);

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const hex = (c: Rgb) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const mix = (a: string, b: string, share: number) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * share) as Rgb); };
const light = (h: string) => {
  const [r, g, b] = rgb(h).map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** How clearly two colours differ, 1 to 21 (WCAG). Small text needs 4.5. */
export const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/** The picked colour, made darker only as far as white words on a button need it. */
export function buttonColor(color: string): string {
  let c = color;
  for (let i = 0; i < 40 && contrast(c, "#ffffff") < 4.5; i++) c = mix(c, "#000000", 0.05);
  return c;
}

/** Words on the menu: white on a dark menu, dark on a light one. */
export function menuInk(menu: string): string {
  if (contrast(menu, "#ffffff") >= 4.5) return "#ffffff";
  return contrast(menu, "#0f172a") >= 4.5 ? "#0f172a" : "#000000";
}

/** CSS variables for the whole page; the classes in globals.css and Tailwind's brand-* use them. */
export function themeVars({ color, menu }: Theme): Record<string, string> {
  const ink = menuInk(menu);
  // The quieter words of the menu: as pale as they can be and still easy to read.
  let dim = ink;
  for (let share = 0.05; share <= 0.4 && contrast(mix(ink, menu, share), menu) >= 5.5; share += 0.05) dim = mix(ink, menu, share);
  const vars: Record<string, string> = { "--menu-bg": menu, "--menu-ink": ink, "--menu-dim": dim };
  if (color === DEFAULT_THEME.color) return vars; // globals.css already holds the shades of the usual blue
  const c = buttonColor(color);
  const white = { 50: 0.93, 100: 0.84, 200: 0.68, 500: 0.12 }, black = { 700: 0.2, 800: 0.34, 900: 0.46 };
  for (const [k, s] of Object.entries(white)) vars[`--color-brand-${k}`] = mix(c, "#ffffff", s);
  vars["--color-brand-600"] = c;
  for (const [k, s] of Object.entries(black)) vars[`--color-brand-${k}`] = mix(c, "#000000", s);
  return vars;
}
