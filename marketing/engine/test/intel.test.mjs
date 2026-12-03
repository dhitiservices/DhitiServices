// Module 3 (Scout: competitor watch, market brief, competitor proposals and review) and Module 4 (Strategist:
// digest checks). Every response is a fixture served by a fake fetch: no network. Fictional companies only
// (example.test), because the repo is public.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseRobots, robotsAllowed } from '../src/site/crawl.js';
import { pageText, lines, removeElements, urlProblem, politeFetcher, watchPages, batches, summarise, main, parseArgs, UA, ROBOTS_AGENT, LIMITS } from '../src/intel/watch.js';
import { checkBrief, checkDigest, checkCompetitors, checkReview, numbersIn, sameNumber, normUrl, digestTextProblems, run } from '../src/intel/brief.js';

const TODAY = '2026-12-07'; // a Monday
const WEEK = '2026-12-07';

// ---------------------------------------------------------------- fake web

/** Fake fetch over full hrefs. A route is a string body, {status, body, type, location, headers} or an Error. */
function fakeWeb(routes, { clock } = {}) {
  const calls = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const fetchImpl = async (url, init = {}) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      calls.push({ url: String(url), at: clock ? clock.t : 0, ua: init.headers?.['user-agent'], redirect: init.redirect, method: init.method || 'GET' });
      await new Promise((r) => setImmediate(r));
      let r = routes[String(url)];
      if (r === undefined) r = { status: 404, body: 'not found', type: 'text/plain' };
      if (r instanceof Error) throw r;
      if (typeof r === 'string') r = { body: r };
      const status = r.status ?? 200;
      const headers = { 'content-type': r.type ?? 'text/html; charset=utf-8', ...(r.location ? { location: r.location } : {}), ...(r.headers || {}) };
      return new Response([204, 301, 302, 303, 307, 308].includes(status) ? null : (r.body ?? ''), { status, headers });
    } finally { inFlight--; }
  };
  return { fetchImpl, calls, get maxInFlight() { return maxInFlight; } };
}
function virtualClock() {
  const c = { t: 1_000_000, sleeps: [] };
  c.now = () => c.t;
  c.sleep = async (ms) => { c.sleeps.push(ms); c.t += ms; };
  return c;
}
const page = (main, extra = '') => `<!doctype html><html><head><title>T</title><style>.a{}</style></head><body>`
  + `<nav><a href="/">Home</a><a href="/services">Services menu</a></nav>`
  + `<div id="cookie-consent" class="banner"><p>We use cookies to improve your visit.</p><button>Accept all</button></div>`
  + `<main>${main}</main>${extra}<footer><p>Copyright Example Rival Ltd, all rights reserved</p></footer>`
  + `<script>window.x = "<p>not text</p>";</script></body></html>`;

// ---------------------------------------------------------------- robots, text, URLs

test('robots: our own group wins over *, Disallow is honoured, an empty Disallow allows all', () => {
  const rb = parseRobots('User-agent: *\nDisallow: /private/\n\nUser-agent: DhitiStudioWatch\nDisallow: /pricing\nAllow: /pricing/public\n');
  assert.equal(ROBOTS_AGENT, 'dhitistudiowatch');
  assert.equal(robotsAllowed(rb, '/pricing', ROBOTS_AGENT), false);
  assert.equal(robotsAllowed(rb, '/pricing/public/x', ROBOTS_AGENT), true);
  assert.equal(robotsAllowed(rb, '/private/x', ROBOTS_AGENT), true, 'our group replaces the * group');
  const star = parseRobots('User-agent: *\nDisallow: /private/\n');
  assert.equal(robotsAllowed(star, '/private/x', ROBOTS_AGENT), false);
  assert.equal(robotsAllowed(star, '/services', ROBOTS_AGENT), true);
  assert.equal(robotsAllowed(parseRobots('User-agent: *\nDisallow: /\n'), '/', ROBOTS_AGENT), false);
  assert.equal(robotsAllowed(parseRobots('User-agent: *\nDisallow:\n'), '/', ROBOTS_AGENT), true);
});

test('html to text: nav, footer, cookie banners, scripts and styles are dropped; nesting is respected', () => {
  const t = pageText(page('<h1>Group desk services</h1><div class="row"><div>Inner block one</div><div>Inner block two</div></div><p>Fares &amp; refunds handled 24x7.</p>'));
  assert.deepEqual(t.split('\n'), ['Group desk services', 'Inner block one', 'Inner block two', 'Fares & refunds handled 24x7.']);
  assert.doesNotMatch(t, /cookies|Services menu|Copyright|not text|\.a\{/);
  // the same normalisation as the server (lines()), so the stored text is exactly what was sent
  assert.equal(lines(t).join('\n'), t);
  // an unclosed banner does not swallow the rest of the page; role=navigation is chrome too; body classes are not
  assert.match(pageText('<body class="cookie-consent-shown"><div class="cookie-bar"><p>Keep me</p><ul role="navigation"><li>Menu item</li></ul><p>Still here</p></body>'), /Keep me\nStill here/);
  assert.equal(removeElements('<div><nav><nav>a</nav>b</nav>c</div>', (n) => n === 'nav').replace(/\s+/g, ''), '<div>c</div>');
});

test('urls: https only, never LinkedIn, no credentials', () => {
  assert.equal(urlProblem('https://www.example.test/a'), null);
  assert.equal(urlProblem('http://www.example.test/a'), 'not https');
  assert.match(urlProblem('https://www.linkedin.com/company/x'), /LinkedIn/);
  assert.match(urlProblem('https://lnkd.in/abc'), /LinkedIn/);
  assert.match(urlProblem('https://u:p@example.test/'), /credentials/);
  assert.equal(urlProblem('nope'), 'not a valid URL');
});

// ---------------------------------------------------------------- polite fetching

test('fetch: our user agent, one request at a time, 2 s gap per host, robots per origin, redirects by hand', async () => {
  const clock = virtualClock();
  const web = fakeWeb({
    'https://rival.example.test/robots.txt': { body: 'User-agent: *\nDisallow: /admin\n', type: 'text/plain' },
    'https://rival.example.test/services': page('<p>Services text line</p>'),
    'https://rival.example.test/about': page('<p>About text line</p>'),
    'https://rival.example.test/admin': page('<p>secret</p>'),
    'https://other.example.test/robots.txt': { status: 404 },
    'https://other.example.test/old': { status: 301, location: '/new' },
    'https://other.example.test/new': page('<p>Moved text line</p>'),
  }, { clock });
  const { results, requests } = await watchPages([
    { id: 'p1', url: 'https://rival.example.test/services' },
    { id: 'p2', url: 'https://rival.example.test/about' },
    { id: 'p3', url: 'https://rival.example.test/admin' },
    { id: 'p4', url: 'https://other.example.test/old' },
  ], { fetchImpl: web.fetchImpl, sleep: clock.sleep, now: clock.now });
  assert.deepEqual(results.map((r) => r.text ?? r.error), ['Services text line', 'About text line', 'blocked by robots.txt', 'Moved text line']);
  assert.equal(results[2].robots, true);
  assert.ok(!web.calls.some((c) => c.url.endsWith('/admin')), 'a disallowed page is never requested');
  assert.equal(web.calls.filter((c) => c.url.endsWith('/robots.txt')).length, 2, 'robots.txt once per origin');
  assert.equal(requests, web.calls.length);
  assert.equal(web.maxInFlight, 1);
  assert.ok(web.calls.every((c) => c.ua === UA && c.redirect === 'manual' && c.method === 'GET'));
  assert.match(UA, /^DhitiStudioWatch\/1\.0 \(\+https:\/\/www\.dhitiservices\.com\)$/);
  // per host: every request is at least 2 s after the previous one to the same host
  for (const host of ['rival.example.test', 'other.example.test']) {
    const at = web.calls.filter((c) => new URL(c.url).host === host).map((c) => c.at);
    for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= LIMITS.gapMs, `${host} gap ${at[i] - at[i - 1]}`);
  }
});

test('fetch: unsafe redirects, errors, size and type caps become per-page errors', async () => {
  const clock = virtualClock();
  const big = 'x'.repeat(50);
  const web = fakeWeb({
    'https://a.example.test/robots.txt': { body: '', type: 'text/plain' },
    'https://a.example.test/to-http': { status: 302, location: 'http://a.example.test/plain' },
    'https://a.example.test/to-linkedin': { status: 302, location: 'https://www.linkedin.com/company/a' },
    'https://a.example.test/loop': { status: 302, location: '/loop' },
    'https://a.example.test/gone': { status: 404 },
    'https://a.example.test/file.pdf': { body: '%PDF', type: 'application/pdf' },
    'https://a.example.test/big': `<p>${big}</p>`,
    'https://a.example.test/slow': Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }),
    'https://b.example.test/robots.txt': { status: 503 },
    'https://b.example.test/page': page('<p>never fetched</p>'),
  }, { clock });
  const limits = { ...LIMITS, maxBytes: 40 };
  const { results } = await watchPages([
    { id: '1', url: 'https://a.example.test/to-http' },
    { id: '2', url: 'https://a.example.test/to-linkedin' },
    { id: '3', url: 'https://a.example.test/loop' },
    { id: '4', url: 'https://a.example.test/gone' },
    { id: '5', url: 'https://a.example.test/file.pdf' },
    { id: '6', url: 'https://a.example.test/big' },
    { id: '7', url: 'https://a.example.test/slow' },
    { id: '8', url: 'https://b.example.test/page' },
    { id: '9', url: 'https://www.linkedin.com/company/rival' },
    { id: '10', url: 'http://a.example.test/plain' },
  ], { fetchImpl: web.fetchImpl, sleep: clock.sleep, now: clock.now, limits });
  const err = Object.fromEntries(results.map((r) => [r.page_id, r.error]));
  assert.match(err[1], /redirected to a URL that is not https/);
  assert.match(err[2], /LinkedIn/);
  assert.match(err[3], /more than 5 redirects/);
  assert.equal(err[4], 'HTTP 404');
  assert.match(err[5], /not an HTML page \(application\/pdf\)/);
  assert.match(err[6], /larger than/);
  assert.match(err[7], /timeout after 30 s/);
  assert.match(err[8], /robots\.txt could not be read \(HTTP 503\)/);
  assert.match(err[9], /LinkedIn is never fetched/);
  assert.equal(err[10], 'not https');
  assert.ok(!web.calls.some((c) => new URL(c.url).hostname.endsWith('linkedin.com') || c.url.startsWith('http:') || c.url === 'https://b.example.test/page'));
});

test('batches: at most 60 snapshots per request, and a byte cap', () => {
  const snaps = Array.from({ length: 130 }, (_, i) => ({ page_id: `p${i}`, text: 'line of text' }));
  assert.deepEqual(batches(snaps).map((b) => b.length), [60, 60, 10]);
  assert.deepEqual(batches(snaps.slice(0, 5), { max: 60, maxBytes: 100 }).map((b) => b.length), [2, 2, 1]);
  assert.deepEqual(batches([]), []);
});

// ---------------------------------------------------------------- the CLI

const INTEL = 'https://yexxrcgxhwsopssfyylo.supabase.co/functions/v1/intel';
const SECRET_LINE = 'Rival Travel now offers a 24x7 refund desk for OTAs';

function fakeIntel(watchList, pages) {
  const posts = [];
  const web = fakeWeb(pages);
  const fetchImpl = async (url, init = {}) => {
    if (String(url) === INTEL) {
      const body = JSON.parse(init.body);
      posts.push({ headers: init.headers, body });
      if (body.action === 'watch_list') return new Response(JSON.stringify({ pages: watchList }), { status: 200 });
      if (body.action === 'snapshots') {
        const n = body.snapshots.length;
        const errs = body.snapshots.filter((s) => s.error).length;
        return new Response(JSON.stringify({ baseline: 0, unchanged: n - errs - 1, changed: 1, errors: errs, skipped: 0 }), { status: 200 });
      }
      return new Response('{"error":"unknown action"}', { status: 400 });
    }
    return web.fetchImpl(url, init);
  };
  return { fetchImpl, posts, web };
}

test('main: watch list -> polite fetch -> snapshots; the printed summary has counts only', async () => {
  const clock = virtualClock();
  const watchList = [
    { id: 'aaaa', url: 'https://rival.example.test/services', label: 'Services', competitor: 'Rival Travel Example' },
    { id: 'bbbb', url: 'https://rival.example.test/pricing', label: 'Pricing', competitor: 'Rival Travel Example' },
    { id: 'cccc', url: 'https://rival.example.test/blocked', label: 'Blocked', competitor: 'Rival Travel Example' },
  ];
  const { fetchImpl, posts } = fakeIntel(watchList, {
    'https://rival.example.test/robots.txt': { body: 'User-agent: DhitiStudioWatch\nDisallow: /blocked\n', type: 'text/plain' },
    'https://rival.example.test/services': page(`<p>${SECRET_LINE}</p>`),
    'https://rival.example.test/pricing': page('<p>Plans start with a free pilot month</p>'),
  });
  const out = [];
  const env = { ENGINE_TOKEN: 'tok_ZYXWVUTSRQPONMLKJIHGFEDCBA' };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'intel-watch-'));
  const s = await main(['--out', path.join(dir, 'body.json')], { env, fetchImpl, stdout: { write: (x) => out.push(x) }, stderr: { write() {} }, sleep: clock.sleep, now: clock.now });
  assert.deepEqual(posts.map((p) => p.body.action), ['watch_list', 'snapshots']);
  assert.equal(posts[0].headers['x-engine-token'], env.ENGINE_TOKEN);
  assert.equal(posts[0].headers.apikey, 'sb_publishable_eggopcLFltAS1Q3nTmGecQ_dUMTCIhR');
  const snaps = posts[1].body.snapshots;
  assert.deepEqual(snaps.map((x) => x.page_id), ['aaaa', 'bbbb', 'cccc']);
  assert.equal(snaps[0].text, SECRET_LINE);
  assert.deepEqual(snaps[2], { page_id: 'cccc', error: 'blocked by robots.txt' });
  assert.deepEqual(s, { ok: true, dry_run: false, pages: 3, fetch: { ok: 2, failed: 0, robots_blocked: 1, requests: 3 }, batches: 1, baseline: 0, unchanged: 1, changed: 1, errors: 1, skipped: 0 });
  const printed = out.join('');
  assert.deepEqual(JSON.parse(printed), s);
  for (const leak of [SECRET_LINE, 'free pilot', 'rival.example.test', 'Rival Travel Example', 'Services', 'aaaa', env.ENGINE_TOKEN]) assert.ok(!printed.includes(leak), `summary must not contain ${leak}`);
  // --out keeps the body (page text) for a local look, owner-only file
  const saved = fs.readFileSync(path.join(dir, 'body.json'), 'utf8');
  assert.ok(saved.includes(SECRET_LINE));
  assert.equal(fs.statSync(path.join(dir, 'body.json')).mode & 0o777, 0o600);
});

test('main: many pages go in batches of 60; a failed intel call fails the run', async () => {
  const clock = virtualClock();
  const routes = { 'https://many.example.test/robots.txt': { status: 404 } };
  const watchList = Array.from({ length: 61 }, (_, i) => {
    routes[`https://many.example.test/p${i}`] = page(`<p>Page number ${i} text</p>`);
    return { id: `id${i}`, url: `https://many.example.test/p${i}` };
  });
  const { fetchImpl, posts } = fakeIntel(watchList, routes);
  const s = await main([], { env: { ENGINE_TOKEN: 'tok_ZYXWVUTSRQPONMLKJIHGFEDCBA' }, fetchImpl, stdout: { write() {} }, stderr: { write() {} }, sleep: clock.sleep, now: clock.now });
  assert.deepEqual(posts.filter((p) => p.body.action === 'snapshots').map((p) => p.body.snapshots.length), [60, 1]);
  assert.equal(s.batches, 2);
  assert.equal(s.changed, 2);
  const failing = async (url, init) => (String(url) === INTEL ? new Response('{"error":"a valid engine token is required"}', { status: 401 }) : fetchImpl(url, init));
  await assert.rejects(main([], { env: { ENGINE_TOKEN: 'tok_ZYXWVUTSRQPONMLKJIHGFEDCBA' }, fetchImpl: failing, stdout: { write() {} }, stderr: { write() {} } }),
    /intel watch_list failed \(HTTP 401: a valid engine token is required\)/);
});

test('main: no token -> green with a warning and no requests; dry run needs no token and prints line counts only', async () => {
  const web = fakeWeb({});
  const err = [];
  const out = [];
  const s = await main([], { env: {}, fetchImpl: web.fetchImpl, stdout: { write: (x) => out.push(x) }, stderr: { write: (x) => err.push(x) } });
  assert.equal(s.ok, true);
  assert.equal(s.skipped, 'ENGINE_TOKEN not set');
  assert.equal(web.calls.length, 0);
  assert.match(err.join(''), /::warning::ENGINE_TOKEN is not set/);

  const clock = virtualClock();
  const { fetchImpl, posts } = fakeIntel([], {
    'https://rival.example.test/robots.txt': { status: 404 },
    'https://rival.example.test/a': page(`<p>${SECRET_LINE}</p><p>Second line here</p>`),
  });
  const dry = [];
  const d = await main(['--dry-run', '--url', 'https://rival.example.test/a,https://rival.example.test/missing'], { env: {}, fetchImpl, stdout: { write: (x) => dry.push(x) }, stderr: { write() {} }, sleep: clock.sleep, now: clock.now });
  assert.equal(posts.length, 0, 'a dry run sends nothing');
  assert.deepEqual(d.line_counts, [{ n: 1, lines: 2 }, { n: 2, error: 'HTTP 404' }]);
  assert.ok(!dry.join('').includes(SECRET_LINE) && !dry.join('').includes('rival.example.test'));
  await assert.rejects(main(['--dry-run'], { env: {}, fetchImpl, stdout: { write() {} }, stderr: { write() {} } }), /needs --url or --list/);
  assert.throws(() => parseArgs(['--url', 'https://x.example.test/']), /dry-run only/);
  assert.throws(() => parseArgs(['--bogus']), /unknown option/);
});

test('summarise: never carries text, URLs or names even if a result has them', () => {
  const s = summarise({ pages: 1, results: [{ page_id: 'x', text: SECRET_LINE, lines: 1, url: 'https://rival.example.test/' }], sent: { changed: 1 }, batchCount: 1, dryRun: false, requests: 2 });
  assert.doesNotMatch(JSON.stringify(s), /Rival|rival|refund|"x"/);
});

// ---------------------------------------------------------------- check-brief

const NEWS = 'https://news.example.test/2026/12/gst-change-travel-agents';
const NEWS_PAGE = 'From 1 January 2027, travel agents must file the new return within 11 days, the council said on 2 December.';
const RIVAL = 'https://rival.example.test/services';
const RIVAL_PAGE = 'Rival Travel now offers a 24x7 refund desk for OTAs. Plans start with a free pilot month.';
const pages = { [NEWS]: NEWS_PAGE, [RIVAL]: RIVAL_PAGE };
const pageTextOf = (u) => pages[u] ?? null;

function brief(over = {}) {
  return {
    week_start: WEEK,
    summary: 'A filing rule changes for travel agents, and one rival added a refund desk.',
    changes_read: 2,
    items: [
      { kind: 'regulation', title: 'Travel agents get an 11-day filing window from January', why_it_matters: 'Accounts teams at agencies will need a tighter monthly close.',
        quote: 'travel agents must file the new return within 11 days', source_url: NEWS, source_title: 'Example News', published_date: '2026-12-02', verified_on: TODAY },
      { kind: 'competitor', title: 'Rival Travel launched a refund desk for OTAs', why_it_matters: 'OTAs now compare refund support offers.',
        quote: 'Rival Travel now offers a 24x7 refund desk for OTAs.', source_url: RIVAL, published_date: null, verified_on: TODAY },
    ],
    opportunities: [
      { kind: 'blog_topic', title: 'A month-end checklist for the new filing window', rationale: 'Agencies need a simple routine before the 11-day window starts.',
        service: 'Accounts and finance support', audience: 'DMCs, tour operators and agencies', item_refs: [0] },
      { kind: 'lead_search', title: 'OTAs that are adding refund support', rationale: 'A rival is selling this to OTAs.', audience: 'OTAs and travel technology', item_refs: [1] },
    ],
    ...over,
  };
}
const errs = (r) => r.errors.join('\n');

test('check-brief: a clean brief passes; unknown published date is only a warning', () => {
  const r = checkBrief(brief(), { today: TODAY, pageText: pageTextOf });
  assert.equal(r.ok, true, errs(r));
  assert.equal(r.items, 2);
  assert.ok(r.warnings.some((w) => /published date not known/.test(w)));
  // curly quotes and extra spaces on the page still match
  const curly = checkBrief(brief({ items: [{ ...brief().items[0], quote: 'travel agents  must file the new return within 11 days' }], opportunities: [] }), { today: TODAY, pageText: pageTextOf });
  assert.equal(curly.ok, true, errs(curly));
});

test('check-brief: nothing material', () => {
  assert.equal(checkBrief(brief({ items: [], opportunities: [], summary: 'Nothing material this week: no changes and no news.' }), { today: TODAY }).ok, true);
  assert.match(errs(checkBrief(brief({ items: [], opportunities: [], summary: 'A quiet week.' }), { today: TODAY })), /must say "nothing material"/);
  assert.match(errs(checkBrief(brief({ summary: 'Nothing material.' }), { today: TODAY, pageText: pageTextOf })), /says "nothing material" but the brief has items/);
  assert.match(errs(checkBrief(brief({ items: [], summary: 'Nothing material.' }), { today: TODAY })), /opportunities need brief items/);
});

test('check-brief: every item rule fails loudly', () => {
  const it = brief().items[0];
  const one = (o, extra = {}) => errs(checkBrief(brief({ items: [{ ...it, ...o }], opportunities: [], ...extra }), { today: TODAY, pageText: pageTextOf, ...extra.opts }));
  assert.match(errs(checkBrief(brief({ items: Array(6).fill(it), opportunities: [] }), { today: TODAY, pageText: pageTextOf })), /at most 5 items/);
  assert.match(one({ source_url: 'http://news.example.test/x' }), /source_url must be an https URL/);
  assert.match(one({ source_url: 'https://www.linkedin.com/posts/x' }), /LinkedIn is never a source/);
  assert.match(one({ verified_on: '2026-12-08' }), /verified_on 2026-12-08 is in the future/);
  assert.match(one({ verified_on: '2026-12-01' }), /before the brief week/);
  assert.match(one({ verified_on: '2026-02-30' }), /verified_on must be a real date/);
  assert.match(one({ published_date: '2026-11-01' }), /more than 30 days before 2026-12-07/);
  assert.equal(checkBrief(brief({ items: [{ ...it, published_date: '2026-11-07' }], opportunities: [] }), { today: TODAY, pageText: pageTextOf }).ok, true, 'exactly 30 days is fine');
  assert.match(one({ quote: 'travel agents must file within 9 days' }), /quote not found on the source page/);
  assert.match(one({ source_url: 'https://news.example.test/unreadable' }), /could not be read/);
  assert.match(one({ title: 'Travel agents get a 15-day filing window' }), /number\(s\) 15 .* not in the quote/);
  assert.match(one({ quote: '', why_it_matters: 'About 40 agencies are affected.' }), /number\(s\) 11, 40 in the title/);
  assert.match(one({ kind: 'gossip' }), /kind must be one of/);
  assert.match(errs(checkBrief(brief({ week_start: '2026-12-08' }), { today: TODAY, pageText: pageTextOf })), /week_start must be a Monday/);
  assert.match(errs(checkBrief(brief({ week_start: '2026-12-14' }), { today: TODAY, pageText: pageTextOf })), /in the future/);
  assert.match(errs(checkBrief(brief({ changes_read: undefined }), { today: TODAY, pageText: pageTextOf })), /changes_read/);
});

test('check-brief: duplicates within the brief and against earlier briefs', () => {
  const it = brief().items[0];
  assert.match(errs(checkBrief(brief({ items: [it, { ...it, title: 'Another title for the same story' }], opportunities: [] }), { today: TODAY, pageText: pageTextOf })), /same source URL/);
  const previous = [{ title: 'Something else', source_url: `${NEWS}/?utm_source=x`, week_start: '2026-11-30' }, { title: 'Rival Travel launched a refund desk for OTAs!', source_url: 'https://other.example.test/', week_start: '2026-11-23' }];
  const e = errs(checkBrief(brief(), { today: TODAY, pageText: pageTextOf, previous }));
  assert.match(e, /item 0 .*already in the brief of 2026-11-30/);
  assert.match(e, /item 1 .*title was already in the brief of 2026-11-23/);
  // the same week (a replace) is not a duplicate of itself
  assert.equal(checkBrief(brief(), { today: TODAY, pageText: pageTextOf, previous: [{ ...previous[0], week_start: WEEK }] }).ok, true);
  assert.equal(normUrl('https://www.News.example.test/a/?utm_medium=x#top'), 'news.example.test/a');
});

test('check-brief: opportunities point to items and use the exact service and audience names', () => {
  const o = brief().opportunities[0];
  const one = (x) => errs(checkBrief(brief({ opportunities: [{ ...o, ...x }] }), { today: TODAY, pageText: pageTextOf }));
  assert.match(one({ item_refs: [] }), /item_refs must list/);
  assert.match(one({ item_refs: [2] }), /item_refs 2 is not an item/);
  assert.match(one({ item_refs: [1.5] }), /not an item/);
  assert.match(one({ service: 'Accounting' }), /service must be one of/);
  assert.match(one({ audience: 'Airlines' }), /audience must be one of/);
  assert.match(one({ kind: 'webinar' }), /blog_topic or lead_search/);
  assert.match(one({ rationale: 'Agencies have 30 days to prepare.' }), /number\(s\) 30 are not in the quotes/);
  assert.ok(checkBrief(brief({ opportunities: [{ ...brief().opportunities[1], audience: '' }] }), { today: TODAY, pageText: pageTextOf }).warnings.some((w) => /should name the audience/.test(w)));
});

// ---------------------------------------------------------------- check-digest

const NUMBERS = {
  period: { start: '2026-11-30', end: '2026-12-06', timezone: 'Asia/Kolkata' },
  measured: { blogs_published: 2, blogs_approved: 3, blogs_waiting_review: 1, leads_generated: 12, leads_reviewed: 7, leads_handed_to_sales: 4,
    leads_accepted_by_sales: 0, leads_meetings_booked: 0, leads_rejected_by_sales: 0, leads_waiting_review: 5, site_issues_open_high: 0,
    site_issues_open: 6, site_issues_fixed: 0, market_items: 0, opportunities_new: 0, opportunities_queued: 0, competitor_changes: 0,
    runs_total: 9, runs_failed: 0, site_checks: 7, storage_pct: 41.23 },
  search_clicks: { label: 'UNAVAILABLE', reason: 'Search Console not connected or no data' },
  website_sessions: { label: 'UNAVAILABLE', reason: 'GA4 not connected or no data' },
  estimates: {},
};
const ENGLISH = `Headline: 2 blogs went live in week 49 (30 Nov to 6 Dec 2026).
Content: 2 blogs published, 3 approved, 1 waiting for your review.
Leads: 12 leads generated, 7 reviewed by you, 4 handed to sales. Generated leads are not pipeline.
Website: 6 open issues, 0 high. Search clicks and website sessions: UNAVAILABLE (not connected).
Market: nothing material.
System health: 9 runs, 0 failed. Storage at 41% of the free plan.
What needs you: review 1 blog and 5 leads waiting for review.`;
const MARATHI = `Ya aathavdyat 2 blog live zale.
12 leads generate zale, 4 sales la dile.
Website var 6 issues ughade aahet.
Market madhe nothing material.
Tumchya review sathi 1 blog aahe.`;
const digest = (over = {}) => ({ kind: 'weekly', period_start: '2026-11-30', period_end: '2026-12-06', english: ENGLISH, marathi: MARATHI, ...over });

test('check-digest: a clean weekly digest passes (dates, week numbers and rounded percentages are fine)', () => {
  const r = checkDigest(digest(), NUMBERS, { today: TODAY });
  assert.equal(r.ok, true, errs(r));
  assert.deepEqual(digestTextProblems(ENGLISH, MARATHI), []);
  assert.deepEqual(numbersIn('Week 49 (30 Nov to 6 Dec 2026), 2026-12-03, GA4, v6.3, Q4 2026, 1st: 3 of 41.5%').map((n) => n.raw), ['3', '41.5']);
  assert.ok(sameNumber({ value: 41, decimals: 0 }, 41.23) && sameNumber({ value: 41.2, decimals: 1 }, 41.23) && !sameNumber({ value: 42, decimals: 0 }, 41.23));
});

test('check-digest: every number must be MEASURED for this period', () => {
  const one = (english, n = NUMBERS) => errs(checkDigest(digest({ english }), n, { today: TODAY }));
  assert.match(one(ENGLISH.replace('6 open issues', '8 open issues')), /number\(s\) 8 are not in the MEASURED numbers/);
  assert.match(one(ENGLISH.replace('Storage at 41%', 'Storage up 15%')), /number\(s\) 15/);
  assert.match(errs(checkDigest(digest({ marathi: MARATHI.replace('2 blog', '14 blog') }), NUMBERS, { today: TODAY })), /number\(s\) 14/);
  // a MEASURED Search Console value may be used
  const withClicks = { ...NUMBERS, search_clicks: { label: 'MEASURED', value: 230 } };
  assert.equal(checkDigest(digest({ english: ENGLISH.replace('Search clicks and website sessions: UNAVAILABLE (not connected).', 'Search clicks: 230. Website sessions: UNAVAILABLE.') }), withClicks, { today: TODAY }).ok, true);
  assert.match(one(ENGLISH.replace('Search clicks and website sessions: UNAVAILABLE (not connected).', 'Search clicks: 230.\nWebsite sessions: UNAVAILABLE.')), /Search clicks are UNAVAILABLE this period/);
  assert.match(one(ENGLISH.replace('2 blogs published', 'two blogs published')), /write numbers as digits/);
  assert.match(errs(checkDigest(digest(), { ...NUMBERS, period: { start: '2026-11-23', end: '2026-11-29' } }, { today: TODAY })), /numbers\.json is for 2026-11-23 to 2026-11-29/);
  assert.match(errs(checkDigest(digest(), {}, { today: TODAY })), /must be the output of public\.digest_numbers/);
});

test('check-digest: leads are never pipeline or value; no money; no estimates; seven sections', () => {
  const one = (english) => errs(checkDigest(digest({ english }), NUMBERS, { today: TODAY }));
  assert.match(one(ENGLISH.replace('Generated leads are not pipeline.', 'Our pipeline grew.')), /never called pipeline/);
  assert.match(one(ENGLISH.replace('Generated leads are not pipeline.', 'Potential revenue is strong.')), /no money or revenue|no lead or deal value/);
  assert.match(one(ENGLISH.replace('Generated leads are not pipeline.', 'Opportunity value looks good.')), /no lead or deal value/);
  assert.match(one(ENGLISH.replace('Generated leads are not pipeline.', 'Worth Rs 5 lakh.')), /no money or revenue/);
  assert.match(one(ENGLISH.replace('12 leads generated, 7 reviewed by you, 4 handed to sales.', 'We have 12 leads.')), /say which lead count this is/);
  assert.match(one(ENGLISH.replace('Storage at 41% of the free plan.', 'Storage at roughly 41% of the free plan.')), /no estimates for this period/);
  assert.equal(checkDigest(digest({ english: ENGLISH + '\nNo estimates are given this week.' }), NUMBERS, { today: TODAY }).ok, true, 'a negated mention is fine');
  assert.match(one(ENGLISH.replace('Market: nothing material.\n', '')), /needs a "Market" section/);
  assert.match(one(ENGLISH.replace('What needs you:', 'To do:')), /needs a "What needs you" section/);
});

test('check-digest: Marathi summary is 1 to 5 short lines in Roman letters; kind and period rules', () => {
  const one = (o) => errs(checkDigest(digest(o), NUMBERS, { today: TODAY }));
  assert.match(one({ marathi: MARATHI + '\nAankhi ek line.' }), /1 to 5 lines/);
  assert.match(one({ marathi: MARATHI.replace('Ya aathavdyat', 'या आठवड्यात') }), /Roman letters/);
  assert.match(one({ marathi: MARATHI.replace('Ya aathavdyat 2 blog live zale.', `${'khup '.repeat(26)}2 blog`) }), /keep each line short/);
  assert.match(one({ period_start: '2026-12-01' }), /starts on a Monday/);
  assert.match(one({ kind: 'daily' }), /weekly or monthly/);
  assert.match(one({ kind: 'monthly', period_start: '2026-11-02', period_end: '2026-11-30' }), /starts on the 1st/);
  const monthly = checkDigest(digest({ kind: 'monthly', period_start: '2026-11-01', period_end: '2026-11-30' }), { ...NUMBERS, period: { start: '2026-11-01', end: '2026-11-30' } }, { today: TODAY });
  assert.equal(monthly.ok, true, errs(monthly));
  assert.deepEqual(monthly.warnings, []);
});

// ---------------------------------------------------------------- check-competitors

const EVID = (n) => `https://rival${n}.example.test/about`;
const EVID_PAGE = (n) => `Rival ${n} Services runs back-office and refund support for travel agencies from 3 centres.`;
const evidencePages = Object.fromEntries([1, 2, 3, 4].map((n) => [EVID(n), EVID_PAGE(n)]));
const proposal = (n, over = {}) => ({
  name: `Rival ${n} Services`, website: `https://www.rival${n}.example.test`, why: `Sells back-office and refund support to travel agencies from 3 centres, like Dhiti.`,
  quote: 'runs back-office and refund support for travel agencies from 3 centres', evidence_url: EVID(n),
  pages: [{ url: `https://www.rival${n}.example.test/services`, label: 'Services' }, { url: `https://rival${n}.example.test/blog`, label: 'Blog' }], ...over,
});
const compPage = (u) => evidencePages[u] ?? null;

test('check-competitors: 3 to 8 backed proposals with safe pages pass', () => {
  const r = checkCompetitors({ competitors: [proposal(1), proposal(2), proposal(3)] }, { pageText: compPage });
  assert.equal(r.ok, true, errs(r));
  assert.equal(checkCompetitors([proposal(1), proposal(2), proposal(3), proposal(4)], { pageText: compPage }).ok, true);
});

test('check-competitors: every rule fails loudly', () => {
  const three = (x) => errs(checkCompetitors([proposal(1, x), proposal(2), proposal(3)], { pageText: compPage }));
  assert.match(errs(checkCompetitors([proposal(1), proposal(2)], { pageText: compPage })), /propose 3 to 8/);
  assert.match(errs(checkCompetitors(Array.from({ length: 9 }, (_, i) => proposal(i + 1)), { pageText: compPage })), /propose 3 to 8/);
  assert.match(three({ website: 'http://rival1.example.test' }), /website must be an https URL/);
  assert.match(three({ website: 'https://www.linkedin.com/company/rival1' }), /cannot be LinkedIn/);
  assert.match(three({ evidence_url: 'https://www.linkedin.com/company/rival1/about' }), /LinkedIn is never evidence/);
  assert.match(three({ quote: '' }), /quote required/);
  assert.match(three({ quote: 'the biggest travel BPO in India' }), /quote not found on the evidence page/);
  assert.match(three({ evidence_url: 'https://rival1.example.test/missing' }), /could not be read/);
  assert.match(three({ why: 'Has 400 staff in back-office work.' }), /number\(s\) 400 in why/);
  assert.match(three({ why: 'short' }), /why must be 10-600/);
  assert.match(three({ pages: Array.from({ length: 7 }, (_, i) => ({ url: `https://rival1.example.test/p${i}`, label: 'P' })) }), /at most 6 pages/);
  assert.match(three({ pages: [{ url: 'https://www.linkedin.com/company/rival1', label: 'LinkedIn' }] }), /LinkedIn pages are never watched/);
  assert.match(three({ pages: [{ url: 'http://rival1.example.test/a', label: 'A' }] }), /page URL must be https/);
  assert.match(errs(checkCompetitors([proposal(1), proposal(1, { website: 'https://other.example.test' }), proposal(3)], { pageText: compPage })), /proposed twice/);
  assert.ok(checkCompetitors([proposal(1, { pages: [{ url: 'https://elsewhere.example.test/x', label: 'X' }] }), proposal(2), proposal(3)], { pageText: compPage }).warnings.some((w) => /not on the competitor's website/.test(w)));
});

// ---------------------------------------------------------------- check-review

const review = (over = {}) => ({
  month: '2026-12-01',
  data: {
    summary: 'Rivals sell refund support; none shows rural delivery.',
    competitors: [{
      name: 'Rival 1 Services',
      strengths: ['Runs refund support for travel agencies from 3 centres [1].'],
      weaknesses: ['Its site names no quality or audit service [1].'],
      gaps_for_dhiti: ['Quality and audit for agencies is not offered by this rival [1].'],
      sources: [{ url: EVID(1), title: 'About', verified_on: TODAY, quote: 'runs back-office and refund support for travel agencies from 3 centres' }],
    }],
  },
  ...over,
});

test('check-review: every point cites a source whose quote is on the page', () => {
  assert.equal(checkReview(review(), { today: TODAY, pageText: compPage }).ok, true, errs(checkReview(review(), { today: TODAY, pageText: compPage })));
  const c = review().data.competitors[0];
  const one = (x, o = {}) => errs(checkReview(review({ data: { competitors: [{ ...c, ...x }] }, ...o }), { today: TODAY, pageText: compPage }));
  assert.match(one({ strengths: ['Very strong brand.'] }), /cite its source as \[n\]/);
  assert.match(one({ strengths: ['Strong brand [2].'] }), /cites \[2\], which is not in sources/);
  assert.match(one({ strengths: ['Has 9 centres [1].'] }), /number\(s\) 9/);
  assert.match(one({ sources: [] }), /sources\[\] required/);
  assert.match(one({ sources: [{ ...c.sources[0], quote: 'not on the page at all' }] }), /quote not found/);
  assert.match(one({ sources: [{ ...c.sources[0], url: 'https://www.linkedin.com/company/x' }] }), /LinkedIn/);
  assert.match(one({ weaknesses: undefined }), /weaknesses\[\] required/);
  assert.match(one({}, { month: '2026-12-02' }), /first day of the month/);
});

// ---------------------------------------------------------------- the CLI and the page cache

test('cli: check-brief reads the page cache, fetches a missing page once, exit status via ok', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'intel-brief-'));
  const cache = path.join(dir, 'pages');
  fs.mkdirSync(cache);
  const key = (u) => crypto.createHash('md5').update(u).digest('hex').slice(0, 12);
  fs.writeFileSync(path.join(cache, key(NEWS) + '.txt'), `URL: ${NEWS}\n\n${NEWS_PAGE}`);
  const fetched = [];
  const fetchImpl = async (u) => { fetched.push(u); return new Response(`<html><body><p>${RIVAL_PAGE}</p><script>x</script></body></html>`, { status: 200 }); };
  fs.writeFileSync(path.join(dir, 'brief.json'), JSON.stringify(brief()));
  const out = [];
  const r = await run(['check-brief', '--file', path.join(dir, 'brief.json'), '--pages', cache, '--today', TODAY], { stdout: { write: (s) => out.push(s) }, stderr: { write() {} }, fetchImpl });
  assert.equal(r.ok, true, errs(r));
  assert.deepEqual(fetched, [RIVAL]);
  assert.ok(fs.existsSync(path.join(cache, key(RIVAL) + '.txt')));
  assert.equal(JSON.parse(out.join('')).check, 'check-brief');

  fs.writeFileSync(path.join(dir, 'bad.json'), JSON.stringify(brief({ items: [{ ...brief().items[0], quote: 'made-up words' }], opportunities: [] })));
  const err = [];
  const bad = await run(['check-brief', '--file', path.join(dir, 'bad.json'), '--pages', cache, '--today', TODAY], { stdout: { write() {} }, stderr: { write: (s) => err.push(s) }, fetchImpl });
  assert.equal(bad.ok, false);
  assert.match(err.join(''), /check-brief: 2 problem\(s\)\n {2}FAIL item 0 .*quote not found/);

  fs.writeFileSync(path.join(dir, 'digest.json'), JSON.stringify(digest()));
  fs.writeFileSync(path.join(dir, 'numbers.json'), JSON.stringify(NUMBERS));
  assert.equal((await run(['check-digest', '--file', path.join(dir, 'digest.json'), '--numbers', path.join(dir, 'numbers.json'), '--today', TODAY], { stdout: { write() {} }, stderr: { write() {} } })).ok, true);
  await assert.rejects(run(['check-digest', '--file', path.join(dir, 'digest.json')], { stdout: { write() {} }, stderr: { write() {} } }), /--numbers <file> is required/);
  await assert.rejects(run(['nope'], { stdout: { write() {} }, stderr: { write() {} } }), /usage/);
});
