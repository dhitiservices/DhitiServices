// Local config so PostCSS never picks up the website's config from the repo root.
// cssDiet (DESIGN-V7 5.1, CSS budget): three lossless rewrites of Tailwind output that repeats itself.
//  1. The composed transform (translate, rotate, skew, scale: about 180 bytes) is written once on the universal rule
//     as --tw-transform and read with var() by every transform utility. Custom properties resolve on the element, so
//     each element still composes its own --tw-translate-x and friends.
//  2. space-* and divide-* drop the reverse variable: nothing uses space-y-reverse or divide-y-reverse, so the
//     margins and borders are written as plain values (the 0 side is kept, so specificity behaves as before).
//  3. The ::backdrop copy of the universal defaults goes: no class uses the backdrop: variant (a <dialog> or
//     fullscreen backdrop is never styled), so nothing reads those variables there.
const TRANSFORM = /^translate\(var\(--tw-translate-x\),\s*var\(--tw-translate-y\)\)\s*rotate\(var\(--tw-rotate\)\)\s*skewX\(var\(--tw-skew-x\)\)\s*skewY\(var\(--tw-skew-y\)\)\s*scaleX\(var\(--tw-scale-x\)\)\s*scaleY\(var\(--tw-scale-y\)\)$/;
const REVERSE_ON = /^calc\((.+?) \* calc\(1 - var\(--tw-(?:space|divide)-[xy]-reverse\)\)\)$/;
const REVERSE_OFF = /^calc\((.+?) \* var\(--tw-(?:space|divide)-[xy]-reverse\)\)$/;

function cssDiet() {
  return {
    postcssPlugin: "dhiti-css-diet",
    OnceExit(root) {
      let composed = null;
      root.walkDecls((d) => {
        if (d.prop === "transform" && TRANSFORM.test(d.value)) { composed = d.value; d.value = "var(--tw-transform)"; return; }
        if (/^--tw-(space|divide)-[xy]-reverse$/.test(d.prop)) { d.remove(); return; }
        const on = d.value.match(REVERSE_ON);
        if (on) { d.value = on[1]; return; }
        if (REVERSE_OFF.test(d.value)) d.value = "0";
      });
      root.walkRules((r) => {
        const sel = r.selector.replace(/\s+/g, " ");
        if (!r.some((d) => d.prop === "--tw-translate-x")) return;
        if (sel === "::backdrop") r.remove();
        else if (composed && sel === "*, ::before, ::after") r.append({ prop: "--tw-transform", value: composed });
      });
    },
  };
}
cssDiet.postcss = true;

export default {
  plugins: [
    (await import("tailwindcss")).default({ config: new URL("./tailwind.config.js", import.meta.url).pathname }),
    (await import("autoprefixer")).default({}),
    cssDiet(),
  ],
};
