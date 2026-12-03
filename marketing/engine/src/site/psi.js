// Module 2 (Website & SEO weekly report): Google PageSpeed Insights v5 (free; PSI_API_KEY is optional and only
// raises the quota). Lab scores come from Lighthouse run by Google; field values (real Chrome users, CrUX) are stored
// only when Google has them for that exact page. Nothing is estimated: a page or strategy that fails has no metrics.
import { source, scrub, pool, registerSecret } from './common.js';

export const PSI_ENDPOINT = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
export const STRATEGIES = ['mobile', 'desktop'];
export const DEFAULT_PSI_PATHS = ['/', '/services/', '/contact/', '/blog/'];

/** Metrics from one PSI response. Returns [{metric, value}] (scores 0-100, times in ms, CLS unitless). */
export function psiMetrics(json) {
  const lh = json?.lighthouseResult;
  if (!lh || lh.runtimeError?.code && lh.runtimeError.code !== 'NO_ERROR') {
    throw new Error(`Lighthouse could not test the page${lh?.runtimeError?.message ? `: ${lh.runtimeError.message}` : ''}`);
  }
  const out = [];
  const put = (metric, v, f = (x) => x) => { if (Number.isFinite(v)) out.push({ metric, value: f(v) }); };
  const cat = lh.categories || {};
  put('performance', cat.performance?.score, (s) => Math.round(s * 100));
  put('accessibility', cat.accessibility?.score, (s) => Math.round(s * 100));
  put('best_practices', cat['best-practices']?.score, (s) => Math.round(s * 100));
  put('seo', cat.seo?.score, (s) => Math.round(s * 100));
  const a = lh.audits || {};
  put('lcp_ms', a['largest-contentful-paint']?.numericValue, Math.round);
  put('cls', a['cumulative-layout-shift']?.numericValue, (v) => Math.round(v * 1000) / 1000);
  put('tbt_ms', a['total-blocking-time']?.numericValue, Math.round);
  put('fcp_ms', a['first-contentful-paint']?.numericValue, Math.round);
  // Field data (real users) only when it is for this page, not the whole-origin fallback.
  const le = json.loadingExperience;
  if (le?.metrics && !le.origin_fallback) {
    put('field_inp_ms', le.metrics.INTERACTION_TO_NEXT_PAINT?.percentile, Math.round);
    put('field_lcp_ms', le.metrics.LARGEST_CONTENTFUL_PAINT_MS?.percentile, Math.round);
    put('field_cls', le.metrics.CUMULATIVE_LAYOUT_SHIFT_SCORE?.percentile, (v) => v / 100);
  }
  return out;
}

function explain(status, body) {
  const msg = scrub(body?.error?.message || '').slice(0, 200);
  if (status === 429) return 'PageSpeed Insights quota exceeded (add a free PSI_API_KEY to raise it)';
  if (status === 400 && /api key/i.test(msg)) return 'PSI_API_KEY was rejected by Google';
  if (status === 403) return `PageSpeed Insights refused the request (403${msg ? `: ${msg}` : ''})`;
  return `PageSpeed Insights answered ${status}${msg ? `: ${msg}` : ''}`;
}

/**
 * Runs PSI for each path and strategy. opts: base (public https origin), paths, apiKey, fetchImpl, day,
 * concurrency, timeoutMs. Returns {source, metrics, results}.
 */
export async function psi({ base, paths = DEFAULT_PSI_PATHS, apiKey = process.env.PSI_API_KEY, fetchImpl = globalThis.fetch,
  day, concurrency = 2, timeoutMs = 120000 } = {}) {
  let origin;
  try { origin = new URL(base).origin; } catch { return { source: source('error', `bad base URL`), metrics: [], results: [] }; }
  const host = new URL(origin).hostname;
  if (!origin.startsWith('https://') || /^(localhost|127\.|10\.|192\.168\.|0\.0\.0\.0)/.test(host)) {
    return { source: source('not_connected', `PageSpeed Insights can only test the public https site, not ${origin}`), metrics: [], results: [] };
  }
  if (apiKey) registerSecret(apiKey);
  const jobs = paths.flatMap((path) => STRATEGIES.map((strategy) => ({ path, strategy })));
  let quotaHit = false;
  const results = await pool(jobs, concurrency, async ({ path, strategy }) => {
    if (quotaHit) return { path, strategy, error: 'skipped after the quota was exceeded' };
    const q = new URLSearchParams({ url: origin + path, strategy });
    for (const c of ['performance', 'accessibility', 'best-practices', 'seo']) q.append('category', c);
    if (apiKey) q.set('key', apiKey);
    try {
      const r = await fetchImpl(`${PSI_ENDPOINT}?${q}`, { signal: AbortSignal.timeout(timeoutMs) });
      const body = await r.json().catch(() => null);
      if (!r.ok) {
        if (r.status === 429) quotaHit = true;
        return { path, strategy, error: explain(r.status, body) };
      }
      return { path, strategy, metrics: psiMetrics(body) };
    } catch (e) {
      return { path, strategy, error: scrub(e?.name === 'TimeoutError' ? `no answer within ${timeoutMs / 1000} s` : e?.message || String(e)) };
    }
  });
  const metrics = results.flatMap((r) => (r.metrics || []).map((m) => ({ day, source: 'psi', metric: m.metric, dimension: `${r.strategy}:${r.path}`, value: m.value })));
  const failed = results.filter((r) => r.error);
  const done = results.length - failed.length;
  const failText = [...new Set(failed.map((f) => f.error))].slice(0, 3).join('; ');
  const src = done === 0 ? source('error', failText || 'no PageSpeed results')
    : source('ok', `${done} of ${results.length} tests done${failed.length ? `; failed: ${failed.map((f) => `${f.strategy}:${f.path}`).join(', ')} (${failText})` : ''}`);
  return { source: src, metrics, results: results.map((r) => ({ path: r.path, strategy: r.strategy, ok: !r.error, error: r.error || null })) };
}
