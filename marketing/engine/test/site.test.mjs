// Module 2 (Website & SEO weekly report): crawl checks, PSI, Google (JWT + APIs), weekly report and the collector.
// Every response is a fixture served by a fake fetch: no network. Fictional sites only (example.test).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crawl, uptime, CHECKS, parseRobots, robotsAllowed, parseHtml, sameUrl, SOFT_404_PATH } from '../src/site/crawl.js';
import { psi, psiMetrics } from '../src/site/psi.js';
import { buildJwt, parseServiceAccount, collectGoogle, explainGoogleError, SCOPES, gscPageDimension, mergeGscRows, collectIndexing, collectIndexingWithEnv } from '../src/site/google.js';
import { buildReport, lastWeekStart, THRESHOLDS } from '../src/site/report.js';
import { collect, main, parseArgs, dedupeMetrics } from '../src/site/collect.js';
import { scrub, registerSecret, istDate, isMondayIST } from '../src/site/common.js';

const CANON = 'https://www.example.test';
const BASE = 'http://local.test';
const WORDS = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
const DESC = 'A clear description of this example page that is long enough to be useful in search results.'; // 94 chars

// ---------------------------------------------------------------- fixtures

function html({ route = '/', title, desc, h1 = ['Main heading'], canonical, lang = 'en', og = true, body = '', words = WORDS, robots = 'index, follow', head = '' } = {}) {
  const t = title === undefined ? `Example page ${route} for the fixture site tests` : title;
  const c = canonical === undefined ? `${CANON}${route}` : canonical;
  if (desc === undefined) desc = `A clear description of the example page at ${route}, long enough to be useful in search results.`;
  return `<!doctype html><html${lang ? ` lang="${lang}"` : ''}><head><meta charset="utf-8">${t === null ? '' : `<title>${t}</title>`}`
    + `${desc === null ? '' : `<meta name="description" content="${desc}">`}<meta name="robots" content="${robots}">`
    + `${c === null ? '' : (Array.isArray(c) ? c : [c]).map((x) => `<link rel="canonical" href="${x}">`).join('')}`
    + `${og ? `<meta property="og:title" content="${t}"><meta property="og:image" content="${CANON}/og.jpg">` : ''}`
    + `<link rel="stylesheet" href="/site.css"><script type="application/ld+json">{"headline":"<h1>not a heading</h1>"}</script>${head}</head>`
    + `<body><!-- <h1>commented out</h1> --><nav><a href="/">Home</a> <a href="mailto:hi@example.test">Mail</a> <a href="#top">Top</a></nav>`
    + `${h1.map((x) => `<h1>${x}</h1>`).join('')}<p>${words}</p><img src="/img/ok.webp" alt="ok"><img src="/img/deco.webp" alt="">${body}</body></html>`;
}

const robotsOk = `User-agent: *\nAllow: /\nSitemap: ${CANON}/sitemap.xml\n`;
const sitemap = (routes) => `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${routes.map((r) => `<url><loc>${r.startsWith('http') ? r : CANON + r}</loc></url>`).join('')}</urlset>`;
const STATIC = { '/site.css': { body: 'body{}', type: 'text/css' }, '/img/ok.webp': { body: 'x', type: 'image/webp' }, '/img/deco.webp': { body: 'x', type: 'image/webp' }, '/og.jpg': { body: 'x', type: 'image/jpeg' } };

/** Fake fetch over a route table. Keys: path+query for the base origin, full href for anything else. */
function fakeSite(routes, base = BASE) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const key = u.origin === base ? u.pathname + u.search : u.href;
    calls.push({ url: u.href, method: init.method || 'GET' });
    let r = routes[key];
    if (r === undefined) r = routes['*'] ?? { status: 404, body: 'not found' };
    if (r instanceof Error) throw r;
    if (typeof r === 'string') r = { body: r };
    const status = r.status ?? 200;
    const headers = { 'content-type': r.type ?? 'text/html; charset=utf-8', ...(r.location ? { location: r.location } : {}), ...(r.headers || {}) };
    const noBody = init.method === 'HEAD' || [204, 301, 302, 303, 304, 307, 308].includes(status);
    return new Response(noBody ? null : (r.body ?? ''), { status, headers });
  };
  return { fetchImpl, calls };
}

const keysOf = (issues) => [...new Set(issues.map((i) => i.check_key))].sort();
const issueFor = (issues, key, route) => issues.filter((i) => i.check_key === key && (route == null || i.url === CANON + route));

// ---------------------------------------------------------------- crawl: quiet on a clean site

test('crawl: a clean prerendered site raises no issues and every check runs', async () => {
  const routes = { ...STATIC, '/robots.txt': { body: robotsOk, type: 'text/plain' }, '/sitemap.xml': { body: sitemap(['/', '/services/', '/blog/post/']), type: 'application/xml' },
    '/': html({ route: '/', body: '<a href="/services/">Services</a> <a href="/blog/post/">Post</a>' }),
    '/services/': html({ route: '/services/', body: '<a href="/blog/post/">Post</a>' }),
    '/blog/post/': html({ route: '/blog/post/', body: '<a href="https://external.example.org/x">ext</a>' }) };
  const { fetchImpl } = fakeSite(routes);
  const r = await crawl({ base: BASE, canonicalOrigin: CANON, fetchImpl, day: '2026-12-03' });
  assert.equal(r.source.status, 'ok');
  assert.deepEqual(r.issues, []);
  const pageKeys = Object.keys(CHECKS).filter((k) => CHECKS[k].scope === 'page');
  for (const k of [...pageKeys, 'robots_error', 'robots_missing', 'robots_disallow_all', 'robots_no_sitemap', 'sitemap_missing', 'sitemap_wrong_host', 'soft_404', 'internal_links_noncanonical']) {
    assert.ok(r.checked.check_keys.includes(k), `check ${k} ran`);
  }
  for (const u of ['/', '/services/', '/blog/post/', '/robots.txt', '/sitemap.xml']) assert.ok(r.checked.urls.includes(CANON + u), `${u} checked`);
  // host checks never run against a local copy
  assert.ok(!r.checked.check_keys.includes('host_redirect_wrong'));
  const m = Object.fromEntries(r.metrics.map((x) => [x.metric, x.value]));
  assert.equal(m.pages_checked, 3); assert.equal(m.pages_ok, 3); assert.equal(m.issues_high, 0); assert.equal(m.links_broken, 0);
  assert.ok(r.metrics.every((x) => x.source === 'crawl' && x.day === '2026-12-03' && /^[a-z0-9_]{1,60}$/.test(x.metric)));
});

// ---------------------------------------------------------------- crawl: every page check fires

test('crawl: every page-level check fires on the page that has the problem', async () => {
  const bad = html({ route: '/b/', title: 'Too short', desc: 'x'.repeat(170), h1: ['One', 'Two'], canonical: ['/elsewhere/', `${CANON}/b/`],
    robots: 'noindex, follow', head: '<script src="http://cdn.example.org/lib.js"></script>',
    body: '<img src="http://cdn.example.org/pic.jpg" alt="p"><a href="http://partner.example.org/">partner</a>'
      + '<a href="/missing/">dead</a><img src="/img/missing.png" alt="m"><a href="/old/">old</a><a href="/older/">older</a><a href="/c/index.html">c</a>' });
  const routes = { ...STATIC,
    '/robots.txt': { body: 'User-agent: *\nDisallow: /private/\n', type: 'text/plain' },
    '/sitemap.xml': { body: `<sitemapindex><sitemap><loc>${CANON}/pages.xml</loc></sitemap></sitemapindex>`, type: 'application/xml' },
    '/pages.xml': { body: sitemap(['/a/', '/b/', '/c/', '/d/', '/gone/', '/moved/', '/private/', 'http://other.example.org/x/']), type: 'application/xml' },
    '/a/': html({ route: '/a/', title: null, desc: null, h1: [], canonical: null, lang: '', og: false, words: 'Loading', body: '<img src="/img/ok.webp"><div id="root"></div>' }),
    '/b/': bad,
    '/c/': html({ route: '/c/', title: 'Same title used on two pages of the site', desc: DESC }),
    '/d/': html({ route: '/d/', title: 'Same title used on two pages of the site', desc: DESC }),
    '/gone/': { status: 404, body: 'nope' },
    '/moved/': { status: 301, location: '/c/' },
    '/private/': html({ route: '/private/', desc: 'Private page description that is unique and long enough for the checks to pass.' }),
    'http://other.example.org/x/': { status: 404 },
    '/old/': { status: 301, location: '/b/' },
    '/older/': { status: 301, location: '/old/' },
    [SOFT_404_PATH]: html({ route: '/' }),
  };
  const { fetchImpl } = fakeSite(routes);
  const r = await crawl({ base: BASE, canonicalOrigin: CANON, fetchImpl, day: '2026-12-03' });
  const I = r.issues;
  // page /a/
  for (const k of ['title_missing', 'meta_description_missing', 'h1_missing', 'canonical_missing', 'og_title_missing', 'og_image_missing', 'img_missing_alt', 'lang_missing', 'js_shell']) {
    assert.equal(issueFor(I, k, '/a/').length, 1, `${k} on /a/`);
  }
  assert.match(issueFor(I, 'img_missing_alt', '/a/')[0].detail, /1 image/); // alt="" is decorative and fine
  // page /b/
  for (const k of ['title_length', 'meta_description_length', 'h1_multiple', 'canonical_not_absolute', 'canonical_multiple', 'canonical_mismatch', 'noindex_in_sitemap',
    'mixed_content', 'insecure_link', 'broken_internal_link', 'broken_resource', 'internal_link_redirect', 'redirect_chain']) {
    assert.equal(issueFor(I, k, '/b/').length, 1, `${k} on /b/`);
  }
  assert.match(issueFor(I, 'broken_internal_link', '/b/')[0].detail, /\/missing\/ \(404\)/);
  assert.match(issueFor(I, 'broken_resource', '/b/')[0].detail, /\/img\/missing\.png \(404\)/);
  assert.match(issueFor(I, 'redirect_chain', '/b/')[0].detail, /\/older\/ \(2 hops\)/);
  assert.match(issueFor(I, 'mixed_content', '/b/')[0].detail, /2 image\/script/);
  assert.equal(issueFor(I, 'h1_multiple', '/b/')[0].severity, 'low');
  assert.equal(issueFor(I, 'canonical_mismatch', '/b/')[0].severity, 'high');
  // duplicates, sitemap problems, robots, site-wide
  assert.equal(issueFor(I, 'duplicate_title').length, 2);
  assert.deepEqual(issueFor(I, 'duplicate_title').map((i) => i.url).sort(), [`${CANON}/c/`, `${CANON}/d/`]);
  assert.equal(issueFor(I, 'duplicate_description').length, 2, 'c and d share DESC');
  assert.equal(issueFor(I, 'sitemap_url_not_200', '/gone/').length, 1);
  assert.equal(issueFor(I, 'sitemap_url_redirect', '/moved/').length, 1);
  assert.equal(issueFor(I, 'robots_blocked', '/private/').length, 1);
  assert.equal(issueFor(I, 'sitemap_wrong_host').length, 1);
  assert.equal(issueFor(I, 'robots_no_sitemap').length, 1);
  assert.equal(issueFor(I, 'soft_404', '/').length, 1);
  assert.equal(issueFor(I, 'internal_links_noncanonical', '/').length, 1);
  // quiet where it should be
  assert.equal(issueFor(I, 'title_missing', '/c/').length, 0);
  assert.equal(issueFor(I, 'canonical_mismatch', '/c/').length, 0);
  assert.equal(issueFor(I, 'js_shell', '/b/').length, 0);
  assert.equal(issueFor(I, 'h1_missing', '/b/').length, 0, 'h1 inside a comment or JSON-LD is not counted, real ones are');
  assert.equal(issueFor(I, 'robots_disallow_all').length, 0);
  // every check key used exists with a valid severity
  for (const i of I) { assert.ok(CHECKS[i.check_key]); assert.ok(['high', 'medium', 'low'].includes(i.severity)); assert.ok(i.detail.length <= 1000); }
  // a page that did not load is not "checked" for its page checks (so the server cannot mark them fixed)
  assert.ok(!r.checked.urls.includes(`${CANON}/gone/`));
  assert.ok(r.checked.urls.includes(`${CANON}/b/`));
});

test('crawl: robots and sitemap site-level checks', async () => {
  const run = async (routes) => (await crawl({ base: BASE, canonicalOrigin: CANON, fetchImpl: fakeSite({ ...STATIC, '/': html(), ...routes }).fetchImpl })).issues;
  assert.deepEqual(keysOf(await run({ '/robots.txt': { body: 'User-agent: *\nDisallow: /\n', type: 'text/plain' }, '/sitemap.xml': sitemap(['/']) })),
    ['robots_blocked', 'robots_disallow_all', 'robots_no_sitemap']);
  assert.deepEqual(keysOf(await run({ '/robots.txt': { status: 404 }, '/sitemap.xml': sitemap(['/']) })), ['robots_missing']);
  const err = await crawl({ base: BASE, canonicalOrigin: CANON, fetchImpl: fakeSite({ ...STATIC, '/': html(), '/robots.txt': { status: 503 }, '/sitemap.xml': sitemap(['/']) }).fetchImpl });
  assert.deepEqual(keysOf(err.issues), ['robots_error']);
  assert.ok(!err.checked.check_keys.includes('robots_blocked') || !err.checked.urls.includes(`${CANON}/`), 'robots_blocked is not claimed when robots.txt failed');
  // no sitemap: high issue, the home page is still checked
  const noMap = await crawl({ base: BASE, canonicalOrigin: CANON, fetchImpl: fakeSite({ ...STATIC, '/': html(), '/robots.txt': { body: robotsOk, type: 'text/plain' } }).fetchImpl });
  assert.deepEqual(keysOf(noMap.issues), ['sitemap_missing']);
  assert.equal(noMap.issues[0].severity, 'high');
  assert.equal(noMap.pages_checked, 1);
  assert.match(noMap.source.detail, /home page only/);
  // invalid sitemap
  assert.deepEqual(keysOf(await run({ '/robots.txt': { body: robotsOk, type: 'text/plain' }, '/sitemap.xml': '<html>oops</html>' })), ['sitemap_missing']);
  // the whole site down -> crawl source error, no metrics
  const down = await crawl({ base: BASE, canonicalOrigin: CANON, fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  assert.equal(down.source.status, 'error');
  assert.deepEqual(down.metrics, []);
});

test('crawl: domain variants are checked only against the real origin', async () => {
  const routes = { ...STATIC, '/robots.txt': { body: robotsOk, type: 'text/plain' }, '/sitemap.xml': sitemap(['/']), '/': html(),
    'http://www.example.test/': { status: 301, location: `${CANON}/` },
    'https://example.test/': { status: 301, location: 'http://www.example.test/' }, // two hops
    'http://example.test/': { status: 200, body: 'parked page' } };
  const { fetchImpl } = fakeSite(routes, CANON);
  const r = await crawl({ base: CANON, canonicalOrigin: CANON, fetchImpl });
  assert.deepEqual(issueFor(r.issues, 'host_redirect_chain').map((i) => i.url), ['https://example.test/']);
  assert.deepEqual(issueFor(r.issues, 'host_redirect_wrong').map((i) => i.url), ['http://example.test/']);
  assert.equal(issueFor(r.issues, 'host_redirect_wrong')[0].severity, 'high');
  assert.ok(r.checked.urls.includes('http://www.example.test/'));
});

test('crawl: page and link caps keep the checked list honest', async () => {
  const links = Array.from({ length: 6 }, (_, i) => `<a href="/l${i}/">l</a>`).join('');
  const routes = { ...STATIC, '/robots.txt': { body: robotsOk, type: 'text/plain' }, '/sitemap.xml': sitemap(['/', '/x/', '/y/']), '/': html({ body: links }), '/x/': html({ route: '/x/' }), '/y/': html({ route: '/y/' }), '*': html({ route: '/z/' }) };
  const r = await crawl({ base: BASE, canonicalOrigin: CANON, fetchImpl: fakeSite(routes).fetchImpl, maxPages: 2, maxLinks: 2 });
  assert.equal(r.pages_checked, 2);
  assert.match(r.source.detail, /checked the first 2/);
  assert.match(r.source.detail, /not checked \(cap 2\)/);
  assert.ok(!r.checked.check_keys.includes('broken_internal_link') || !r.checked.urls.includes(`${CANON}/`), 'home links were not all checked, so no link check is claimed for home');
});

test('robots.txt parsing follows Google rules', () => {
  const rb = parseRobots('# c\nUser-agent: *\nDisallow: /admin\nAllow: /admin/public\nDisallow: /*.pdf$\n\nUser-agent: Googlebot\nUser-agent: Bingbot\nDisallow: /g-only/\nSitemap: https://x.test/s.xml');
  assert.deepEqual(rb.sitemaps, ['https://x.test/s.xml']);
  assert.equal(robotsAllowed(rb, '/admin/x', 'otherbot'), false);
  assert.equal(robotsAllowed(rb, '/admin/public/x', 'otherbot'), true, 'longest match wins');
  assert.equal(robotsAllowed(rb, '/files/a.pdf', 'otherbot'), false);
  assert.equal(robotsAllowed(rb, '/files/a.pdf?x=1', 'otherbot'), true, '$ anchors the end');
  assert.equal(robotsAllowed(rb, '/admin/x', 'googlebot'), true, 'a specific group replaces *');
  assert.equal(robotsAllowed(rb, '/g-only/a', 'googlebot'), false);
  assert.equal(robotsAllowed(parseRobots('User-agent: *\nDisallow:\n'), '/', 'googlebot'), true, 'empty Disallow allows all');
  assert.equal(robotsAllowed(parseRobots('User-agent: *\nDisallow: /p\nAllow: /p\n'), '/p', 'googlebot'), true, 'a tie goes to Allow');
});

test('HTML parsing ignores scripts, comments and noscript; sameUrl normalises', () => {
  const h = parseHtml('<html lang="en-IN"><head><title> A &amp; B </title><meta content="D &rsquo;s" name="description"></head><body><noscript><h1>x</h1><img src="/n.gif"></noscript><script>var s="<h1>";</script><h1><span>Real</span></h1><img alt src="/a.png"></body></html>');
  assert.equal(h.lang, 'en-IN');
  assert.equal(h.title, 'A & B');
  assert.equal(h.description, 'D ’s');
  assert.deepEqual(h.h1s, ['Real']);
  assert.deepEqual(h.imgsNoAlt, []);
  assert.ok(sameUrl('https://www.x.test/a/', 'https://WWW.x.test/a'));
  assert.ok(sameUrl('https://www.x.test/a/index.html', 'https://www.x.test/a/'));
  assert.ok(!sameUrl('http://www.x.test/a/', 'https://www.x.test/a/'));
  assert.ok(!sameUrl('https://x.test/a/', 'https://www.x.test/a/'));
});

test('uptime: up/down per key page, response time only when an answer came', async () => {
  const { fetchImpl } = fakeSite({ '/': 'ok', '/services/': { status: 503 }, '/contact/': new TypeError('fetch failed'), '/blog/': { status: 301, location: '/' } });
  const r = await uptime({ base: BASE, fetchImpl, day: '2026-12-03' });
  const v = (metric, dim) => r.metrics.find((m) => m.metric === metric && m.dimension === dim)?.value;
  assert.equal(v('up', '/'), 1); assert.equal(v('up', '/services/'), 0); assert.equal(v('up', '/contact/'), 0); assert.equal(v('up', '/blog/'), 1);
  assert.equal(v('response_ms', '/contact/'), undefined);
  assert.equal(r.source.status, 'ok');
  assert.match(r.source.detail, /2 of 4 pages up/);
});

// ---------------------------------------------------------------- PSI

const PSI_FIXTURE = {
  loadingExperience: { origin_fallback: false, metrics: { INTERACTION_TO_NEXT_PAINT: { percentile: 180 }, LARGEST_CONTENTFUL_PAINT_MS: { percentile: 2300 }, CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 5 } } },
  lighthouseResult: {
    categories: { performance: { score: 0.87 }, accessibility: { score: 0.96 }, 'best-practices': { score: 1 }, seo: { score: 0.92 } },
    audits: { 'largest-contentful-paint': { numericValue: 2512.4 }, 'cumulative-layout-shift': { numericValue: 0.01234 }, 'total-blocking-time': { numericValue: 120.6 }, 'first-contentful-paint': { numericValue: 900.2 } },
  },
};

test('psi: metrics from a PSI v5 response, field data only for the page itself', () => {
  const m = Object.fromEntries(psiMetrics(PSI_FIXTURE).map((x) => [x.metric, x.value]));
  assert.deepEqual(m, { performance: 87, accessibility: 96, best_practices: 100, seo: 92, lcp_ms: 2512, cls: 0.012, tbt_ms: 121, fcp_ms: 900, field_inp_ms: 180, field_lcp_ms: 2300, field_cls: 0.05 });
  const fallback = psiMetrics({ ...PSI_FIXTURE, loadingExperience: { ...PSI_FIXTURE.loadingExperience, origin_fallback: true } });
  assert.ok(!fallback.some((x) => x.metric.startsWith('field_')));
  assert.throws(() => psiMetrics({ lighthouseResult: { runtimeError: { code: 'FAILED_DOCUMENT_REQUEST', message: 'x' } } }), /could not test/);
});

test('psi: ok, quota error, and not_connected for a local base; the key never leaks', async () => {
  const seen = [];
  const okFetch = async (url) => { seen.push(url); return new Response(JSON.stringify(PSI_FIXTURE), { status: 200 }); };
  const r = await psi({ base: CANON, paths: ['/', '/a/'], apiKey: 'psi-key-0123456789', fetchImpl: okFetch, day: '2026-12-03' });
  assert.equal(r.source.status, 'ok');
  assert.equal(r.metrics.filter((m) => m.metric === 'performance').length, 4);
  assert.ok(r.metrics.some((m) => m.dimension === 'mobile:/a/') && r.metrics.some((m) => m.dimension === 'desktop:/'));
  assert.ok(seen.every((u) => u.includes('key=psi-key-0123456789') && u.includes('category=best-practices')));
  assert.ok(!JSON.stringify(r).includes('psi-key-0123456789'));
  const quota = await psi({ base: CANON, paths: ['/'], fetchImpl: async () => new Response(JSON.stringify({ error: { message: 'Quota exceeded' } }), { status: 429 }), day: 'x' });
  assert.equal(quota.source.status, 'error');
  assert.match(quota.source.detail, /quota/i);
  assert.equal(quota.metrics.length, 0);
  const local = await psi({ base: 'http://localhost:4173', fetchImpl: async () => { throw new Error('must not be called'); } });
  assert.equal(local.source.status, 'not_connected');
});

// ---------------------------------------------------------------- Google

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = { type: 'service_account', client_email: 'reader@example-project.iam.gserviceaccount.test', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), private_key_id: 'kid-0123456789abcdef', token_uri: 'https://oauth2.googleapis.com/token' };

test('google: RS256 JWT is built and verifies with the public key', () => {
  const sa = parseServiceAccount(JSON.stringify(SA));
  const now = Date.UTC(2026, 11, 3, 2, 37);
  const jwt = buildJwt(sa, { now });
  const [h, c, s] = jwt.split('.');
  const dec = (x) => JSON.parse(Buffer.from(x, 'base64url').toString());
  assert.deepEqual(dec(h), { alg: 'RS256', typ: 'JWT' });
  const claims = dec(c);
  assert.equal(claims.iss, SA.client_email);
  assert.equal(claims.aud, 'https://oauth2.googleapis.com/token');
  assert.equal(claims.scope, SCOPES.join(' '));
  assert.ok(claims.scope.includes('webmasters.readonly') && claims.scope.includes('analytics.readonly'));
  assert.equal(claims.exp - claims.iat, 3600);
  assert.equal(claims.iat, Math.floor(now / 1000));
  assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${h}.${c}`), publicKey, Buffer.from(s, 'base64url')));
  assert.ok(!crypto.verify('RSA-SHA256', Buffer.from(`${h}.${c}x`), publicKey, Buffer.from(s, 'base64url')));
  // the private key is redacted from anything we print
  assert.ok(!scrub(`oops ${SA.private_key}`).includes('PRIVATE KEY'));
});

test('google: missing or broken configuration is not_connected/error with a plain detail', async () => {
  const none = await collectGoogle({ env: {}, today: '2026-12-03', fetchImpl: async () => { throw new Error('no network'); } });
  assert.equal(none.gsc.source.status, 'not_connected');
  assert.equal(none.ga4.source.status, 'not_connected');
  assert.match(none.gsc.source.detail, /GOOGLE_SA_JSON/);
  const bad = await collectGoogle({ env: { GOOGLE_SA_JSON: '{"type":"user", "secret":"s3cr3t-value-123"}' }, today: '2026-12-03' });
  assert.equal(bad.gsc.source.status, 'error');
  assert.ok(!bad.gsc.source.detail.includes('s3cr3t'));
  assert.throws(() => parseServiceAccount('not json {'), /not valid JSON/);
  assert.match(explainGoogleError('gsc', 403, { error: { message: 'User does not have sufficient permission for site' } }, 'sc-domain:x.test'), /no access to the Search Console property sc-domain:x\.test/);
  assert.match(explainGoogleError('ga4', 403, { error: { message: 'Google Analytics Data API has not been used in project 123 before or it is disabled' } }, '1'), /not enabled/);
  assert.match(explainGoogleError('ga4', 403, { error: { message: 'User does not have sufficient permissions for this property.' } }, '42'), /no access to GA4 property 42/);
});

/** Fake Google: token endpoint, Search Console and GA4 Data API (keyEvents rejected, conversions accepted). */
function fakeGoogle({ gscStatus = 200, ga4Status = 200, breakdownStatus = 200, channelStatus = 200, pageRows = null, queryRows = null, landingRows = null } = {}) {
  const calls = [];
  const days = Array.from({ length: 14 }, (_, i) => `2026-11-${String(16 + i).padStart(2, '0')}`); // 16..29 Nov
  const fetchImpl = async (url, init = {}) => {
    const body = init.body && typeof init.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : init.body;
    calls.push({ url, body, auth: init.headers?.authorization });
    const json = (status, o) => new Response(JSON.stringify(o), { status });
    if (url === 'https://oauth2.googleapis.com/token') return json(200, { access_token: 'ya29.fake-access-token-123456', expires_in: 3600 });
    if (url.startsWith('https://searchconsole.googleapis.com/')) {
      if (gscStatus !== 200) return json(gscStatus, { error: { message: 'User does not have sufficient permission for site' } });
      if (body.dimensions?.[0] === 'date') return json(200, { rows: days.map((d, i) => ({ keys: [d], clicks: i < 7 ? 2 : 4, impressions: 100, ctr: 0.03, position: 12.345 })) });
      if (body.dimensions?.[0] === 'page' && pageRows) return json(200, { rows: pageRows });
      if (body.dimensions?.[0] === 'query' && queryRows) return json(200, { rows: queryRows });
      if (body.dimensions?.[0] === 'page') return json(200, { rows: [['/a/', 10], ['/b/', 6], ['/c/', 4], ['/', 3]].map(([p, c]) => ({ keys: [`https://www.dhitiservices.com${p}`], clicks: c, impressions: 50, ctr: c / 50, position: 8 })) });
      if (body.dimensions?.[0] === 'query') return json(200, { rows: [{ keys: ['travel back office'], clicks: 5, impressions: 40, ctr: 0.125, position: 6.5 }] });
      // weekly totals (no dimensions)
      return json(200, { rows: [body.startDate === '2026-11-23' ? { clicks: 28, impressions: 700, ctr: 0.04, position: 11 } : { clicks: 14, impressions: 700, ctr: 0.02, position: 14 }] });
    }
    if (url.startsWith('https://analyticsdata.googleapis.com/')) {
      if (ga4Status !== 200) return json(ga4Status, { error: { message: 'User does not have sufficient permissions for this property.' } });
      const names = body.metrics.map((m) => m.name);
      if (names.includes('keyEvents')) return json(400, { error: { message: 'Did you mean conversions? Field keyEvents is not a valid metric.' } });
      const headers = names.map((name) => ({ name }));
      if (body.dimensions?.[0]?.name === 'date') return json(200, { metricHeaders: headers, rows: days.map((d) => ({ dimensionValues: [{ value: d.replace(/-/g, '') }], metricValues: names.map(() => ({ value: '5' })) })) });
      if (body.dimensions?.[0]?.name === 'landingPage' && landingRows) return json(200, { metricHeaders: headers, rows: landingRows.map(([pg, v]) => ({ dimensionValues: [{ value: pg }], metricValues: names.map(() => ({ value: String(v) })) })) });
      if (body.dimensions?.[0]?.name === 'landingPage') return json(200, { metricHeaders: headers, rows: [{ dimensionValues: [{ value: '/services/' }], metricValues: names.map(() => ({ value: '9' })) }] });
      // made-up sample breakdowns (round numbers, not real traffic)
      if (body.dimensions?.[0]?.name === 'country') {
        if (breakdownStatus !== 200) return json(breakdownStatus, { error: { message: `Field country is not valid for ${url.split('/').pop().split(':')[0]}.` } });
        return json(200, { metricHeaders: headers, rows: [['Country A', '40'], ['Country B', '20'], ['(not set)', '10'], ['', '5']].map(([c, v]) => ({ dimensionValues: [{ value: c }], metricValues: [{ value: v }] })) });
      }
      if (body.dimensions?.[0]?.name === 'sessionDefaultChannelGroup' && channelStatus === 'timeout') throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      if (body.dimensions?.[0]?.name === 'sessionDefaultChannelGroup' && channelStatus !== 200) return json(channelStatus, { error: { message: 'Exhausted property tokens per day.' } });
      if (body.dimensions?.[0]?.name === 'sessionDefaultChannelGroup') return json(200, { metricHeaders: headers, rows: [['Organic Search', '30'], ['Direct', '20'], ['Referral', '10']].map(([c, v]) => ({ dimensionValues: [{ value: c }], metricValues: [{ value: v }] })) });
      const cur = body.dateRanges[0].startDate === '2026-11-23';
      return json(200, { metricHeaders: headers, rows: [{ metricValues: names.map((n) => ({ value: String(cur ? (n === 'conversions' ? 3 : 100) : (n === 'conversions' ? 1 : 70)) })) }] });
    }
    throw new Error(`unexpected ${url}`);
  };
  return { fetchImpl, calls };
}

test('google: Search Console and GA4 metrics, top pages, weekly totals and the conversions fallback', async () => {
  const { fetchImpl, calls } = fakeGoogle();
  const env = { GOOGLE_SA_JSON: JSON.stringify(SA), GA4_PROPERTY_ID: '123456789' };
  const r = await collectGoogle({ env, today: '2026-11-30', fetchImpl, weekStart: '2026-11-23' });
  assert.equal(r.gsc.source.status, 'ok');
  assert.equal(r.ga4.source.status, 'ok');
  assert.ok(calls.some((c) => c.url.includes(encodeURIComponent('sc-domain:dhitiservices.com'))), 'default property');
  assert.ok(calls.filter((c) => c.url !== 'https://oauth2.googleapis.com/token').every((c) => c.auth === 'Bearer ya29.fake-access-token-123456'));
  const g = (metric, dim = '') => r.gsc.metrics.find((m) => m.metric === metric && m.dimension === dim);
  assert.equal(r.gsc.metrics.filter((m) => m.metric === 'clicks' && m.dimension === '').length, 14);
  assert.equal(g('clicks').day, '2026-11-16');
  assert.equal(g('position').value, 12.35);
  assert.equal(g('page_clicks_7d', '/a/').value, 10);
  assert.equal(g('page_clicks_7d', '/a/').day, '2026-11-29');
  assert.equal(g('query_position_7d', 'travel back office').value, 6.5);
  assert.deepEqual(r.gsc.window, { start: '2026-11-23', end: '2026-11-29' });
  assert.equal(r.gsc.weeks.cur.clicks, 28);
  assert.equal(r.gsc.weeks.prev.clicks, 14);
  assert.deepEqual(r.gsc.topPages.map((p) => p.page), ['/a/', '/b/', '/c/', '/']);
  const a = (metric, dim = '') => r.ga4.metrics.find((m) => m.metric === metric && m.dimension === dim);
  assert.equal(a('key_events').value, 5, 'conversions stored as key_events');
  assert.match(r.ga4.source.detail, /"conversions"/);
  assert.equal(a('landing_sessions_7d', '/services/').value, 9);
  // 7-day country and channel breakdowns: same window as the landing pages, day = window end, empty names dropped
  assert.deepEqual(r.ga4.metrics.filter((m) => m.metric === 'country_sessions_7d').map((m) => [m.dimension, m.value, m.day]),
    [['Country A', 40, '2026-11-29'], ['Country B', 20, '2026-11-29'], ['(not set)', 10, '2026-11-29']]);
  assert.deepEqual(r.ga4.metrics.filter((m) => m.metric === 'channel_sessions_7d').map((m) => [m.dimension, m.value]),
    [['Organic Search', 30], ['Direct', 20], ['Referral', 10]]);
  const ga4Calls = calls.filter((c) => c.url.startsWith('https://analyticsdata.googleapis.com/'));
  const landingCall = ga4Calls.find((c) => c.body.dimensions?.[0]?.name === 'landingPage');
  for (const [dim, limit] of [['country', 25], ['sessionDefaultChannelGroup', 15]]) {
    const c = ga4Calls.find((x) => x.body.dimensions?.[0]?.name === dim);
    assert.ok(c, `${dim} report requested`);
    assert.ok(c.url.endsWith('/123456789:runReport'));
    assert.deepEqual(c.body.dateRanges, landingCall.body.dateRanges, `${dim} uses the landing-page window`);
    assert.deepEqual(c.body.metrics, [{ name: 'sessions' }]);
    assert.equal(c.body.limit, limit);
    assert.deepEqual(c.body.orderBys, [{ metric: { metricName: 'sessions' }, desc: true }]);
  }
  assert.match(r.ga4.source.detail, /1 landing pages, plus sessions by country and by channel, for the last 7 days/);
  assert.ok(!/Country A|Organic Search|\b40\b/.test(r.ga4.source.detail), 'the detail names no breakdown values');
  assert.equal(r.ga4.weeks.cur.total_users, 100);
  assert.equal(r.ga4.weeks.prev.key_events, 1);
  for (const m of [...r.gsc.metrics, ...r.ga4.metrics]) {
    assert.match(m.day, /^\d{4}-\d{2}-\d{2}$/); assert.match(m.metric, /^[a-z0-9_]{1,60}$/); assert.ok(Number.isFinite(m.value));
  }
  assert.ok(!JSON.stringify(r).includes('ya29.'), 'the access token is never in the output');
  const noGa = await collectGoogle({ env: { GOOGLE_SA_JSON: JSON.stringify(SA) }, today: '2026-11-30', fetchImpl });
  assert.equal(noGa.ga4.source.status, 'not_connected');
  assert.match(noGa.ga4.source.detail, /GA4_PROPERTY_ID/);
});

// Search Console lists fragment URLs (rich results), http and https, and long URLs that only differ past 500
// characters as separate rows; metrics_daily is unique on (day, source, metric, dimension), so they must be merged.
const SITE = 'https://www.dhitiservices.com';
const LONG = '/' + 'p'.repeat(600);
const COLLIDING_PAGES = [
  { keys: [`${SITE}/blog/x/`], clicks: 6, impressions: 100, ctr: 0.06, position: 4 },
  { keys: [`${SITE}/a/`], clicks: 5, impressions: 50, ctr: 0.1, position: 3 },
  { keys: [`${SITE}/blog/x/#faq`], clicks: 2, impressions: 300, ctr: 0.0067, position: 8 },
  { keys: ['http://www.dhitiservices.com/blog/x/'], clicks: 0, impressions: 0, ctr: 0, position: 20 },
  { keys: ['https://dhitiservices.com/b/#top'], clicks: 1, impressions: 10, ctr: 0.1, position: 9 },
  { keys: ['https://dhitiservices.com/b/'], clicks: 1, impressions: 10, ctr: 0.1, position: 5 },
  { keys: [`${SITE}/z/`], clicks: 0, impressions: 0, ctr: 0, position: 3 },
  { keys: [`${SITE}/z/#y`], clicks: 0, impressions: 0, ctr: 0, position: 6 },
  { keys: [`${SITE}${LONG}?a=1`], clicks: 1, impressions: 20, ctr: 0.05, position: 2 },
  { keys: [`${SITE}${LONG}?b=2`], clicks: 1, impressions: 60, ctr: 0.0167, position: 6 },
];
const COLLIDING_QUERIES = [
  { keys: ['q'.repeat(500) + ' one'], clicks: 3, impressions: 30, ctr: 0.1, position: 2 },
  { keys: ['q'.repeat(500) + ' two'], clicks: 1, impressions: 10, ctr: 0.1, position: 6 },
  { keys: ['travel back office'], clicks: 5, impressions: 40, ctr: 0.125, position: 6.5 },
];
const keyOf = (m) => `${m.day}|${m.source}|${m.metric}|${m.dimension}`;
const dupKeys = (metrics) => { const seen = new Set(); return metrics.map(keyOf).filter((k) => (seen.has(k) ? true : (seen.add(k), false))); };

test('google: page dimensions drop the fragment and the scheme on the site host; other hosts keep the URL without #', () => {
  assert.equal(gscPageDimension(`${SITE}/blog/x/#faq`), '/blog/x/');
  assert.equal(gscPageDimension('http://www.dhitiservices.com/blog/x/?a=1#faq'), '/blog/x/?a=1');
  assert.equal(gscPageDimension('https://dhitiservices.com/b/#top'), 'https://dhitiservices.com/b/');
  assert.equal(gscPageDimension('not a url'), 'not a url');
  assert.equal(gscPageDimension(`${SITE}${LONG}`).length, 500);
  assert.equal(gscPageDimension(`${CANON}/x/#y`, 'www.example.test'), '/x/');
});

test('google: rows that share a dimension are merged (sums, weighted position, ctr from the sums)', () => {
  const m = mergeGscRows([
    { keys: ['a'], clicks: 6, impressions: 100, position: 4 },
    { keys: ['a'], clicks: 2, impressions: 300, position: 8 },
    { keys: ['a'], clicks: 0, impressions: 0, position: 20 }, // no impressions: no weight
    { keys: ['b'], clicks: 9, impressions: 30, position: 1.234 },
    { keys: ['z'], clicks: 0, impressions: 0, position: 3 },
    { keys: ['z'], clicks: 0, impressions: 0, position: 6 },
  ]);
  assert.deepEqual(m, [
    { dimension: 'b', clicks: 9, impressions: 30, ctr: 0.3, position: 1.23 },
    { dimension: 'a', clicks: 8, impressions: 400, ctr: 0.02, position: 7 },
    { dimension: 'z', clicks: 0, impressions: 0, ctr: 0, position: 4.5 },
  ]);
  assert.deepEqual(mergeGscRows([]), []);
});

test('google: colliding Search Console pages and queries and GA4 landing pages are merged, never sent twice', async () => {
  const { fetchImpl } = fakeGoogle({ pageRows: COLLIDING_PAGES, queryRows: COLLIDING_QUERIES,
    landingRows: [['/services/', 9], ['', 2], ['(not set)', 1], [`${LONG}a`, 4], [`${LONG}b`, 5]] });
  const env = { GOOGLE_SA_JSON: JSON.stringify(SA), GA4_PROPERTY_ID: '123456789' };
  const r = await collectGoogle({ env, today: '2026-11-30', fetchImpl, weekStart: '2026-11-23' });
  assert.equal(r.gsc.source.status, 'ok');
  assert.equal(r.ga4.source.status, 'ok');
  assert.deepEqual(dupKeys(r.gsc.metrics), []);
  assert.deepEqual(dupKeys(r.ga4.metrics), []);
  const g = (metric, dim) => r.gsc.metrics.filter((m) => m.metric === metric && m.dimension === dim).map((m) => m.value);
  // /blog/x/ = https + #faq + http: 8 clicks, 400 impressions, ctr 0.02, position (4*100 + 8*300) / 400 = 7
  assert.deepEqual(g('page_clicks_7d', '/blog/x/'), [8]);
  assert.deepEqual(g('page_impressions_7d', '/blog/x/'), [400]);
  assert.deepEqual(g('page_ctr_7d', '/blog/x/'), [0.02]);
  assert.deepEqual(g('page_position_7d', '/blog/x/'), [7]);
  assert.deepEqual(g('page_position_7d', 'https://dhitiservices.com/b/'), [7]);
  assert.deepEqual(g('page_clicks_7d', 'https://dhitiservices.com/b/'), [2]);
  assert.deepEqual(g('page_ctr_7d', '/z/'), [0]);
  assert.deepEqual(g('page_position_7d', '/z/'), [4.5], 'no impressions: plain mean');
  const long = `${LONG}`.slice(0, 500);
  assert.deepEqual(g('page_clicks_7d', long), [2]);
  assert.deepEqual(g('page_position_7d', long), [5], '(2*20 + 6*60) / 80');
  assert.deepEqual(g('page_ctr_7d', long), [0.025]);
  assert.deepEqual(g('query_clicks_7d', 'q'.repeat(500)), [4]);
  assert.deepEqual(g('query_position_7d', 'q'.repeat(500)), [3], '(2*30 + 6*10) / 40');
  // topPages merged the same way, highest clicks first, one entry per page
  assert.deepEqual(r.gsc.topPages.map((p) => [p.page, p.clicks, p.impressions]),
    [['/blog/x/', 8, 400], ['/a/', 5, 50], ['https://dhitiservices.com/b/', 2, 20], [long, 2, 80], ['/z/', 0, 0]]);
  assert.match(r.gsc.source.detail, /top 5 pages and 2 queries/);
  // GA4 landing pages: an empty value is "(not set)" and is summed with it; values cut at 500 characters are summed
  const a = (metric, dim) => r.ga4.metrics.filter((m) => m.metric === metric && m.dimension === dim).map((m) => m.value);
  assert.deepEqual(a('landing_sessions_7d', '(not set)'), [3]);
  assert.deepEqual(a('landing_sessions_7d', ''), []);
  assert.deepEqual(a('landing_sessions_7d', long), [9]);
  assert.deepEqual(a('landing_sessions_7d', '/services/'), [9]);
  assert.match(r.ga4.source.detail, /3 landing pages/);
  for (const m of [...r.gsc.metrics, ...r.ga4.metrics]) assert.ok(m.dimension.length <= 500 && Number.isFinite(m.value));
});

test('google: 403 from both APIs becomes an "no access" error per source', async () => {
  const { fetchImpl } = fakeGoogle({ gscStatus: 403, ga4Status: 403 });
  const r = await collectGoogle({ env: { GOOGLE_SA_JSON: JSON.stringify(SA), GA4_PROPERTY_ID: '4242424', GSC_PROPERTY: 'https://www.example.test/' }, today: '2026-11-30', fetchImpl });
  assert.equal(r.gsc.source.status, 'error');
  assert.match(r.gsc.source.detail, /no access to the Search Console property https:\/\/www\.example\.test\//);
  assert.equal(r.ga4.source.status, 'error');
  assert.match(r.ga4.source.detail, /no access to GA4 property 4242424/);
  assert.deepEqual(r.gsc.metrics, []);
});

test('google: a refused breakdown report drops only its own rows; daily, landing and weekly numbers are kept', async () => {
  const { fetchImpl } = fakeGoogle({ breakdownStatus: 404 });
  const r = await collectGoogle({ env: { GOOGLE_SA_JSON: JSON.stringify(SA), GA4_PROPERTY_ID: '4242424' }, today: '2026-11-30', fetchImpl, weekStart: '2026-11-23' });
  assert.equal(r.gsc.source.status, 'ok');
  assert.equal(r.ga4.source.status, 'ok');
  assert.equal(r.ga4.metrics.filter((m) => m.metric === 'sessions' && m.dimension === '').length, 14, 'daily rows kept');
  assert.ok(r.ga4.metrics.some((m) => m.metric === 'landing_sessions_7d'), 'landing rows kept');
  assert.ok(r.ga4.metrics.some((m) => m.metric === 'sessions_7d'), 'weekly rows kept');
  assert.equal(r.ga4.weeks.cur.total_users, 100);
  assert.equal(r.ga4.metrics.filter((m) => m.metric === 'country_sessions_7d').length, 0, 'no country rows');
  assert.equal(r.ga4.metrics.filter((m) => m.metric === 'channel_sessions_7d').length, 3, 'channel rows kept');
  assert.match(r.ga4.source.detail, /plus sessions by channel, for the last 7 days/);
  assert.match(r.ga4.source.detail, /; sessions by country \(Google answered 404: Field country is not valid for <property>\.\) unavailable$/);
  assert.ok(!r.ga4.source.detail.includes('4242424'), 'the property ID is not printed');
  assert.ok(!JSON.stringify(r).includes('ya29.'));
});

test('google: quota and timeout on both breakdowns keep GA4 ok with a plain note and no breakdown rows', async () => {
  const { fetchImpl } = fakeGoogle({ breakdownStatus: 429, channelStatus: 'timeout' });
  const r = await collectGoogle({ env: { GOOGLE_SA_JSON: JSON.stringify(SA), GA4_PROPERTY_ID: '4242424' }, today: '2026-11-30', fetchImpl });
  assert.equal(r.ga4.source.status, 'ok');
  assert.equal(r.ga4.metrics.filter((m) => /^(country|channel)_sessions_7d$/.test(m.metric)).length, 0);
  assert.ok(r.ga4.metrics.some((m) => m.metric === 'key_events'), 'daily rows kept');
  assert.match(r.ga4.source.detail, /1 landing pages for the last 7 days/);
  assert.match(r.ga4.source.detail, /sessions by country \(the Google Analytics Data API quota was exceeded\) and by channel \(request failed: The operation was aborted due to timeout\) unavailable$/);
  const { fetchImpl: f2 } = fakeGoogle({ channelStatus: 503 });
  const r2 = await collectGoogle({ env: { GOOGLE_SA_JSON: JSON.stringify(SA), GA4_PROPERTY_ID: '4242424' }, today: '2026-11-30', fetchImpl: f2 });
  assert.equal(r2.ga4.source.status, 'ok');
  assert.match(r2.ga4.source.detail, /plus sessions by country, for the last 7 days/);
  assert.match(r2.ga4.source.detail, /sessions by channel \(the Google Analytics Data API answered 503: Exhausted property tokens per day\.\) unavailable$/);
});

// ---------------------------------------------------------------- report

const OK = (d = '') => ({ status: 'ok', detail: d });
const NC = (d) => ({ status: 'not_connected', detail: d });
const baseSources = () => ({ gsc: OK(), ga4: OK(), psi: OK(), crawl: OK(), uptime: OK() });
const wk = (o) => ({ start: '2026-11-23', end: '2026-11-29', ...o });
const pw = (o) => ({ start: '2026-11-16', end: '2026-11-22', ...o });

function reportWith({ gscCur = {}, gscPrev = {}, gaCur = {}, gaPrev = {}, issues = [], checked = { check_keys: ['title_missing'], urls: [`${CANON}/a/`] }, psiNow = {}, state = null, sources = baseSources(), up = [{ path: '/', status: 200, ms: 120 }] } = {}) {
  const metrics = Object.entries(psiNow).flatMap(([dim, vals]) => Object.entries(vals).map(([metric, value]) => ({ day: '2026-11-30', source: 'psi', metric, dimension: dim, value })));
  metrics.push({ day: '2026-11-30', source: 'crawl', metric: 'pages_ok', dimension: '', value: 38 }, { day: '2026-11-30', source: 'crawl', metric: 'pages_checked', dimension: '', value: 38 });
  return buildReport({ today: '2026-11-30', sources, metrics, issues, checked, state, uptime: { results: up },
    gsc: { weeks: { cur: wk({ clicks: 50, impressions: 1000, ctr: 0.05, position: 12, ...gscCur }), prev: pw({ clicks: 50, impressions: 1000, ctr: 0.05, position: 12, ...gscPrev }) }, window: { start: '2026-11-23', end: '2026-11-29' } },
    ga4: { weeks: { cur: wk({ sessions: 200, total_users: 150, engaged_sessions: 120, key_events: 4, ...gaCur }), prev: pw({ sessions: 200, total_users: 150, engaged_sessions: 120, key_events: 4, ...gaPrev }) } },
    now: new Date('2026-11-30T03:07:00Z') });
}

test('report: week start is the last complete Monday; Monday detection is IST', () => {
  assert.equal(lastWeekStart('2026-11-30'), '2026-11-23'); // Monday
  assert.equal(lastWeekStart('2026-12-03'), '2026-11-23'); // Thursday
  assert.equal(lastWeekStart('2026-12-06'), '2026-11-23'); // Sunday
  assert.equal(isMondayIST(new Date('2026-11-29T19:00:00Z')), true, '00:30 IST Monday');
  assert.equal(isMondayIST(new Date('2026-11-29T18:00:00Z')), false, '23:30 IST Sunday');
  assert.equal(istDate(new Date('2026-11-29T19:00:00Z')), '2026-11-30');
});

test('report: exactly "nothing material" when nothing moved past the thresholds', () => {
  const r = reportWith({ gscCur: { clicks: 55 }, gaCur: { sessions: 215, key_events: 5 } }); // +10%, +7.5%, +1
  assert.equal(r.data.summary, 'nothing material');
  assert.equal(r.data.nothing_material, true);
  assert.deepEqual(r.data.material, []);
  const clicks = r.data.headline.find((h) => h.key === 'gsc_clicks');
  assert.equal(clicks.status, 'MEASURED'); assert.equal(clicks.value, 55); assert.equal(clicks.previous, 50); assert.equal(clicks.change_pct, 10);
  assert.equal(r.data.headline.find((h) => h.key === 'gsc_ctr').value, 5);
});

test('report: changes past the thresholds are material; small absolute moves are not', () => {
  const r = reportWith({ gscCur: { clicks: 65, position: 9.5 }, gaCur: { sessions: 260, key_events: 7 } });
  assert.equal(r.data.material.length, 4);
  assert.match(r.data.summary, /^Search clicks up 30% \(50 to 65\); Average Search position improved by 2\.5 places \(12 to 9\.5\); Website visits \(sessions\) up 30% \(200 to 260\); Key events .* up 75% \(4 to 7\)\.$/);
  // +50% but only +5 clicks: below the absolute minimum
  const small = reportWith({ gscCur: { clicks: 15 }, gscPrev: { clicks: 10 } });
  assert.equal(small.data.summary, 'nothing material');
  assert.equal(THRESHOLDS.min_abs.gsc_clicks, 10);
});

test('report: UNAVAILABLE sources, no invented numbers, cannot-measure list', () => {
  const sources = { ...baseSources(), gsc: NC('GOOGLE_SA_JSON secret is not set'), ga4: NC('GOOGLE_SA_JSON secret is not set') };
  const r = buildReport({ today: '2026-11-30', sources, metrics: [], issues: [], uptime: { results: [] }, gsc: {}, ga4: {} });
  for (const k of ['gsc_clicks', 'gsc_impressions', 'ga4_sessions', 'ga4_key_events', 'psi_mobile_performance', 'uptime_pct']) {
    const h = r.data.headline.find((x) => x.key === k);
    assert.equal(h.status, 'UNAVAILABLE', k); assert.equal(h.value, null); assert.match(h.reason, /^UNAVAILABLE/);
  }
  assert.ok(r.data.cannot_measure.some((s) => /Search Console: not connected/.test(s)));
  assert.ok(r.data.cannot_measure.some((s) => /LinkedIn/.test(s)));
  assert.equal(r.data.search.status, 'UNAVAILABLE');
  assert.equal(r.data.summary, 'nothing material');
  // one week measured, the other not: value shown, change UNAVAILABLE
  const r2 = buildReport({ today: '2026-11-30', sources: baseSources(), metrics: [], issues: [], uptime: { results: [] }, gsc: { weeks: { cur: wk({ clicks: 9, impressions: 90, ctr: 0.1, position: 20 }), prev: null } }, ga4: {} });
  const c = r2.data.headline.find((x) => x.key === 'gsc_clicks');
  assert.equal(c.value, 9); assert.equal(c.change, null); assert.match(c.change_note, /UNAVAILABLE/);
});

test('report: new/fixed issues from the kept state; fixed only when re-checked; top 5 with what to do', () => {
  const issue = (k, u, s) => ({ check_key: k, url: `${CANON}${u}`, severity: s, detail: 'd' });
  const first = reportWith({ issues: [issue('title_length', '/a/', 'low'), issue('broken_internal_link', '/b/', 'medium')] });
  assert.equal(first.data.issues.new, null);
  assert.match(first.data.issues.new_fixed_note, /first report/);
  const state = { last_report: { week_start: '2026-11-16', issue_keys: [`title_missing ${CANON}/a/`, `title_missing ${CANON}/gone/`, `broken_internal_link ${CANON}/b/`], psi: { 'mobile:/': { performance: 90 } }, psi_day: '2026-11-23', sources: { gsc: 'not_connected', ga4: 'ok', psi: 'ok', crawl: 'ok', uptime: 'ok' } } };
  const r = reportWith({ state, issues: [issue('broken_internal_link', '/b/', 'medium'), issue('canonical_mismatch', '/c/', 'high'), issue('title_length', '/a/', 'low')],
    psiNow: { 'mobile:/': { performance: 78, seo: 100 } } });
  assert.equal(r.data.issues.new, 2);
  assert.equal(r.data.issues.fixed, 1, '/gone/ was not re-checked, so only /a/ title_missing counts as fixed');
  assert.deepEqual(r.data.issues.by_severity, { high: 1, medium: 1, low: 1 });
  assert.equal(r.data.top_issues[0].check_key, 'canonical_mismatch');
  assert.equal(r.data.top_issues[0].new, true);
  assert.match(r.data.top_issues[0].what_to_do, /canonical/);
  assert.equal(r.data.issues.high, 1);
  assert.equal(r.data.nothing_material, false);
  assert.equal(r.data.psi.mobile.performance, 78);
  assert.equal(r.data.psi.mobile.pages, 1);
  assert.ok(r.data.material.includes('1 new high-severity website issue'));
  assert.ok(r.data.material.includes('1 website issue fixed'));
  assert.ok(r.data.material.includes('Mobile performance score on / fell 12 points (90 to 78)'));
  assert.ok(r.data.material.includes('Search Console is now working'));
  const psiHead = r.data.headline.find((h) => h.key === 'psi_mobile_performance');
  assert.equal(psiHead.value, 78); assert.equal(psiHead.previous, 90);
  // a second report in the same week compares with the earlier week, not with itself
  const again = reportWith({ state: r.state, issues: [issue('broken_internal_link', '/b/', 'medium'), issue('canonical_mismatch', '/c/', 'high'), issue('title_length', '/a/', 'low')] });
  assert.equal(again.data.issues.new, 2);
  assert.equal(again.data.issues.compared_with, '2026-11-16');
});

test('report: weekly uptime comes only from the kept daily checks of that week', () => {
  const state = { uptime_log: [{ day: '2026-11-22', up: 0, total: 4 }, { day: '2026-11-23', up: 4, total: 4 }, { day: '2026-11-24', up: 3, total: 4 }, { day: '2026-11-30', up: 0, total: 4 }] };
  const u = reportWith({ state }).data.headline.find((h) => h.key === 'uptime_pct');
  assert.equal(u.status, 'MEASURED'); assert.equal(u.value, 87.5); assert.equal(u.checks, 8); assert.equal(u.days, 2);
});

test('report: a page down at check time is material', () => {
  const r = reportWith({ up: [{ path: '/', status: 503, ms: 50 }, { path: '/blog/', status: 200, ms: 40 }] });
  assert.equal(r.data.headline.find((h) => h.key === 'uptime_home').value, 0);
  assert.match(r.data.summary, /^\/ was down at check time \(503\)\.$/);
});

// ---------------------------------------------------------------- collector CLI

function fullSite() {
  return fakeSite({ ...STATIC, '/robots.txt': { body: robotsOk, type: 'text/plain' }, '/sitemap.xml': sitemap(['/', '/services/', '/contact/', '/blog/']),
    '/': html({ route: '/' }), '/services/': html({ route: '/services/' }), '/contact/': html({ route: '/contact/' }), '/blog/': html({ route: '/blog/', title: null }) });
}

test('collect: dry run builds a valid ingest body with every source, isolated failures, no secrets', async () => {
  const { fetchImpl } = fullSite();
  const env = { ENGINE_TOKEN: 'tok_ABCDEFGHIJKLMNOPQRSTUVWXYZ', PSI_API_KEY: 'psi-secret-key-987654', GITHUB_EVENT_NAME: 'workflow_dispatch' };
  registerSecret(env.ENGINE_TOKEN);
  const r = await collect({ ...parseArgs(['--base', BASE, '--canonical', CANON, '--report', '--dry-run']), today: '2026-12-03' }, { env, fetchImpl, now: new Date('2026-12-03T02:37:00Z') });
  const b = r.body;
  assert.equal(b.action, 'ingest');
  assert.equal(b.run.trigger, 'manual');
  assert.deepEqual(Object.keys(b.run.sources).sort(), ['crawl', 'ga4', 'gsc', 'psi', 'uptime']);
  for (const s of Object.values(b.run.sources)) assert.ok(['ok', 'not_connected', 'error'].includes(s.status));
  assert.equal(b.run.sources.gsc.status, 'not_connected');
  assert.equal(b.run.sources.psi.status, 'not_connected');
  assert.equal(b.run.sources.crawl.status, 'ok');
  assert.equal(b.run.ok, true, 'not_connected is not a failure');
  assert.equal(b.run.pages_checked, 4);
  for (const m of b.metrics) {
    assert.match(m.day, /^\d{4}-\d{2}-\d{2}$/); assert.ok(['gsc', 'ga4', 'psi', 'uptime', 'crawl'].includes(m.source));
    assert.match(m.metric, /^[a-z0-9_]{1,60}$/); assert.equal(typeof m.dimension, 'string'); assert.ok(Number.isFinite(m.value));
  }
  assert.deepEqual(b.issues.map((i) => i.check_key), ['title_missing']);
  assert.ok(b.checked.urls.includes(`${CANON}/blog/`));
  assert.equal(b.report.week_start, '2026-11-23');
  assert.match(JSON.stringify(b.report.data), /UNAVAILABLE/);
  const text = JSON.stringify(b);
  assert.ok(!text.includes(env.ENGINE_TOKEN) && !text.includes(env.PSI_API_KEY));
  // no report on a non-Monday without --report
  const r2 = await collect({ ...parseArgs(['--base', BASE, '--canonical', CANON, '--dry-run']), today: '2026-12-03' }, { env: {}, fetchImpl });
  assert.equal(r2.body.report, undefined);
  // a crashing collector is isolated
  const crashy = async (url, init) => { if (String(url).includes('/robots.txt')) throw Object.assign(new Error('boom'), { name: 'Weird' }); return fetchImpl(url, init); };
  const r3 = await collect({ ...parseArgs(['--base', BASE, '--canonical', CANON, '--dry-run']), today: '2026-12-03' }, { env: {}, fetchImpl: crashy });
  assert.equal(r3.body.run.sources.uptime.status, 'ok');
});

test('collect: dedupeMetrics keeps one row per stored key, last row wins in the place of the first', () => {
  const rows = [
    { day: '2026-12-03', source: 'gsc', metric: 'page_clicks_7d', dimension: '/a/', value: 1 },
    { day: '2026-12-03', source: 'gsc', metric: 'page_clicks_7d', dimension: '/b/', value: 2 },
    { day: '2026-12-03', source: 'gsc', metric: 'page_clicks_7d', dimension: '/a/', value: 3 },
    { day: '2026-12-03', source: 'ga4', metric: 'page_clicks_7d', dimension: '/a/', value: 4 }, // another source
    { day: '2026-12-02', source: 'gsc', metric: 'page_clicks_7d', dimension: '/a/', value: 5 }, // another day
    { day: '2026-12-03', source: 'crawl', metric: 'pages_ok', value: 6 }, // no dimension = ''
    { day: '2026-12-03', source: 'crawl', metric: 'pages_ok', dimension: '', value: 7 },
    { day: '2026-12-03', source: 'gsc', metric: 'query_clicks_7d', dimension: 'x'.repeat(500) + 'a', value: 8 },
    { day: '2026-12-03', source: 'gsc', metric: 'query_clicks_7d', dimension: 'x'.repeat(500) + 'b', value: 9 },
  ];
  const { metrics, dropped } = dedupeMetrics(rows);
  assert.equal(dropped, 3);
  assert.deepEqual(metrics.map((m) => [m.source, m.day, m.dimension.slice(0, 3), m.value]), [
    ['gsc', '2026-12-03', '/a/', 3], ['gsc', '2026-12-03', '/b/', 2], ['ga4', '2026-12-03', '/a/', 4], ['gsc', '2026-12-02', '/a/', 5],
    ['crawl', '2026-12-03', '', 7], ['gsc', '2026-12-03', 'xxx', 9]]);
  assert.equal(metrics.at(-1).dimension.length, 500, 'dimension cut as the server stores it');
  assert.deepEqual(dedupeMetrics([]), { metrics: [], dropped: 0 });
  assert.deepEqual(dedupeMetrics(undefined), { metrics: [], dropped: 0 });
  assert.equal(rows[5].dimension, undefined, 'the input rows are not changed');
});

test('collect: a run with colliding Google rows sends no duplicate metric keys and builds the report', async () => {
  const site = fullSite();
  const google = fakeGoogle({ pageRows: COLLIDING_PAGES, queryRows: COLLIDING_QUERIES, landingRows: [['/services/', 9], ['', 2], ['(not set)', 1]] });
  const fetchImpl = async (url, init) => (/^https:\/\/(oauth2|searchconsole|analyticsdata)\.googleapis\.com\//.test(String(url)) ? google.fetchImpl(String(url), init) : site.fetchImpl(url, init));
  const env = { GOOGLE_SA_JSON: JSON.stringify(SA), GA4_PROPERTY_ID: '123456789' };
  const r = await collect({ ...parseArgs(['--base', BASE, '--canonical', CANON, '--report', '--dry-run']), today: '2026-11-30' }, { env, fetchImpl, now: new Date('2026-11-30T02:37:00Z') });
  const b = r.body;
  assert.equal(b.run.sources.gsc.status, 'ok');
  assert.equal(b.run.sources.ga4.status, 'ok');
  assert.ok(b.metrics.some((m) => m.source === 'gsc' && m.metric === 'page_clicks_7d'));
  assert.deepEqual(dupKeys(b.metrics), []);
  assert.deepEqual(dupKeys(b.metrics.map((m) => ({ ...m, dimension: String(m.dimension).slice(0, 500) }))), [], 'no duplicates after the server cuts dimensions');
  assert.ok(!/duplicate metric rows dropped/.test(b.run.notes), 'Google rows were already merged at the source');
  assert.equal(b.report.week_start, '2026-11-23');
  const pages = b.report.data.search?.top_pages ?? [];
  assert.ok(pages.length > 0);
  assert.equal(new Set(pages.map((p) => p.page)).size, pages.length, 'each page once in the report');
});

test('collect: when the crawl fails nothing is claimed as checked', async () => {
  const r = await collect({ ...parseArgs(['--base', BASE, '--canonical', CANON, '--dry-run']), today: '2026-12-03' }, { env: {}, fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  assert.equal(r.body.run.sources.crawl.status, 'error');
  assert.equal(r.body.run.ok, false);
  assert.deepEqual(r.body.checked, { check_keys: [], urls: [] });
  assert.deepEqual(r.body.issues, []);
});

test('main: ingest POST carries the token headers, summary has no secrets, state is written; failed ingest throws', async () => {
  const site = fullSite();
  const posts = [];
  const fetchImpl = async (url, init = {}) => {
    if (String(url).startsWith('https://yexxrcgxhwsopssfyylo.supabase.co/')) {
      posts.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ run_id: 'r1', metrics: 3, issues: { new: 1, seen: 0, reopened: 0, fixed: 0 } }), { status: 200 });
    }
    return site.fetchImpl(url, init);
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-test-'));
  const out = [];
  const env = { ENGINE_TOKEN: 'tok_ZYXWVUTSRQPONMLKJIHGFEDCBA' };
  const summary = await main(['--base', BASE, '--canonical', CANON, '--report', '--out', path.join(dir, 'body.json'), '--state', path.join(dir, 'state.json')],
    { env, fetchImpl, stdout: { write: (s) => out.push(s) }, now: new Date('2026-12-03T02:37:00Z') });
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, 'https://yexxrcgxhwsopssfyylo.supabase.co/functions/v1/site');
  assert.equal(posts[0].headers['x-engine-token'], env.ENGINE_TOKEN);
  assert.equal(posts[0].headers.apikey, 'sb_publishable_eggopcLFltAS1Q3nTmGecQ_dUMTCIhR');
  assert.equal(posts[0].headers.authorization, 'Bearer sb_publishable_eggopcLFltAS1Q3nTmGecQ_dUMTCIhR');
  assert.equal(posts[0].body.action, 'ingest');
  assert.equal(summary.ingest.run_id, 'r1');
  assert.ok(!out.join('').includes(env.ENGINE_TOKEN));
  assert.ok(!fs.readFileSync(path.join(dir, 'body.json'), 'utf8').includes(env.ENGINE_TOKEN));
  const state = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
  assert.equal(state.last_report.week_start, '2026-11-23');
  assert.deepEqual(state.uptime_log, [{ day: '2026-12-03', up: 4, total: 4 }]);
  assert.deepEqual(state.last_report.issue_keys, [`title_missing ${CANON}/blog/`]);
  // failed ingest -> throws (exit 1), no retry on a 4xx
  let n = 0;
  const failing = async (url, init) => (String(url).includes('supabase.co') ? (n++, new Response('{"error":"a valid engine token is required"}', { status: 401 })) : site.fetchImpl(url, init));
  await assert.rejects(main(['--base', BASE, '--canonical', CANON], { env, fetchImpl: failing, stdout: { write() {} } }), /ingest failed \(HTTP 401: a valid engine token is required\)/);
  assert.equal(n, 1);
  await assert.rejects(main(['--base', BASE, '--canonical', CANON], { env: {}, fetchImpl: site.fetchImpl, stdout: { write() {} } }), /ENGINE_TOKEN is not set/);
  assert.throws(() => parseArgs(['--bogus']), /unknown option/);
});

test('summarise: the printed summary never carries the report text (public Action logs)', async () => {
  const { summarise } = await import('../src/site/collect.js');
  const body = { run: { trigger: 'schedule', ok: true, sources: {}, pages_checked: 1 }, metrics: [], issues: [], checked: { check_keys: [], urls: [] },
    report: { week_start: '2026-11-30', data: { summary: 'Search clicks up 30% (50 to 65).', nothing_material: false } } };
  const s = summarise({ body, day: '2026-11-30' });
  assert.deepEqual(s.report, { week_start: '2026-11-30', nothing_material: false });
  assert.doesNotMatch(JSON.stringify(s), /clicks|65/);
});

// ---------------------------------------------------------------- indexing (URL Inspection + sitemaps)

function fakeIndexing({ sitemaps = 200, inspect = {} } = {}) {
  const calls = [];
  const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, body: url.includes('index:inspect') ? JSON.parse(init.body) : null });
    if (url === 'https://oauth2.googleapis.com/token') return json(200, { access_token: 'ya29.fake-access-token-123456', expires_in: 3600 });
    if (url.endsWith('/sitemaps')) {
      if (sitemaps !== 200) return json(sitemaps, { error: { message: 'User does not have sufficient permission' } });
      return json(200, { sitemap: [{ path: 'https://www.example.test/sitemap.xml', lastDownloaded: '2026-11-28T10:00:00Z', errors: '0', warnings: '1', contents: [{ type: 'web', submitted: '3' }] }] });
    }
    if (url.includes('urlInspection/index:inspect')) {
      const u = JSON.parse(init.body).inspectionUrl;
      const r = inspect[u];
      if (typeof r === 'number') return json(r, { error: { message: 'Quota exceeded' } });
      return json(200, { inspectionResult: { indexStatusResult: r || { verdict: 'PASS', coverageState: 'Submitted and indexed', lastCrawlTime: '2026-11-27T08:00:00Z' } } });
    }
    throw new Error(`unexpected ${url}`);
  };
  return { fetchImpl, calls };
}

test('indexing: sitemaps and URL Inspection become gsc rows with Google\'s own coverage words', async () => {
  const urls = ['https://www.example.test/', 'https://www.example.test/blog/a/', 'https://www.example.test/blog/b/', 'https://www.example.test/blog/a/'];
  const { fetchImpl, calls } = fakeIndexing({ inspect: {
    'https://www.example.test/blog/b/': { verdict: 'NEUTRAL', coverageState: 'Discovered - currently not indexed' },
  } });
  const r = await collectIndexing({ token: 't', property: 'sc-domain:example.test', urls, today: '2026-11-30', fetchImpl, siteHost: 'www.example.test' });
  assert.equal(r.source.status, 'ok');
  assert.doesNotMatch(r.source.detail, /\d/); // no counts in the public log
  const inspected = calls.filter((c) => c.url.includes('index:inspect'));
  assert.equal(inspected.length, 3); // duplicates dropped
  assert.equal(inspected[0].body.siteUrl, 'sc-domain:example.test');
  const get = (metric, dimension = '') => r.metrics.find((m) => m.metric === metric && m.dimension === dimension)?.value;
  assert.equal(get('sitemaps_known'), 1);
  assert.equal(get('sitemap_submitted', 'https://www.example.test/sitemap.xml'), 3);
  assert.equal(get('sitemap_warnings', 'https://www.example.test/sitemap.xml'), 1);
  assert.equal(get('sitemap_downloaded_days_ago', 'https://www.example.test/sitemap.xml'), 1); // whole days only
  assert.equal(get('index_inspected'), 3);
  assert.equal(get('index_indexed'), 2);
  assert.equal(get('index_not_indexed'), 1);
  assert.equal(get('url_indexed', '/blog/a/'), 1);
  assert.equal(get('url_indexed', '/blog/b/'), 0);
  assert.equal(get('url_coverage', '/blog/b/ | Discovered - currently not indexed'), 1);
  assert.equal(get('url_last_crawl_days', '/blog/a/'), 2);
  assert.equal(get('url_last_crawl_days', '/blog/b/'), undefined); // never crawled: no row, never a guess
  assert.ok(r.metrics.every((m) => m.source === 'gsc' && m.day === '2026-11-30'));
});

test('indexing: a quota answer stops further requests and keeps what was measured; no key is not_connected', async () => {
  const urls = ['https://www.example.test/a/', 'https://www.example.test/b/', 'https://www.example.test/c/'];
  const { fetchImpl, calls } = fakeIndexing({ sitemaps: 403, inspect: { 'https://www.example.test/b/': 429 } });
  const r = await collectIndexing({ token: 't', urls, today: '2026-11-30', fetchImpl, siteHost: 'www.example.test' });
  assert.equal(calls.filter((c) => c.url.includes('index:inspect')).length, 2);
  assert.equal(r.source.status, 'ok');
  assert.match(r.source.detail, /sitemaps unavailable/);
  assert.match(r.source.detail, /part of the sitemap pages/);
  assert.equal(r.metrics.find((m) => m.metric === 'index_inspected').value, 1);

  const none = await collectIndexingWithEnv({ env: {}, urls, today: '2026-11-30', fetchImpl });
  assert.equal(none.source.status, 'not_connected');
  assert.deepEqual(none.metrics, []);

  const withKey = await collectIndexingWithEnv({ env: { GOOGLE_SA_JSON: JSON.stringify(SA) }, urls: urls.slice(0, 1), today: '2026-11-30', fetchImpl: fakeIndexing().fetchImpl });
  assert.equal(withKey.source.status, 'ok', withKey.source.detail);
  assert.equal(withKey.metrics.find((m) => m.metric === 'url_indexed').dimension, 'https://www.example.test/a/'); // other host: full address kept
});

test('--days fetches older daily totals once, within 16 to 90, and changes nothing else', async () => {
  const { parseArgs } = await import('../src/site/collect.js');
  assert.equal(parseArgs([]).days, 16);
  assert.equal(parseArgs(['--days', '40']).days, 40);
  for (const bad of ['5', '91', 'x', '20.5']) assert.throws(() => parseArgs(['--days', bad]), /--days must be/);
  const asked = [];
  const fetchImpl = async (url, init) => {
    const u = String(url);
    if (u.includes('/token')) return new Response(JSON.stringify({ access_token: 'made-up-token-for-tests' }), { status: 200 });
    asked.push([u.includes('searchAnalytics') ? 'gsc' : 'ga4', JSON.parse(init.body)]);
    return new Response(JSON.stringify(u.includes('searchAnalytics') ? { rows: [] } : { rows: [], metricHeaders: [] }), { status: 200 });
  };
  await collectGoogle({ env: { GOOGLE_SA_JSON: JSON.stringify(SA), GA4_PROPERTY_ID: '4242424' }, today: '2027-01-10', fetchImpl, days: 40 });
  assert.equal(asked.find(([a]) => a === 'gsc')[1].startDate, '2026-12-01');
  assert.equal(asked.find(([a]) => a === 'ga4')[1].dateRanges[0].startDate, '2026-12-01');
});
