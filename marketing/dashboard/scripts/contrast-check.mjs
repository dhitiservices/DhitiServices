// Contrast check (DESIGN-V7 8, dev only, no dependencies): reads the tokens from src/index.css (light :root and
// :root[data-theme="dark"]) and the helper hues from src/lib/agents-registry.js, then checks every pair the spec names
// in 2.1, 2.2, 2.7, 3.5 and 3.14 with the WCAG 2.x formula. Translucent colours are composited over the surface they
// sit on. Text needs 4.5:1; large text and non-text (input edges, icons, focus, switch, chart marks, glyphs) 3:1.
// Usage: npm run check:contrast   (exit code 1 when a pair fails)
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
const block = (re) => (css.match(re) || [, ""])[1];
const parse = (text) => Object.fromEntries([...text.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1].slice(2), m[2].trim()]));
const light = parse(block(/:root\s*\{([\s\S]*?)\n  \}/));
const dark = { ...light, ...parse(block(/:root\[data-theme="dark"\]\s*\{([\s\S]*?)\n  \}/)) };
// Materials that are a channel token plus an alpha in CSS (glass bar, sidebar at .55 / .60).
// hero-cream is a gradient; its darker end is the one checked (light #F5EAE2, dark #221B1A).
for (const [t, side, cream] of [[light, 0.55, "#F5EAE2"], [dark, 0.6, "#221B1A"]]) {
  t["hero-cream"] = cream;
  t["glass-bar"] = `rgb(${t.glass} / ${t["glass-alpha"]})`;
  t["sidebar-glass"] = `rgb(${t.sidebar} / ${side})`;
}

/** A token or literal to [r, g, b, a]. Accepts "r g b", "rgb(r g b / a)", "#rrggbb". */
function color(v, t) {
  if (t[v] !== undefined) v = t[v];
  v = String(v).trim();
  let m;
  if ((m = v.match(/^#([0-9a-f]{6})$/i))) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
  if ((m = v.match(/^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+))?\s*\)$/))) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
  if ((m = v.match(/^(\d+)\s+(\d+)\s+(\d+)$/))) return [+m[1], +m[2], +m[3], 1];
  throw new Error(`cannot read colour ${v}`);
}
const over = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3])).concat(1);
const lum = (c) => {
  const [r, g, b] = c.slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/** Resolve a background: a token, or a stack of layers painted bottom first ("canvas>glass-card"). */
function bgOf(spec, t) {
  return spec.split(">").reduce((acc, layer) => (acc ? over(color(layer, t), acc) : color(layer, t)), null);
}

const TEXT = 4.5, NON = 3;
// [label, fg, bg, minimum]. bg "a>b" paints b over a.
const PAIRS = [
  // 2.2 text on every surface
  ...["canvas", "surface", "surface-raised", "surface-3", "canvas>glass-card", "canvas>glass-blur-bg"].flatMap((bg) => [
    [`ink on ${bg}`, "ink", bg, TEXT], [`ink-soft on ${bg}`, "ink-soft", bg, TEXT], [`ink-mute on ${bg}`, "ink-mute", bg, TEXT],
  ]),
  ["ink-soft on surface-sunken", "ink-soft", "surface-sunken", TEXT],
  ["ink-mute on surface-sunken", "ink-mute", "surface-sunken", TEXT],
  ["ink-faint (text-safe) on canvas", "ink-faint", "canvas", TEXT],
  ["ink on seg-thumb", "ink", "seg-thumb", TEXT],
  ["ink on canvas>glass bar", "ink", "canvas>glass-bar", TEXT],
  ["ink-mute on canvas>sidebar", "ink-mute", "canvas>sidebar-glass", TEXT],
  ["on-accent on accent", "on-accent", "accent", TEXT],
  ["white on badge", "#FFFFFF", "badge", TEXT],
  ["white on danger-fill", "#FFFFFF", "danger-fill", TEXT],
  ["tint on canvas", "tint", "canvas", TEXT],
  ["tint on surface", "tint", "surface", TEXT],
  ["tint on brand-tint", "tint", "brand-tint", TEXT],
  ["danger on danger-tint", "danger", "danger-tint", TEXT],
  ["danger on surface", "danger", "surface", TEXT],
  ["ok on surface", "ok", "surface", TEXT], ["ok on ok-tint", "ok", "ok-tint", TEXT],
  ["warn on surface", "warn", "surface", TEXT], ["warn on warn-tint", "warn", "warn-tint", TEXT],
  ["info on surface", "info", "surface", TEXT], ["info on info-tint", "info", "info-tint", TEXT],
  ["toast-ink on toast-bg", "toast-ink", "toast-bg", TEXT],
  // 2.7 the primary gradient and the heroes
  ["white on primary-top", "#FFFFFF", "primary-top", TEXT],
  ["white on primary-bottom", "#FFFFFF", "primary-bottom", TEXT],
  ["white on primary-hover", "#FFFFFF", "primary-hover", TEXT],
  ["white on primary-press", "#FFFFFF", "primary-press", TEXT],
  ["hero-ink text on ink", "#F6F1EC", "#15161A", TEXT],
  ["hero-ink text on ember", "#F6F1EC", "#1C1D22>rgb(92 10 6 / 0.9)", TEXT],
  ["ink on hero-cream", "ink", "hero-cream", TEXT],
  ["ink-mute on hero-cream", "ink-mute", "hero-cream", TEXT],
  // 3.5 inputs (non-text edge) and placeholder
  ["input-border on surface", "surface>input-border", "surface", NON],
  ["input-border on canvas", "canvas>input-border", "canvas", NON],
  ["placeholder (ink-mute) on surface", "ink-mute", "surface", TEXT],
  // non-text
  ["ink-icon on surface", "ink-icon", "surface", NON],
  ["focus on canvas", "focus", "canvas", NON],
  ["switch-on on surface", "switch-on", "surface", NON],
  ...[1, 2, 3, 4, 5].map((i) => [`chart-${i} on surface`, `chart-${i}`, "surface", NON]),
  ["chart-highlight on surface", "chart-highlight", "surface", NON],
];

// 3.14: each helper's glyph against the midpoint of its gradient, both modes (the hues do not change with the theme).
const reg = readFileSync(new URL("../src/lib/agents-registry.js", import.meta.url), "utf8");
const hues = [...reg.matchAll(/key: "([^"]+)"[^\n]*?hue: \{ from: "(#[0-9A-Fa-f]{6})", to: "(#[0-9A-Fa-f]{6})"(?:, glyph: "(#[0-9A-Fa-f]{6})")? \}/g)];
const mid = (a, b) => { const x = color(a, {}), y = color(b, {}); return "#" + [0, 1, 2].map((i) => Math.round((x[i] + y[i]) / 2).toString(16).padStart(2, "0")).join(""); };
for (const [, key, from, to, glyph] of hues) PAIRS.push([`helper ${key} glyph`, glyph || "#FFFFFF", mid(from, to), NON]);

let failed = 0;
for (const [mode, t] of [["light", light], ["dark", dark]]) {
  // A layered fg ("surface>input-border") is the edge composited over its surface.
  for (const [label, fg, bg, min] of PAIRS) {
    const b = bgOf(bg, t);
    const f = fg.includes(">") ? bgOf(fg, t) : over(color(fg, t), b);
    const r = ratio(f, b);
    const ok = r >= min - 0.005;
    if (!ok) failed++;
    if (!ok || process.argv.includes("--all")) console.log(`${ok ? "ok  " : "FAIL"} ${mode.padEnd(5)} ${r.toFixed(2).padStart(5)}:1 (min ${min}) ${label}`);
  }
}
console.log(`${PAIRS.length * 2 - failed}/${PAIRS.length * 2} pairs pass (${hues.length} helper hues read)`);
process.exit(failed ? 1 : 0);
