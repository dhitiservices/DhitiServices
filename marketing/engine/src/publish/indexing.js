// Indexing after publish (owner step 7). Once a blog post is live, tell search engines about it:
//   1. wait until the post's address answers 200 on the live site (Render deploys main after the publisher's push),
//   2. POST the live addresses to IndexNow (Bing, Yandex and the other IndexNow engines share one endpoint),
//   3. hand the owner a Search Console URL-inspection link per post, where they press "Request indexing"
//      (Google has no API for that button; it does not take IndexNow).
// Indexing is a bonus: nothing here ever fails the publish. Every problem becomes a warning in the result.
// It never pings from a dry run or a test run unless the caller injects its own fetch (the unit tests do).
import { config } from '../config.js';
import { log } from '../log.js';
import { DEFAULT_GSC_PROPERTY } from '../site/google.js';

/**
 * The IndexNow key. Public by design: IndexNow checks that the host serves it at keyLocation, so it is committed
 * as public/<key>.txt (copied to the site root by the build; scripts/verify-site.mjs checks it is in dist).
 */
export const INDEXNOW_KEY = 'a6e6cd44b2f1128d96e52eb38346b67e';
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
/** Wait for the deploy: first check at once, then every 30 s, for at most ~7.5 min (Render usually needs 2-5). */
export const LIVE_ATTEMPTS = 16;
export const LIVE_DELAY_MS = 30_000;

const sleepFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The Search Console URL-inspection page for one post ("Request indexing" is a button on it). */
export function searchConsoleInspectUrl(postUrl, property = DEFAULT_GSC_PROPERTY) {
  return `https://search.google.com/search-console/inspect?resource_id=${encodeURIComponent(property)}&id=${encodeURIComponent(postUrl)}`;
}

/** The GSC property: the repository variable GSC_PROPERTY (as in site-report), else the domain property. */
export const gscProperty = (env = process.env) => String(env.GSC_PROPERTY || '').trim() || DEFAULT_GSC_PROPERTY;

/** Real network calls are off in dry runs and under `node --test` (which sets NODE_TEST_CONTEXT). */
export function networkAllowed(env = process.env, dryRun = config.isDryRun) {
  if (dryRun) return false;
  if (env.NODE_TEST_CONTEXT || env.NODE_ENV === 'test') return false;
  if (/^(0|false|no|off)$/i.test(String(env.INDEXNOW ?? ''))) return false;
  return true;
}

/**
 * The posts a publish run actually put live: `published` entries that were pushed to main in that run (new posts
 * and updates of live posts). Skipped, failed and unpushed (dry run) entries are left out.
 */
export function liveEntries(publishResult) {
  const list = Array.isArray(publishResult?.published) ? publishResult.published : [];
  const seen = new Set();
  return list.filter((p) => {
    if (!p || p.pushed !== true || typeof p.url !== 'string' || !/^https:\/\//.test(p.url) || seen.has(p.url)) return false;
    seen.add(p.url);
    return true;
  });
}

/**
 * Polls `url` until it answers 200 (and, when `expect` is given, the page contains it: the post's date, so an
 * update is only "live" once the new version is deployed, not while the old page still answers 200).
 * Bounded: `attempts` checks, `delayMs` apart. Resolves { live, status, attempts, error? }; never throws.
 */
export async function waitForLive(url, { expect, attempts = LIVE_ATTEMPTS, delayMs = LIVE_DELAY_MS, fetchImpl = globalThis.fetch, sleep = sleepFor } = {}) {
  let status = null;
  let error;
  for (let i = 1; i <= attempts; i++) {
    try {
      // A query string skips any CDN copy of the old page; the address pinged stays the canonical one.
      const res = await fetchImpl(`${url}${url.includes('?') ? '&' : '?'}indexing-check=${Date.now()}`, { redirect: 'follow', headers: { 'cache-control': 'no-cache' } });
      status = res.status;
      error = undefined;
      if (status === 200) {
        if (!expect || (await res.text()).includes(expect)) return { live: true, status, attempts: i };
        error = `answers 200 but does not show ${expect} yet (old version still deployed?)`;
      }
    } catch (err) {
      error = err?.message || String(err);
    }
    if (i < attempts) await sleep(delayMs);
  }
  return { live: false, status, attempts, error: error || `HTTP ${status}` };
}

/**
 * One IndexNow POST for all `urls` (same host). 200 and 202 mean accepted. Resolves { ok, status?, error? };
 * never throws.
 */
export async function pingIndexNow(urls, { key = INDEXNOW_KEY, siteUrl = config.siteUrl, fetchImpl = globalThis.fetch, endpoint = INDEXNOW_ENDPOINT } = {}) {
  if (!urls?.length) return { ok: false, skipped: true, error: 'no live URLs to submit' };
  const host = new URL(siteUrl).host;
  const foreign = urls.filter((u) => new URL(u).host !== host);
  if (foreign.length) return { ok: false, error: `URLs not on ${host}: ${foreign.join(', ')}` };
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host, key, keyLocation: `${siteUrl.replace(/\/$/, '')}/${key}.txt`, urlList: urls }),
    });
    if (res.status === 200 || res.status === 202) return { ok: true, status: res.status };
    const text = await res.text().catch(() => '');
    return { ok: false, status: res.status, error: `IndexNow answered HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}` };
  } catch (err) {
    return { ok: false, error: `IndexNow request failed: ${err?.message || err}` };
  }
}

/**
 * The whole after-publish step for one publish result. Every live post gets its Search Console link (even when
 * the network is off); pings happen only for posts verified live. Resolves a report; never throws.
 */
export async function indexPublished(publishResult, { env = process.env, dryRun = config.isDryRun, fetchImpl, sleep, attempts = LIVE_ATTEMPTS, delayMs } = {}) {
  const property = gscProperty(env);
  const entries = liveEntries(publishResult);
  const posts = entries.map((p) => ({ title: p.title ?? null, url: p.url, update: Boolean(p.refresh), search_console_url: searchConsoleInspectUrl(p.url, property), live: null }));
  const report = { property, posts, indexnow: { ok: false, skipped: true, error: 'no post went live in this run' } };
  if (!posts.length) return report;
  if (!fetchImpl && !networkAllowed(env, dryRun)) {
    report.indexnow = { ok: false, skipped: true, error: 'dry run, test run or INDEXNOW=0: no live check and no IndexNow ping' };
    return report;
  }
  const doFetch = fetchImpl || globalThis.fetch;
  // `attempts` is one budget for the whole run (the deploy that puts one post live usually carries the others), so
  // the wait stays bounded however many posts there are: each later post gets what is left, and at least one check.
  let budget = attempts;
  for (let i = 0; i < posts.length; i++) {
    const check = await waitForLive(posts[i].url, { expect: entries[i].date || undefined, fetchImpl: doFetch, sleep, attempts: Math.max(1, budget), delayMs });
    budget -= check.attempts;
    posts[i].live = check.live;
    if (!check.live) {
      posts[i].live_error = check.error;
      log.warn(`indexing: ${posts[i].url} is not live after ${check.attempts} checks (${check.error}); not sent to IndexNow`);
    }
  }
  const urls = posts.filter((p) => p.live).map((p) => p.url);
  report.indexnow = urls.length
    ? { ...(await pingIndexNow(urls, { fetchImpl: doFetch })), urls }
    : { ok: false, skipped: true, error: 'no post answered 200 in time, so nothing was sent' };
  if (urls.length && !report.indexnow.ok) log.warn(`indexing: ${report.indexnow.error}`);
  else if (urls.length) log(`indexing: IndexNow accepted ${urls.length} URL(s)`);
  return report;
}

/** Markdown for the GitHub job summary: the Search Console link per live post, and what IndexNow said. */
export function summaryMarkdown(report) {
  if (!report.posts.length) return '';
  const esc = (s) => String(s ?? '').replace(/[|\n]/g, ' ');
  const live = (p) => (p.live === true ? 'yes' : p.live === false ? `not yet (${esc(p.live_error)})` : 'not checked');
  const lines = [
    '### Indexing',
    '',
    `Open each Search Console link and press **Request indexing** (property \`${report.property}\`).`,
    '',
    '| Post | Live | Search Console |',
    '| --- | --- | --- |',
    ...report.posts.map((p) => `| [${esc(p.title || p.url)}](${p.url})${p.update ? ' (update)' : ''} | ${live(p)} | [Inspect and request indexing](${p.search_console_url}) |`),
    '',
    report.indexnow.ok
      ? `IndexNow (Bing): accepted ${report.indexnow.urls.length} URL(s), HTTP ${report.indexnow.status}.`
      : `IndexNow (Bing): not sent. ${report.indexnow.error}${report.indexnow.skipped ? '' : ' (warning only; the post is live)'}`,
    '',
  ];
  return lines.join('\n');
}
