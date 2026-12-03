/**
 * Dhiti Studio design tokens (UI-SPEC.md part C). Colours resolve to CSS variables (src/index.css) so light/dark swap.
 * One type scale, nothing below 12 px; ink acts, red warns (accent = ink, danger/badge = red).
 */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;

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
        brand: { DEFAULT: v("brand"), deep: v("brand-deep"), bright: v("brand-bright"), tint: v("brand-tint"), ink: v("danger") },
        ink: { DEFAULT: v("ink"), soft: v("ink-soft"), mute: v("ink-mute"), faint: v("ink-faint"), icon: v("ink-icon") },
        accent: v("accent"),
        // v6: Dhiti red as the system tint for text and icons (links, the active tab, selected sidebar text).
        tint: v("tint"),
        sidebar: v("sidebar"),
        "switch-on": v("switch-on"),
        "seg-thumb": v("seg-thumb"),
        "on-accent": v("on-accent"),
        badge: v("badge"),
        danger: { DEFAULT: v("danger"), fill: v("danger-fill"), tint: v("danger-tint") },
        canvas: v("canvas"),
        surface: { DEFAULT: v("surface"), raised: v("surface-raised"), sunken: v("surface-sunken"), 3: v("surface-3") },
        line: { DEFAULT: v("line"), strong: v("line-strong") },
        ok: { DEFAULT: v("ok"), tint: v("ok-tint") },
        warn: { DEFAULT: v("warn"), tint: v("warn-tint") },
        info: { DEFAULT: v("info"), tint: v("info-tint") },
        violet: v("violet"),
      },
      fontFamily: {
        // SF Pro Display everywhere (@font-face in src/index.css, owner-supplied OTFs in public/fonts/), then the system SF.
        sans: ['"SF Pro Display"', "-apple-system", "BlinkMacSystemFont", "system-ui", "sans-serif"],
      },
      // Licensed faces: 400, 500, 700. Semibold maps to Medium (labels, buttons); 700 is for titles and big numbers.
      fontWeight: { semibold: "500" },
      fontSize: {
        // UI-SPEC C.1. body follows the screen: 17/25 on phones, 15/22 from 1024 px (CSS variables in index.css).
        display: ["40px", { lineHeight: "46px", letterSpacing: "-0.026em" }],
        "title-l": ["34px", { lineHeight: "40px", letterSpacing: "-0.022em" }],
        "title-1": ["28px", { lineHeight: "34px", letterSpacing: "-0.02em" }],
        "title-2": ["22px", { lineHeight: "28px", letterSpacing: "-0.016em" }],
        "title-3": ["19px", { lineHeight: "25px", letterSpacing: "-0.01em" }],
        headline: ["17px", { lineHeight: "22px", letterSpacing: "-0.006em" }],
        body: ["var(--body-size)", { lineHeight: "var(--body-line)", letterSpacing: "-0.004em" }],
        callout: ["15px", { lineHeight: "20px", letterSpacing: "0" }],
        footnote: ["13px", { lineHeight: "18px", letterSpacing: "0.004em" }],
        caption: ["12px", { lineHeight: "16px", letterSpacing: "0.012em" }],
        "number-l": ["34px", { lineHeight: "38px", letterSpacing: "-0.02em" }],
      },
      // v6 (UI-SPEC V6.1): r-sm 10 (controls), r-md 12 (grouped cells and cards), r-lg 16 (media), r-xl 20 (dialogs).
      borderRadius: { xl: "10px", "2xl": "12px", "3xl": "16px" },
      boxShadow: {
        hair: "0 0 0 1px var(--hairline)",
        card: "0 0 0 1px var(--hairline), 0 1px 2px rgb(var(--shadow) / 0.04)",
        lift: "0 0 0 1px var(--separator), 0 8px 24px -8px rgb(var(--shadow) / 0.18)",
        pop: "0 0 0 1px var(--separator), 0 24px 64px -16px rgb(var(--shadow) / 0.32)",
      },
      transitionTimingFunction: { apple: "cubic-bezier(0.2, 0, 0, 1)", spring: "cubic-bezier(0.32, 0.72, 0, 1)" },
      screens: { xs: "420px", "3xl": "1600px" },
    },
  },
  plugins: [],
};
