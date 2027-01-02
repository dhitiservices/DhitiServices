// Makes ./release: the finished Studio build plus netlify.toml, ready to upload as it is (npm run release).
// Netlify must not build it again: the build reads the articles and the plan from the whole repository.
// It stops when something would make a wrong release. It uploads nothing.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repo = resolve(here, "../..");
const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
const stop = (m) => { console.error(`Stopped: ${m}`); process.exit(1); };
const preview = process.argv.includes("--preview"); // a private preview may come from a branch that holds all of main

if (process.env.VITE_DEMO) stop("VITE_DEMO is set.");
if (git("status", "--porcelain", "--untracked-files=no")) stop("there are uncommitted changes.");
git("fetch", "-q", "origin", "main");
if (preview) { try { git("merge-base", "--is-ancestor", "origin/main", "HEAD"); } catch { stop("this branch is behind main."); } }
else if (git("rev-parse", "HEAD") !== git("rev-parse", "origin/main")) stop("this is not the newest main. The article list would not match the live site.");

execFileSync("npm", ["run", "build"], { cwd: here, stdio: ["ignore", "ignore", "inherit"] });
const dist = join(here, "dist"); const assets = join(dist, "assets");
const js = readdirSync(assets).filter((f) => f.endsWith(".js")).map((f) => readFileSync(join(assets, f), "utf8")).join("\n");
const slugs = readdirSync(join(repo, "content/blog")).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3));
const missing = slugs.filter((s) => !js.includes(`"${s}"`));
if (missing.length) stop(`these live articles are not in the build: ${missing.join(", ")}`);
// A real key has characters after the prefix; the Supabase library itself holds the bare prefix. A JWT says its role inside.
const roles = [...js.matchAll(/eyJ[\w-]{10,}\.(eyJ[\w-]{10,})\.[\w-]{10,}/g)].map((m) => Buffer.from(m[1], "base64url").toString());
if (/sb_secret_[\w-]{8,}/.test(js) || roles.some((r) => r.includes("service_role"))) stop("a secret key is in the build.");
if (["item-late-new", "demo-media"].some((m) => js.includes(m))) stop("the demo is in the build.");

if (readdirSync(dist).includes("fonts")) stop("public/fonts is in the build. Those licensed files are not used since v8; use a fresh checkout.");

const toml = readFileSync(join(here, "netlify.toml"), "utf8");
const out = toml.replace(/command = "npm run build"\s*\n\s*publish = "dist"/, 'command = ""\n  publish = "."');
if (out === toml) stop("netlify.toml has changed shape; update scripts/release.mjs.");
const rel = join(here, "release"); rmSync(rel, { recursive: true, force: true });
cpSync(dist, rel, { recursive: true }); writeFileSync(join(rel, "netlify.toml"), out);
const sha = createHash("sha256").update(readFileSync(join(rel, "index.html"))).digest("hex").slice(0, 12);
console.log(JSON.stringify({ commit: git("rev-parse", "--short", "HEAD"), articles: slugs.length, folder: "marketing/dashboard/release", index_sha256: sha, rules: { redirects: (toml.match(/\[\[redirects\]\]/g) || []).length, headers: (toml.match(/\[\[headers\]\]/g) || []).length } }, null, 1));
