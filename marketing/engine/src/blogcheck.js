// Blog validation for ONE post, mirroring the website's own rules exactly:
//
//   scripts/blog-data.mjs  loadPosts(): required frontmatter keys, quoted YYYY-MM-DD date, no raw HTML,
//                          body words and reading time (scripts/reading-time.mjs, copied verbatim below), TOC from
//                          marked's <h2> output (ids via the site's slugify).
//   scripts/check-blog.mjs: >= 1000 words, >= 5 sections, no em dash, description <= 160, >= 1 "](https:" source.
//                          Page <title> `${seo_title || title} | Dhiti` 30-65 chars (seo_title checked; long titles without it
//                          warn on the site, and fail the engine's pre-review checks with opts.strictPageTitle).
//
// The same libraries are used (gray-matter + marked 15.0.12). When the website's node_modules exist under
// REPO_ROOT they are preferred, so the result is byte-for-byte what `node scripts/check-blog.mjs` computes.
//
// Extra checks (the site build/QA would fail later or the brand forbids it): frontmatter types, category in the
// allowed set, image == "<slug>.webp", date quoted and a real calendar date, kebab-case slug not colliding with an
// existing content/blog/*.md, exactly 8 "##" sections and no "#" H1 (scripts/verify-built-blog.mjs asserts both),
// internal links (/blog/<slug>/, #anchors, site pages) resolve, no em dashes in frontmatter text either, at most 2
// simple markdown tables (comparisons or lists of checks/errors; playbook/blog-writing.md section 5), and the house
// length (owner, Dec 2026, step 2): 1,200 to 1,500 words of body text, up to 1,800 only with a frontmatter
// `length_reason` sentence (playbook/blog-writing.md section 9; lengthProblems below).
// Link safety: every link token marked produces (inline, reference-style, autolinks, nested in lists/tables) must be
// https:, http: (warning), mailto:, #anchor or relative; reference definitions are rejected outright, because the site
// renders posts with marked and no sanitiser (a javascript: href would reach www.dhitiservices.com).
//
// API:
//   checkBlogText(text, opts)  -> { passed, messages, warnings, words, sections, tables, minutes, slug, frontmatter, toc, markdown }
//   checkBlogFile(file, opts)  -> same (reads the file; slug defaults from frontmatter.slug / image / file name)
//   listExistingPosts(opts)    -> [{ slug, title, seo_title, description, category, date, updated, last_checked,
//                                 regulation (true | false | null), order, image, words, file, raw, content }] (tolerant)
//   siteSlugify(text)          -> the website's slug rule (heading ids)
//   hrefScheme(href)           -> lowercase scheme a browser sees ('' relative, '//' protocol-relative)
//   renderFrontmatter(fm)      -> YAML frontmatter block in the house format (quoted strings, int order,
//                                 seo_title right after title when set)
//   tableProblems(md, marked)  -> { count, errors, warnings }: at most MAX_TABLES simple GFM pipe tables (see below)
//   bodyWords(md), readMinutes(words) -> the body-text word count and "N min read" (WORDS_PER_MINUTE), as on the site
//   lengthProblems(words, fm, { strict }) -> { errors, warnings }: the house length rule (BODY_WORDS_* constants)
// opts: { repoRoot, slug, allowExisting: bool | 'same-content', existingSlugs, strictPageTitle (a title too long for
//        " | Dhiti" without seo_title is an error, not a warning: the engine's pre-review checks), strictTables (more
//        than MAX_TABLES tables, or a table that is not simple, is an error, not a warning: the same pre-review checks),
//        strictLength (the house length rule is an error, not a warning: the same pre-review checks),
//        liveImage (an update of a live post, revisions.md section 8: the photo the live post already uses, which may
//        be a shared site photo instead of "<slug>.webp"),
//        liveBody (an update of a live post: the live body text; when the draft's body is exactly that, the length
//        rule is a warning even with strictLength),
//        faq (meta.json's FAQ, [{q, a}]: checked with the frontmatter's for the word "illustrative", see below) }
// `updated` (optional, an update of a live post only): a quoted YYYY-MM-DD on or after `date`; the site uses it as
// dateModified (scripts/build-blog.mjs).
// `last_checked` (optional): a quoted YYYY-MM-DD on or after `date`, the day the rules the post states were last
// re-checked against their official sources (src/regulation.js, revisions.md section 9). `regulation` (optional):
// true or false, unquoted; marks a post as a regulation post (60-day re-check) or not, overriding the word rule.
// `lead_magnet` ({ title, type, items }, leadMagnetProblems below): the post's free download; opts.strictLeadMagnet
// (check-blog, save-blog and the publisher) makes a missing one an error.
// Hard rules (owner, 7 Dec 2026): the FAQ form (faqProblems: "## Frequently asked questions" with "### Question?"
// headings) is always an error; opts.strictOpening (openingProblems: not a banned opening, not the opening phrase of
// any of the last 10 published posts) and opts.strictSources (vendorSourceProblems: at most 1 software vendor page)
// make those errors. HARD_RULES below is the full set the engine's check-blog, save-blog and publisher pass, so a post
// the owner approved can never break them at publish time. With opts.liveBody equal to the draft's body (an update
// that leaves the live text as it is), length, lead magnet, opening, vendor sources and page title are warnings.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { config, BLOG_CATEGORIES } from './config.js';
import { ctaUtmWarnings } from './utm.js';

import { standardProblems, reviewProblems } from './standard.js';
// One copy for the site and the engine: the variety rules (owner, 1 Jan 2027; playbook/blog-formats.md).
import { varietyProblems, VARIETY_FROM } from '../../../scripts/blog-variety.mjs';
const require = createRequire(import.meta.url);

// ---------------------------------------------------------------------------------------------
// Libraries: prefer the website's own copies (exact versions), fall back to the engine's.
// ---------------------------------------------------------------------------------------------

const libCache = new Map();
async function loadLib(name, repoRoot) {
  const key = `${name}@${repoRoot}`;
  if (libCache.has(key)) return libCache.get(key);
  let resolved;
  try {
    resolved = require.resolve(name, { paths: [repoRoot] });
  } catch {
    resolved = require.resolve(name);
  }
  const mod = await import(pathToFileURL(resolved).href);
  libCache.set(key, mod);
  return mod;
}
async function libs(repoRoot) {
  const [gm, mk] = await Promise.all([loadLib('gray-matter', repoRoot), loadLib('marked', repoRoot)]);
  const matter = gm.default || gm;
  const marked = mk.marked || mk.default?.marked || mk.default;
  if (typeof matter !== 'function' || typeof marked?.parse !== 'function') throw new Error('blogcheck: could not load gray-matter / marked');
  return { matter, marked };
}

// ---------------------------------------------------------------------------------------------
// Exact copies of the website's rules (scripts/blog-data.mjs, scripts/check-blog.mjs)
// ---------------------------------------------------------------------------------------------

/** scripts/blog-data.mjs slugify (used for heading ids). */
export const siteSlugify = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const REQUIRED_KEYS = ['title', 'description', 'category', 'image', 'imageAlt', 'order', 'date'];
/** Optional house keys that are validated here and kept through save and publish (renderFrontmatter writes them). */
const OPTIONAL_KEYS = ['seo_title', 'length_reason', 'updated', 'last_checked', 'format', 'new_here', 'people_approved'];
const ymdOf = (v) => (typeof v === 'string' ? v : v instanceof Date ? v.toISOString().slice(0, 10) : '');
/** The strict options every engine gate passes (check-blog, save-blog, the publisher): the owner's hard rules. */
export const HARD_RULES = Object.freeze({ strictPageTitle: true, strictTables: true, strictLength: true, strictLeadMagnet: true, strictOpening: true, strictSources: true, strictStandard: true });

export const PAGE_TITLE_SUFFIX = ' | Dhiti';
export const PAGE_TITLE_MIN = 30;
export const PAGE_TITLE_MAX = 65;
const RAW_HTML = /<\/?[a-z][^>]*>/i;

/**
 * The page <title> rules (scripts/check-blog.mjs + blog-data.mjs pageTitle(): `${seo_title || title} | Dhiti`, 30-65
 * chars) for a frontmatter object. Without seo_title, a title too long for the suffix publishes as the bare title:
 * the site only warns; with `strict` (the engine's pre-review checks: check-blog, save-blog, reslot's audit of blogs
 * already in Review) it is an error, so no blog reaches the owner with a broken page title. The publisher keeps the
 * site's rule (a warning), so blogs approved earlier still publish. Returns { errors, warnings }.
 */
export function pageTitleProblems(data = {}, { strict = false } = {}) {
  const errors = [];
  const warnings = [];
  if (data.seo_title !== undefined && (typeof data.seo_title !== 'string' || !data.seo_title.trim() || /\n/.test(data.seo_title))) {
    errors.push('frontmatter seo_title must be a non-empty single-line string');
  } else if (data.seo_title) {
    const pageTitle = `${data.seo_title}${PAGE_TITLE_SUFFIX}`;
    if (pageTitle.length > PAGE_TITLE_MAX || pageTitle.length < PAGE_TITLE_MIN) errors.push(`page title "${pageTitle}" is ${pageTitle.length} chars; seo_title must make it ${PAGE_TITLE_MIN}-${PAGE_TITLE_MAX} (about 22-57 chars, main keyword first)`);
    // The page title is not in the claims check: it may only repeat numbers the (fact-checked) title or description has.
    if (typeof data.title === 'string') {
      const seen = `${data.title} ${typeof data.description === 'string' ? data.description : ''}`;
      const extra = (data.seo_title.match(/\d[\d.,]*\d|\d/g) || []).filter((n) => !seen.includes(n));
      if (extra.length) errors.push(`seo_title has ${extra.map((n) => `"${n}"`).join(', ')}, which the title and description do not; the seo_title makes the same promise as the title and adds no new facts`);
    }
  } else if (typeof data.title === 'string' && `${data.title}${PAGE_TITLE_SUFFIX}`.length > PAGE_TITLE_MAX) {
    const msg = `"${data.title}${PAGE_TITLE_SUFFIX}" is ${data.title.length + PAGE_TITLE_SUFFIX.length} chars (max ${PAGE_TITLE_MAX}); add seo_title (42-57 chars, main keyword first, right after title; playbook/seo.md section 3)`;
    if (strict) errors.push(`${msg}. Without it the page title drops " | Dhiti"`);
    else warnings.push(`${msg}, otherwise the page title drops " | Dhiti"`);
  }
  return { errors, warnings };
}

// ---- scripts/reading-time.mjs, verbatim (test/length.test.mjs checks that both copies give the same numbers) ----
// Body text = every word a reader reads in the article under the header: paragraphs, "##" headings, lists, the
// blockquote artefact, table cells and the FAQ section. Not counted: the frontmatter (title, description, alt text,
// which the page shows separately), link URLs (the link text counts), images, code (fenced and inline), HTML comments
// and markdown marks (#, *, >, |, the |---| row of a table, list markers such as "-" or "1."). A word is a run of
// characters between spaces with at least one letter or digit, so "GSTR-2B", "1,200" and "18%" are one word each.
// Reading time = body words / 250 words per minute, rounded up, at least 1 minute.
export const WORDS_PER_MINUTE = 250;

export function bodyWords(markdown = '') {
  const text = String(markdown ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[ \t>]*(?:[-*+]|\d{1,9}[.)])[ \t]+/gm, ' ')
    .replace(/\|/g, ' ');
  return text.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
}

export const readMinutes = (words) => Math.max(1, Math.ceil((Number(words) || 0) / WORDS_PER_MINUTE));

// Lead magnet (owner, Dec 2026, step 5): one downloadable checklist, template or worksheet per post, built only from
// the post's own method (playbook/blog-writing.md section 11). The website builds the PDF (scripts/lead-magnet.mjs).
// Before Review (opts.strictLeadMagnet: check-blog and save-blog of a new post) a missing lead magnet is an error; on
// the publisher's path and for updates of live posts it is a warning. A malformed one is always an error (the site
// build refuses it).
// ---- lead magnet rules (marketing/engine/src/blogcheck.js keeps a verbatim copy; test/lead-magnet.test.mjs) ----
export const LEAD_MAGNET_TYPES = ['checklist', 'template', 'worksheet'];
// layout "week": a checklist printed as a weekly sheet (checks as rows, Monday to Sunday columns for initials).
export const LEAD_MAGNET_LAYOUTS = ['week'];
export const LEAD_MAGNET_ITEMS_MIN = 4;
export const LEAD_MAGNET_ITEMS_MAX = 12;
export const LEAD_MAGNET_TITLE_MAX = 70;
export const LEAD_MAGNET_ITEM_MAX = 160;
export const leadMagnetPath = (slug) => `/resources/${slug}.pdf`;
// What the PDF's built-in fonts print: plain ASCII plus curly quotes.
const LM_PRINTABLE = /[^\x20-\x7E‘’“”]/;
const LM_STOP = new Set(['about', 'after', 'again', 'before', 'being', 'check', 'every', 'their', 'there', 'these', 'thing', 'those', 'which', 'while', 'where', 'would', 'should', 'could', 'other', 'under', 'until', 'using', 'write', 'without']);
const lmWords = (s) => new Set(String(s).toLowerCase().match(/[a-z]{5,}/g) || []);
/**
 * Problems of a post's `lead_magnet` frontmatter against its own body (markdown). Returns
 * { errors, warnings, leadMagnet } where leadMagnet is the trimmed { title, type, items } or null (none, or invalid).
 * Rules: title (at most LEAD_MAGNET_TITLE_MAX characters), type (LEAD_MAGNET_TYPES) and LEAD_MAGNET_ITEMS_MIN to
 * LEAD_MAGNET_ITEMS_MAX different items (at most LEAD_MAGNET_ITEM_MAX characters each); single-line plain text the PDF
 * can print; no em dashes; every number must already be in the post (a lead magnet adds no new facts or numbers).
 * An item that shares almost no words with the post is a warning (build each item from the post's own steps).
 */
export function leadMagnetProblems(lm, body = '') {
  const errors = [];
  const warnings = [];
  if (lm === undefined || lm === null) return { errors, warnings, leadMagnet: null };
  if (typeof lm !== 'object' || Array.isArray(lm)) {
    errors.push('lead_magnet must be a block with title, type and items');
    return { errors, warnings, leadMagnet: null };
  }
  for (const k of Object.keys(lm)) if (!['title', 'type', 'items', 'layout'].includes(k)) errors.push(`lead_magnet: unknown key "${k}" (use title, type, items and optionally layout)`);
  const plain = String(body).replace(/\]\([^)]*\)/g, ']').replace(/https?:\/\/\S+/g, ' ');
  const bodyWords = lmWords(plain);
  const text = (v, label, max) => {
    if (typeof v !== 'string' || !v.trim()) {
      errors.push(`lead_magnet ${label} must be a non-empty string`);
      return '';
    }
    const s = v.trim();
    if (/[\r\n]/.test(s)) errors.push(`lead_magnet ${label} must be a single line`);
    if (s.length > max) errors.push(`lead_magnet ${label} is ${s.length} characters; keep it to ${max}`);
    if (s.includes('—')) errors.push(`lead_magnet ${label}: remove em dashes`);
    else if (LM_PRINTABLE.test(s)) errors.push(`lead_magnet ${label}: "${s.match(LM_PRINTABLE)[0]}" cannot be printed in the PDF; use plain letters, digits and punctuation`);
    if (/https?:|www\.|\]\(|[<>`]|\*\*/.test(s)) errors.push(`lead_magnet ${label}: plain text only (no links, HTML or markdown)`);
    for (const n of new Set(s.match(/\d+(?:[.,:]\d+)*%?/g) || [])) {
      const at = new RegExp(`(?<![0-9])${n.replace(/[.%]/g, '\\$&')}(?![0-9])`);
      if (!at.test(plain)) errors.push(`lead_magnet ${label}: "${n}" is not in the post; a lead magnet repeats the post's own method and adds no new numbers`);
    }
    return s;
  };
  const title = text(lm.title, 'title', LEAD_MAGNET_TITLE_MAX);
  const type = typeof lm.type === 'string' ? lm.type.trim() : '';
  if (!LEAD_MAGNET_TYPES.includes(type)) errors.push(`lead_magnet type must be one of ${LEAD_MAGNET_TYPES.join(', ')}`);
  const layout = lm.layout === undefined ? null : lm.layout;
  if (layout !== null && !LEAD_MAGNET_LAYOUTS.includes(layout)) errors.push(`lead_magnet layout must be one of ${LEAD_MAGNET_LAYOUTS.join(', ')} (or left out)`);
  if (layout === 'week' && type !== 'checklist') errors.push('lead_magnet layout "week" is for a checklist only');
  const items = [];
  if (!Array.isArray(lm.items)) errors.push(`lead_magnet items must be a list of ${LEAD_MAGNET_ITEMS_MIN} to ${LEAD_MAGNET_ITEMS_MAX} lines`);
  else {
    if (lm.items.length < LEAD_MAGNET_ITEMS_MIN || lm.items.length > LEAD_MAGNET_ITEMS_MAX) errors.push(`lead_magnet has ${lm.items.length} items; use ${LEAD_MAGNET_ITEMS_MIN} to ${LEAD_MAGNET_ITEMS_MAX}`);
    lm.items.forEach((item, i) => {
      const s = text(item, `item ${i + 1}`, LEAD_MAGNET_ITEM_MAX);
      if (!s) return;
      if (items.some((x) => x.toLowerCase() === s.toLowerCase())) errors.push(`lead_magnet item ${i + 1} repeats an earlier item`);
      const own = [...lmWords(s)].filter((w) => !LM_STOP.has(w));
      if (own.length >= 2 && own.filter((w) => bodyWords.has(w)).length < 2) warnings.push(`lead_magnet item ${i + 1} shares almost no words with the post; build every item from the post's own method`);
      items.push(s);
    });
  }
  return { errors, warnings, leadMagnet: errors.length ? null : { title, type, items, ...(layout ? { layout } : {}) } };
}
// ---- end of lead magnet rules ----
// ---- end of the verbatim copy ----

// ---------------------------------------------------------------------------------------------
// Length (owner, Dec 2026, step 2 "reading time"; playbook/blog-writing.md section 9). Counted on the body text above.
//   - the website refuses fewer than SITE_WORDS_MIN (scripts/check-blog.mjs): always an error;
//   - the house rule: BODY_WORDS_MIN to BODY_WORDS_TARGET_MAX words (about a 6-minute read). More, up to
//     BODY_WORDS_MAX, only when the frontmatter carries `length_reason`: a real sentence saying why the topic needs it.
//     Never more than BODY_WORDS_MAX. Before Review (opts.strictLength: check-blog, save-blog) a breach is an error;
//     the publisher only warns, so a blog the owner already approved (or published under the old rule) still publishes.
// ---------------------------------------------------------------------------------------------

export const SITE_WORDS_MIN = 1000;
export const BODY_WORDS_MIN = 1200;
export const BODY_WORDS_TARGET_MAX = 1500;
export const BODY_WORDS_MAX = 1800;
export const LENGTH_REASON_MIN_WORDS = 10;
export const LENGTH_REASON_MAX_CHARS = 400;

const thousands = (n) => Number(n).toLocaleString('en-US');

/** Why a `length_reason` is not a usable sentence (null when it is). */
export function lengthReasonProblem(reason) {
  const how = `write one or two plain sentences (at least ${LENGTH_REASON_MIN_WORDS} words, ending with a full stop) on what the topic needs the extra words for`;
  if (typeof reason !== 'string' || !reason.trim()) return `length_reason must be text: ${how}`;
  const r = reason.trim();
  if (/\n/.test(r)) return 'length_reason must be on one line';
  if (r.length > LENGTH_REASON_MAX_CHARS) return `length_reason is ${r.length} characters; keep it under ${LENGTH_REASON_MAX_CHARS}`;
  const n = r.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
  if (n < LENGTH_REASON_MIN_WORDS) return `length_reason has ${n} word${n === 1 ? '' : 's'}; ${how}`;
  if (!/^[\p{Lu}\p{N}"'\u2018\u201c(]/u.test(r)) return 'length_reason must start like a sentence (a capital letter)';
  if (!/\.["'\u2019\u201d)]?$/.test(r)) return 'length_reason must end like a sentence (a full stop)';
  return null;
}

/**
 * The house length rule for a post with `words` body words and frontmatter `data` (length_reason). With `strict`
 * (check-blog, save-blog) every breach is an error; otherwise (the publisher) a warning. Returns { errors, warnings }.
 */
/** True when two markdown bodies are the same text (line endings and outer whitespace aside). */
/**
 * The words a reader reads in a body: markdown markup (#, *, _, >, `) and the heading of a FAQ-like section removed.
 * Two bodies with the same reader text differ only in markup, for example a FAQ moved into the required form
 * (faqProblems) with the same questions and answers: such an update is held to the rules for an unchanged body.
 */
export const readerText = (md) => String(md ?? '').replace(/\r\n/g, '\n').split('\n')
  .filter((l) => !(/^##\s/.test(l) && !/^###/.test(l) && FAQ_LIKE_H2_RE.test(l.replace(/^##\s+/, ''))))
  .join('\n').replace(/[#*_>`]/g, '').replace(/\s+/g, ' ').trim();
export const sameReaderText = (a, b) => readerText(a) === readerText(b);
export const sameBody = (a, b) => String(a ?? '').replace(/\r\n/g, '\n').trim() === String(b ?? '').replace(/\r\n/g, '\n').trim();

export function lengthProblems(words, data = {}, { strict = false } = {}) {
  const errors = [];
  const warnings = [];
  const target = `${thousands(BODY_WORDS_MIN)} to ${thousands(BODY_WORDS_TARGET_MAX)} words of body text (about a 6-minute read; playbook/blog-writing.md section 9)`;
  const reason = data?.length_reason;
  const hasReason = reason !== undefined && reason !== null && reason !== '';
  const house = [];
  if (words < BODY_WORDS_MIN) {
    house.push(`${thousands(words)} words of body text is too short; write ${target}`);
  } else if (words > BODY_WORDS_MAX) {
    house.push(`${thousands(words)} words of body text is over the ${thousands(BODY_WORDS_MAX)}-word maximum (a length_reason does not change that); cut it to ${target}`);
  } else if (words > BODY_WORDS_TARGET_MAX) {
    if (!hasReason) {
      house.push(`${thousands(words)} words of body text is over ${thousands(BODY_WORDS_TARGET_MAX)}; cut it to ${target}. Only when the topic really needs more (at most ${thousands(BODY_WORDS_MAX)}), add a frontmatter length_reason: a sentence saying why`);
    } else {
      const problem = lengthReasonProblem(reason);
      if (problem) house.push(`${thousands(words)} words of body text needs a usable length_reason: ${problem}`);
    }
  }
  (strict ? errors : warnings).push(...house);
  if (hasReason && words <= BODY_WORDS_TARGET_MAX) warnings.push(`length_reason is only for posts over ${thousands(BODY_WORDS_TARGET_MAX)} words of body text (this one has ${thousands(words)}); remove it`);
  return { errors, warnings };
}

/** scripts/blog-data.mjs TOC, verbatim (marked output, <h2> regex, site slugify of tag-stripped text). */
function siteToc(content, marked) {
  const toc = [];
  marked.parse(content).replace(/<h2>(.*?)<\/h2>/g, (_, text) => {
    const id = siteSlugify(text.replace(/<[^>]*>/g, ''));
    toc.push({ id, text });
    return `<h2 id="${id}">${text}</h2>`;
  });
  return toc;
}

// ---- FAQ form rule (scripts/blog-faq.mjs keeps a verbatim copy for the website; test/hard-rules.test.mjs) ----
// Owner, 7 Dec 2026: the site turns a FAQ into FAQPage structured data (scripts/build-blog.mjs faqFrom()) only when it
// is a `## Frequently asked questions` section whose questions are `### Question?` headings, each followed by its
// answer. Any other FAQ-like section (a custom heading such as "Questions travel teams ask about ...", or questions
// written as bold lines) gets no FAQ rich result, so it is an error everywhere (site check, engine checks, publisher).
export const FAQ_HEADING = 'Frequently asked questions';
/** A `##` heading that announces a FAQ ("FAQ", "Frequently asked ...", "Questions ... ask", "Common questions"). */
const FAQ_LIKE_H2 = /\bfaqs?\b|frequently[\s-]+asked|^(?:common |key |top |your )?questions\b/i;
/** A line that is only a bold question: "**How long does it take?**". */
const BOLD_QUESTION = /^\s*(?:[-*+]\s+|\d+[.)]\s+)?\*\*[^*\n]+\?\s*\*\*\s*$/;

/**
 * FAQ form problems of a markdown body -> { errors, faq: [{ q, a }], section: heading | null }.
 * A section is FAQ-like when its `##` heading reads like a FAQ, or it holds 2+ bold question lines or 2+ `###`
 * question headings. At most one FAQ-like section; it must be headed exactly `## Frequently asked questions`, every
 * question must be a `###` heading ending in "?" with answer text under it, and there must be at least one.
 */
export function faqProblems(markdown = '') {
  const errors = [];
  const sections = [];
  let cur = null;
  let fence = false;
  for (const line of String(markdown ?? '').replace(/\r\n/g, '\n').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) continue;
    const h2 = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (h2 && !/^###/.test(line)) {
      cur = { title: h2[1].trim(), h3: [], bold: 0 };
      sections.push(cur);
      continue;
    }
    if (!cur) continue;
    const h3 = /^###\s+(.+?)\s*#*\s*$/.exec(line);
    if (h3 && !/^####/.test(line)) cur.h3.push({ q: h3[1].trim(), a: '' });
    else if (BOLD_QUESTION.test(line)) cur.bold += 1;
    else if (cur.h3.length && line.trim()) cur.h3[cur.h3.length - 1].a += `${line.trim()} `;
  }
  const faqLike = sections.filter((s) => FAQ_LIKE_H2.test(s.title) || s.bold >= 2 || s.h3.filter((h) => /\?$/.test(h.q)).length >= 2);
  if (faqLike.length > 1) errors.push(`${faqLike.length} FAQ-like sections (${faqLike.map((s) => `"## ${s.title}"`).join(', ')}); use one "## ${FAQ_HEADING}" section`);
  const s = faqLike[0];
  if (!s) return { errors, faq: [], section: null };
  const how = `write the FAQ as "## ${FAQ_HEADING}" with each question as a "### Question?" heading and its answer under it (playbook/blog-writing.md section 6), or the site builds no FAQPage schema`;
  if (s.title !== FAQ_HEADING) errors.push(`FAQ heading "## ${s.title}" must be exactly "## ${FAQ_HEADING}": ${how}`);
  if (s.bold) errors.push(`the FAQ has ${s.bold} question(s) written as bold lines: ${how}`);
  const qs = s.h3.filter((h) => h.q);
  if (!qs.length) errors.push(`the FAQ has no "### Question?" headings: ${how}`);
  for (const h of qs) {
    if (!/\?$/.test(h.q)) errors.push(`FAQ heading "### ${h.q}" must be a question ending in "?"`);
    if (!h.a.trim()) errors.push(`FAQ question "### ${h.q}" has no answer under it`);
  }
  return { errors, faq: qs.map((h) => ({ q: h.q, a: h.a.trim() })), section: s.title };
}
// ---- end of FAQ form rule ----
const FAQ_LIKE_H2_RE = FAQ_LIKE_H2;

// ---------------------------------------------------------------------------------------------
// Openings (owner, 7 Dec 2026; playbook/blog-writing.md section 3)
// ---------------------------------------------------------------------------------------------
// Every post must start differently. The opening phrase is the first OPENING_WORDS words of the first sentence of the
// body (markdown, links and case removed). A post fails when its opening phrase is one of BANNED_OPENINGS or the
// opening phrase of any of the last RECENT_OPENINGS_N published posts (content/blog, newest `updated`/`date` first,
// the post itself excluded).
export const OPENING_WORDS = 4;
export const RECENT_OPENINGS_N = 10;
export const BANNED_OPENINGS = Object.freeze(['take an illustrative case']);

/** The first sentence of the body's first paragraph before the first `##` (quotes, tables, images skipped), as plain text. */
export function firstSentence(markdown = '') {
  const intro = String(markdown ?? '').replace(/\r\n/g, '\n').split(/^##\s/m)[0];
  const para = intro.split(/\n\s*\n/).map((p) => p.trim())
    .find((p) => p && !/^(#|>|\||!\[|```|~~~|-{3,}|<)/.test(p));
  if (!para) return '';
  const plain = para.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
  return (/^.*?[.!?](?=\s|$)/.exec(plain)?.[0] ?? plain).trim();
}

/** The opening phrase compared between posts: the first OPENING_WORDS words, lower case, no punctuation. */
export function openingPhrase(markdown = '') {
  return firstSentence(markdown).toLowerCase().replace(/[‘’]/g, "'").split(/[^\p{L}\p{N}']+/u).filter(Boolean).slice(0, OPENING_WORDS).join(' ');
}

/** The last `n` published posts (content/blog), newest first by `updated` or `date`, then `order`. */
export function recentPosts(posts = [], { n = RECENT_OPENINGS_N, exclude = '' } = {}) {
  const day = (p) => String(p.updated || p.date || '');
  return posts.filter((p) => !p.error && p.slug !== exclude)
    .sort((a, b) => day(b).localeCompare(day(a)) || (Number(b.order) || 0) - (Number(a.order) || 0))
    .slice(0, n);
}

/** Opening problems of a body against `recent` posts ([{ slug, content }]) -> string[]. */
export function openingProblems(markdown = '', recent = []) {
  const phrase = openingPhrase(markdown);
  if (!phrase) return ['the post has no opening paragraph before its first "##" section'];
  const out = [];
  const banned = BANNED_OPENINGS.find((b) => phrase === b || phrase.startsWith(`${b} `) || `${phrase} `.startsWith(`${b} `));
  if (banned) out.push(`the opening starts with "${firstSentence(markdown).split(/\s+/).slice(0, OPENING_WORDS).join(' ')}", a banned opening; start inside the scene in words no recent post uses (playbook/blog-writing.md section 3)`);
  const same = recent.filter((p) => openingPhrase(p.content) === phrase).map((p) => p.slug);
  if (same.length) out.push(`the opening "${phrase}..." is how ${same.join(', ')} start${same.length === 1 ? 's' : ''} (one of the last ${RECENT_OPENINGS_N} published posts); every post must start differently (playbook/blog-writing.md section 3)`);
  return out;
}

// ---------------------------------------------------------------------------------------------
// The word "illustrative" (owner, 8 Dec 2026; playbook/blog-writing.md section 3)
// ---------------------------------------------------------------------------------------------
// The word "illustrative" (any case, any form: "Illustrative", "illustratively") never appears in a post: not in the
// body, the title, seo_title, description, image alt text, the FAQ (frontmatter or meta.json), the meta.json snippet
// or the lead magnet. A made-up example is still marked as one (claims-core.js exampleLabelled): its paragraph's first
// sentence starts with "For example", "For instance", "Say", "Suppose" or "Imagine", or speaks to the reader as their
// own scenario with "your".
export const ILLUSTRATIVE_WORD = /illustrativ\w*/i;
export const ILLUSTRATIVE_RULE = 'the owner\'s rule: the word "illustrative" never appears in a post. Mark a made-up example with "For example", "Say" or "Suppose" at the start of its paragraph, or write it as the reader\'s own scenario with "your" ("Twenty minutes before your 9:30 meeting, the flash report for your 200-room hotel shows ...")';

/** Every place of a post that says "illustrative" -> string[] (one error per field). */
export function illustrativeWordProblems({ markdown = '', data = {}, faq = [], snippet = '' } = {}) {
  const fields = [['body', markdown], ['title', data.title], ['seo_title', data.seo_title], ['description', data.description], ['imageAlt', data.imageAlt]];
  const faqs = [...(Array.isArray(data.faq) ? data.faq : []), ...(Array.isArray(faq) ? faq : [])];
  faqs.forEach((f, i) => {
    if (f && typeof f === 'object') fields.push([`FAQ ${i + 1}`, [f.q, f.question, f.a, f.answer].filter((x) => x != null).join(' ')]);
    else fields.push([`FAQ ${i + 1}`, f]);
  });
  fields.push(['meta.json snippet', snippet]);
  const lm = data.lead_magnet;
  if (lm && typeof lm === 'object') fields.push(['lead_magnet', [lm.title, ...(Array.isArray(lm.items) ? lm.items : [])].filter((x) => x != null).join(' ')]);
  const out = [];
  for (const [name, value] of fields) {
    const m = String(value ?? '').match(ILLUSTRATIVE_WORD);
    if (m) out.push(`the ${name} says "${m[0]}"; ${ILLUSTRATIVE_RULE}`);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Vendor sources (owner, 7 Dec 2026; playbook/quality-bar.md section 4, blog-writing.md section 1)
// ---------------------------------------------------------------------------------------------
// A vendor source is a page on the site of a company that sells software or technology to the reader (CRM, PMS,
// channel manager, GDS, accounting, GST filing, expense and helpdesk software): its blog, guide or help centre. Primary
// and independent sources come first; at most MAX_VENDOR_SOURCES vendor source per post. VENDOR_SOURCE_DOMAINS is the
// maintained list (a domain matches itself and its subdomains): add a vendor's domain when one turns up, and note it in
// the PR. Airlines, hotels and regulators are not vendors: an airline's own policy page is the primary source for it.
export const MAX_VENDOR_SOURCES = 1;
export const VENDOR_SOURCE_DOMAINS = Object.freeze([
  // CRM, sales, marketing and helpdesk software
  'activecampaign.com', 'agilecrm.com', 'bitrix24.com', 'freshdesk.com', 'freshworks.com', 'helpscout.com', 'hubspot.com',
  'insightly.com', 'intercom.com', 'keap.com', 'kylas.io', 'leadsquared.com', 'mailchimp.com', 'monday.com', 'pipedrive.com',
  'salesforce.com', 'sprinklr.com', 'vtiger.com', 'zendesk.com', 'zoho.com', 'zoho.in',
  // travel technology (GDS, booking, tour and agency software)
  'amadeus.com', 'lemax.net', 'sabre.com', 'tourplan.com', 'tourwriter.com', 'travelcarma.com', 'travelport.com', 'trawex.com',
  // hotel technology (PMS, channel managers, revenue and guest software)
  'actabl.com', 'axisrooms.com', 'channex.io', 'cloudbeds.com', 'djubo.com', 'duettocloud.com', 'ezeeabsolute.com', 'ezeetechnosys.com',
  'hotellinksolutions.com', 'hotelogix.com', 'hotelrunner.com', 'ideas.com', 'littlehotelier.com', 'mews.com', 'mylighthouse.com',
  'oracle.com', 'otainsight.com', 'rategain.com', 'revinate.com', 'roomraccoon.com', 'siteminder.com', 'staah.com',
  'stayntouch.com', 'triptease.com',
  // finance, tax, payments and expense software
  'cashfree.com', 'chargebee.com', 'clear.in', 'cleartax.in', 'concur.com', 'emburse.com', 'expensify.com', 'freshbooks.com',
  'gimbooks.com', 'happay.com', 'intuit.com', 'mastersindia.co', 'navan.com', 'razorpay.com', 'sap.com', 'tallysolutions.com',
  'vyaparapp.in', 'xero.com', 'zaggle.in',
]);

/** The vendor domain an https URL belongs to, or null. */
export function vendorDomain(url) {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return null;
  }
  return VENDOR_SOURCE_DOMAINS.find((d) => host === d || host.endsWith(`.${d}`)) ?? null;
}

/** Vendor sources linked from a body: distinct pages (URL without #fragment) -> [{ url, domain }]. */
export function vendorSources(markdown = '') {
  const seen = new Map();
  for (const m of String(markdown ?? '').matchAll(/\]\((https?:\/\/[^)\s]+)\)|<(https?:\/\/[^>\s]+)>/g)) {
    const url = (m[1] || m[2]).replace(/#.*$/, '');
    const domain = vendorDomain(url);
    if (domain && !seen.has(url)) seen.set(url, { url, domain });
  }
  return [...seen.values()];
}

/** More than MAX_VENDOR_SOURCES vendor pages -> one problem naming them; else []. */
export function vendorSourceProblems(markdown = '') {
  const v = vendorSources(markdown);
  if (v.length <= MAX_VENDOR_SOURCES) return [];
  return [`${v.length} vendor sources (${v.map((x) => x.url).join(', ')}); a post may cite at most ${MAX_VENDOR_SOURCES} software vendor's page, and only where no primary or independent source says it: replace the others with the regulator, the airline or hotel itself, an association or independent research (playbook/quality-bar.md section 4)`];
}

// ---------------------------------------------------------------------------------------------
// Existing posts
// ---------------------------------------------------------------------------------------------

/** Every content/blog/*.md (tolerant: a broken file is reported with `error`, never thrown). */
export async function listExistingPosts({ repoRoot = config.repoRoot } = {}) {
  const dir = path.join(repoRoot, 'content', 'blog');
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
  } catch {
    return [];
  }
  const { matter } = await libs(repoRoot);
  return files.map((file) => {
    const slug = file.replace(/\.md$/, '');
    const full = path.join(dir, file);
    try {
      const raw = fs.readFileSync(full, 'utf8');
      const { data, content } = matter(raw);
      return {
        slug,
        title: data.title ?? '',
        seo_title: typeof data.seo_title === 'string' ? data.seo_title : '',
        description: data.description ?? '',
        category: data.category ?? '',
        date: typeof data.date === 'string' ? data.date : data.date instanceof Date ? data.date.toISOString().slice(0, 10) : '',
        updated: typeof data.updated === 'string' ? data.updated : data.updated instanceof Date ? data.updated.toISOString().slice(0, 10) : '',
        last_checked: ymdOf(data.last_checked),
        regulation: typeof data.regulation === 'boolean' ? data.regulation : null,
        length_reason: typeof data.length_reason === 'string' ? data.length_reason : '',
        format: typeof data.format === 'string' ? data.format : '',
        order: data.order ?? null,
        image: data.image ?? '',
        imageAlt: data.imageAlt ?? '',
        words: bodyWords(content),
        file: full,
        raw,
        content,
      };
    } catch (err) {
      return { slug, file: full, error: err.message };
    }
  }).sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')) || (a.order ?? 0) - (b.order ?? 0));
}

// ---------------------------------------------------------------------------------------------
// Site pages that internal links may target (static routes of scripts/build-site.mjs + blog).
// ---------------------------------------------------------------------------------------------

function sitePages(repoRoot) {
  const pages = new Set(['/', '/blog/', '/privacy/']);
  try {
    const src = fs.readFileSync(path.join(repoRoot, 'scripts', 'build-site.mjs'), 'utf8');
    for (const m of src.matchAll(/save\(\s*'([a-z0-9/-]*)'/g)) if (m[1] && !m[1].endsWith('/')) pages.add(`/${m[1]}/`);
    for (const m of src.matchAll(/slug\s*:\s*'([a-z0-9-]+)'/g)) pages.add(`/services/${m[1]}/`);
  } catch {
    /* optional */
  }
  try {
    for (const d of fs.readdirSync(path.join(repoRoot, 'public'), { withFileTypes: true })) {
      pages.add(d.isDirectory() ? `/${d.name}/` : `/${d.name}`);
    }
  } catch {
    /* optional */
  }
  return pages;
}

// ---------------------------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------------------------

const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Decodes the HTML character references a browser would decode inside an href attribute. */
function decodeEntities(s) {
  const named = { colon: ':', tab: '\t', newline: '\n', sol: '/', amp: '&', lpar: '(', rpar: ')', period: '.', quot: '"', apos: "'" };
  return String(s)
    .replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCodePoint(Number.parseInt(h, 16) || 0))
    .replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(Number(d) || 0))
    .replace(/&([a-z]+);/gi, (m, n) => named[n.toLowerCase()] ?? m);
}

/**
 * Scheme of an href exactly as a browser would see it (entities decoded, whitespace/control chars removed), or ''
 * for relative links. Protocol-relative "//host" links return '//'.
 */
export function hrefScheme(href) {
  // eslint-disable-next-line no-control-regex
  const clean = decodeEntities(href).replace(/[\u0000-\u0020\u007f-\u009f]+/g, '').replace(/\\/g, '/');
  if (clean.startsWith('//')) return '//';
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(clean);
  return m ? m[1].toLowerCase() : '';
}

/**
 * Every link and image token marked produces (inline, reference-style, autolinks, GFM bare URLs, in lists, tables,
 * blockquotes...), plus the reference definitions. Code is excluded because marked never makes links inside it.
 * Returns { links: [{text, href, image, raw}], definitions: [{label, href}] }.
 */
function markdownLinks(content, marked) {
  const tokens = marked.lexer(String(content ?? ''));
  const links = [];
  const seen = new Set();
  const walk = (node) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const n of node) walk(n);
      return;
    }
    if (node.type === 'link' || node.type === 'image') links.push({ text: node.text ?? '', href: String(node.href ?? ''), image: node.type === 'image', raw: node.raw ?? '' });
    for (const [k, v] of Object.entries(node)) if (k !== 'raw' && v && typeof v === 'object') walk(v);
  };
  walk(tokens);
  const definitions = Object.entries(tokens.links || {}).map(([label, v]) => ({ label, href: String(v?.href ?? '') }));
  return { links, definitions };
}

// ---------------------------------------------------------------------------------------------
// Tables (owner, Dec 2026: at most 2 simple markdown tables per post, for comparisons or lists of checks/errors;
// playbook/blog-writing.md section 5). The site renders GFM pipe tables with marked (public/blog.css styles them).
// ---------------------------------------------------------------------------------------------

export const MAX_TABLES = 2;
export const MAX_TABLE_COLUMNS = 4;
export const MAX_TABLE_CELL_CHARS = 100;

/** Cells of one raw GFM table line as the writer typed them (optional outer pipes; "\|" does not split). */
function rawTableCells(line) {
  let s = String(line).trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < s.length; i += 1) {
    if (s[i] === '\\' && s[i + 1] === '|') {
      cur += '\\|';
      i += 1;
    } else if (s[i] === '|') {
      cells.push(cur.trim());
      cur = '';
    } else cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
}

/** A line that starts and ends with an unescaped pipe: a table row (used to catch tables marked could not read). */
const PIPE_ROW_LINE = /^\s*\|.*[^\\]\|\s*$/;

/** Plain text of a table cell as a reader sees it (links keep their text, markdown marks go). */
const cellText = (text) => String(text ?? '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\\\|/g, '|').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();

/**
 * The table rules for a post body. Returns { count, errors, warnings }. HTML tables are refused with the raw-HTML rule
 * and named here too; a markdown table is "simple" when it has one header row, 2 to MAX_TABLE_COLUMNS columns, every
 * row exactly as many cells as the header (no merged or missing cells), no empty cell, cells of at most
 * MAX_TABLE_CELL_CHARS characters, and it stands on its own (not inside a list or a blockquote).
 */
export function tableProblems(content, marked) {
  const errors = [];
  const warnings = [];
  const body = String(content ?? '');
  if (/<table\b/i.test(body.replace(/```[\s\S]*?```/g, '').replace(/~~~[\s\S]*?~~~/g, ''))) {
    errors.push(`HTML tables are not allowed; write a simple markdown pipe table (at most ${MAX_TABLES} per post, playbook/blog-writing.md section 5)`);
  }
  const tables = [];
  let brokenTable = false;
  const walk = (tokens, nested) => {
    for (const t of tokens || []) {
      if (!t || typeof t !== 'object') continue;
      if (t.type === 'table') tables.push({ token: t, nested });
      // A table marked could not read (header and |---| row with different cell counts, or no |---| row) renders as
      // a paragraph of raw pipes. A line that starts and ends with an unescaped "|" is such a broken table row.
      else if ((t.type === 'paragraph' || t.type === 'text') && String(t.raw ?? '').split('\n').some((l) => PIPE_ROW_LINE.test(l))) brokenTable = true;
      else if (t.type === 'list') for (const it of t.items || []) walk(it.tokens, 'a list');
      else if (t.type === 'blockquote') walk(t.tokens, 'a blockquote');
    }
  };
  walk(marked.lexer(body), null);
  if (brokenTable) {
    errors.push('a line starting with "|" is not read as a table: the header row, the |---| row and every row must have the same number of cells (playbook/blog-writing.md section 5)');
  }
  if (tables.length > MAX_TABLES) {
    errors.push(`${tables.length} tables found; a post may have at most ${MAX_TABLES}. Keep the ones that compare options or list checks or errors, and write the rest as prose, a numbered list or the blockquote artefact`);
  }
  tables.forEach(({ token: t, nested }, i) => {
    const header = (t.header || []).map((c) => cellText(c.text));
    const first = header.filter(Boolean).slice(0, 3).join(' | ');
    const name = `table ${i + 1}${first ? ` ("${first.slice(0, 60)}")` : ''}`;
    const cols = header.length;
    if (nested) errors.push(`${name} is inside ${nested}; put the table on its own, with a blank line before and after it`);
    if (cols < 2) errors.push(`${name} has ${cols} column; a one-column table is a list, so write it as a numbered or bulleted list`);
    if (cols > MAX_TABLE_COLUMNS) errors.push(`${name} has ${cols} columns; use at most ${MAX_TABLE_COLUMNS} so it reads on a phone (split it, or move detail into the text)`);
    if (header.some((h) => !h)) errors.push(`${name} has an empty header cell; every column needs a short label`);
    if (!(t.rows || []).length) errors.push(`${name} has no rows under its header`);
    // The writer's own lines: marked pads short rows and drops extra cells, which hides merged or missing cells.
    const lines = String(t.raw ?? '').split('\n').filter((l) => l.trim());
    lines.slice(2).forEach((line, r) => {
      const raw = rawTableCells(line);
      if (raw.length !== cols) {
        const textLine = raw.length === 1 && cols > 1 ? ' (or a line of text right after the table: leave a blank line after the table)' : '';
        errors.push(`${name}, row ${r + 1} has ${raw.length} cells but the header has ${cols}; merged or missing cells are not allowed (one cell per column, every row)${textLine}`);
      }
      else if (raw.some((c) => !c)) errors.push(`${name}, row ${r + 1} has an empty cell; write a word such as "None" (empty cells read as merged cells)`);
    });
    for (const [r, row] of [header, ...(t.rows || []).map((cells) => cells.map((c) => cellText(c.text)))].entries()) {
      for (const cell of row) {
        if (cell.length > MAX_TABLE_CELL_CHARS) {
          errors.push(`${name}, ${r === 0 ? 'header' : `row ${r}`}: a cell has ${cell.length} characters ("${cell.slice(0, 50)}..."); keep cells short (at most ${MAX_TABLE_CELL_CHARS}) and put the explanation in a paragraph`);
        }
      }
    }
  });
  return { count: tables.length, errors, warnings };
}

/** Link definition lines ("[label]: url") outside fenced code; the house style only uses inline links. */
const REF_DEFINITION = /^ {0,3}\[[^\]]+\]:\s*\S+/m;

function deriveSlug(data, file, repoRoot) {
  // A file already in content/blog is identified by its file name (that is its URL).
  if (file && path.resolve(path.dirname(file)) === path.join(repoRoot, 'content', 'blog')) return path.basename(file).replace(/\.md$/i, '');
  if (typeof data?.slug === 'string' && data.slug.trim()) return data.slug.trim();
  if (typeof data?.image === 'string' && /\.webp$/i.test(data.image)) return data.image.replace(/\.webp$/i, '');
  return file ? path.basename(file).replace(/\.(md|markdown)$/i, '') : '';
}

/**
 * Frontmatter block in the house format (same key order and quoting as content/blog/*.md); seo_title right after
 * title, updated (an update of a live post), last_checked, regulation (unquoted true/false) and length_reason (an
 * editor's note the page never shows) after date, each only when set.
 */
export function renderFrontmatter(fm) {
  const q = (v) => JSON.stringify(String(v ?? ''));
  return [
    '---',
    `title: ${q(fm.title)}`,
    ...(fm.seo_title ? [`seo_title: ${q(fm.seo_title)}`] : []),
    `description: ${q(fm.description)}`,
    `category: ${q(fm.category)}`,
    `image: ${q(fm.image)}`,
    `imageAlt: ${q(fm.imageAlt)}`,
    `order: ${Number.parseInt(fm.order, 10)}`,
    `date: ${q(fm.date)}`,
    ...(fm.updated ? [`updated: ${q(fm.updated)}`] : []),
    ...(fm.last_checked ? [`last_checked: ${q(fm.last_checked)}`] : []),
    ...(typeof fm.regulation === 'boolean' ? [`regulation: ${fm.regulation}`] : []),
    ...(fm.length_reason ? [`length_reason: ${q(fm.length_reason)}`] : []),
    ...['format', 'new_here', 'people_approved'].filter((k) => fm[k]).map((k) => `${k}: ${q(fm[k])}`),
    ...(fm.lead_magnet && typeof fm.lead_magnet === 'object' ? ['lead_magnet:', `  title: ${q(fm.lead_magnet.title)}`, `  type: ${q(fm.lead_magnet.type)}`, '  items:', ...(fm.lead_magnet.items || []).map((x) => `    - ${q(x)}`)] : []),
    '---',
    '',
  ].join('\n');
}

/**
 * Validates a complete markdown file (frontmatter + body).
 * Returns { passed, messages (errors), warnings, words, sections, tables, minutes, slug, frontmatter, toc, markdown }.
 */
export async function checkBlogText(text, opts = {}) {
  const repoRoot = path.resolve(opts.repoRoot || config.repoRoot);
  const { matter, marked } = await libs(repoRoot);
  const errors = [];
  const warnings = [];
  const raw = String(text ?? '').replace(/^﻿/, '');

  let data = {};
  let content = '';
  try {
    // matter(str, {}) bypasses gray-matter's string cache (same parse as the site, no shared state).
    ({ data, content } = matter(raw, {}));
  } catch (err) {
    errors.push(`frontmatter is not valid YAML: ${err.message.split('\n')[0]}`);
  }
  if (!/^---\r?\n/.test(raw)) errors.push('missing YAML frontmatter (the file must start with ---)');

  const slug = String(opts.slug || deriveSlug(data, opts.file, repoRoot) || '');
  const label = slug || '(no slug)';

  // ---- blog-data.mjs loadPosts() ----
  for (const key of REQUIRED_KEYS) if (!data[key]) errors.push(`${label}.md: missing ${key}`);
  if (data.date && !/^\d{4}-\d{2}-\d{2}$/.test(data.date)) errors.push(`${label}.md: date must be a quoted YYYY-MM-DD value`);
  if (RAW_HTML.test(content)) {
    const m = content.match(RAW_HTML);
    errors.push(`${label}.md: raw HTML is not allowed (found ${JSON.stringify(m[0].slice(0, 40))})`);
  }
  // Engine-only (stricter than the site): characters that hide what a reader sees from the fact checks.
  // An HTML comment inside a number ("1<!-- -->2%") renders as "12%"; format characters (zero-width, invisible
  // separators, bidi marks, soft hyphens) and non-ASCII digits do the same.
  for (const [name, value] of [['body', content], ['title', data.title], ['seo_title', data.seo_title], ['description', data.description], ['imageAlt', data.imageAlt], ['length_reason', data.length_reason]]) {
    const v = String(value ?? '');
    if (/<!--|-->/.test(v)) errors.push(`${label}.md: HTML comments ("<!--") are not allowed in the ${name}`);
    const cf = v.match(/\p{Cf}/u);
    if (cf) errors.push(`${label}.md: invisible character U+${cf[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0')} in the ${name}; delete it`);
    const nd = v.match(/[^\P{Nd}0-9]/u);
    if (nd) errors.push(`${label}.md: non-ASCII digit "${nd[0]}" in the ${name}; write numbers with 0-9`);
  }
  const words = bodyWords(content);
  // An update of a live post that leaves the body text exactly as it is live (opts.liveBody; a low-CTR update or a
  // check-only regulation re-check) is not held back by the rules for text being written: length, lead magnet,
  // opening, vendor sources and the page title are warnings for it (blog-writing.md section 9; revisions.md section 8).
  const bodyUnchanged = typeof opts.liveBody === 'string' && (sameBody(content, opts.liveBody) || sameReaderText(content, opts.liveBody));
  // Posts dated on or after VARIETY_FROM have no fixed shape: scripts/blog-variety.mjs replaces the length, lead magnet,
  // section and scene rules for them (playbook/blog-formats.md).
  // BLOG_VARIETY_FROM is for the tests of the older rules only; no script or workflow sets it.
  const varied = typeof data.date === 'string' && data.date >= (process.env.BLOG_VARIETY_FROM || VARIETY_FROM);
  let toc = [];
  try {
    toc = siteToc(content, marked);
  } catch (err) {
    errors.push(`markdown could not be parsed: ${err.message}`);
  }
  const minutes = readMinutes(words);

  // ---- check-blog.mjs ----
  if (words < SITE_WORDS_MIN) errors.push(`${label}: only ${words} words`);
  if (!varied && toc.length < 5) errors.push(`${label}: add useful sections`);
  if (content.includes('—')) errors.push(`${label}: remove em dashes`);
  if (data.description != null && data.description.length > 160) errors.push(`${label}: description exceeds 160 characters`);
  if (!/\]\(https:/.test(content)) errors.push(`${label}: missing source reference`);

  // ---- extra checks ----
  for (const key of ['title', 'description', 'category', 'image', 'imageAlt']) {
    if (data[key] != null && typeof data[key] !== 'string') errors.push(`frontmatter ${key} must be a string`);
  }
  if (data.order != null && !(Number.isInteger(data.order) && data.order > 0)) errors.push('frontmatter order must be a positive integer');
  if (typeof data.category === 'string' && data.category && !BLOG_CATEGORIES.includes(data.category)) {
    errors.push(`category "${data.category}" is not allowed. Use one of: ${BLOG_CATEGORIES.join(', ')}`);
  }
  if (data.date instanceof Date) errors.push('date must be quoted, e.g. date: "2026-12-02" (unquoted YAML dates become Date objects)');
  if (typeof data.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
    const d = new Date(`${data.date}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== data.date) errors.push(`date ${data.date} is not a real calendar date`);
  }
  if (data.updated !== undefined) {
    const u = data.updated;
    if (u instanceof Date) errors.push('updated must be quoted, e.g. updated: "2026-12-07" (unquoted YAML dates become Date objects)');
    else if (typeof u !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(u) || Number.isNaN(Date.parse(`${u}T00:00:00Z`)) || new Date(`${u}T00:00:00Z`).toISOString().slice(0, 10) !== u) errors.push('updated must be a quoted real date like "2026-12-07"');
    else if (typeof data.date === 'string' && u < data.date) errors.push(`updated ${u} is before date ${data.date}`);
  }
  if (data.last_checked !== undefined) {
    const u = data.last_checked;
    if (u instanceof Date) errors.push('last_checked must be quoted, e.g. last_checked: "2026-12-07" (unquoted YAML dates become Date objects)');
    else if (typeof u !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(u) || Number.isNaN(Date.parse(`${u}T00:00:00Z`)) || new Date(`${u}T00:00:00Z`).toISOString().slice(0, 10) !== u) errors.push('last_checked must be a quoted real date like "2026-12-07"');
    else if (typeof data.date === 'string' && u < data.date) errors.push(`last_checked ${u} is before date ${data.date}`);
  }
  if (data.regulation !== undefined && typeof data.regulation !== 'boolean') errors.push('regulation must be true or false, unquoted (regulation: true)');
  if (typeof data.description === 'string' && data.description.trim().length < 70) warnings.push(`description is short (${data.description.trim().length} chars); aim for 120-160`);
  if (typeof data.title === 'string') {
    if (data.title.length > 80) warnings.push(`title is ${data.title.length} chars; keep it under about 80`);
    if (/\n/.test(data.title)) errors.push('title must be a single line');
  }
  // scripts/check-blog.mjs + blog-data.mjs pageTitle(): the page <title> is `${seo_title || title} | Dhiti`, 30-65 chars.
  // Without seo_title, a title too long for the suffix publishes as the bare title. The site only warns; the engine
  // refuses it before review (opts.strictPageTitle: check-blog, save-blog), so no blog reaches the owner with a
  // broken page title. The publisher applies the same rule (owner, 7 Dec 2026: it stops such a post, never publishes it).
  const pt = pageTitleProblems(data, { strict: Boolean(opts.strictPageTitle) && !bodyUnchanged });
  errors.push(...pt.errors);
  warnings.push(...pt.warnings);
  for (const key of ['title', 'seo_title', 'description', 'imageAlt', 'length_reason']) {
    if (typeof data[key] === 'string' && data[key].includes('—')) errors.push(`${key}: remove em dashes`);
  }

  if (!slug) errors.push('slug could not be determined (set frontmatter image to "<slug>.webp" or pass --slug)');
  else {
    if (!KEBAB.test(slug)) errors.push(`slug "${slug}" must be kebab-case (lowercase letters, digits, single hyphens)`);
    if (slug.length > 80) errors.push(`slug "${slug}" is longer than 80 characters`);
    if (typeof data.image === 'string' && data.image && data.image !== `${slug}.webp` && !(opts.liveImage && data.image === opts.liveImage)) {
      // Legacy posts already in content/blog may share site photos; every new post must use its own <slug>.webp.
      const inRepo = opts.file && path.resolve(path.dirname(opts.file)) === path.join(repoRoot, 'content', 'blog');
      (inRepo ? warnings : errors).push(`image must be "${slug}.webp" (got "${data.image}")`);
    }
    const existingFile = path.join(repoRoot, 'content', 'blog', `${slug}.md`);
    const existingSlugs = opts.existingSlugs ? new Set(opts.existingSlugs) : null;
    const exists = existingSlugs ? existingSlugs.has(slug) : fs.existsSync(existingFile);
    const sameFile = opts.file && path.resolve(opts.file) === path.resolve(existingFile);
    if (exists && !sameFile) {
      let same = false;
      if (opts.allowExisting === 'same-content') {
        try {
          same = fs.readFileSync(existingFile, 'utf8') === raw;
        } catch {
          same = false;
        }
      }
      if (!(opts.allowExisting === true || same)) errors.push(`slug "${slug}" collides with existing content/blog/${slug}.md; choose a new slug`);
    }
    if (!exists && !opts.allowExisting && fs.existsSync(path.join(repoRoot, 'src', 'assets', 'photos', `${slug}.webp`))) {
      errors.push(`src/assets/photos/${slug}.webp already exists (used by the site); choose a new slug`);
    }
  }

  if (/^#\s/m.test(content.replace(/```[\s\S]*?```/g, ''))) errors.push('do not use a "# " H1 in the body; the page title is the only H1 (verify-built-blog.mjs)');
  if (toc.length >= 5 && toc.length !== 8) errors.push(`use exactly 8 "##" sections (found ${toc.length}); scripts/verify-built-blog.mjs asserts eight content sections`);
  const ids = toc.map((t) => t.id);
  const dupIds = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dupIds.length) errors.push(`duplicate section headings produce duplicate ids: ${[...new Set(dupIds)].join(', ')}`);
  if (ids.some((id) => !id)) errors.push('a "##" heading has no letters or digits, so it gets an empty id');

  // Links
  const pages = sitePages(repoRoot);
  const blogDir = path.join(repoRoot, 'content', 'blog');
  let externalHttps = 0;
  let parsedLinks = { links: [], definitions: [] };
  try {
    parsedLinks = markdownLinks(content, marked);
  } catch (err) {
    errors.push(`links could not be parsed: ${err.message}`);
  }
  for (const d of parsedLinks.definitions) {
    errors.push(`reference-style link definition "[${d.label}]: ${d.href.slice(0, 80)}" is not allowed; write the link inline as [text](https://...)`);
  }
  if (!parsedLinks.definitions.length && REF_DEFINITION.test(content.replace(/```[\s\S]*?```/g, '').replace(/~~~[\s\S]*?~~~/g, ''))) {
    errors.push('reference-style link definitions ("[label]: url") are not allowed; write links inline as [text](https://...)');
  }
  for (const { href, image } of parsedLinks.links) {
    const scheme = hrefScheme(href);
    if (scheme === '//') {
      errors.push(`protocol-relative link "${href.slice(0, 80)}" is not allowed; use https://`);
      continue;
    }
    if (scheme && !['https', 'http', 'mailto'].includes(scheme)) {
      errors.push(`link scheme "${scheme}:" is not allowed (${JSON.stringify(href.slice(0, 80))}); only https:, mailto:, #anchors and relative site links`);
      continue;
    }
    if (scheme && decodeEntities(href) !== href) {
      errors.push(`link "${href.slice(0, 80)}" contains HTML character references; write the URL plainly`);
      continue;
    }
    if (image) {
      errors.push(`inline images are not supported in posts (${href}); the cover comes from frontmatter image`);
      continue;
    }
    if (/^https:\/\//i.test(href)) {
      externalHttps += 1;
      if (/dhitiservices\.com\/blog\/([^/#?]+)/i.test(href)) {
        const s = href.match(/dhitiservices\.com\/blog\/([^/#?]+)/i)[1];
        if (s !== slug && !fs.existsSync(path.join(blogDir, `${s}.md`))) errors.push(`link to ${href} points to a post that does not exist`);
      }
      continue;
    }
    if (/^http:\/\//i.test(href)) {
      warnings.push(`use https for ${href}`);
      continue;
    }
    if (/^mailto:/i.test(href)) continue;
    if (href.startsWith('#')) {
      if (!ids.includes(href.slice(1))) errors.push(`anchor ${href} does not match any section id (${ids.join(', ')})`);
      continue;
    }
    // Local link: resolve it the way a browser does on /blog/<slug>/ (house style is ../<other-slug>/).
    let clean;
    try {
      clean = decodeURI(new URL(href, `https://site.invalid/blog/${slug || 'post'}/`).pathname);
    } catch {
      errors.push(`link "${href}" is not a valid URL`);
      continue;
    }
    const m = /^\/blog\/([^/]+)\/?$/.exec(clean);
    if (m) {
      if (!clean.endsWith('/')) warnings.push(`internal link ${href} should end with a slash`);
      if (m[1] === slug) warnings.push(`link ${href} points to this post itself`);
      else if (!fs.existsSync(path.join(blogDir, `${m[1]}.md`))) errors.push(`internal link ${href} points to a post that does not exist (/blog/${m[1]}/)`);
      continue;
    }
    if (!pages.has(clean)) errors.push(`internal link ${href} (resolves to ${clean}) does not match a site page`);
  }
  // Tables: at most MAX_TABLES simple pipe tables. Before Review (opts.strictTables: check-blog, save-blog) a problem
  // is an error; the publisher only warns, so a blog the owner already approved still publishes.
  let tables = 0;
  try {
    const tp = tableProblems(content, marked);
    tables = tp.count;
    (opts.strictTables ? errors : warnings).push(...tp.errors);
    warnings.push(...tp.warnings);
  } catch (err) {
    errors.push(`tables could not be parsed: ${err.message}`);
  }

  // Leads per blog (utm.js): a contact link typed into a post must carry its UTM tags, so the lead is counted.
  warnings.push(...ctaUtmWarnings(content, slug));
  if (externalHttps < 2) warnings.push(`only ${externalHttps} external https source link(s); cite real sources inline where they help`);
  if (!varied && !/\*\*[^*\n]+\*\*/.test(content)) warnings.push('no bold key sentence (**...**) found; house style uses one');
  if (/–/.test(content)) warnings.push('en dash (–) found; prefer a hyphen or rewrite');
  // House length (body text): an error before Review (opts.strictLength), a warning on the publisher's path. An update
  // of a live post that leaves the body text exactly as it is live (opts.liveBody; a low-CTR update that changes only
  // the page title and description) is not held back by it either: the rule is for text being written, and a live
  // post is never held back by it (blog-writing.md section 9; revisions.md section 8).
  const lp = varied ? { errors: [], warnings: [] } : lengthProblems(words, data, { strict: Boolean(opts.strictLength) && !bodyUnchanged });
  if (bodyUnchanged && lp.warnings.length) lp.warnings.unshift('the body text is the live post\'s, unchanged: the length rule below is a warning for this update (change any sentence and the whole post must meet it)');
  errors.push(...lp.errors);
  warnings.push(...lp.warnings);

  // Lead magnet: required with opts.strictLeadMagnet (check-blog, save-blog and the publisher, for a new post and for
  // an update that changes the body), a warning otherwise; its text is checked like the rest of the post (no new
  // numbers, plain text the PDF prints).
  const lm = leadMagnetProblems(data.lead_magnet, content);
  errors.push(...lm.errors);
  warnings.push(...lm.warnings);
  if (!varied && (data.lead_magnet === undefined || data.lead_magnet === null)) {
    (opts.strictLeadMagnet && !bodyUnchanged ? errors : warnings).push('no lead_magnet: every new post needs one free download (a checklist, template or worksheet built only from the post\'s own method; playbook/blog-writing.md section 11)');
  }

  // Owner, 7 Dec 2026. FAQ form: an error everywhere (the site check fails it too). Openings and vendor sources:
  // errors with opts.strictOpening / opts.strictSources (check-blog, save-blog, the publisher), warnings otherwise.
  const fq = faqProblems(content);
  errors.push(...fq.errors);
  if (!varied && !fq.section) warnings.push(`no "## ${FAQ_HEADING}" section with "### Question?" headings (playbook/blog-writing.md section 6)`);
  let recent = opts.recentPosts;
  if (!Array.isArray(recent)) recent = await listExistingPosts({ repoRoot }).catch(() => []);
  recent = recentPosts(recent, { exclude: slug });
  (opts.strictOpening && !bodyUnchanged ? errors : warnings).push(...openingProblems(content, recent));
  if (varied) {
    const before = recent.filter((p) => String(p.date || '') <= data.date);
    (opts.strictStandard && !bodyUnchanged && !opts.allowExisting ? errors : warnings).push(...varietyProblems({ ...data, slug, content, words }, before).map((m) => `variety: ${m}`));
  }
  (opts.strictSources && !bodyUnchanged ? errors : warnings).push(...vendorSourceProblems(content));
  // Owner, 8 Dec 2026: never the word "illustrative", in any post, new or live (always an error).
  errors.push(...illustrativeWordProblems({ markdown: content, data, faq: opts.faq, snippet: opts.standard?.snippet }));
  // The 10/10 standard (owner, 7 Dec 2026; standard.js). A new post: every mechanical rule plus, where the caller
  // asks for it (save-blog, the publisher) or passes one (check-blog --review), the fresh reviewer's 10 scores. An
  // update of a live post that changes the text: the opening and market rules. opts.standard = { keyword, snippet,
  // market, publishDate, review, requireReview, strictHash }.
  let review = null;
  if (opts.strictStandard && !bodyUnchanged) {
    const st = opts.standard || {};
    const full = !opts.allowExisting;
    const sp = standardProblems(content, data, { ...st, words, recent, varied, mode: full ? 'full' : 'update' });
    errors.push(...sp.errors);
    warnings.push(...sp.warnings);
    // A new post needs the scores; an update of a live post is scored too when a review is given (owner: every blog 10/10).
    if ((full && st.requireReview) || st.review != null) {
      const rv = reviewProblems(st.review, { markdown: content, strictHash: st.strictHash !== false });
      errors.push(...rv.errors);
      warnings.push(...rv.warnings);
      review = rv.summary;
    }
  }

  const frontmatter = {};
  for (const key of REQUIRED_KEYS) if (data[key] !== undefined) frontmatter[key] = data[key] instanceof Date ? data[key].toISOString().slice(0, 10) : data[key];
  // Optional keys travel with the post only when valid (an invalid one is an error above, so the post cannot pass).
  for (const key of OPTIONAL_KEYS) if (typeof data[key] === 'string' && data[key].trim()) frontmatter[key] = data[key].trim();
  if (typeof data.regulation === 'boolean') frontmatter.regulation = data.regulation;
  if (lm.leadMagnet) frontmatter.lead_magnet = lm.leadMagnet;

  return {
    passed: errors.length === 0,
    messages: errors,
    warnings,
    words,
    sections: toc.length,
    tables,
    minutes,
    slug,
    frontmatter,
    toc,
    markdown: content,
    review,
  };
}

/** Reads and validates a markdown file. */
export async function checkBlogFile(file, opts = {}) {
  const full = path.resolve(file);
  const text = fs.readFileSync(full, 'utf8');
  return checkBlogText(text, { ...opts, file: full });
}
