// The review copy: the same source as a release, built as ONE file that opens without a server or an address of its own.
// Three things differ from `npm run release`, all listed here: the made-up server (review/server.js) starts first, the
// router keeps its place in the tab instead of the address bar, and styles, fonts, pictures and code sit in the file.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { articlesPlugin } from "../scripts/articles.mjs";
import base from "../vite.config.js";

const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();
process.env.VITE_SUPABASE_URL = "https://studio.invalid";
process.env.VITE_SUPABASE_ANON_KEY = "review-copy-has-no-key";

const picture = (f) => JSON.stringify(`data:image/${f.split(".").pop()};base64,${readFileSync(new URL(`../public/brand/${f}`, import.meta.url)).toString("base64")}`);

/** Puts the one script and the one stylesheet into index.html, and leaves no other file. */
function oneFile() {
  return {
    name: "dhiti-one-file", enforce: "post",
    generateBundle(_, files) {
      const all = Object.values(files); const js = all.filter((f) => f.type === "chunk"); const css = all.filter((f) => f.fileName.endsWith(".css")); const page = files["index.html"];
      if (js.length !== 1 || css.length !== 1) throw new Error(`review copy: ${js.length} scripts and ${css.length} stylesheets, expected one of each`);
      const theme = readFileSync(new URL("../public/theme-init.js", import.meta.url), "utf8");
      page.source = String(page.source).replace(/\s*<link rel="(icon|apple-touch-icon|stylesheet|modulepreload)"[^>]*>/g, "").replace(/\s*<script[^>]*src=[^>]*><\/script>/g, "")
        .replace("</head>", () => `  <style>${css[0].source}</style>\n    <script>${theme}</script>\n  </head>`)
        .replace("</body>", () => `  <script type="module">${js[0].code.replace(/\b__VITE_PRELOAD__\b/g, "void 0").replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--")}</script>\n  </body>`);
      for (const k of Object.keys(files)) if (k !== "index.html") delete files[k];
    },
  };
}

/** Replaces exactly one place, or stops the build: a changed source must not give a silently different copy. */
function once(code, from, to, file) {
  if (code.split(from).length !== 2) throw new Error(`review copy: "${from}" is not in ${file} exactly once`);
  return code.replace(from, () => to);
}
function reviewPlugin() {
  return {
    name: "dhiti-review", enforce: "pre",
    transform(code, id) {
      if (id.endsWith("/src/lib/router.jsx")) {
        let c = once(code, "const snapshot = () => window.location.pathname + window.location.search;",
          'let here = "/"; try { here = sessionStorage.getItem("review.path") || "/"; } catch { /* no storage */ }\nconst snapshot = () => here;', "router.jsx");
        c = once(c, 'window.history[replace ? "replaceState" : "pushState"]({}, "", to);', 'here = to.split("#")[0]; try { sessionStorage.setItem("review.path", here); } catch { /* no storage */ }', "router.jsx");
        return c;
      }
      // Pictures relative to the page; and the real project's address is in two source files, in none of the copy.
      if (/\/src\/.*\.jsx?$/.test(id)) return code.replace(/"\/brand\/([\w.-]+)"/g, (m, f, at, all) => (all[at - 1] === "=" ? `{${picture(f)}}` : picture(f))).replace(/https:\/\/[a-z]{20}\.supabase\.co/g, "https://studio.invalid");
      return null;
    },
    generateBundle(_, files) {
      for (const f of Object.values(files)) if (/[a-z]{20}\.supabase\.co|sb_(publishable|secret)_[A-Za-z0-9]{8}|eyJhbGciOi/.test(f.code || "")) throw new Error(`review copy: a real address or key is in ${f.fileName}`);
    },
    transformIndexHtml: { order: "pre", handler: (html) => once(html, '<script type="module" src="/src/main.jsx"></script>', '<script type="module" src="/review/server.js"></script>\n    <script type="module" src="/src/main.jsx"></script>', "index.html")
      .replace("<title>Dhiti Studio</title>", '<title>Dhiti Studio V8 review copy</title>\n    <meta name="claude:search" content="A review copy of the Dhiti Studio dashboard, version 8, with made-up data. A person opens each page, checks the twelve review steps and switches between the state before and after the database step. Nothing is saved or sent." />') },
  };
}
export default defineConfig((env) => {
  const b = base({ ...env, command: "build", mode: "production" });
  const dirty = git("status", "--porcelain", "--", ".") ? "+" : "";
  return { ...b, base: "./", publicDir: false, plugins: [reviewPlugin(), react(), articlesPlugin(), oneFile()], define: { __DEMO__: "false", __BUILD__: JSON.stringify(git("rev-parse", "--short", "HEAD") + dirty) }, build: { ...b.build, outDir: "dist-review", emptyOutDir: true, modulePreload: false, assetsInlineLimit: 1e7, cssCodeSplit: false, rollupOptions: { output: { inlineDynamicImports: true } } } };
});
