// The live article index (Studio v8). Studio only knew the posts it published itself; posts that went to the website
// straight through Git were invisible to it. This reads content/blog/*.md when the dashboard is built and hands the app a
// small list (no article text): slug, titles, dates, words, links and the sha256 the publisher compares an update with.
// It is a build-time snapshot, so the app always shows `built_at` next to it. Public data only: every field is already on
// the website or in content-map.json.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(HERE, "../../..");

/** The flat top-level fields of the frontmatter (title, dates, image…). Nested blocks are only noted as present. */
export function readFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { data: {}, body: text };
  const data = {};
  for (const line of m[1].split(/\r?\n/)) {
    const f = /^([a-zA-Z_]+):\s*(.*)$/.exec(line);
    if (!f) continue;
    const raw = f[2].trim();
    if (!raw) { data[f[1]] = true; continue; }
    if (raw.startsWith('"')) { try { data[f[1]] = JSON.parse(raw); } catch { data[f[1]] = raw.slice(1, -1); } } else data[f[1]] = raw.replace(/^'(.*)'$/, "$1");
  }
  return { data, body: text.slice(m[0].length) };
}

const wordsOf = (md) => md.replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[|#>*_`]/g, " ").split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** Where a post links: other posts (slugs), service pages (slugs), the contact page, and outside sources. */
export function linksOf(md) {
  const hrefs = [...md.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+)[^)]*\)/g)].map((m) => m[1].replace(/^https?:\/\/(www\.)?dhitiservices\.com/, ""));
  const posts = new Set(); const services = new Set(); let contact = false; let sources = 0;
  for (const h of hrefs) {
    if (/^https?:/.test(h)) { sources += 1; continue; }
    const s = /(?:^|\/)services\/([a-z0-9-]+)\/?/.exec(h);
    if (s) { services.add(s[1]); continue; }
    if (/(?:^|\/)contact\/?(?:[?#]|$)/.test(h)) { contact = true; continue; }
    const p = /^(?:\/blog\/|\.\.\/(?:blog\/)?|(?:\.\.\/)+blog\/)([a-z0-9-]+)\/?(?:[?#].*)?$/.exec(h);
    if (p) posts.add(p[1]);
  }
  return { posts: [...posts], services: [...services], contact, sources };
}

export function buildArticles(repo = REPO) {
  const dir = join(repo, "content/blog");
  const mapFile = join(repo, "marketing/content-map.json");
  const map = existsSync(mapFile) ? JSON.parse(readFileSync(mapFile, "utf8")).articles : {};
  const list = (existsSync(dir) ? readdirSync(dir) : []).filter((f) => f.endsWith(".md")).map((f) => {
    const buf = readFileSync(join(dir, f));
    const { data, body } = readFrontmatter(buf.toString("utf8"));
    const slug = f.replace(/\.md$/, "");
    const links = linksOf(body);
    return {
      slug, title: data.title || slug, seo_title: data.seo_title || null, description: data.description || "", category: data.category || "",
      date: data.date || null, updated: data.updated || null, words: wordsOf(body), lead_magnet: !!data.lead_magnet, regulation: !!data.regulation,
      sha256: createHash("sha256").update(buf).digest("hex"), ...links, map: map[slug] || null,
    };
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const inbound = new Map(list.map((a) => [a.slug, 0]));
  for (const a of list) for (const s of a.posts) if (s !== a.slug && inbound.has(s)) inbound.set(s, inbound.get(s) + 1);
  for (const a of list) a.inbound = inbound.get(a.slug);
  let commit = null;
  try { commit = execFileSync("git", ["-C", repo, "log", "-1", "--format=%h", "--", "content/blog"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null; } catch { /* an unpacked copy without Git */ }
  return { built_at: new Date().toISOString(), commit, articles: list };
}

/** The editorial plans (marketing/editorial/YYYY-MM.json), one list. The engine reads the same files (next-job). */
export function buildPlan(repo = REPO) {
  const dir = join(repo, "marketing/editorial");
  const files = (existsSync(dir) ? readdirSync(dir) : []).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
  const capabilities = files.at(-1)?.capabilities || [];
  return { capabilities, articles: files.flatMap((f) => f.articles).map((a) => ({ ...a, capability_name: capabilities.find((c) => c.key === a.capability)?.name || a.capability })), campaigns: files.flatMap((f) => f.campaigns) };
}

const ID = "virtual:articles";
/** Vite: `import index from "virtual:articles"`. */
export function articlesPlugin() {
  const all = () => {
    const index = buildArticles(); const plan = buildPlan();
    // Without these, Studio would call live posts "not on the website yet". So an upload of this folder alone must fail.
    if (!index.articles.length || !plan.articles.length) throw new Error("No articles or editorial plan found. Build Studio inside a full checkout of the repository, not from this folder alone.");
    // Without its row in the content map an article counts for no kind of work. No rows at all means the file is missing:
    // stop. A new article or two without one is normal after a publish: say it, and let an urgent fix still be built.
    const bare = index.articles.filter((x) => !x.map?.capability).map((x) => x.slug);
    if (bare.length > index.articles.length / 2) throw new Error("marketing/content-map.json is missing or nearly empty.");
    if (bare.length) console.warn(`No row in marketing/content-map.json yet, so not counted under a kind of work: ${bare.join(", ")}`);
    return { ...index, plan };
  };
  return {
    name: "dhiti-articles",
    resolveId: (id) => (id === ID ? `\0${ID}` : null),
    load(id) { return id === `\0${ID}` ? `export default ${JSON.stringify(all())};` : null; },
  };
}
