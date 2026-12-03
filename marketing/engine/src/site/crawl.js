// Module 2 (Website & SEO weekly report): crawl checks and uptime for the public website.
// Read-only: robots.txt, the sitemap, every sitemap page and its internal links are fetched (GET/HEAD only) and
// checked by deterministic rules. Nothing is estimated and nothing on the website is changed.
//
// The live site (https://www.dhitiservices.com) is static HTML built by scripts/build-blog.mjs and
// scripts/build-site.mjs: every route is a physical <route>/index.html with its own title, description, canonical
// (clean https://www.dhitiservices.com/<route>/ address), Open Graph tags and one h1. Internal navigation links use
// explicit .../index.html filenames. The sitemap lists the clean addresses. Unknown paths should get 404.html with a
// 404 status. The checks below are written against that, so a finding means the served HTML really has the problem.
import { UA, CANONICAL_ORIGIN, source, request, follow, pool, mean } from './common.js';

/**
 * Every check: stable key, severity, scope (what kind of URL an issue is filed against) and the plain-English
 * "what to do" the weekly report shows. Severity: high = can stop pages appearing in Google or breaks the site;
 * medium = hurts ranking, sharing or visitors; low = tidy-up.
 */
export const CHECKS = {
  robots_error: { severity: 'high', scope: 'robots', todo: 'Fix the server error on robots.txt. Google pauses crawling a site whose robots.txt fails.' },
  robots_missing: { severity: 'medium', scope: 'robots', todo: 'Publish a robots.txt that allows crawling and lists the sitemap.' },
  robots_disallow_all: { severity: 'high', scope: 'robots', todo: 'Remove the robots.txt rule that blocks the whole site from search engines.' },
  robots_no_sitemap: { severity: 'low', scope: 'robots', todo: 'Add a "Sitemap: https://www.dhitiservices.com/sitemap.xml" line to robots.txt.' },
  sitemap_missing: { severity: 'high', scope: 'sitemap', todo: 'Publish a valid sitemap.xml that lists every public page.' },
  sitemap_wrong_host: { severity: 'medium', scope: 'sitemap', todo: 'List only https://www.dhitiservices.com addresses in the sitemap.' },
  sitemap_url_not_200: { severity: 'high', scope: 'page', todo: 'Fix the page, or remove its address from the sitemap if the page is gone.' },
  sitemap_url_redirect: { severity: 'medium', scope: 'page', todo: 'List the final address in the sitemap, not one that redirects.' },
  robots_blocked: { severity: 'high', scope: 'page', todo: 'Allow this page in robots.txt, or remove it from the sitemap.' },
  js_shell: { severity: 'high', scope: 'page', todo: 'Serve the page text in the HTML (prerender it) so search engines see the content without running JavaScript.' },
  title_missing: { severity: 'high', scope: 'page', todo: 'Add a unique, descriptive title of 30 to 65 characters.' },
  title_length: { severity: 'low', scope: 'page', todo: 'Rewrite the title to 30 to 65 characters so Google does not cut it off.' },
  meta_description_missing: { severity: 'medium', scope: 'page', todo: 'Add a meta description of 70 to 160 characters that sums up the page.' },
  meta_description_length: { severity: 'low', scope: 'page', todo: 'Rewrite the meta description to 70 to 160 characters.' },
  h1_missing: { severity: 'medium', scope: 'page', todo: 'Give the page one visible main heading (h1).' },
  h1_multiple: { severity: 'low', scope: 'page', todo: 'Keep one h1 per page and turn the others into h2 headings.' },
  canonical_missing: { severity: 'medium', scope: 'page', todo: 'Add a canonical link with the page\'s full https address.' },
  canonical_not_absolute: { severity: 'medium', scope: 'page', todo: 'Use the full https://www.dhitiservices.com/... address in the canonical link.' },
  canonical_multiple: { severity: 'medium', scope: 'page', todo: 'Leave exactly one canonical link on the page.' },
  canonical_mismatch: { severity: 'high', scope: 'page', todo: 'Point the canonical link at the page\'s own address, or take the page out of the sitemap if it is a duplicate.' },
  noindex_in_sitemap: { severity: 'high', scope: 'page', todo: 'Remove noindex if the page should be in Google; otherwise take it out of the sitemap.' },
  og_title_missing: { severity: 'low', scope: 'page', todo: 'Add og:title so links shared on LinkedIn and WhatsApp show a proper title.' },
  og_image_missing: { severity: 'low', scope: 'page', todo: 'Add og:image so shared links show a picture.' },
  img_missing_alt: { severity: 'low', scope: 'page', todo: 'Add alt text to every image (alt="" for purely decorative ones).' },
  lang_missing: { severity: 'low', scope: 'page', todo: 'Add lang="en" to the <html> tag.' },
  mixed_content: { severity: 'medium', scope: 'page', todo: 'Load every image, script and stylesheet over https.' },
  insecure_link: { severity: 'low', scope: 'page', todo: 'Change http:// links to https:// where the target site supports it.' },
  broken_internal_link: { severity: 'medium', scope: 'page', todo: 'Fix or remove links that lead to missing pages.' },
  broken_resource: { severity: 'medium', scope: 'page', todo: 'Fix the address of the missing image, script or stylesheet, or restore the file.' },
  internal_link_redirect: { severity: 'low', scope: 'page', todo: 'Link straight to the final address instead of one that redirects.' },
  redirect_chain: { severity: 'medium', scope: 'page', todo: 'Make the old address redirect to the final page in one step.' },
  duplicate_title: { severity: 'medium', scope: 'page', todo: 'Give each page its own title.' },
  duplicate_description: { severity: 'low', scope: 'page', todo: 'Give each page its own meta description.' },
  soft_404: { severity: 'medium', scope: 'site', todo: 'Make unknown addresses return a real 404 status (remove any rule that serves the homepage for every path).' },
  internal_links_noncanonical: { severity: 'low', scope: 'site', todo: 'Link to clean addresses (/services/) instead of /services/index.html so every page has one address.' },
  host_redirect_wrong: { severity: 'high', scope: 'host', todo: 'Redirect every variant of the domain (http, without www) to https://www.dhitiservices.com/.' },
  host_redirect_chain: { severity: 'low', scope: 'host', todo: 'Redirect old domain variants to https://www.dhitiservices.com/ in a single step.' },
};

export const LIMITS = { title: [30, 65], description: [70, 160], minWords: 50 };
export const SOFT_404_PATH = '/dhiti-site-check-missing-page/';

// ---------------------------------------------------------------- HTML helpers (regex based, no dependencies)

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…' };
export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(n); } catch { return m; }
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
const clean = (s) => decodeEntities(String(s ?? '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const chars = (s) => [...s].length;

export function parseAttrs(s) {
  const out = {};
  const re = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m;
  while ((m = re.exec(s || ''))) out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  return out;
}

const TAG_RE = /<([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>/g;
function tags(html, names) {
  const want = new Set(names);
  const out = [];
  let m;
  TAG_RE.lastIndex = 0;
  while ((m = TAG_RE.exec(html))) {
    const name = m[1].toLowerCase();
    if (want.has(name)) out.push({ name, attrs: parseAttrs(m[2]) });
  }
  return out;
}

/** Everything the checks need from one HTML document. */
export function parseHtml(html) {
  const noComments = String(html ?? '').replace(/<!--[\s\S]*?-->/g, ' ');
  // Keep <script>/<style> tags (for src/href) but drop their contents; JSON-LD and inline JS are not markup.
  const tagsOnly = noComments.replace(/(<(script|style|template)\b[^>]*>)[\s\S]*?(<\/\2\s*>)/gi, '$1$3');
  const content = tagsOnly.replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript\s*>/gi, ' ');
  const head = (content.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i) || [])[1] ?? content;
  const body = (content.match(/<body\b[^>]*>([\s\S]*)$/i) || [])[1] ?? content;
  const htmlTag = tags(content, ['html'])[0];
  const titles = [...head.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/gi)].map((m) => clean(m[1]));
  const metas = tags(head, ['meta']).map((t) => t.attrs);
  const links = tags(content, ['link']).map((t) => t.attrs);
  const metaBy = (attr, val) => metas.filter((a) => (a[attr] || '').toLowerCase() === val).map((a) => a.content ?? '');
  const rels = (a) => (a.rel || '').toLowerCase().split(/\s+/).filter(Boolean);
  const h1s = [...body.matchAll(/<h1\b([^>]*)>([\s\S]*?)<\/h1\s*>/gi)].map((m) => clean(m[2]) || parseAttrs(m[1])['aria-label'] || '');
  const bodyTags = tags(tagsOnly, ['a', 'img', 'script', 'link', 'iframe', 'source', 'video', 'audio']);
  const text = clean(body);
  return {
    lang: htmlTag?.attrs.lang?.trim() || '',
    title: titles[0] ?? null,
    description: metaBy('name', 'description')[0] ?? null,
    robots: [...metaBy('name', 'robots'), ...metaBy('name', 'googlebot')].join(', ').toLowerCase(),
    canonicals: links.filter((a) => rels(a).includes('canonical')).map((a) => a.href ?? ''),
    ogTitle: metaBy('property', 'og:title')[0] ?? null,
    ogImage: metaBy('property', 'og:image')[0] ?? null,
    h1s,
    imgsNoAlt: tags(content, ['img']).filter((t) => !('alt' in t.attrs)).map((t) => t.attrs.src || '(no src)'),
    anchors: bodyTags.filter((t) => t.name === 'a' && t.attrs.href != null).map((t) => t.attrs.href.trim()),
    resources: [
      ...bodyTags.filter((t) => ['img', 'script', 'iframe', 'source', 'video', 'audio'].includes(t.name) && t.attrs.src).map((t) => t.attrs.src.trim()),
      ...bodyTags.filter((t) => t.name === 'link' && t.attrs.href && rels(t.attrs).some((r) => ['stylesheet', 'icon', 'apple-touch-icon', 'preload', 'manifest', 'alternate'].includes(r)))
        .map((t) => t.attrs.href.trim()),
    ],
    words: text ? text.split(/\s+/).length : 0,
  };
}

// ---------------------------------------------------------------- robots.txt

export function parseRobots(txt) {
  const groups = [];
  const sitemaps = [];
  let cur = null;
  for (const raw of String(txt ?? '').split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const field = m[1].toLowerCase();
    const value = m[2].trim();
    if (field === 'user-agent') {
      if (!cur || cur.rules.length) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(value.toLowerCase());
    } else if (field === 'allow' || field === 'disallow') {
      if (cur && value) cur.rules.push({ allow: field === 'allow', path: value });
    } else if (field === 'sitemap' && value) sitemaps.push(value);
  }
  return { groups, sitemaps };
}

function ruleMatches(pattern, path) {
  const anchored = pattern.endsWith('$');
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const re = new RegExp('^' + body.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (anchored ? '$' : ''));
  return re.test(path);
}

/** Google's rules: the most specific user-agent group, then the longest matching rule; a tie goes to Allow. */
export function robotsAllowed(robots, pathAndQuery, agent = 'googlebot') {
  if (!robots) return true;
  const specific = robots.groups.filter((g) => g.agents.some((a) => a !== '*' && agent.startsWith(a)));
  const groups = specific.length ? specific : robots.groups.filter((g) => g.agents.includes('*'));
  let best = null;
  for (const r of groups.flatMap((g) => g.rules)) {
    if (!ruleMatches(r.path, pathAndQuery)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return best ? best.allow : true;
}

// ---------------------------------------------------------------- sitemap

export function parseSitemap(xml) {
  const s = String(xml ?? '');
  const locs = [...s.matchAll(/<loc>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/loc>/gi)].map((m) => decodeEntities(m[1].trim()));
  if (/<sitemapindex\b/i.test(s)) return { kind: 'index', locs };
  if (/<urlset\b/i.test(s)) return { kind: 'urlset', locs };
  return { kind: 'invalid', locs: [] };
}

// ---------------------------------------------------------------- crawl

/** Compares two URLs ignoring a trailing slash, a trailing index.html, the hash and letter case of the host. */
export function sameUrl(a, b) {
  const norm = (u) => {
    try {
      const x = new URL(u);
      let p = x.pathname.replace(/\/index\.html?$/i, '/');
      if (p.length > 1) p = p.replace(/\/+$/, '');
      return `${x.protocol}//${x.host.toLowerCase()}${p}${x.search}`;
    } catch { return String(u); }
  };
  return norm(a) === norm(b);
}

function hostFamily(origin) {
  const h = new URL(origin).hostname.toLowerCase();
  const apex = h.replace(/^www\./, '');
  return new Set([apex, `www.${apex}`]);
}

const short = (u) => { try { const x = new URL(u); return x.pathname + x.search; } catch { return u; } };
const list = (xs, n = 5) => xs.slice(0, n).join(', ') + (xs.length > n ? ` and ${xs.length - n} more` : '');

/**
 * Crawls the site. opts: base (where to fetch, e.g. https://www.dhitiservices.com or http://localhost:4173),
 * canonicalOrigin (the public origin the pages declare), fetchImpl, maxPages, maxLinks, concurrency, timeoutMs, day.
 * Issues and checked URLs always use the public (canonical-origin) form so they are stable between runs.
 */
export async function crawl(opts = {}) {
  const base = new URL(opts.base || CANONICAL_ORIGIN).origin;
  const canon = new URL(opts.canonicalOrigin || CANONICAL_ORIGIN).origin;
  const { fetchImpl = globalThis.fetch, maxPages = 300, maxLinks = 600, concurrency = 4, timeoutMs = 20000, day } = opts;
  const family = hostFamily(canon);
  const local = base !== canon;
  const req = { fetchImpl, timeoutMs };

  const toFetch = (u) => {
    const x = new URL(u);
    if (local && family.has(x.hostname.toLowerCase())) return base + x.pathname + x.search;
    return x.href.replace(/#.*$/, '');
  };
  const toPublic = (u) => {
    const x = new URL(u);
    if (x.origin === base) return canon + x.pathname + x.search;
    return x.href.replace(/#.*$/, '');
  };
  const isInternal = (u) => { try { const x = new URL(u); return x.origin === base || family.has(x.hostname.toLowerCase()); } catch { return false; } };

  const issues = [];
  const ran = new Map(); // public url -> {scope, keys:Set}
  const mark = (url, scope, keys) => {
    const k = `${scope} ${url}`;
    if (!ran.has(k)) ran.set(k, { url, scope, keys: new Set() });
    for (const key of keys) ran.get(k).keys.add(key);
  };
  const issue = (check_key, url, detail) => {
    const c = CHECKS[check_key];
    if (!c) throw new Error(`unknown check ${check_key}`);
    issues.push({ check_key, url, severity: c.severity, detail: String(detail).slice(0, 1000) });
  };

  // 1. robots.txt
  const robotsPub = `${canon}/robots.txt`;
  const rr = await follow(`${base}/robots.txt`, req);
  let robots = null;
  const robotsKnown = rr.status === 200 || rr.status === 404 || rr.status === 410; // 404 = everything allowed
  if (rr.status === 200) {
    robots = parseRobots(rr.body);
    mark(robotsPub, 'robots', ['robots_error', 'robots_missing', 'robots_disallow_all', 'robots_no_sitemap']);
    if (!robotsAllowed(robots, '/')) issue('robots_disallow_all', robotsPub, 'robots.txt blocks Googlebot from the home page ("/"), so the whole site can drop out of Google.');
    if (!robots.sitemaps.length) issue('robots_no_sitemap', robotsPub, 'robots.txt has no Sitemap: line.');
  } else if (rr.status === 404 || rr.status === 410) {
    mark(robotsPub, 'robots', ['robots_error', 'robots_missing']);
    issue('robots_missing', robotsPub, `robots.txt returned ${rr.status}.`);
  } else {
    mark(robotsPub, 'robots', ['robots_error', 'robots_missing']);
    issue('robots_error', robotsPub, `robots.txt ${rr.status ? `returned ${rr.status}` : `did not respond (${rr.error})`}.`);
  }

  // 2. sitemap (robots Sitemap: lines first, else /sitemap.xml; a sitemap index is followed one level)
  const sitemapPub = robots?.sitemaps?.[0] ? toPublic(toFetch(robots.sitemaps[0])) : `${canon}/sitemap.xml`;
  const sitemapUrls = robots?.sitemaps?.length ? robots.sitemaps.map(toFetch) : [`${base}/sitemap.xml`];
  let locs = [];
  const sitemapProblems = [];
  for (const sm of sitemapUrls.slice(0, 5)) {
    const r = await follow(sm, req);
    const parsed = r.status === 200 ? parseSitemap(r.body) : { kind: 'missing', locs: [] };
    if (parsed.kind === 'index') {
      for (const child of parsed.locs.slice(0, 20)) {
        const c = await follow(toFetch(child), req);
        const p = c.status === 200 ? parseSitemap(c.body) : { kind: 'missing', locs: [] };
        if (p.kind === 'urlset') locs.push(...p.locs);
        else sitemapProblems.push(`${short(child)} ${c.status ? `returned ${c.status}` : 'did not respond'}${p.kind === 'invalid' ? ' (not a valid sitemap)' : ''}`);
      }
    } else if (parsed.kind === 'urlset') locs.push(...parsed.locs);
    else sitemapProblems.push(`${short(sm)} ${r.status === 200 ? 'is not a valid sitemap' : r.status ? `returned ${r.status}` : `did not respond (${r.error})`}`);
  }
  locs = [...new Set(locs)];
  mark(sitemapPub, 'sitemap', ['sitemap_missing', 'sitemap_wrong_host']);
  if (!locs.length) issue('sitemap_missing', sitemapPub, `No page addresses found in the sitemap: ${sitemapProblems.join('; ') || 'the sitemap is empty'}.`);
  const wrongHost = locs.filter((u) => { try { return new URL(u).origin !== canon; } catch { return true; } });
  if (wrongHost.length) issue('sitemap_wrong_host', sitemapPub, `${wrongHost.length} sitemap address(es) are not on ${canon}: ${list(wrongHost)}.`);
  const sitemapCapped = locs.length > maxPages;
  let pagesPub = locs.filter((u) => { try { new URL(u); return true; } catch { return false; } }).slice(0, maxPages);
  const fromSitemap = pagesPub.length > 0;
  if (!fromSitemap) pagesPub = [`${canon}/`]; // still check the home page

  // 3. fetch every page
  const pages = await pool(pagesPub, concurrency, async (pub) => {
    const fetchUrl = toFetch(pub);
    const r = await follow(fetchUrl, req);
    return { pub, fetchUrl, ...r };
  });

  const PAGE_KEYS = Object.keys(CHECKS).filter((k) => CHECKS[k].scope === 'page');
  const SITEMAP_PAGE_KEYS = ['sitemap_url_not_200', 'sitemap_url_redirect', 'robots_blocked'];
  const LINK_KEYS = ['broken_internal_link', 'broken_resource', 'internal_link_redirect', 'redirect_chain'];
  const parsed = new Map();
  for (const p of pages) {
    const path = short(p.pub);
    if (fromSitemap) {
      if (robots && !robotsAllowed(robots, path)) issue('robots_blocked', p.pub, `robots.txt blocks Googlebot from ${path}, but the sitemap lists it.`);
      if (p.chain.length) issue('sitemap_url_redirect', p.pub, `The sitemap address redirects: ${p.chain.map((c) => `${short(c.url)} (${c.status})`).join(' -> ')} -> ${short(p.finalUrl)}${p.chain.length > 1 ? ` (a chain of ${p.chain.length} redirects)` : ''}.`);
      if (p.status !== 200) issue('sitemap_url_not_200', p.pub, `Listed in the sitemap but ${p.status ? `returned ${p.status}` : `did not respond (${p.error})`}.`);
    } else if (p.status !== 200) {
      issue('sitemap_url_not_200', p.pub, `The home page ${p.status ? `returned ${p.status}` : `did not respond (${p.error})`}.`);
    }
    const isHtml = /html/i.test(p.headers['content-type'] || 'text/html');
    // A redirecting sitemap address is reported above; its target is checked under its own sitemap entry.
    if (p.status !== 200 || !isHtml || p.body == null || (fromSitemap && p.chain.length)) {
      mark(p.pub, 'page', fromSitemap ? SITEMAP_PAGE_KEYS.filter((k) => robotsKnown || k !== 'robots_blocked') : []);
      continue;
    }
    const h = parseHtml(p.body);
    parsed.set(p.pub, h);
    const pageKeys = new Set(PAGE_KEYS);
    if (!fromSitemap) for (const k of [...SITEMAP_PAGE_KEYS, 'noindex_in_sitemap']) pageKeys.delete(k);
    if (!robotsKnown) pageKeys.delete('robots_blocked');

    if (h.words < LIMITS.minWords) issue('js_shell', p.pub, `The HTML has only ${h.words} words of visible text, so the content is probably drawn by JavaScript only.`);
    if (!h.title) issue('title_missing', p.pub, 'The page has no <title> (or it is empty).');
    else if (chars(h.title) < LIMITS.title[0] || chars(h.title) > LIMITS.title[1]) issue('title_length', p.pub, `Title is ${chars(h.title)} characters (aim for ${LIMITS.title[0]} to ${LIMITS.title[1]}): "${h.title}".`);
    const desc = h.description == null ? null : clean(h.description);
    if (!desc) issue('meta_description_missing', p.pub, 'The page has no meta description (or it is empty).');
    else if (chars(desc) < LIMITS.description[0] || chars(desc) > LIMITS.description[1]) issue('meta_description_length', p.pub, `Meta description is ${chars(desc)} characters (aim for ${LIMITS.description[0]} to ${LIMITS.description[1]}).`);
    const h1Text = h.h1s.filter(Boolean);
    if (!h1Text.length) issue('h1_missing', p.pub, h.h1s.length ? 'The h1 heading is empty.' : 'The page has no h1 heading.');
    else if (h.h1s.length > 1) issue('h1_multiple', p.pub, `The page has ${h.h1s.length} h1 headings: ${list(h1Text.map((t) => `"${t.slice(0, 60)}"`), 3)}.`);
    if (!h.canonicals.length || !h.canonicals[0]) issue('canonical_missing', p.pub, 'The page has no canonical link.');
    else {
      if (h.canonicals.length > 1) issue('canonical_multiple', p.pub, `The page has ${h.canonicals.length} canonical links: ${list(h.canonicals, 3)}.`);
      const c = h.canonicals[0];
      if (!/^https?:\/\//i.test(c)) issue('canonical_not_absolute', p.pub, `The canonical link is relative ("${c}"); use the full address.`);
      let abs = null;
      try { abs = new URL(c, p.pub).href; } catch { /* bad */ }
      if (!abs || !sameUrl(abs, p.pub)) issue('canonical_mismatch', p.pub, `The canonical link points to ${abs || `"${c}"`} instead of the page itself (${p.pub}).`);
    }
    const xRobots = (p.headers['x-robots-tag'] || '').toLowerCase();
    if (fromSitemap && (/\bnoindex\b|\bnone\b/.test(h.robots) || /\bnoindex\b|\bnone\b/.test(xRobots))) {
      issue('noindex_in_sitemap', p.pub, `The page says noindex (${/noindex|none/.test(h.robots) ? `meta robots "${h.robots}"` : `X-Robots-Tag "${xRobots}"`}) but the sitemap lists it.`);
    }
    if (!h.ogTitle?.trim()) issue('og_title_missing', p.pub, 'The page has no og:title.');
    if (!h.ogImage?.trim()) issue('og_image_missing', p.pub, 'The page has no og:image.');
    if (h.imgsNoAlt.length) issue('img_missing_alt', p.pub, `${h.imgsNoAlt.length} image(s) have no alt attribute: ${list(h.imgsNoAlt.map((s) => short(s)), 3)}.`);
    if (!h.lang) issue('lang_missing', p.pub, 'The <html> tag has no lang attribute.');
    if (p.pub.startsWith('https://')) {
      const mixed = h.resources.filter((u) => /^http:\/\//i.test(u));
      if (mixed.length) issue('mixed_content', p.pub, `${mixed.length} image/script/stylesheet address(es) use http:// on an https page: ${list(mixed, 3)}.`);
      const insecure = [...new Set(h.anchors.filter((u) => /^http:\/\//i.test(u)))];
      if (insecure.length) issue('insecure_link', p.pub, `${insecure.length} link(s) use http://: ${list(insecure, 3)}.`);
    }
    p.pageKeys = pageKeys;
  }

  // duplicates across the pages that were read
  const dupes = (field, key, label) => {
    const by = new Map();
    for (const [pub, h] of parsed) {
      const v = (field === 'title' ? h.title : h.description && clean(h.description))?.toLowerCase();
      if (!v) continue;
      if (!by.has(v)) by.set(v, []);
      by.get(v).push(pub);
    }
    for (const group of by.values()) {
      if (group.length < 2) continue;
      for (const pub of group) issue(key, pub, `Same ${label} as ${list(group.filter((x) => x !== pub).map(short), 4)}.`);
    }
  };
  dupes('title', 'duplicate_title', 'title');
  dupes('description', 'duplicate_description', 'meta description');

  // 4. internal links and resources (HEAD, then GET when HEAD fails), deduplicated, capped
  const sitemapSet = new Set(pagesPub.map((u) => short(u)));
  const targets = new Map(); // fetch url -> {kind:Set}
  const perPage = new Map(); // page pub -> [{fetchUrl, kind}]
  let noncanonical = 0;
  const noncanonicalPages = new Set();
  const noncanonicalExamples = new Set();
  for (const p of pages) {
    const h = parsed.get(p.pub);
    if (!h) continue;
    const entries = [];
    const add = (raw, kind) => {
      if (!raw || /^(mailto|tel|javascript|data|sms|whatsapp):/i.test(raw) || raw.startsWith('#')) return;
      let abs;
      try { abs = new URL(raw, p.finalUrl).href.replace(/#.*$/, ''); } catch { return; }
      if (!isInternal(abs)) return;
      const fu = toFetch(abs);
      entries.push({ fetchUrl: fu, kind });
      if (!targets.has(fu)) targets.set(fu, new Set());
      targets.get(fu).add(kind);
      if (kind === 'link') {
        const path = new URL(fu).pathname;
        if (/\/index\.html?$/i.test(path) && sitemapSet.has(path.replace(/index\.html?$/i, ''))) {
          noncanonical++; noncanonicalPages.add(p.pub); noncanonicalExamples.add(path);
        }
      }
    };
    for (const a of h.anchors) add(a, 'link');
    for (const r of h.resources) add(r, 'resource');
    if (h.ogImage) add(h.ogImage, 'resource');
    perPage.set(p.pub, entries);
  }
  const already = new Map(pages.map((p) => [p.fetchUrl, p]));
  const toCheck = [...targets.keys()].filter((u) => !already.has(u));
  const checkedTargets = toCheck.slice(0, maxLinks);
  const results = new Map([...already].map(([u, p]) => [u, { status: p.status, chain: p.chain, error: p.error }]));
  await pool(checkedTargets, concurrency, async (u) => {
    let r = await follow(u, { ...req, method: 'HEAD', readBody: false });
    if (r.status === 0 || r.status >= 400) r = await follow(u, { ...req, method: 'GET', readBody: false });
    if (r.status === 0) r = await follow(u, { ...req, method: 'GET', readBody: false }); // one retry for a timeout or reset
    results.set(u, { status: r.status, chain: r.chain, error: r.error });
  });
  let brokenCount = 0;
  for (const p of pages) {
    const entries = perPage.get(p.pub);
    if (!entries) continue;
    const complete = entries.every((e) => results.has(e.fetchUrl));
    const broken = { link: new Map(), resource: new Map() };
    const redirected = new Map();
    const chained = new Map();
    for (const e of entries) {
      const r = results.get(e.fetchUrl);
      if (!r) continue;
      const pub = short(toPublic(e.fetchUrl));
      if (r.status === 0 || r.status >= 400) {
        if (r.status !== 429) broken[e.kind].set(pub, r.status || 'no response');
      } else if (r.chain?.length > 1) chained.set(pub, r.chain.length);
      else if (r.chain?.length === 1 && e.kind === 'link') redirected.set(pub, r.chain[0].status);
    }
    brokenCount += broken.link.size + broken.resource.size;
    const fmt = (m) => list([...m].map(([u, s]) => `${u} (${s})`));
    if (broken.link.size) issue('broken_internal_link', p.pub, `${broken.link.size} internal link(s) are broken: ${fmt(broken.link)}.`);
    if (broken.resource.size) issue('broken_resource', p.pub, `${broken.resource.size} image/script/stylesheet address(es) are broken: ${fmt(broken.resource)}.`);
    if (redirected.size) issue('internal_link_redirect', p.pub, `${redirected.size} internal link(s) go through a redirect: ${fmt(redirected)}.`);
    if (chained.size) issue('redirect_chain', p.pub, `${chained.size} internal address(es) go through a chain of redirects: ${list([...chained].map(([u, n]) => `${u} (${n} hops)`))}.`);
    if (!complete) for (const k of LINK_KEYS) p.pageKeys?.delete(k);
    if (p.pageKeys) mark(p.pub, 'page', p.pageKeys);
  }

  // 5. site-wide: unknown addresses must return 404; internal links should use the canonical address
  const homePub = `${canon}/`;
  const s404 = await follow(base + SOFT_404_PATH, { ...req, readBody: false });
  const siteKeys = ['internal_links_noncanonical'];
  if (s404.status !== 0) {
    siteKeys.push('soft_404');
    if (s404.status === 200) issue('soft_404', homePub, `A made-up address (${SOFT_404_PATH}) returned 200 instead of 404, so broken links and junk addresses look like real pages.`);
  }
  if (noncanonical) issue('internal_links_noncanonical', homePub, `${noncanonical} internal link(s) on ${noncanonicalPages.size} page(s) use .../index.html addresses (e.g. ${list([...noncanonicalExamples], 3)}) while the canonical addresses end in "/".`);
  mark(homePub, 'site', parsed.size ? siteKeys : siteKeys.filter((k) => k !== 'internal_links_noncanonical'));

  // 6. domain variants (only against the real public origin, never a local copy)
  if (!local && canon.startsWith('https://')) {
    const h = new URL(canon).hostname;
    const apex = h.replace(/^www\./, '');
    const variants = [...new Set([`http://${h}/`, `https://${apex}/`, `http://${apex}/`])].filter((v) => v !== `${canon}/`);
    for (const v of variants) {
      const r = await follow(v, { ...req, readBody: false });
      mark(v, 'host', ['host_redirect_wrong', 'host_redirect_chain']);
      const landed = r.finalUrl && sameUrl(r.finalUrl, `${canon}/`) && r.status === 200;
      if (!landed) issue('host_redirect_wrong', v, `${v} ${r.status ? `ends at ${r.finalUrl} with status ${r.status}` : `did not respond (${r.error})`} instead of ${canon}/.`);
      else if (r.chain.length > 1) issue('host_redirect_chain', v, `${v} takes ${r.chain.length} redirects to reach ${canon}/: ${r.chain.map((c) => `${c.url} (${c.status})`).join(' -> ')}.`);
    }
  }

  // checked: a URL is listed only when every check of its kind that ran this time ran on it (so the server never
  // marks an issue fixed for a check that was skipped on that URL).
  const allKeys = new Set();
  const byUrl = new Map(); // url -> {scopes:Set, keys:Set}
  for (const r of ran.values()) {
    for (const k of r.keys) allKeys.add(k);
    if (!byUrl.has(r.url)) byUrl.set(r.url, { scopes: new Set(), keys: new Set() });
    byUrl.get(r.url).scopes.add(r.scope);
    for (const k of r.keys) byUrl.get(r.url).keys.add(k);
  }
  const urls = [...byUrl].filter(([, v]) => [...allKeys].every((k) => !v.scopes.has(CHECKS[k].scope) || v.keys.has(k))).map(([u]) => u);

  const okPages = pages.filter((p) => parsed.has(p.pub));
  const sev = (s) => issues.filter((i) => i.severity === s).length;
  const metrics = [];
  const m = (metric, value) => { if (Number.isFinite(value)) metrics.push({ day, source: 'crawl', metric, dimension: '', value }); };
  m('pages_checked', pages.length);
  m('pages_ok', okPages.length);
  m('pages_error', pages.length - okPages.length);
  m('issues_high', sev('high'));
  m('issues_medium', sev('medium'));
  m('issues_low', sev('low'));
  const avg = mean(pages.filter((p) => p.status > 0).map((p) => p.ms));
  if (avg != null) m('avg_response_ms', Math.round(avg));
  m('links_checked', checkedTargets.length + [...targets.keys()].filter((u) => already.has(u)).length);
  m('links_broken', brokenCount);

  const reachable = rr.status > 0 || pages.some((p) => p.status > 0);
  const notes = [];
  if (sitemapCapped) notes.push(`sitemap has ${locs.length} addresses; checked the first ${maxPages}`);
  if (toCheck.length > checkedTargets.length) notes.push(`${toCheck.length - checkedTargets.length} internal links not checked (cap ${maxLinks})`);
  if (!fromSitemap) notes.push('no sitemap pages, checked the home page only');
  const status = reachable ? source('ok', `${okPages.length} of ${pages.length} pages read, ${issues.length} issues${notes.length ? `; ${notes.join('; ')}` : ''}`)
    : source('error', `the site did not respond at ${base} (${rr.error || 'no response'})`);
  return {
    source: status,
    issues,
    checked: { check_keys: [...allKeys].sort(), urls: urls.sort() },
    metrics: reachable ? metrics : [],
    pages: pages.map((p) => ({ url: p.pub, status: p.status, ms: p.ms, redirects: p.chain.length })),
    pages_checked: pages.length,
  };
}

/** Uptime: GET the home page and a few key pages; up = 1 when the final answer is 200. */
export async function uptime({ base = CANONICAL_ORIGIN, paths = ['/', '/services/', '/contact/', '/blog/'], fetchImpl = globalThis.fetch, timeoutMs = 20000, day } = {}) {
  const origin = new URL(base).origin;
  const results = await pool(paths, 4, async (path) => ({ path, ...(await follow(origin + path, { fetchImpl, timeoutMs, readBody: false })) }));
  const metrics = [];
  for (const r of results) {
    metrics.push({ day, source: 'uptime', metric: 'up', dimension: r.path, value: r.status === 200 ? 1 : 0 });
    if (r.status > 0) metrics.push({ day, source: 'uptime', metric: 'response_ms', dimension: r.path, value: r.ms });
  }
  const up = results.filter((r) => r.status === 200);
  const down = results.filter((r) => r.status !== 200).map((r) => `${r.path} ${r.status || r.error}`);
  return {
    source: source('ok', `${up.length} of ${results.length} pages up${down.length ? ` (down: ${down.join(', ')})` : ''}`),
    metrics,
    results: results.map((r) => ({ path: r.path, status: r.status, ms: r.ms })),
  };
}

export { UA };
