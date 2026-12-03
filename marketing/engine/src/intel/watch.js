#!/usr/bin/env node
// Module 3 (Market & Competitor Intelligence, "Scout"): read-only competitor page watcher. Runs in the weekly
// GitHub Action (.github/workflows/competitor-watch.yml) and can be run by hand:
//
//   node src/intel/watch.js [--dry-run] [--url https://a.example/x --url ...] [--list watch_list.json] [--out body.json]
//
// It asks the `intel` edge function for the watch list (pages of competitors the OWNER confirmed), fetches each
// page politely and sends the visible text back as `snapshots` (at most 60 per request). The server hashes the
// text, keeps a baseline and stores only the changed lines; the weekly session reads only those changes.
//
// Politeness: robots.txt is respected (our group "DhitiStudioWatch", else "*"; an unreadable robots.txt (5xx or no
// answer) means the host is skipped), one request at a time, at least 2 s between requests to the same host, 30 s
// timeout, at most 2 MB of HTML, redirects followed only to https, LinkedIn is never fetched, and the user agent
// says who we are. GET only; nothing is ever posted to a competitor's site.
//
// The repo is public, so Action logs are public: stdout is ONE JSON summary with COUNTS ONLY (never page text,
// never a diff, never a URL or a competitor name, never a secret).
// Exit 0 when the run completed (single pages may have failed; they are sent as errors) or when ENGINE_TOKEN is not
// set (a warning on stderr); 1 on a crash or a failed request to `intel`.
//
// --dry-run: no token needed and nothing is sent. Fetches the --url list, or the pages in a --list file (a saved
// watch_list answer: {"pages":[{id,url}]}), or, when neither is given and ENGINE_TOKEN is set, the live watch list.
// Prints line counts per page (by position, no URLs). --out saves the snapshots body (it holds page text: keep it
// out of the repo).
//
// Env: ENGINE_TOKEN (publisher or session engine token), INTEL_FUNCTION_URL (optional), ENGINE_PUBLISHABLE_KEY
//      (optional override of the public key).
import fs from 'node:fs';
import { parseRobots, robotsAllowed } from '../site/crawl.js';
import { scrub, registerSecret } from '../site/common.js';
import { PUBLISHABLE_KEY } from '../site/collect.js';
import { htmlToText } from '../claims-core.js';

export const INTEL_FUNCTION_URL = 'https://yexxrcgxhwsopssfyylo.supabase.co/functions/v1/intel';
export const UA = 'DhitiStudioWatch/1.0 (+https://www.dhitiservices.com)';
export const ROBOTS_AGENT = 'dhitistudiowatch';
export const LIMITS = {
  gapMs: 2000, // between two requests to the same host
  timeoutMs: 30000,
  maxBytes: 2 * 1024 * 1024, // HTML
  maxRobotsBytes: 500 * 1024,
  maxRedirects: 5,
  batch: 60, // snapshots per request (the server takes at most 60)
  batchBytes: 4_000_000, // and keeps each request body small
  maxText: 200000, // the server keeps at most this much text per page
};

// ---------------------------------------------------------------- arguments

export function parseArgs(argv) {
  const o = { dryRun: false, urls: [], list: null, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => { const v = argv[++i]; if (v == null || v.startsWith('--')) throw new Error(`${a} needs a value`); return v; };
    if (a === '--dry-run') o.dryRun = true;
    else if (a === '--url') o.urls.push(...val().split(',').map((s) => s.trim()).filter(Boolean));
    else if (a === '--list') o.list = val();
    else if (a === '--out') o.out = val();
    else throw new Error(`unknown option ${a}`);
  }
  if ((o.urls.length || o.list) && !o.dryRun) throw new Error('--url and --list are for --dry-run only (a real run always uses the live watch list)');
  return o;
}

// ---------------------------------------------------------------- text

/** The server's line normalisation (intel/index.ts lines()): one trimmed line per text line, 3+ characters. */
export function lines(text) {
  return String(text).split(/\n+/).map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length >= 3);
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const CHROME_RE = /cookie|consent|gdpr|onetrust|cookiebot|cc-banner|cc-window/i;
const CHROME_HOSTS = new Set(['div', 'section', 'aside', 'dialog', 'form', 'header', 'footer', 'p', 'ul']);

/** Should this element (and everything in it) be dropped? Navigation, footers and cookie/consent banners. */
function isChrome(name, attrs) {
  if (name === 'nav' || name === 'footer') return true;
  const role = attrs.match(/\brole\s*=\s*["']?([a-z]+)/i)?.[1]?.toLowerCase();
  if (role === 'navigation' || role === 'contentinfo') return true;
  if (!CHROME_HOSTS.has(name)) return false;
  const named = [...attrs.matchAll(/\b(id|class|aria-label)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map((m) => m[2] ?? m[3]).join(' ');
  return CHROME_RE.test(named);
}

/** Index just after the element's matching close tag, or -1 when it is never closed. */
function closeOf(html, name, from) {
  const re = new RegExp(`<(/?)${name}\\b[^>]*>`, 'gi');
  re.lastIndex = from;
  let depth = 1;
  let m;
  while ((m = re.exec(html))) {
    if (m[1]) { if (--depth === 0) return re.lastIndex; } else if (!/\/\s*>$/.test(m[0])) depth++;
  }
  return -1;
}

/** Removes whole elements (balanced, nesting aware) for which test(name, attrs) is true. */
export function removeElements(html, test) {
  const re = /<([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g;
  let out = '';
  let i = 0;
  let m;
  while ((m = re.exec(html))) {
    const name = m[1].toLowerCase();
    if (VOID.has(name) || /\/\s*$/.test(m[2]) || !test(name, m[2])) continue;
    const end = closeOf(html, name, re.lastIndex);
    if (end < 0) continue; // never closed: keep the content rather than drop the rest of the page
    out += html.slice(i, m.index) + '\n';
    i = end;
    re.lastIndex = end;
  }
  return out + html.slice(i);
}

/**
 * HTML -> the visible text of the page body, without navigation, footers, cookie banners, scripts and styles, so a
 * new menu item or a rotating consent text is not reported as a competitor change. Normalised exactly as the
 * server does it (lines()) and capped at the size the server keeps.
 */
export function pageText(html) {
  let s = String(html ?? '');
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/<(script|style|noscript|svg|template|iframe|head|object)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  s = removeElements(s, isChrome);
  return lines(htmlToText(s)).join('\n').slice(0, LIMITS.maxText);
}

// ---------------------------------------------------------------- polite fetching

/** Why a URL may not be fetched (null when it may). */
export function urlProblem(u) {
  let x;
  try { x = new URL(u); } catch { return 'not a valid URL'; }
  if (x.protocol !== 'https:') return 'not https';
  const h = x.hostname.toLowerCase();
  if (h === 'linkedin.com' || h.endsWith('.linkedin.com') || h === 'lnkd.in') return 'LinkedIn is never fetched';
  if (x.username || x.password) return 'URL carries credentials';
  return null;
}

async function readCapped(r, max) {
  const len = Number(r.headers?.get?.('content-length'));
  if (Number.isFinite(len) && len > max) { try { await r.body?.cancel?.(); } catch { /* ignore */ } return { tooBig: true }; }
  if (!r.body?.getReader) {
    const t = await r.text();
    return Buffer.byteLength(t) > max ? { tooBig: true } : { text: t };
  }
  const reader = r.body.getReader();
  const chunks = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { try { await reader.cancel(); } catch { /* ignore */ } return { tooBig: true }; }
    chunks.push(value);
  }
  return { text: new TextDecoder('utf-8').decode(Buffer.concat(chunks.map((c) => Buffer.from(c)))) };
}

/**
 * A polite fetcher: one request at a time (the caller awaits each), at least gapMs between requests to the same
 * host, our user agent, robots.txt checked per origin (cached), redirects followed by hand and only to https.
 * Inject fetchImpl, sleep and now for tests.
 */
export function politeFetcher({ fetchImpl = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now(), limits = LIMITS } = {}) {
  const lastHit = new Map();
  const robotsCache = new Map();
  let requests = 0;

  async function get(url, accept) {
    const host = new URL(url).host.toLowerCase();
    const last = lastHit.get(host);
    if (last != null) {
      const wait = last + limits.gapMs - now();
      if (wait > 0) await sleep(wait);
    }
    lastHit.set(host, now());
    requests++;
    try {
      const r = await fetchImpl(url, { method: 'GET', redirect: 'manual', headers: { 'user-agent': UA, accept }, signal: AbortSignal.timeout(limits.timeoutMs) });
      return { r };
    } catch (e) {
      const msg = e?.name === 'TimeoutError' || e?.name === 'AbortError' ? `timeout after ${Math.round(limits.timeoutMs / 1000)} s` : `no answer (${e?.cause?.code || e?.message || e})`;
      return { error: scrub(msg).slice(0, 200) };
    } finally {
      lastHit.set(host, now()); // the gap counts from the end of the request
    }
  }

  /** GET with redirects followed by hand (https only, never LinkedIn). checkRobots(url) may veto each hop. */
  async function getFollow(url, { accept, checkRobots }) {
    let cur = url;
    for (let hop = 0; hop <= limits.maxRedirects; hop++) {
      const bad = urlProblem(cur);
      if (bad) return { error: hop ? `redirected to a URL that is ${bad === 'not https' ? 'not https' : `not allowed (${bad})`}` : bad };
      if (checkRobots) {
        const veto = await checkRobots(cur);
        if (veto) return veto;
      }
      const { r, error } = await get(cur, accept);
      if (error) return { error };
      const loc = r.headers?.get?.('location');
      if (r.status >= 300 && r.status < 400 && loc) {
        try { await r.body?.cancel?.(); } catch { /* ignore */ }
        try { cur = new URL(loc, cur).href; } catch { return { error: 'bad redirect location' }; }
        continue;
      }
      return { r, finalUrl: cur };
    }
    return { error: `more than ${limits.maxRedirects} redirects` };
  }

  /** robots.txt for an origin: {robots} (null = no rules) or {error}. Fetched once per origin. */
  function robotsFor(origin) {
    if (!robotsCache.has(origin)) {
      robotsCache.set(origin, (async () => {
        const res = await getFollow(`${origin}/robots.txt`, { accept: 'text/plain,*/*;q=0.5' });
        if (res.error) return { error: `robots.txt could not be read (${res.error})` };
        const { r } = res;
        if (r.status >= 400 && r.status < 500) { try { await r.body?.cancel?.(); } catch { /* ignore */ } return { robots: null }; } // no robots.txt: allowed
        if (r.status !== 200) { try { await r.body?.cancel?.(); } catch { /* ignore */ } return { error: `robots.txt could not be read (HTTP ${r.status})` }; }
        const body = await readCapped(r, limits.maxRobotsBytes).catch(() => ({ error: true }));
        if (body.error) return { error: 'robots.txt could not be read' };
        return { robots: parseRobots(body.tooBig ? '' : body.text) };
      })());
    }
    return robotsCache.get(origin);
  }

  async function checkRobots(url) {
    const u = new URL(url);
    const rb = await robotsFor(u.origin);
    if (rb.error) return { error: rb.error, robots: true };
    if (!robotsAllowed(rb.robots, u.pathname + u.search, ROBOTS_AGENT)) return { error: 'blocked by robots.txt', robots: true };
    return null;
  }

  /** One page: {html} or {error, robots?}. Never throws. */
  async function fetchPage(url) {
    try {
      const res = await getFollow(url, { accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1', checkRobots });
      if (res.error) return res;
      const { r } = res;
      if (r.status !== 200) { try { await r.body?.cancel?.(); } catch { /* ignore */ } return { error: `HTTP ${r.status}` }; }
      const type = (r.headers?.get?.('content-type') || '').toLowerCase();
      if (type && !/text\/html|application\/xhtml\+xml/.test(type)) {
        try { await r.body?.cancel?.(); } catch { /* ignore */ }
        return { error: `not an HTML page (${type.split(';')[0].slice(0, 60)})` };
      }
      const body = await readCapped(r, limits.maxBytes);
      if (body.tooBig) return { error: `page is larger than ${Math.round(limits.maxBytes / 1024 / 1024)} MB` };
      return { html: body.text };
    } catch (e) {
      const msg = e?.name === 'TimeoutError' || e?.name === 'AbortError' ? `timeout after ${Math.round(limits.timeoutMs / 1000)} s` : `fetch failed (${e?.message || e})`;
      return { error: scrub(msg).slice(0, 200) };
    }
  }

  return { fetchPage, robotsFor, get requests() { return requests; } };
}

/**
 * Fetches every page in order, one at a time. Returns [{page_id, text} | {page_id, error, robots?}] plus the line
 * count of each text (for the dry-run output).
 */
export async function watchPages(pages, opts = {}) {
  const f = politeFetcher(opts);
  const out = [];
  for (const p of pages) {
    const id = String(p.id ?? '');
    const r = await f.fetchPage(String(p.url ?? ''));
    if (r.error) { out.push({ page_id: id, error: String(r.error).slice(0, 300), robots: !!r.robots }); continue; }
    const text = pageText(r.html);
    out.push({ page_id: id, text, lines: text ? text.split('\n').length : 0 });
  }
  return { results: out, requests: f.requests };
}

/** Splits snapshots into request bodies: at most `max` per batch and about `maxBytes` of JSON. */
export function batches(snaps, { max = LIMITS.batch, maxBytes = LIMITS.batchBytes } = {}) {
  const out = [];
  let cur = [];
  let bytes = 0;
  for (const s of snaps) {
    const n = Buffer.byteLength(JSON.stringify(s));
    if (cur.length && (cur.length >= max || bytes + n > maxBytes)) { out.push(cur); cur = []; bytes = 0; }
    cur.push(s);
    bytes += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

// ---------------------------------------------------------------- intel calls

function tokenOf(env) {
  const token = (env.ENGINE_TOKEN || '').trim();
  if (!token) return null;
  if (!/^[A-Za-z0-9_-]{16,256}$/.test(token)) throw new Error('ENGINE_TOKEN does not look like an engine token');
  registerSecret(token);
  return token;
}

/** POSTs one action to `intel`. Retries only when no answer came back or the gateway was unavailable. */
export async function callIntel(body, { env = process.env, fetchImpl = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const token = tokenOf(env);
  if (!token) throw new Error('ENGINE_TOKEN is not set');
  const key = env.ENGINE_PUBLISHABLE_KEY || PUBLISHABLE_KEY;
  const url = env.INTEL_FUNCTION_URL || INTEL_FUNCTION_URL;
  let last = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    let r;
    try {
      r = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', apikey: key, authorization: `Bearer ${key}`, 'x-engine-token': token },
        body: JSON.stringify(body), signal: AbortSignal.timeout(120000),
      });
    } catch (e) {
      last = scrub(e?.message || e);
      if (attempt < 3) { await sleep(attempt * 5000); continue; }
      break;
    }
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    if (r.ok && json) return json;
    last = r.ok ? 'answer was not JSON' : `HTTP ${r.status}: ${scrub(json?.error || text).slice(0, 300)}`;
    if ([502, 503, 504].includes(r.status) && attempt < 3) { await sleep(attempt * 5000); continue; }
    break;
  }
  throw new Error(`intel ${body.action} failed (${last})`);
}

// ---------------------------------------------------------------- main

const COUNT_KEYS = ['baseline', 'unchanged', 'changed', 'errors', 'skipped'];

/** The printed summary: counts only (public Action logs). Exported for the test. */
export function summarise({ pages, results, sent, batchCount, dryRun, requests }) {
  const s = {
    ok: true,
    dry_run: !!dryRun,
    pages,
    fetch: {
      ok: results.filter((r) => !r.error).length,
      failed: results.filter((r) => r.error && !r.robots).length,
      robots_blocked: results.filter((r) => r.robots).length,
      requests,
    },
  };
  if (!dryRun) {
    s.batches = batchCount;
    for (const k of COUNT_KEYS) s[k] = sent[k] || 0;
  } else {
    // by position in the list given; no URLs, no text
    s.line_counts = results.map((r, i) => (r.error ? { n: i + 1, error: r.error } : { n: i + 1, lines: r.lines }));
  }
  return s;
}

export async function main(argv, { env = process.env, fetchImpl = globalThis.fetch, stdout = process.stdout, stderr = process.stderr,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now(), limits = LIMITS } = {}) {
  const opts = parseArgs(argv);
  const token = tokenOf(env);
  const print = (o) => stdout.write(scrub(JSON.stringify(o, null, 1)) + '\n');

  if (!opts.dryRun && !token) {
    stderr.write('::warning::ENGINE_TOKEN is not set, so competitor pages were not checked (create a publisher token, see marketing/engine/README.md).\n');
    const s = { ok: true, skipped: 'ENGINE_TOKEN not set', pages: 0 };
    print(s);
    return s;
  }

  let pages;
  if (opts.urls.length) pages = opts.urls.map((url, i) => ({ id: `url-${i + 1}`, url }));
  else if (opts.list) pages = JSON.parse(fs.readFileSync(opts.list, 'utf8')).pages || [];
  else if (token) pages = (await callIntel({ action: 'watch_list' }, { env, fetchImpl, sleep })).pages || [];
  else throw new Error('--dry-run needs --url or --list when ENGINE_TOKEN is not set');
  if (!Array.isArray(pages)) throw new Error('the watch list is not a list of pages');

  const { results, requests } = await watchPages(pages, { fetchImpl, sleep, now, limits });
  const snapshots = results.map((r) => (r.error ? { page_id: r.page_id, error: r.error } : { page_id: r.page_id, text: r.text }));
  if (opts.out) fs.writeFileSync(opts.out, JSON.stringify({ action: 'snapshots', snapshots }, null, 1) + '\n', { mode: 0o600 });

  const sent = {};
  const groups = opts.dryRun ? [] : batches(snapshots, { max: limits.batch, maxBytes: limits.batchBytes });
  for (const g of groups) {
    const res = await callIntel({ action: 'snapshots', snapshots: g }, { env, fetchImpl, sleep });
    for (const k of COUNT_KEYS) sent[k] = (sent[k] || 0) + (Number(res?.[k]) || 0);
  }
  const s = summarise({ pages: pages.length, results, sent, batchCount: groups.length, dryRun: opts.dryRun, requests });
  print(s);
  return s;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then(() => process.exit(0), (err) => {
    process.stdout.write(JSON.stringify({ ok: false, error: scrub(err?.message || String(err)) }) + '\n');
    process.exit(1);
  });
}
