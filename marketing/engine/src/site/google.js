// Module 2 (Website & SEO weekly report): Google Search Console and GA4 through a service account (read-only).
// Auth is a self-signed RS256 JWT (node:crypto) exchanged for an OAuth access token with the two read-only scopes.
// The key comes only from the GOOGLE_SA_JSON environment variable (a GitHub secret); it is never logged or written.
// No rows from Google means no metric: a missing day is never filled in with a guess.
import crypto from 'node:crypto';
import { source, scrub, registerSecret, addDays } from './common.js';

export const SCOPES = ['https://www.googleapis.com/auth/webmasters.readonly', 'https://www.googleapis.com/auth/analytics.readonly'];
export const DEFAULT_GSC_PROPERTY = 'sc-domain:dhitiservices.com';
const TOKEN_URI = 'https://oauth2.googleapis.com/token';
const GSC_API = 'https://searchconsole.googleapis.com/webmasters/v3/sites';
const GA4_API = 'https://analyticsdata.googleapis.com/v1beta/properties';
export const DAILY_DAYS = 16; // two full weeks plus slack, so the weekly report can compare week on week
export const MAX_DAYS = 90; // --days: fill a gap after the report was paused. Saving again overwrites the same day, so it is safe to repeat.
export const TOP_N = 250;

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** Parses GOOGLE_SA_JSON. Throws a plain message (never the content) when it is not a service-account key. */
export function parseServiceAccount(raw) {
  let sa;
  try { sa = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { throw new Error('GOOGLE_SA_JSON is not valid JSON (paste the whole key file into the secret)'); }
  if (!sa || sa.type !== 'service_account' || !sa.client_email || !/PRIVATE KEY/.test(sa.private_key || '')) {
    throw new Error('GOOGLE_SA_JSON is not a service-account key file (it needs type, client_email and private_key)');
  }
  registerSecret(sa.private_key);
  if (sa.private_key_id) registerSecret(sa.private_key_id);
  return { client_email: sa.client_email, private_key: sa.private_key, token_uri: sa.token_uri || TOKEN_URI };
}

/** Builds and signs the JWT assertion (RFC 7523) for Google's token endpoint. */
export function buildJwt(sa, { scopes = SCOPES, now = Date.now() } = {}) {
  const iat = Math.floor(now / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: scopes.join(' '), aud: sa.token_uri || TOKEN_URI, iat, exp: iat + 3600 }));
  const signature = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${claims}`), sa.private_key);
  return `${header}.${claims}.${b64url(signature)}`;
}

export async function getAccessToken(sa, { fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
  const assertion = buildJwt(sa, { now });
  const r = await fetchImpl(sa.token_uri || TOKEN_URI, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
    signal: AbortSignal.timeout(30000),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.access_token) {
    const why = body.error_description || body.error || `HTTP ${r.status}`;
    throw new Error(`Google refused the service-account key (${scrub(why).slice(0, 150)}); the key may be deleted or disabled, create a new one`);
  }
  registerSecret(body.access_token);
  return body.access_token;
}

/** Turns a Google API error into a plain sentence for the owner. */
export function explainGoogleError(api, status, body, target) {
  const msg = scrub(body?.error?.message || '').slice(0, 200);
  const name = api === 'gsc' ? 'Search Console' : 'Google Analytics Data';
  if (/has not been used in project|is disabled|SERVICE_DISABLED|API has not been enabled/i.test(msg) || body?.error?.details?.some?.((d) => d.reason === 'SERVICE_DISABLED')) {
    return `the ${name} API is not enabled in the Google Cloud project (enable it, then wait a few minutes)`;
  }
  if (status === 403) {
    return api === 'gsc'
      ? `the service account has no access to the Search Console property ${target} (add its email as a Restricted user)`
      : `the service account has no access to GA4 property ${target} (add its email as a Viewer)`;
  }
  if (status === 404) return api === 'gsc' ? `Search Console property ${target} was not found (check GSC_PROPERTY)` : `GA4 property ${target} was not found (check GA4_PROPERTY_ID)`;
  if (status === 401) return 'Google did not accept the access token';
  if (status === 429) return `the ${name} API quota was exceeded`;
  return `the ${name} API answered ${status}${msg ? `: ${msg}` : ''}`;
}

class ApiError extends Error {
  constructor(status, body, message) { super(message); this.status = status; this.body = body; }
}

async function postJson(url, token, body, fetchImpl) {
  const r = await fetchImpl(url, {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(60000),
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, json, `HTTP ${r.status}`);
  return json;
}

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
// metrics_daily.dimension is capped at 500 characters and (day, source, metric, dimension) is unique, so every
// dimension is cut here once and rows that end up with the same value are merged before they are stored.
export const DIM_MAX = 500;
const dimOf = (v) => String(v ?? '').slice(0, DIM_MAX);

/**
 * The stored dimension for a Search Console page URL. A page on the site's own host becomes its path plus query;
 * the #fragment is always dropped (GSC lists e.g. /blog/x/#faq separately for rich results, but it is the same
 * page), so http/https and fragment variants of one page share one dimension.
 */
export function gscPageDimension(raw, siteHost = 'www.dhitiservices.com') {
  const s = String(raw ?? '');
  let u;
  try { u = new URL(s); } catch { return dimOf(s); }
  if (u.hostname === siteHost) return dimOf(u.pathname + u.search);
  u.hash = '';
  return dimOf(u.href);
}

/**
 * Merges Search Console rows that share a stored dimension (dimOf(row) after normalisation): clicks and impressions
 * are summed, ctr is clicks / impressions (0 without impressions) and position is the impression-weighted average
 * (a plain mean when there are no impressions), which is how Search Console itself aggregates them. Returns
 * [{dimension, clicks, impressions, ctr, position}] by clicks, highest first (ties keep Google's order).
 */
export function mergeGscRows(rows, dimensionOf = (r) => dimOf(r.keys?.[0])) {
  const by = new Map();
  for (const r of rows || []) {
    const dimension = dimensionOf(r);
    let a = by.get(dimension);
    if (!a) by.set(dimension, (a = { dimension, clicks: 0, impressions: 0, posW: 0, posImpr: 0, posSum: 0, posN: 0 }));
    const clicks = Number(r.clicks);
    const impressions = Number(r.impressions);
    const position = Number(r.position);
    if (Number.isFinite(clicks)) a.clicks += clicks;
    if (Number.isFinite(impressions)) a.impressions += impressions;
    if (Number.isFinite(position)) {
      a.posSum += position; a.posN++;
      if (Number.isFinite(impressions) && impressions > 0) { a.posW += position * impressions; a.posImpr += impressions; }
    }
  }
  return [...by.values()].map((a) => ({
    dimension: a.dimension,
    clicks: a.clicks,
    impressions: a.impressions,
    ctr: a.impressions > 0 ? round(a.clicks / a.impressions, 4) : 0,
    position: a.posImpr > 0 ? round(a.posW / a.posImpr, 2) : a.posN ? round(a.posSum / a.posN, 2) : null,
  })).sort((x, y) => y.clicks - x.clicks);
}

/** Sums GA4 rows ([{dimension, metric, value}]) that share a (metric, dimension), keeping first-seen order. */
function sumByDimension(rows) {
  const by = new Map();
  for (const r of rows) {
    const k = `${r.metric}\u0000${r.dimension}`;
    const prev = by.get(k);
    if (prev) prev.value += r.value; else by.set(k, { ...r });
  }
  return [...by.values()];
}

/**
 * Search Console: daily totals for the last DAILY_DAYS days, then the top pages and queries for the latest 7 days
 * that have data (GSC lags about 2 to 3 days). Returns {source, metrics, topPages, window}.
 */
export async function collectGsc({ token, property = DEFAULT_GSC_PROPERTY, today, fetchImpl = globalThis.fetch, siteHost = 'www.dhitiservices.com', weekly = false, days: back = DAILY_DAYS }) {
  const url = `${GSC_API}/${encodeURIComponent(property)}/searchAnalytics/query`;
  const metrics = [];
  try {
    const daily = await postJson(url, token, { startDate: addDays(today, -back), endDate: addDays(today, -1), dimensions: ['date'], rowLimit: 1000 }, fetchImpl);
    const rows = (daily.rows || []).filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.keys?.[0]));
    for (const r of rows) {
      const day = r.keys[0];
      metrics.push({ day, source: 'gsc', metric: 'clicks', dimension: '', value: r.clicks });
      metrics.push({ day, source: 'gsc', metric: 'impressions', dimension: '', value: r.impressions });
      metrics.push({ day, source: 'gsc', metric: 'ctr', dimension: '', value: round(r.ctr, 4) });
      metrics.push({ day, source: 'gsc', metric: 'position', dimension: '', value: round(r.position, 2) });
    }
    if (!rows.length) return { source: source('ok', `Search Console returned no rows for the last ${back} days (no search data yet)`), metrics, topPages: [], window: null, weeks: null };
    const end = rows.map((r) => r.keys[0]).sort().at(-1);
    const window = { start: addDays(end, -6), end };
    const top = async (dim) => (await postJson(url, token, { startDate: window.start, endDate: window.end, dimensions: [dim], rowLimit: TOP_N }, fetchImpl)).rows || [];
    const [pages, queries] = [await top('page'), await top('query')];
    // Several GSC rows can map to one stored dimension (fragment or http/https variants of a page, values that only
    // differ past 500 characters); they are merged so each (day, metric, dimension) is sent once.
    const pageRows = mergeGscRows(pages, (r) => gscPageDimension(r.keys?.[0], siteHost));
    const queryRows = mergeGscRows(queries);
    const topPages = pageRows.map((r) => ({ page: r.dimension, clicks: r.clicks, impressions: r.impressions }));
    for (const [prefix, merged] of [['page', pageRows], ['query', queryRows]]) {
      for (const r of merged) {
        for (const k of ['clicks', 'impressions', 'ctr', 'position']) {
          if (Number.isFinite(r[k])) metrics.push({ day: end, source: 'gsc', metric: `${prefix}_${k}_7d`, dimension: r.dimension, value: r[k] });
        }
      }
    }
    // Weekly totals exactly as Search Console aggregates them (no dimensions), for this window and the one before.
    let weeks = null;
    if (weekly) {
      const total = async (start, stop) => {
        const row = (await postJson(url, token, { startDate: start, endDate: stop, rowLimit: 1 }, fetchImpl)).rows?.[0];
        if (!row) return null;
        const t = { start, end: stop, clicks: row.clicks, impressions: row.impressions, ctr: round(row.ctr, 4), position: round(row.position, 2) };
        for (const k of ['clicks', 'impressions', 'ctr', 'position']) metrics.push({ day: stop, source: 'gsc', metric: `${k}_7d`, dimension: '', value: t[k] });
        return t;
      };
      weeks = { cur: await total(window.start, window.end), prev: await total(addDays(window.start, -7), addDays(window.start, -1)) };
    }
    return { source: source('ok', `${rows.length} days of data up to ${end}; top ${pageRows.length} pages and ${queryRows.length} queries for ${window.start} to ${window.end}`), metrics, topPages, window, weeks };
  } catch (e) {
    if (e instanceof ApiError) return { source: source('error', explainGoogleError('gsc', e.status, e.body, property)), metrics: [], topPages: [], window: null, weeks: null };
    return { source: source('error', `Search Console request failed: ${scrub(e?.message || e)}`), metrics: [], topPages: [], window: null, weeks: null };
  }
}

const GA4_DAILY = ['sessions', 'totalUsers', 'engagedSessions'];
// 7-day sessions breakdowns: [metric name, GA4 dimension, row limit]. Same window as the landing-page report.
export const GA4_BREAKDOWNS = [['country_sessions_7d', 'country', 25], ['channel_sessions_7d', 'sessionDefaultChannelGroup', 15]];
const snake = { sessions: 'sessions', totalUsers: 'total_users', engagedSessions: 'engaged_sessions', keyEvents: 'key_events', conversions: 'key_events' };

/**
 * GA4 Data API: daily sessions, users, engaged sessions and key events for the last DAILY_DAYS days (ending
 * yesterday), and the top landing pages, countries and channels (sessionDefaultChannelGroup) for the last 7 days.
 * GA4 renamed "conversions" to "keyEvents" in 2024; keyEvents is tried first, then conversions. Both are stored as
 * key_events.
 */
export async function collectGa4({ token, propertyId, today, fetchImpl = globalThis.fetch, weekStart = null, days: back = DAILY_DAYS }) {
  const url = `${GA4_API}/${propertyId}:runReport`;
  const metrics = [];
  const end = addDays(today, -1);
  try {
    let eventMetric = 'keyEvents';
    const run = (body) => postJson(url, token, body, fetchImpl);
    const dailyBody = (em) => ({ dateRanges: [{ startDate: addDays(today, -back), endDate: end }], dimensions: [{ name: 'date' }],
      metrics: [...GA4_DAILY, em].map((name) => ({ name })), limit: 100, keepEmptyRows: false });
    let daily;
    try {
      daily = await run(dailyBody(eventMetric));
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 400) throw e;
      eventMetric = 'conversions';
      daily = await run(dailyBody(eventMetric));
    }
    const names = (daily.metricHeaders || []).map((h) => h.name);
    for (const r of daily.rows || []) {
      const d = r.dimensionValues?.[0]?.value || '';
      if (!/^\d{8}$/.test(d)) continue;
      const day = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
      r.metricValues.forEach((mv, i) => {
        const v = Number(mv.value);
        if (snake[names[i]] && Number.isFinite(v)) metrics.push({ day, source: 'ga4', metric: snake[names[i]], dimension: '', value: v });
      });
    }
    const days = new Set(metrics.map((m) => m.day)).size;
    const landing = await run({ dateRanges: [{ startDate: addDays(end, -6), endDate: end }], dimensions: [{ name: 'landingPage' }],
      metrics: ['sessions', 'engagedSessions', eventMetric].map((name) => ({ name })), orderBys: [{ metric: { metricName: 'sessions' }, desc: true }], limit: 25 });
    const lnames = (landing.metricHeaders || []).map((h) => h.name);
    // Landing pages that share a stored dimension (an empty value is GA4's "(not set)"; values cut at 500
    // characters) are summed, so each (metric, page) is sent once.
    const landingRows = [];
    const landingPages = new Set();
    for (const r of landing.rows || []) {
      const page = dimOf(r.dimensionValues?.[0]?.value) || '(not set)';
      landingPages.add(page);
      (r.metricValues || []).forEach((mv, i) => {
        const v = Number(mv.value);
        if (snake[lnames[i]] && Number.isFinite(v)) landingRows.push({ day: end, source: 'ga4', metric: `landing_${snake[lnames[i]]}_7d`, dimension: page, value: v });
      });
    }
    metrics.push(...sumByDimension(landingRows));
    const pages = landingPages.size;
    // Weekly totals (users are de-duplicated by GA4 over the week, so they are not a sum of daily users).
    let weeks = null;
    if (weekStart) {
      const total = async (start, stop) => {
        const res = await run({ dateRanges: [{ startDate: start, endDate: stop }], metrics: [...GA4_DAILY, eventMetric].map((name) => ({ name })) });
        const row = res.rows?.[0];
        if (!row) return null;
        const hn = (res.metricHeaders || []).map((h) => h.name);
        const t = { start, end: stop };
        row.metricValues.forEach((mv, i) => { if (snake[hn[i]] && Number.isFinite(Number(mv.value))) t[snake[hn[i]]] = Number(mv.value); });
        for (const k of ['sessions', 'total_users', 'engaged_sessions', 'key_events']) if (k in t) metrics.push({ day: stop, source: 'ga4', metric: `${k}_7d`, dimension: '', value: t[k] });
        return t;
      };
      weeks = { cur: await total(weekStart, addDays(weekStart, 6)), prev: await total(addDays(weekStart, -7), addDays(weekStart, -1)) };
    }
    // Sessions by country and by channel for the same 7 days (the dashboard's Website page reads these rows). These
    // run last and on their own: a refused breakdown drops only its own rows, so the daily and weekly numbers above
    // (complete measured numbers in their own right) are kept, and the detail says which breakdown is missing.
    const done = [];
    const missing = [];
    for (const [metric, dimension, limit] of GA4_BREAKDOWNS) {
      const label = metric.startsWith('country') ? 'country' : 'channel';
      try {
        const res = await run({ dateRanges: [{ startDate: addDays(end, -6), endDate: end }], dimensions: [{ name: dimension }],
          metrics: [{ name: 'sessions' }], orderBys: [{ metric: { metricName: 'sessions' }, desc: true }], limit });
        const rows = [];
        for (const r of res.rows || []) {
          const dim = dimOf(r.dimensionValues?.[0]?.value);
          const v = Number(r.metricValues?.[0]?.value);
          if (!dim || !Number.isFinite(v)) continue;
          rows.push({ day: end, source: 'ga4', metric, dimension: dim, value: v });
        }
        metrics.push(...sumByDimension(rows));
        done.push(label);
      } catch (e) {
        missing.push(`${label} (${breakdownReason(e, propertyId)})`);
      }
    }
    // Lead magnet downloads (playbook/blog-writing.md section 11, site-report.md): GA4's own file_download events
    // (enhanced measurement) for the /resources/<slug>.pdf files, per file, for the same 7 days. Only a file path and
    // a count are stored, never anything about the person. A refused report drops only these rows.
    let downloads = '';
    try {
      const res = await run({ dateRanges: [{ startDate: addDays(end, -6), endDate: end }], dimensions: [{ name: 'linkUrl' }], metrics: [{ name: 'eventCount' }],
        dimensionFilter: { andGroup: { expressions: [
          { filter: { fieldName: 'eventName', stringFilter: { matchType: 'EXACT', value: 'file_download' } } },
          { filter: { fieldName: 'linkUrl', stringFilter: { matchType: 'CONTAINS', value: '/resources/' } } },
        ] } },
        orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }], limit: 100 });
      const rows = [];
      for (const r of res.rows || []) {
        const file = leadMagnetFile(r.dimensionValues?.[0]?.value);
        const v = Number(r.metricValues?.[0]?.value);
        if (file && Number.isFinite(v)) rows.push({ day: end, source: 'ga4', metric: 'lead_magnet_downloads_7d', dimension: file, value: v });
      }
      metrics.push(...sumByDimension(rows));
    } catch (e) {
      downloads = `; lead magnet downloads unavailable (${breakdownReason(e, propertyId)})`;
    }
    // The detail is printed in the public Action log, so the breakdowns are named without counts.
    const extra = done.length ? `, plus sessions by ${done.join(' and by ')},` : '';
    const gap = missing.length ? `; sessions by ${missing.join(' and by ')} unavailable` : '';
    return { source: source('ok', `${days} days with data up to ${end}; ${pages} landing pages${extra} for the last 7 days; key events from "${eventMetric}"${downloads}${gap}`), metrics, weeks };
  } catch (e) {
    if (e instanceof ApiError) return { source: source('error', explainGoogleError('ga4', e.status, e.body, propertyId)), metrics: [], weeks: null };
    return { source: source('error', `GA4 request failed: ${scrub(e?.message || e)}`), metrics: [], weeks: null };
  }
}

/** "/resources/<slug>.pdf" from a GA4 linkUrl (absolute or not, any query or fragment dropped), else ''. */
export function leadMagnetFile(linkUrl) {
  const m = String(linkUrl || '').split(/[?#]/)[0].match(/^(?:https?:\/\/[^/]+)?(\/resources\/[a-z0-9-]+\.pdf)$/i);
  return m ? m[1].toLowerCase() : '';
}

/**
 * Plain reason for a refused breakdown report. The daily report already worked, so the property exists and the
 * service account can read it; the property ID is masked because the detail is printed in the public Action log.
 */
function breakdownReason(e, propertyId) {
  const mask = (t) => (propertyId ? String(t).split(String(propertyId)).join('<property>') : String(t));
  if (!(e instanceof ApiError)) return mask(`request failed: ${scrub(e?.message || e)}`);
  if (e.status === 403 || e.status === 404) {
    const msg = scrub(e.body?.error?.message || '').slice(0, 200);
    return mask(`Google answered ${e.status}${msg ? `: ${msg}` : ''}`);
  }
  return mask(explainGoogleError('ga4', e.status, e.body, '<property>'));
}

const INSPECT_API = 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';
export const INSPECT_MAX = 200; // URL Inspection quota is 2,000 per day and 600 per minute per property

const daysSince = (iso, today) => {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((Date.parse(`${today}T00:00:00Z`) - t) / 86400000));
};

/**
 * Indexing (read-only, the same webmasters.readonly scope): the sitemaps Search Console knows for the property,
 * and Google's URL Inspection result for each page address given (normally the sitemap pages the crawl read).
 * Stores, as source 'gsc' on `today`:
 *   sitemaps_known (count), sitemap_submitted / sitemap_errors / sitemap_warnings / sitemap_downloaded_days_ago
 *   (dimension: the sitemap address), index_inspected, index_indexed, index_not_indexed (counts),
 *   url_indexed (dimension: path, 1 when Google's verdict is PASS, else 0),
 *   url_coverage (dimension: "path | Google's coverage state", value 1),
 *   url_last_crawl_days (dimension: path, days since Google last crawled it; absent when never crawled).
 * Google's own words are stored as they are; nothing is estimated. Returns {source, metrics}. The source detail
 * carries no counts, because it is printed in the public Action log.
 */
export async function collectIndexing({ token, property = DEFAULT_GSC_PROPERTY, urls = [], today, fetchImpl = globalThis.fetch, siteHost = 'www.dhitiservices.com' }) {
  const metrics = [];
  const push = (metric, dimension, value) => { if (Number.isFinite(value)) metrics.push({ day: today, source: 'gsc', metric, dimension: dimOf(dimension), value }); };
  const notes = [];
  try {
    const r = await fetchImpl(`${GSC_API}/${encodeURIComponent(property)}/sitemaps`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new ApiError(r.status, body, `HTTP ${r.status}`);
    const maps = body.sitemap || [];
    push('sitemaps_known', '', maps.length);
    for (const s of maps) {
      const submitted = (s.contents || []).reduce((a, c) => a + (Number(c.submitted) || 0), 0);
      push('sitemap_submitted', s.path, submitted);
      push('sitemap_errors', s.path, Number(s.errors) || 0);
      push('sitemap_warnings', s.path, Number(s.warnings) || 0);
      const d = daysSince(s.lastDownloaded, today);
      if (d != null) push('sitemap_downloaded_days_ago', s.path, d);
    }
    notes.push(maps.length ? 'sitemaps listed' : 'no sitemap is submitted in Search Console');
  } catch (e) {
    notes.push(`sitemaps unavailable (${e instanceof ApiError ? explainGoogleError('gsc', e.status, e.body, property) : scrub(e?.message || e)})`);
  }
  const list = [...new Set(urls.filter((u) => typeof u === 'string' && /^https?:\/\//.test(u)))].slice(0, INSPECT_MAX);
  let inspected = 0;
  let indexed = 0;
  let failed = '';
  for (const url of list) {
    try {
      const res = await postJson(INSPECT_API, token, { inspectionUrl: url, siteUrl: property, languageCode: 'en-US' }, fetchImpl);
      const st = res.inspectionResult?.indexStatusResult || {};
      const path = gscPageDimension(url, siteHost);
      const pass = st.verdict === 'PASS';
      inspected++;
      if (pass) indexed++;
      push('url_indexed', path, pass ? 1 : 0);
      push('url_coverage', `${path} | ${st.coverageState || st.verdict || 'unknown'}`, 1);
      const d = daysSince(st.lastCrawlTime, today);
      if (d != null) push('url_last_crawl_days', path, d);
    } catch (e) {
      failed = e instanceof ApiError ? explainGoogleError('gsc', e.status, e.body, property) : scrub(e?.message || e);
      if (e instanceof ApiError && [401, 403, 429].includes(e.status)) break; // access or quota: stop asking
    }
  }
  if (inspected) {
    push('index_inspected', '', inspected);
    push('index_indexed', '', indexed);
    push('index_not_indexed', '', inspected - indexed);
    notes.push(failed ? `URL inspection done for part of the sitemap pages (stopped: ${failed})` : 'URL inspection done for the sitemap pages');
  } else if (list.length) {
    notes.push(`URL inspection unavailable (${failed || 'no answer'})`);
  } else {
    notes.push('no page addresses to inspect');
  }
  return { source: source(inspected || metrics.length ? 'ok' : 'error', notes.join('; ')), metrics };
}

/** Indexing for the given page addresses with its own access token. Missing key -> not_connected. */
export async function collectIndexingWithEnv({ env = process.env, urls = [], today, fetchImpl = globalThis.fetch } = {}) {
  const raw = (env.GOOGLE_SA_JSON || '').trim();
  if (!raw) return { source: source('not_connected', 'GOOGLE_SA_JSON secret is not set (see marketing/GOOGLE-ACCESS.md)'), metrics: [] };
  const property = (env.GSC_PROPERTY || '').trim() || DEFAULT_GSC_PROPERTY;
  let token;
  try {
    token = await getAccessToken(parseServiceAccount(raw), { fetchImpl });
  } catch (e) {
    return { source: source('error', scrub(e?.message || e)), metrics: [] };
  }
  return collectIndexing({ token, property, urls, today, fetchImpl });
}

/** Both Google sources. Missing configuration -> not_connected with a plain reason; nothing else is attempted. */
export async function collectGoogle({ env = process.env, today, fetchImpl = globalThis.fetch, weekStart = null, days = DAILY_DAYS } = {}) {
  const raw = (env.GOOGLE_SA_JSON || '').trim();
  const property = (env.GSC_PROPERTY || '').trim() || DEFAULT_GSC_PROPERTY;
  const ga4Id = String(env.GA4_PROPERTY_ID || '').trim().replace(/^properties\//, '');
  const nc = (d) => ({ source: source('not_connected', d), metrics: [], weeks: null });
  if (!raw) {
    const d = 'GOOGLE_SA_JSON secret is not set (see marketing/GOOGLE-ACCESS.md)';
    return { gsc: { ...nc(d), topPages: [], window: null }, ga4: nc(d) };
  }
  let token;
  try {
    const sa = parseServiceAccount(raw);
    token = await getAccessToken(sa, { fetchImpl });
  } catch (e) {
    const err = { source: source('error', scrub(e?.message || e)), metrics: [], weeks: null };
    return { gsc: { ...err, topPages: [], window: null }, ga4: err };
  }
  const gsc = await collectGsc({ token, property, today, fetchImpl, weekly: !!weekStart, days });
  let ga4;
  if (!ga4Id) ga4 = nc('GA4_PROPERTY_ID repository variable is not set (see marketing/GOOGLE-ACCESS.md)');
  else if (!/^\d{4,20}$/.test(ga4Id)) ga4 = { source: source('error', 'GA4_PROPERTY_ID must be the numeric property ID (Admin > Property details)'), metrics: [], weeks: null };
  else ga4 = await collectGa4({ token, propertyId: ga4Id, today, fetchImpl, weekStart, days });
  return { gsc, ga4 };
}
