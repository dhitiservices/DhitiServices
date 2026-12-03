/**
 * Dhiti Studio design tokens, v7 (DESIGN-V7.md section 2; behaviour rules stay in UI-SPEC.md). Colours resolve to CSS
 * variables in src/index.css so light and dark swap. Warm neutrals carry the UI; Dhiti red is an accent used with
 * restraint (the logo, the needs-you count, the one primary action). Nothing below 12 px.
 */
import plugin from "tailwindcss/plugin";

const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
// "Dhiti Hyphen" covers U+002D only (src/styles/fonts.css), so it never changes any other glyph.
const SANS = ['"Dhiti Hyphen"', '"Plus Jakarta Sans Variable"', '"Jakarta Fallback"', "ui-sans-serif", "system-ui", "-apple-system", '"Segoe UI"', "sans-serif"];

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  darkMode: ["class", '[data-theme="dark"]'],
  // hover: styles only where a real pointer can hover, so a tapped row never stays grey on iPhone (B10, critique 1 #8).
  future: { hoverOnlyWhenSupported: true },
  theme: {
    extend: {
      colors: {
        // brand: the logo and the needs-you dot only. brand-ink is kept as the danger text colour (red warns).
        brand: { DEFAULT: v("brand"), tint: v("brand-tint"), ink: v("danger") },
        ink: { DEFAULT: v("ink"), soft: v("ink-soft"), mute: v("ink-mute"), faint: v("ink-faint"), icon: v("ink-icon") },
        accent: v("accent"),
        // Red text and icons (rare, DESIGN-V7 8.1). Links and selected states are ink, not tint.
        tint: v("tint"),
        sidebar: v("sidebar"),
        "switch-on": v("switch-on"),
        "seg-thumb": v("seg-thumb"),
        "on-accent": v("on-accent"),
        badge: v("badge"),
        danger: { DEFAULT: v("danger"), fill: v("danger-fill"), tint: v("danger-tint") },
        canvas: v("canvas"),
        surface: { DEFAULT: v("surface"), raised: v("surface-raised"), sunken: v("surface-sunken"), 3: v("surface-3") },
        ok: { DEFAULT: v("ok"), tint: v("ok-tint") },
        warn: { DEFAULT: v("warn"), tint: v("warn-tint") },
        info: { DEFAULT: v("info"), tint: v("info-tint") },
        // v7 brand scale (2.1) and chart palette (2.3); additive names.
        red: {
          50: "#FFF1EF", 100: "#FFE0DB", 200: "#FFC2B8", 300: "#FF8A7C", 400: "#FF3322", 500: "#EE0800", 550: "#D3120B",
          600: "#D90700", 650: "#C80D07", 700: "#C20600", 750: "#B00B06", 800: "#9A0500", 900: "#5C0A06", 950: "#2A1715",
        },
        cream: "#F5EAE2",
        blush: "#FFF1EF",
        coral: "#FF8A7C",
        chart: { 1: v("chart-1"), 2: v("chart-2"), 3: v("chart-3"), 4: v("chart-4"), 5: v("chart-5"), highlight: v("chart-highlight") },
      },
      fontFamily: {
        sans: SANS,
        display: ['"Fraunces Display"', '"Fraunces Fallback"', '"Iowan Old Style"', "Georgia", "serif"],
        num: ['"Space Grotesk Variable"', '"Grotesk Fallback"', "ui-monospace", '"SF Mono"', "monospace"],
      },
      fontSize: {
        // DESIGN-V7 2.8. body follows the screen: 16/24 on phones, 15/23 from 1024 px (CSS variables in index.css).
        "display-xl": ["60px", { lineHeight: "64px", letterSpacing: "-0.03em" }],
        "display-l": ["44px", { lineHeight: "50px", letterSpacing: "-0.025em" }],
        "display-m": ["34px", { lineHeight: "40px", letterSpacing: "-0.02em" }],
        "display-s": ["26px", { lineHeight: "32px", letterSpacing: "-0.015em" }],
        "hero-line": ["22px", { lineHeight: "28px", letterSpacing: "-0.015em" }],
        display: ["40px", { lineHeight: "46px", letterSpacing: "-0.026em" }],
        "title-l": ["34px", { lineHeight: "40px", letterSpacing: "-0.022em" }],
        "title-1": ["24px", { lineHeight: "30px", letterSpacing: "-0.02em" }],
        "title-2": ["20px", { lineHeight: "26px", letterSpacing: "-0.015em" }],
        "title-3": ["17px", { lineHeight: "24px", letterSpacing: "-0.01em" }],
        headline: ["15px", { lineHeight: "22px", letterSpacing: "-0.006em" }],
        body: ["var(--body-size)", { lineHeight: "var(--body-line)", letterSpacing: "-0.003em" }],
        callout: ["14px", { lineHeight: "20px", letterSpacing: "0" }],
        footnote: ["13px", { lineHeight: "18px", letterSpacing: "0.003em" }],
        caption: ["12px", { lineHeight: "16px", letterSpacing: "0.01em" }],
        eyebrow: ["12px", { lineHeight: "16px", letterSpacing: "0.12em" }],
        kind: ["12px", { lineHeight: "16px", letterSpacing: "0.04em" }],
        "num-hero": ["var(--num-hero)", { lineHeight: "1", letterSpacing: "-0.03em" }],
        "num-xl": ["44px", { lineHeight: "48px", letterSpacing: "-0.025em" }],
        "num-l": ["32px", { lineHeight: "36px", letterSpacing: "-0.02em" }],
        "num-m": ["22px", { lineHeight: "28px", letterSpacing: "-0.01em" }],
        "num-s": ["13px", { lineHeight: "18px", letterSpacing: "0" }],
        "number-l": ["32px", { lineHeight: "36px", letterSpacing: "-0.02em" }],
      },
      // v7 radius names (2.4). The v6 remap of xl/2xl/3xl is gone: the codemod moved every use to these names.
      borderRadius: { tag: "8px", control: "12px", card: "16px", sheet: "24px", hero: "28px" },
      boxShadow: {
        xs: "var(--shadow-xs)",
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
        xl: "var(--shadow-xl)",
        "glow-red": "var(--glow-red)",
        hair: "0 0 0 1px var(--hairline)",
        card: "var(--card-shadow)",
        lift: "var(--shadow-md)",
        pop: "var(--shadow-xl)",
        seg: "var(--seg-thumb-shadow)",
        // Named edges (CSS budget: one short class instead of an arbitrary value per use).
        "hair-strong": "0 0 0 1px var(--hairline-strong)",
        "hair-b": "inset 0 -1px 0 var(--hairline)",
        "hair-in": "inset 0 0 0 1px var(--hairline)",
        "hair-lg": "0 0 0 var(--hair-w) var(--hairline), var(--shadow-lg)",
        bar: "0 var(--hair-w) 0 var(--separator)",
        "ring-accent": "0 0 0 2px rgb(var(--accent))",
        mark: "0 0 0 1px rgb(21 22 26 / 0.06), 0 1px 2px rgb(40 24 20 / 0.08)",
        "mark-lg": "0 0 0 1px rgb(21 22 26 / 0.08), 0 2px 4px rgb(40 24 20 / 0.08), 0 12px 24px -10px rgb(40 24 20 / 0.32)",
      },
      transitionTimingFunction: {
        apple: "cubic-bezier(.2, 0, 0, 1)",
        standard: "cubic-bezier(.2, 0, 0, 1)",
        decel: "cubic-bezier(.05, .7, .1, 1)",
        accel: "cubic-bezier(.3, 0, .8, .15)",
        spring: "cubic-bezier(.32, .72, 0, 1)",
      },
      transitionDuration: { press: "100ms", quick: "160ms", standard: "240ms", emphasis: "320ms", hero: "420ms", settle: "480ms" },
      screens: { xs: "420px", "3xl": "1600px" },
    },
  },
  // Shadows are plain `box-shadow` (DESIGN-V7 5.1, CSS budget): the core plugin writes every shadow twice through
  // --tw-shadow / --tw-shadow-colored and reads an arbitrary value that holds var() as a shadow colour (so it drew
  // nothing). Nothing here combines a shadow-* and a ring-* class on one element, which is all the core plugin adds.
  // The *Opacity plugins only add a --tw-*-opacity: 1 line to every colour class; colour/alpha (bg-ink/25) still works.
  // Backdrop blur is the only backdrop filter in use: written plainly (below) instead of the nine-variable chain.
  corePlugins: {
    boxShadow: false, boxShadowColor: false, backgroundOpacity: false, textOpacity: false, borderOpacity: false,
    ringOpacity: false, divideOpacity: false, placeholderOpacity: false, backdropFilter: false, backdropBlur: false,
    backdropBrightness: false, backdropContrast: false, backdropGrayscale: false, backdropHueRotate: false,
    backdropInvert: false, backdropOpacity: false, backdropSaturate: false, backdropSepia: false,
    // Unused families whose --tw-* defaults Tailwind writes onto every element (*, ::before, ::after, ::backdrop):
    // rings (focus uses outline; the two 2 px rings are box-shadows), filters, numeric variants (.tnum is ours),
    // border spacing, scroll snap and contain (CSS budget, critique v7 perf #3).
    ringWidth: false, ringColor: false, ringOffsetWidth: false, ringOffsetColor: false,
    filter: false, blur: false, brightness: false, contrast: false, dropShadow: false, grayscale: false,
    hueRotate: false, invert: false, saturate: false, sepia: false,
    fontVariantNumeric: false, borderSpacing: false, scrollSnapType: false, contain: false,
  },
  // Plain words matched in prose, props and comments (the presence ring, a list filter), never used as classes.
  blocklist: ["ring", "blur", "filter", "container", "outline", "rounded", "shadow", "static", "table", "transition"],
  plugins: [
    plugin(({ matchUtilities, theme }) => {
      matchUtilities({ shadow: (value) => ({ boxShadow: value }) }, { values: theme("boxShadow"), type: "any" });
      matchUtilities({ "backdrop-blur": (value) => ({ backdropFilter: `blur(${value})` }) }, { values: theme("backdropBlur"), type: "any" });
    }),
  ],
};
