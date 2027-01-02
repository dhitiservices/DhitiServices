#!/usr/bin/env node
// Module 2 (Website & SEO weekly report) collector CLI. Runs in the read-only GitHub Action
// (.github/workflows/site-report.yml) and can be run by hand:
//
//   node src/site/collect.js [--dry-run] [--report] [--base https://www.dhitiservices.com] [--out body.json]
//                            [--state state.json] [--trigger schedule|manual] [--max-pages 300] [--canonical <origin>]
//                            [--days 16]   (16 to 90: also fetch older daily totals, to fill a gap after a pause)
//
// Collectors: crawl checks + uptime (crawl.js), PageSpeed Insights (psi.js), Search Console + GA4 (google.js).
// Each runs isolated: one failing is recorded as that source's error and never stops the others. On Mondays (IST)
// or with --report the weekly report is built (report.js). The ingest body is POSTed to the `site` edge function
// unless --dry-run. Prints ONE short JSON summary on stdout (never a secret, never an analytics number: the repo and
// its Action logs are public).
// Exit 0 when the run completed (sources may be not_connected or error); 1 on a crash or a failed ingest.
//
// Env: ENGINE_TOKEN (publisher or session engine token; required unless --dry-run), SITE_FUNCTION_URL (optional),
//      ENGINE_PUBLISHABLE_KEY (optional override of the public key), GOOGLE_SA_JSON, GSC_PROPERTY, GA4_PROPERTY_ID,
//      PSI_API_KEY (optional), PSI_PATHS (optional, comma separated paths), GITHUB_EVENT_NAME (sets the trigger).
import fs from 'node:fs';
import { CANONICAL_ORIGIN, istDate, isMondayIST, source, scrub, registerSecret } from './common.js';
import { crawl, uptime } from './crawl.js';
import { psi, DEFAULT_PSI_PATHS } from './psi.js';
import { collectGoogle, collectIndexingWithEnv, DAILY_DAYS, MAX_DAYS } from './google.js';
import { buildReport, lastWeekStart } from './report.js';

export const SITE_FUNCTION_URL = 'https://yexxrcgxhwsopssfyylo.supabase.co/functions/v1/site';
// Supabase publishable key: public by design (sent as apikey / Authorization for the API gateway).
export const PUBLISHABLE_KEY = 'sb_publishable_eggopcLFltAS1Q3nTmGecQ_dUMTCIhR';

export function parseArgs(argv) {
  const o = { dryRun: false, report: false, base: CANONICAL_ORIGIN, canonical: CANONICAL_ORIGIN, out: null, state: null, trigger: null, maxPages: 300, today: null, days: DAILY_DAYS };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => { const v = argv[++i]; if (v == null || v.startsWith('--')) throw new Error(`${a} needs a value`); return v; };
    if (a === '--dry-run') o.dryRun = true;
    else if (a === '--report') o.report = true;
    else if (a === '--base') o.base = val();
    else if (a === '--canonical') o.canonical = val(); // the public origin the pages declare (default the live site)
    else if (a === '--out') o.out = val();
    else if (a === '--state') o.state = val();
    else if (a === '--trigger') o.trigger = val();
    else if (a === '--max-pages') o.maxPages = Number(val());
    else if (a === '--days') o.days = Number(val());
    else if (a === '--today') o.today = val(); // tests only
    else throw new Error(`unknown option ${a}`);
  }
  try { o.base = new URL(o.base).origin; } catch { throw new Error(`--base must be a URL, got ${o.base}`); }
  try { o.canonical = new URL(o.canonical).origin; } catch { throw new Error(`--canonical must be a URL, got ${o.canonical}`); }
  if (o.trigger && !['schedule', 'manual'].includes(o.trigger)) throw new Error('--trigger must be schedule or manual');
  if (!(o.maxPages > 0)) throw new Error('--max-pages must be a positive number');
  if (!Number.isInteger(o.days) || o.days < DAILY_DAYS || o.days > MAX_DAYS) throw new Error(`--days must be a whole number from ${DAILY_DAYS} to ${MAX_DAYS}`);
  return o;
}

/**
 * metrics_daily is unique on (day, source, metric, dimension) and the site function upserts in batches, so two rows
 * with the same key in one body fail the whole ingest ("ON CONFLICT DO UPDATE command cannot affect row a second
 * time"). This keeps one row per key exactly as the server will store it (dimension cut to 500 characters, as the
 * site function does): the last row wins, in the position of the first. Returns {metrics, dropped}.
 */
export function dedupeMetrics(metrics) {
  const byKey = new Map();
  const list = Array.isArray(metrics) ? metrics : [];
  for (const m of list) {
    const dimension = String(m?.dimension ?? '').slice(0, 500);
    byKey.set(`${m?.day}\u0000${m?.source}\u0000${m?.metric}\u0000${dimension}`, { ...m, dimension });
  }
  const out = [...byKey.values()];
  return { metrics: out, dropped: list.length - out.length };
}

/** Runs fn; a throw becomes {source: error} so one collector can never stop the others. */
async function isolated(name, fn, empty) {
  try {
    return await fn();
  } catch (e) {
    return { ...empty, source: source('error', `${name} crashed: ${scrub(e?.message || e)}`) };
  }
}

/** Collects everything and builds the ingest body. Exported for tests (inject fetchImpl, env, now). */
export async function collect(opts, { env = process.env, fetchImpl = globalThis.fetch, now = new Date() } = {}) {
  const startedAt = now.toISOString();
  const day = opts.today || istDate(now);
  const reportDue = opts.report || (opts.today ? new Date(`${opts.today}T00:00:00Z`).getUTCDay() === 1 : isMondayIST(now));
  const weekStart = reportDue ? lastWeekStart(day) : null;
  const trigger = opts.trigger || (env.GITHUB_EVENT_NAME === 'workflow_dispatch' ? 'manual' : 'schedule');

  const [crawlRes, uptimeRes, googleRes] = await Promise.all([
    isolated('crawl', () => crawl({ base: opts.base, canonicalOrigin: opts.canonical, fetchImpl, maxPages: opts.maxPages, day }), { issues: [], checked: { check_keys: [], urls: [] }, metrics: [], pages_checked: 0 }),
    isolated('uptime', () => uptime({ base: opts.base, fetchImpl, day }), { metrics: [], results: [] }),
    isolated('google', () => collectGoogle({ env, today: day, fetchImpl, weekStart, days: opts.days }), {}),
  ]);
  const gsc = googleRes.gsc || { source: googleRes.source || source('error', 'Google collector failed'), metrics: [], topPages: [] };
  const ga4 = googleRes.ga4 || { source: googleRes.source || source('error', 'Google collector failed'), metrics: [] };

  // PSI: home + the top 3 pages from Search Console when known, else the key pages.
  let psiPaths = (env.PSI_PATHS || '').split(',').map((s) => s.trim()).filter((s) => s.startsWith('/'));
  if (!psiPaths.length) {
    const fromGsc = (gsc.topPages || []).map((p) => p.page).filter((p) => typeof p === 'string' && p.startsWith('/') && p !== '/' && !p.includes('?') && !p.includes('#'));
    psiPaths = fromGsc.length >= 3 ? ['/', ...fromGsc.slice(0, 3)] : DEFAULT_PSI_PATHS;
  }
  const psiRes = await isolated('psi', () => psi({ base: opts.base, paths: psiPaths, apiKey: env.PSI_API_KEY, fetchImpl, day }), { metrics: [], results: [] });

  // Indexing: Google's URL Inspection for every sitemap page the crawl read with HTTP 200 (public form), plus the
  // sitemaps Search Console knows. Same read-only key; stored as gsc rows. Its status goes into the run notes, so
  // the existing five sources (and the weekly report) are unchanged.
  const indexUrls = (crawlRes.pages || []).filter((p) => p.status === 200).map((p) => p.url);
  const indexRes = (env.GOOGLE_SA_JSON || '').trim()
    ? await isolated('indexing', () => collectIndexingWithEnv({ env, urls: indexUrls, today: day, fetchImpl }), { metrics: [] })
    : { source: source('not_connected', 'GOOGLE_SA_JSON secret is not set'), metrics: [] };

  const sources = { gsc: gsc.source, ga4: ga4.source, psi: psiRes.source, crawl: crawlRes.source, uptime: uptimeRes.source };
  // One row per (day, source, metric, dimension): a duplicate key would make the whole ingest fail.
  const { metrics, dropped: duplicateMetrics } = dedupeMetrics([...(gsc.metrics || []), ...(ga4.metrics || []), ...(psiRes.metrics || []),
    ...(crawlRes.metrics || []), ...(uptimeRes.metrics || []), ...(indexRes.metrics || [])]);
  // When the crawl did not complete, send no checked lists so the server marks nothing as fixed.
  const crawlOk = crawlRes.source?.status === 'ok';
  const issues = crawlOk ? crawlRes.issues : [];
  const checked = crawlOk ? crawlRes.checked : { check_keys: [], urls: [] };
  const ok = Object.values(sources).every((s) => s.status !== 'error');

  let state = null;
  if (opts.state && fs.existsSync(opts.state)) {
    try { state = JSON.parse(fs.readFileSync(opts.state, 'utf8')); } catch { state = null; }
  }
  // Keep the daily key-page uptime checks (3 weeks) so the weekly report can show the week's uptime.
  if (uptimeRes.source?.status === 'ok' && uptimeRes.results?.length) {
    const entry = { day, up: uptimeRes.results.filter((r) => r.status === 200).length, total: uptimeRes.results.length };
    state = { ...(state || {}), uptime_log: [...(state?.uptime_log || []).filter((e) => e.day !== day), entry].sort((a, b) => a.day.localeCompare(b.day)).slice(-21) };
  }
  let report = null;
  let nextState = state;
  if (reportDue) {
    const built = buildReport({ today: day, sources, gsc, ga4, metrics, issues, checked, uptime: uptimeRes, state, now });
    report = { week_start: built.week_start, data: built.data };
    nextState = built.state;
  }
  nextState = { ...(nextState || {}), last_run: { day, started_at: startedAt, ok, sources: Object.fromEntries(Object.entries(sources).map(([k, s]) => [k, s.status])) } };

  const notes = [`base ${opts.base}`, reportDue ? `weekly report for ${weekStart}` : null, opts.dryRun ? 'dry run' : null,
    `indexing ${indexRes.source?.status || 'error'}: ${indexRes.source?.detail || 'no detail'}`,
    duplicateMetrics ? `${duplicateMetrics} duplicate metric rows dropped` : null].filter(Boolean).join('; ');
  const body = {
    action: 'ingest',
    run: { started_at: startedAt, ok, trigger, sources, pages_checked: crawlRes.pages_checked || 0, notes },
    metrics,
    issues,
    checked,
    ...(report ? { report } : {}),
  };
  return { body, state: nextState, day, crawl: crawlRes, uptime: uptimeRes, psi: psiRes };
}

/** POSTs the ingest body. Retries only when no answer came back or the gateway was unavailable. */
export async function ingest(body, { env = process.env, fetchImpl = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const token = (env.ENGINE_TOKEN || '').trim();
  if (!token) throw new Error('ENGINE_TOKEN is not set (use --dry-run to collect without sending)');
  if (!/^[A-Za-z0-9_-]{16,256}$/.test(token)) throw new Error('ENGINE_TOKEN does not look like an engine token');
  registerSecret(token);
  const key = env.ENGINE_PUBLISHABLE_KEY || PUBLISHABLE_KEY;
  const url = env.SITE_FUNCTION_URL || SITE_FUNCTION_URL;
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
    if (r.ok) return json ?? {};
    last = `HTTP ${r.status}: ${scrub(json?.error || text).slice(0, 300)}`;
    if ([502, 503, 504].includes(r.status) && attempt < 3) { await sleep(attempt * 5000); continue; }
    break;
  }
  throw new Error(`ingest failed (${last})`);
}

export function summarise(result, extra = {}) {
  const { body } = result;
  const sev = { high: 0, medium: 0, low: 0 };
  for (const i of body.issues) sev[i.severity]++;
  return {
    ok: true,
    day: result.day,
    trigger: body.run.trigger,
    run_ok: body.run.ok,
    sources: body.run.sources,
    pages_checked: body.run.pages_checked,
    metrics: body.metrics.length,
    issues: { total: body.issues.length, ...sev },
    checked: { check_keys: body.checked.check_keys.length, urls: body.checked.urls.length },
    // The repo is public, so Action logs are public: never print analytics numbers here (they live only in Supabase).
    report: body.report ? { week_start: body.report.week_start, nothing_material: body.report.data.nothing_material === true } : null,
    ...extra,
  };
}

export async function main(argv, { env = process.env, fetchImpl = globalThis.fetch, stdout = process.stdout, now = new Date() } = {}) {
  const opts = parseArgs(argv);
  for (const k of ['ENGINE_TOKEN', 'PSI_API_KEY']) registerSecret(env[k]);
  const result = await collect(opts, { env, fetchImpl, now });
  if (opts.out) fs.writeFileSync(opts.out, JSON.stringify(result.body, null, 1) + '\n', { mode: 0o600 });
  let ingested = null;
  if (!opts.dryRun) ingested = await ingest(result.body, { env, fetchImpl });
  if (opts.state) fs.writeFileSync(opts.state, JSON.stringify(result.state, null, 1) + '\n');
  const summary = summarise(result, { dry_run: opts.dryRun, base: opts.base, ingest: ingested });
  stdout.write(scrub(JSON.stringify(summary, null, 1)) + '\n');
  return summary;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then(() => process.exit(0), (err) => {
    process.stdout.write(JSON.stringify({ ok: false, error: scrub(err?.message || String(err)) }) + '\n');
    process.exit(1);
  });
}
