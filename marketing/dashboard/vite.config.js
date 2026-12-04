import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// v7 (DESIGN-V7 5.2): preload the three latin font files (Jakarta, Space Grotesk, Fraunces Display) so the first
// screen paints in the right faces. Build only; the hashed names come from the bundle. latin-ext is never preloaded.
function preloadFonts() {
  const want = /^(plus-jakarta-sans-latin-wght-normal|space-grotesk-latin-wght-normal|fraunces-display-latin)-.+\.woff2$/;
  return {
    name: "dhiti-preload-fonts",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        const files = Object.keys(ctx.bundle || {}).filter((f) => want.test(f.split("/").pop()));
        return files.map((f) => ({ tag: "link", attrs: { rel: "preload", as: "font", type: "font/woff2", href: `/${f}`, crossorigin: "" }, injectTo: "head" }));
      },
    },
  };
}

// The Supabase backend is a dynamic import (App.jsx makeBackend), so the demo never loads it. A normal build adds
// <link rel=modulepreload> for that chunk and the chunks it imports, so it downloads alongside index as before.
function preloadBackend(demo) {
  return {
    name: "dhiti-preload-backend",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        if (demo || !ctx.bundle) return [];
        const chunks = Object.values(ctx.bundle).filter((c) => c.type === "chunk");
        const entry = chunks.find((c) => c.facadeModuleId?.endsWith("/src/lib/backend.js"));
        if (!entry) return [];
        const files = [entry.fileName, ...entry.imports].filter((f) => !html.includes(`/${f}"`));
        return files.map((f) => ({ tag: "link", attrs: { rel: "modulepreload", crossorigin: "", href: `/${f}` }, injectTo: "head" }));
      },
    },
  };
}

// Demo mode (fixture data, no Supabase) is compiled in ONLY for `vite dev` or when VITE_DEMO=1.
// In a normal production build __DEMO__ is the literal `false`, so the fixtures chunk is never emitted.
export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const demo = command === "serve" || env.VITE_DEMO === "1" || process.env.VITE_DEMO === "1";
  return {
    plugins: [react(), preloadFonts(), preloadBackend(demo)],
    define: { __DEMO__: JSON.stringify(demo) },
    build: {
      target: "es2020",
      sourcemap: false,
      cssMinify: true,
      // Name real browsers so the CSS minifier keeps -webkit-backdrop-filter (Safari before 18 has no unprefixed one;
      // with the default target the bars and sheets drew no blur on those iPhones).
      cssTarget: ["safari15", "chrome100", "firefox100", "edge100"],
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          // Icons in one chunk: split per lazy page they became dozens of tiny chunks that each cost gzip overhead.
          manualChunks(id) {
            if (!id.includes("node_modules")) return undefined;
            if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return "react";
            if (id.includes("node_modules/framer-motion") || id.includes("node_modules/motion-")) return "motion";
            if (id.includes("node_modules/@supabase")) return "supabase";
            if (id.includes("node_modules/lucide-react")) return "icons";
            return undefined;
          },
        },
      },
    },
    server: { port: 5174 },
    preview: { port: 4174 },
  };
});
