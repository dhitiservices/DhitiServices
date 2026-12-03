// Bundle budget, the one pinned measurement (DESIGN-V7.md 5.1). Dev only, not shipped.
// Usage: npm run build && node scripts/measure.cjs [dist]
const fs = require("fs");
const z = require("zlib");
const d = (process.argv[2] || "dist") + "/assets/";
let js = 0, idx = 0, css = 0, cssz = 0, fonts = 0;
for (const f of fs.readdirSync(d)) {
  const b = fs.readFileSync(d + f);
  const g = z.gzipSync(b, { level: 9 }).length;
  if (f.endsWith(".js")) { js += g; if (f.startsWith("index-")) idx += g; }
  else if (f.endsWith(".css")) { css += b.length; cssz += g; }
  else if (f.endsWith(".woff2")) fonts += b.length;
}
console.log(JSON.stringify({ js, idx, css, cssz, fonts }));
