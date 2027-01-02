// A run with nothing to do: plain code answers "skip", twice the same, with no network at all, so no model call.
// Also: no shipped code (engine, server functions, dashboard, workflows) holds a route to a model. The writing is done by
// the Claude session that runs these commands, on the owner's Claude plan; the deployed Studio never calls a model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(ENGINE, '../..');
const MODEL = /api\.anthropic\.com|@anthropic-ai\/|claude-code-action|\bclaude -p\b|api\.openai\.com|generativelanguage\.googleapis|openrouter\.ai|(ANTHROPIC|OPENAI|GEMINI)_API_KEY/i;

function runNextJob(dir, env = {}) {
  const log = path.join(dir, 'net.log'); writeFileSync(log, '');
  const trap = path.join(dir, 'trap.mjs');
  // Every way out of Node: fetch, and any socket (http, https, tls, other libraries). A child process is refused too.
  writeFileSync(trap, `import net from 'node:net'; import cp from 'node:child_process'; import { appendFileSync } from 'node:fs'; import { syncBuiltinESMExports } from 'node:module';
const note = (w) => { appendFileSync(${JSON.stringify(log)}, w + '\\n'); throw new Error('blocked by the test: ' + w); };
globalThis.fetch = async (u) => note('fetch ' + (u?.url || u));
net.Socket.prototype.connect = function (...a) { const o = Array.isArray(a[0]) ? a[0][0] : a[0]; return note('socket ' + (o?.host || o?.path || o)); };
for (const k of ['spawn', 'exec', 'execFile', 'fork', 'spawnSync', 'execSync', 'execFileSync']) cp[k] = (c) => note('process ' + c);
syncBuiltinESMExports();`);
  const r = spawnSync(process.execPath, ['--import', trap, path.join(ENGINE, 'src/cli.js'), 'next-job'], { encoding: 'utf8', timeout: 30000, env: { PATH: process.env.PATH, HOME: dir, OUT_DIR: dir, REPO_ROOT: REPO, DRY_RUN: '1', ...env } });
  return { ...r, net: readFileSync(log, 'utf8').trim() };
}

test('a repeat run with nothing to do skips twice, the same way, without any network or model call', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'noop-'));
  const at = '2026-12-01T00:00:00Z';
  const items = [1, 2, 3].map((n) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, type: 'blog', title: `Made up ${n}`, status: 'pending_review', body: { slug: `made-up-${n}` }, created_at: at, updated_at: at, version: 1 }));
  writeFileSync(path.join(dir, 'db.json'), JSON.stringify({ content_items: items }));
  const a = runNextJob(dir); const before = readFileSync(path.join(dir, 'db.json'), 'utf8'); const b = runNextJob(dir);
  assert.equal(a.status, 0, a.stderr); assert.equal(b.status, 0, b.stderr);
  const one = JSON.parse(a.stdout);
  assert.equal(one.skip, true); assert.match(one.why, /3 posts already wait/); assert.deepEqual(one.read, []);
  assert.equal(a.stdout, b.stdout); assert.equal(a.net, ''); assert.equal(b.net, '');
  assert.equal(readFileSync(path.join(dir, 'db.json'), 'utf8'), before);
  // The trap itself works: a live (not dry) run does try the network, and is caught.
  const live = runNextJob(dir, { DRY_RUN: '', ENGINE_TOKEN: 'made-up', ENGINE_URL: 'https://example.invalid/engine' });
  assert.match(live.net, /(fetch https:\/\/|socket )example\.invalid/); assert.doesNotMatch(live.net, MODEL);
  rmSync(dir, { recursive: true });
});

test('no shipped code can call a model', () => {
  const files = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }) : []).flatMap((e) => (e.name === 'node_modules' ? [] : e.isDirectory() ? files(path.join(d, e.name)) : /\.(m?js|cjs|jsx|tsx?|ya?ml|json|sh)$/.test(e.name) ? [path.join(d, e.name)] : []));
  const all = ['marketing/engine/src', 'marketing/supabase/functions', 'marketing/dashboard/src', '.github/workflows', 'scripts'].flatMap((d) => files(path.join(REPO, d)));
  all.push(...['package.json', 'marketing/engine/package.json', 'marketing/dashboard/package.json'].map((f) => path.join(REPO, f)));
  assert.ok(all.length > 100, `only ${all.length} files read`);
  assert.deepEqual(all.filter((f) => MODEL.test(readFileSync(f, 'utf8'))).map((f) => path.relative(REPO, f)), []);
});
