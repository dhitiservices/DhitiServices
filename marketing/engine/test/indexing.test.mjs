// Indexing after publish (owner step 7): live check, IndexNow ping, Search Console links. Every request goes to a
// fake fetch: no network, and the default (real) fetch is refused under `node --test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  INDEXNOW_KEY, INDEXNOW_ENDPOINT, searchConsoleInspectUrl, gscProperty, networkAllowed, liveEntries, waitForLive,
  pingIndexNow, indexPublished, summaryMarkdown,
} from '../src/publish/indexing.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const URL_A = 'https://www.dhitiservices.com/blog/post-a/';
const URL_B = 'https://www.dhitiservices.com/blog/post-b/';
const noSleep = async () => {};

/** A fake fetch: `routes(url, init)` returns { status, body }; every call is recorded. */
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const r = await routes(String(url), init, calls.length);
    if (r instanceof Error) throw r;
    return { status: r.status, text: async () => r.body ?? '' };
  };
  fn.calls = calls;
  return fn;
}

const published = (over = {}) => ({ id: 'i1', title: 'Post A', url: URL_A, pushed: true, date: '2026-12-04', already: false, ...over });

test('the IndexNow key file is committed at the site root and matches the engine key', () => {
  assert.match(INDEXNOW_KEY, /^[0-9a-f]{32}$/);
  assert.equal(fs.readFileSync(path.join(repoRoot, 'public', `${INDEXNOW_KEY}.txt`), 'utf8').trim(), INDEXNOW_KEY);
});

test('Search Console inspect link encodes the property and the post URL', () => {
  assert.equal(
    searchConsoleInspectUrl(URL_A),
    'https://search.google.com/search-console/inspect?resource_id=sc-domain%3Adhitiservices.com&id=https%3A%2F%2Fwww.dhitiservices.com%2Fblog%2Fpost-a%2F',
  );
  assert.match(searchConsoleInspectUrl(URL_A, 'https://www.dhitiservices.com/'), /resource_id=https%3A%2F%2Fwww\.dhitiservices\.com%2F&/);
  assert.equal(gscProperty({}), 'sc-domain:dhitiservices.com');
  assert.equal(gscProperty({ GSC_PROPERTY: ' https://www.dhitiservices.com/ ' }), 'https://www.dhitiservices.com/');
});

test('network is off in dry runs, test runs and with INDEXNOW=0', () => {
  assert.equal(networkAllowed({}, false), true);
  assert.equal(networkAllowed({}, true), false);
  assert.equal(networkAllowed({ NODE_TEST_CONTEXT: 'child-v8' }, false), false);
  assert.equal(networkAllowed({ INDEXNOW: '0' }, false), false);
  assert.ok(process.env.NODE_TEST_CONTEXT, 'node --test marks this process, so a real ping is impossible here');
});

test('only posts pushed live in this run are indexed', () => {
  const r = {
    published: [published(), published({ id: 'i2', url: URL_B, pushed: false }), published({ id: 'i3' }), published({ id: 'i4', url: 'http://x.test/' })],
    skipped: [{ id: 's', title: 'later', reason: 'not due yet' }],
    failed: [{ id: 'f', title: 'broken', error: 'x' }],
  };
  assert.deepEqual(liveEntries(r).map((p) => p.id), ['i1']);
  assert.deepEqual(liveEntries({ ok: false, error: 'boom' }), []);
  assert.deepEqual(liveEntries(null), []);
});

test('waitForLive retries until 200 and the expected date shows, within a bounded number of checks', async () => {
  const f = fakeFetch((url, init, n) => (n === 1 ? { status: 404 } : n === 2 ? new Error('ECONNRESET') : n === 3 ? { status: 200, body: 'old' } : { status: 200, body: '"dateModified":"2026-12-04"' }));
  const sleeps = [];
  const r = await waitForLive(URL_A, { expect: '2026-12-04', fetchImpl: f, sleep: async (ms) => sleeps.push(ms), attempts: 5, delayMs: 7 });
  assert.deepEqual(r, { live: true, status: 200, attempts: 4 });
  assert.deepEqual(sleeps, [7, 7, 7]);
  assert.ok(f.calls[0].url.startsWith(`${URL_A}?indexing-check=`), 'cache-busting query on the check only');

  const never = fakeFetch(() => ({ status: 404 }));
  const r2 = await waitForLive(URL_A, { fetchImpl: never, sleep: noSleep, attempts: 3 });
  assert.equal(r2.live, false);
  assert.equal(never.calls.length, 3);
  assert.match(r2.error, /404/);
});

test('pingIndexNow posts host, key, keyLocation and urlList; 200/202 are success, anything else a warning', async () => {
  const f = fakeFetch(() => ({ status: 202 }));
  const r = await pingIndexNow([URL_A, URL_B], { fetchImpl: f });
  assert.deepEqual(r, { ok: true, status: 202 });
  assert.equal(f.calls[0].url, INDEXNOW_ENDPOINT);
  assert.equal(f.calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(f.calls[0].init.body), {
    host: 'www.dhitiservices.com', key: INDEXNOW_KEY, keyLocation: `https://www.dhitiservices.com/${INDEXNOW_KEY}.txt`, urlList: [URL_A, URL_B],
  });

  const bad = await pingIndexNow([URL_A], { fetchImpl: fakeFetch(() => ({ status: 403, body: 'key not valid' })) });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /HTTP 403: key not valid/);
  const down = await pingIndexNow([URL_A], { fetchImpl: fakeFetch(() => new Error('getaddrinfo ENOTFOUND')) });
  assert.equal(down.ok, false);
  assert.match(down.error, /ENOTFOUND/);
  const foreign = fakeFetch(() => ({ status: 200 }));
  assert.equal((await pingIndexNow(['https://evil.test/x'], { fetchImpl: foreign })).ok, false);
  assert.equal(foreign.calls.length, 0);
});

test('indexPublished: waits for live, pings only live posts, never throws, lists Search Console links', async () => {
  const f = fakeFetch((url) => {
    if (url === INDEXNOW_ENDPOINT) return { status: 200 };
    if (url.startsWith(URL_A)) return { status: 200, body: 'datePublished 2026-12-04' };
    return { status: 404 };
  });
  const result = { published: [published(), published({ id: 'i2', title: 'Post B', url: URL_B, refresh: true }), published({ id: 'i3', url: 'https://www.dhitiservices.com/blog/c/', pushed: false })] };
  const report = await indexPublished(result, { env: {}, dryRun: false, fetchImpl: f, sleep: noSleep, attempts: 2 });
  assert.deepEqual(report.posts.map((p) => [p.url, p.live, p.update]), [[URL_A, true, false], [URL_B, false, true]]);
  assert.equal(report.posts[0].search_console_url, searchConsoleInspectUrl(URL_A));
  assert.equal(report.indexnow.ok, true);
  assert.deepEqual(report.indexnow.urls, [URL_A]);
  assert.equal(f.calls.filter((c) => c.url === INDEXNOW_ENDPOINT).length, 1);

  const md = summaryMarkdown(report);
  assert.match(md, /Request indexing/);
  assert.ok(md.includes(searchConsoleInspectUrl(URL_A)) && md.includes(searchConsoleInspectUrl(URL_B)));
  assert.match(md, /IndexNow \(Bing\): accepted 1 URL/);
});

test('indexPublished: the live-check budget is shared by all posts, so the wait stays bounded', async () => {
  const f = fakeFetch((url) => (url === INDEXNOW_ENDPOINT ? { status: 200 } : { status: 404 }));
  const many = { published: ['a', 'b', 'c'].map((x) => published({ id: x, url: `https://www.dhitiservices.com/blog/${x}/` })) };
  const report = await indexPublished(many, { env: {}, dryRun: false, fetchImpl: f, sleep: noSleep, attempts: 4 });
  assert.equal(f.calls.length, 4 + 1 + 1, 'four checks for the first post, then one each');
  assert.equal(report.indexnow.skipped, true, 'nothing live, so no ping');
});

test('indexPublished: IndexNow failure is a warning only', async () => {
  const f = fakeFetch((url) => (url === INDEXNOW_ENDPOINT ? { status: 500, body: 'oops' } : { status: 200, body: '2026-12-04' }));
  const report = await indexPublished({ published: [published()] }, { env: {}, dryRun: false, fetchImpl: f, sleep: noSleep });
  assert.equal(report.indexnow.ok, false);
  assert.match(summaryMarkdown(report), /not sent\. IndexNow answered HTTP 500.*warning only/);
});

test('indexPublished: no network in dry runs or tests without an injected fetch; nothing live means no ping', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('real network must not be used'); };
  try {
    const dry = await indexPublished({ published: [published()] }, { env: {}, dryRun: true });
    assert.equal(dry.indexnow.skipped, true);
    assert.equal(dry.posts[0].live, null);
    assert.ok(dry.posts[0].search_console_url, 'the owner still gets the link');
    const inTest = await indexPublished({ published: [published()] }, { dryRun: false });
    assert.equal(inTest.indexnow.skipped, true);
  } finally {
    globalThis.fetch = realFetch;
  }
  const none = await indexPublished({ published: [], failed: [{ id: 'x' }] }, { env: {}, dryRun: false, fetchImpl: fakeFetch(() => ({ status: 200 })) });
  assert.equal(none.posts.length, 0);
  assert.equal(summaryMarkdown(none), '');
});
