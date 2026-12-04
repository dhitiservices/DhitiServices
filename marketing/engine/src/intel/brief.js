#!/usr/bin/env node
// Module 3 ("Scout") and Module 4 ("Strategist"): deterministic checks the Studio session runs BEFORE it posts to
// the `intel` edge function. No AI here, nothing is sent anywhere: each command reads a JSON file, checks it and
// prints ONE JSON value {ok, errors[], warnings[]} (a readable list also goes to stderr).
// Exit 0 = passed, 1 = a check failed or the command could not run. Fix every error before posting.
//
//   node src/intel/brief.js check-brief       --file brief.json --pages <page cache> [--previous previous.json] [--today YYYY-MM-DD]
//   node src/intel/brief.js check-digest      --file digest.json --numbers numbers.json [--today YYYY-MM-DD]
//   node src/intel/brief.js blog-block        --numbers numbers.json   (prints the digest's "Blogs: visits, downloads, leads" block)
//   node src/intel/brief.js check-competitors --file proposals.json --pages <page cache> [--existing names.json]
//   node src/intel/brief.js check-review      --file review.json --pages <page cache> [--today YYYY-MM-DD]
//
// brief.json      = the save_brief body: {week_start, summary, changes_read, items:[...], opportunities:[...]}
// previous.json   = earlier market items [{title, source_url, week_start}] (or {items:[...]}), for duplicate checks
// digest.json     = the save_digest body: {kind, period_start, period_end, english, marathi}
// numbers.json    = public.digest_numbers(period_start, period_end) for the same period
// proposals.json  = the propose_competitors body {competitors:[{name, website, why, quote, evidence_url, pages:[{url,label}]}]}
// review.json     = the save_review body {month, data:{competitors:[{name, strengths[], weaknesses[], gaps_for_dhiti[], sources[]}], summary}}
// Pages are cached as <md5(url)[:12]>.txt in the page cache folder (the same cache as the lead checks); a missing
// page is fetched once. Quotes are compared after the lead checks' normalisation (normText).
import fs from 'node:fs';
import { normText, SERVICES, AUDIENCES } from '../leads/checks.js';
import { pageCache } from '../leads/cli.js';

export const KINDS = ['market', 'competitor', 'regulation', 'customer', 'technology'];
export const OPPORTUNITY_KINDS = ['blog_topic', 'lead_search'];
export const DIGEST_SECTIONS = ['Headline', 'Content', 'Leads', 'Website', 'Market', 'System health', 'What needs you'];
export const MAX_FACT_AGE_DAYS = 30;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const HTTPS_RE = /^https:\/\/[^\s/]+\.[^\s]+$/; // the same test as the intel function

// ---------------------------------------------------------------- small helpers

const str = (v) => (typeof v === 'string' ? v.trim() : '');
export const isHttps = (u) => HTTPS_RE.test(str(u));
export function isLinkedIn(u) {
  try {
    const h = new URL(str(u)).hostname.toLowerCase();
    return h === 'linkedin.com' || h.endsWith('.linkedin.com') || h === 'lnkd.in';
  } catch { return /linkedin\.com|lnkd\.in/i.test(String(u)); }
}
/** A real calendar date as YYYY-MM-DD. */
export function realDate(d) {
  if (!DAY_RE.test(d || '')) return false;
  const t = new Date(`${d}T00:00:00Z`);
  return Number.isFinite(t.getTime()) && t.toISOString().slice(0, 10) === d;
}
export function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const isMonday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 1;
export const istToday = (now = new Date()) => new Date(now.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);

/** URL form for duplicate checks: host without www, no hash, no utm_* / tracking params, no trailing slash. */
export function normUrl(u) {
  try {
    const x = new URL(str(u));
    for (const k of [...x.searchParams.keys()]) if (/^utm_|^(fbclid|gclid|mc_cid|mc_eid|ref)$/i.test(k)) x.searchParams.delete(k);
    const q = x.searchParams.toString();
    return `${x.hostname.toLowerCase().replace(/^www\./, '')}${x.pathname.replace(/\/+$/, '')}${q ? `?${q}` : ''}`;
  } catch { return str(u).toLowerCase(); }
}
export const normTitle = (t) => normText(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Is the quote on the page? (lead checks' normalisation: curly quotes, nbsp, whitespace). */
export const quoteOnPage = (quote, page) => page != null && normText(page).includes(normText(quote));

const MONTHS = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE_PATTERNS = [
  /\b\d{4}-\d{2}-\d{2}\b/g, // 2026-12-03
  /\b\d{1,2}[/.]\d{1,2}[/.]\d{2,4}\b/g, // 03/12/2026
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTHS}\\b\\.?(?:,?\\s+\\d{4})?`, 'gi'), // 3 Dec 2026
  new RegExp(`\\b${MONTHS}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?:,?\\s+\\d{4})?`, 'gi'), // December 3, 2026
  new RegExp(`\\b${MONTHS}\\.?\\s+\\d{4}\\b`, 'gi'), // Dec 2026
  /\b(?:week|wk)\.?\s*(?:no\.?\s*)?\d{1,2}\b/gi, // week 49
  /\bW\d{1,2}\b/g,
  /\b(?:FY|CY|Q[1-4])\s?\d{2,4}(?:[-/]\d{2,4})?\b/gi,
  /\b\d{1,2}:\d{2}\b/g, // times
  /\b(?:19|20)\d{2}\b/g, // years
  /^\s*\d{1,2}[.)]\s/gm, // list numbering
];

/**
 * Numbers in a text that make a claim, with dates, week numbers, years, times and list numbering taken out, and
 * digits glued to letters (GA4, v6.3, 1st) ignored. Returns [{raw, value, decimals}].
 */
export function numbersIn(text) {
  let s = String(text ?? '');
  for (const re of DATE_PATTERNS) s = s.replace(re, ' ');
  const out = [];
  for (const m of s.matchAll(/(?<![\p{L}\p{N}_.])(\d{1,3}(?:,\d{2,3})+|\d+)(?:\.(\d+))?(?![\p{L}\p{N}_]|\.\d)/gu)) {
    const raw = m[0];
    out.push({ raw, value: Number(raw.replace(/,/g, '')), decimals: m[2] ? m[2].length : 0 });
  }
  return out;
}
/** Does a number written in a text stand for this value? (equal, or the value rounded to the shown decimals) */
export function sameNumber(n, value) {
  if (!Number.isFinite(value)) return false;
  if (n.value === value) return true;
  const f = 10 ** n.decimals;
  return Math.round(value * f) / f === n.value;
}
/** Numbers in `text` that the `quotes` do not contain. */
function unbackedNumbers(text, quotes) {
  const have = quotes.flatMap((q) => numbersIn(q));
  return numbersIn(text).filter((n) => !have.some((h) => h.value === n.value)).map((n) => n.raw);
}

function result(errors, warnings, extra = {}) {
  return { ok: errors.length === 0, errors, warnings, ...extra };
}

// ---------------------------------------------------------------- weekly market brief (Scout)

/**
 * The save_brief body, checked like the intel function does plus what only the session can check: every quote is
 * on its fetched source page, numbers in a title or "why it matters" come from the quote, facts are recent, no
 * repeat of an earlier brief, opportunities point to items and use the exact service and audience names.
 */
export function checkBrief(brief, { today, pageText = () => null, previous = [] } = {}) {
  if (!realDate(today)) throw new Error('checkBrief needs today as YYYY-MM-DD');
  const errors = [];
  const warnings = [];
  const e = (m) => errors.push(m);
  const b = brief && typeof brief === 'object' ? brief : {};

  const week = str(b.week_start);
  if (!realDate(week) || !isMonday(week)) e('week_start must be a Monday (YYYY-MM-DD)');
  else if (week > today) e(`week_start ${week} is in the future`);
  else if (week < addDays(today, -6)) warnings.push(`week_start ${week} is not this week's Monday`);
  const summary = str(b.summary);
  if (summary.length < 5 || summary.length > 600) e('summary must be 5-600 characters');
  if (!Number.isInteger(b.changes_read) || b.changes_read < 0) e('changes_read must be the number of competitor changes you read (0 or more)');
  const items = Array.isArray(b.items) ? b.items : [];
  if (b.items != null && !Array.isArray(b.items)) e('items must be a list');
  if (items.length > 5) e(`a weekly brief holds at most 5 items (has ${items.length})`);
  if (!items.length && !/nothing material/i.test(summary)) e('a brief with no items must say "nothing material" in the summary');
  if (items.length && /nothing material/i.test(summary)) e('the summary says "nothing material" but the brief has items');

  const oldest = realDate(week) ? addDays(week, -MAX_FACT_AGE_DAYS) : null;
  const prev = (Array.isArray(previous) ? previous : previous?.items || []).filter((p) => str(p?.week_start) !== week);
  const prevUrls = new Map(prev.map((p) => [normUrl(p.source_url), str(p.week_start)]));
  const prevTitles = new Map(prev.map((p) => [normTitle(p.title), str(p.week_start)]));
  const seenUrls = new Set();
  const seenTitles = new Set();

  items.forEach((it, i) => {
    const p = `item ${i} (${str(it?.title).slice(0, 60) || 'no title'})`;
    const kind = str(it?.kind), title = str(it?.title), why = str(it?.why_it_matters), quote = str(it?.quote);
    const url = str(it?.source_url), verified = str(it?.verified_on), published = str(it?.published_date);
    if (!KINDS.includes(kind)) e(`${p}: kind must be one of ${KINDS.join(', ')}`);
    if (title.length < 5 || title.length > 200) e(`${p}: title must be 5-200 characters`);
    if (why.length < 5 || why.length > 600) e(`${p}: why_it_matters must be 5-600 characters`);
    if (!isHttps(url)) e(`${p}: source_url must be an https URL`);
    if (isLinkedIn(url)) e(`${p}: LinkedIn is never a source`);
    if (!realDate(verified)) e(`${p}: verified_on must be a real date (YYYY-MM-DD)`);
    else {
      if (verified > today) e(`${p}: verified_on ${verified} is in the future`);
      if (realDate(week) && verified < week) e(`${p}: verified_on ${verified} is before the brief week (${week}); check the source again`);
    }
    if (!published) warnings.push(`${p}: published date not known (leave it empty only when the source shows no date)`);
    else if (!realDate(published)) e(`${p}: published_date must be a real date (YYYY-MM-DD)`);
    else {
      if (published > today) e(`${p}: published_date ${published} is in the future`);
      if (oldest && published < oldest) e(`${p}: published ${published}, more than ${MAX_FACT_AGE_DAYS} days before ${week}; old news is not new this week (drop it)`);
    }
    if (quote.length > 300) e(`${p}: quote must be 300 characters or less`);
    if (quote) {
      const page = url ? pageText(url) : null;
      if (page == null) e(`${p}: source page could not be read, so the quote is unchecked`);
      else if (!quoteOnPage(quote, page)) e(`${p}: quote not found on the source page`);
    } else warnings.push(`${p}: no quote, so the item cannot be checked against its source`);
    const loose = unbackedNumbers(`${title}\n${why}`, quote ? [quote] : []);
    if (loose.length) e(`${p}: number(s) ${loose.join(', ')} in the title or why_it_matters are not in the quote (quote the source or drop the number)`);
    const nu = normUrl(url), nt = normTitle(title);
    if (url && seenUrls.has(nu)) e(`${p}: the same source URL is used by another item`);
    if (nt && seenTitles.has(nt)) e(`${p}: the same title is used by another item`);
    seenUrls.add(nu); seenTitles.add(nt);
    if (url && prevUrls.has(nu)) e(`${p}: this source was already in the brief of ${prevUrls.get(nu) || 'an earlier week'}`);
    if (nt && prevTitles.has(nt)) e(`${p}: this title was already in the brief of ${prevTitles.get(nt) || 'an earlier week'}`);
  });

  const opps = Array.isArray(b.opportunities) ? b.opportunities : [];
  if (b.opportunities != null && !Array.isArray(b.opportunities)) e('opportunities must be a list');
  if (opps.length > 10) e('at most 10 opportunities');
  if (opps.length && !items.length) e('opportunities need brief items to point to; a "nothing material" week has none');
  opps.forEach((o, i) => {
    const p = `opportunity ${i} (${str(o?.title).slice(0, 60) || 'no title'})`;
    const kind = str(o?.kind), title = str(o?.title), why = str(o?.rationale), service = str(o?.service), audience = str(o?.audience);
    if (!OPPORTUNITY_KINDS.includes(kind)) e(`${p}: kind must be blog_topic or lead_search`);
    if (title.length < 5 || title.length > 200) e(`${p}: title must be 5-200 characters`);
    if (why.length < 5 || why.length > 800) e(`${p}: rationale must be 5-800 characters`);
    if (service && !SERVICES.includes(service)) e(`${p}: service must be one of: ${SERVICES.join('; ')}`);
    if (audience && !AUDIENCES.includes(audience)) e(`${p}: audience must be one of: ${AUDIENCES.join('; ')}`);
    if (kind === 'lead_search' && !audience) warnings.push(`${p}: a lead search should name the audience`);
    const refs = Array.isArray(o?.item_refs) ? o.item_refs : [];
    if (!refs.length) e(`${p}: item_refs must list the brief items it comes from (0-based)`);
    for (const r of refs) if (!Number.isInteger(r) || r < 0 || r >= items.length) e(`${p}: item_refs ${JSON.stringify(r)} is not an item of this brief`);
    const quotes = (Array.isArray(o?.item_refs) ? o.item_refs : []).map((r) => str(items[r]?.quote)).filter(Boolean);
    const loose = unbackedNumbers(`${title}\n${why}`, quotes);
    if (loose.length) e(`${p}: number(s) ${loose.join(', ')} are not in the quotes of the items it points to`);
  });
  return result(errors, warnings, { items: items.length, opportunities: opps.length });
}

// ---------------------------------------------------------------- weekly digest and monthly report (Strategist)

/** Exact copy of the intel function's digestTextProblems (the server runs it again on save_digest). */
export function digestTextProblems(english, marathi) {
  const out = [];
  const all = english + '\n' + marathi;
  if (/revenue|₹|\$\s?\d|\bINR\b|\bUSD\b|\brs\.?\s?\d|\blakh|\bcrore/i.test(all)) out.push('no money or revenue figures in a digest');
  const pipe = all.match(/[^.\n]*pipeline[^.\n]*/gi) ?? [];
  if (pipe.some((s) => !/\bnot\b|\bnever\b|\bnahi\b/i.test(s))) out.push('leads are never called pipeline');
  const mLines = marathi.split('\n').map((l) => l.trim()).filter(Boolean);
  if (mLines.length < 1 || mLines.length > 5) out.push('the Marathi summary must be 1 to 5 lines');
  return out;
}

/** Every finite number in the MEASURED part of digest_numbers() (plus Search Console / GA4 when MEASURED). */
export function measuredValues(numbers) {
  const vals = [];
  const walk = (v) => {
    if (typeof v === 'number' && Number.isFinite(v)) vals.push(v);
    else if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) vals.push(Number(v));
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(numbers?.measured);
  for (const k of ['search_clicks', 'website_sessions']) if (numbers?.[k]?.label === 'MEASURED') walk(numbers[k].value);
  // Leads per blog (v6_4 blog_numbers): each blog's visits, downloads and leads; null ("—") is not a number.
  const blogs = numbers?.blogs;
  if (blogs?.label === 'MEASURED') {
    for (const r of Array.isArray(blogs.rows) ? blogs.rows : []) for (const k of ['visits', 'downloads', 'leads']) walk(r?.[k]);
    walk(blogs.leads_without_blog);
  }
  return vals;
}

/**
 * Leads per blog (owner step 9; v6_4 blog_numbers): the "Blogs: visits, downloads, leads" block of the weekly digest,
 * built from numbers.blogs only, one line per blog; "—" where a value is not available yet (never 0, never guessed).
 * Strategist pastes it as printed (`brief.js blog-block`); checkDigest requires it word for word. null when the
 * numbers have no blogs part (blog_numbers not applied) or no blog rows.
 */
export const BLOG_BLOCK_HEAD = '## Blogs: visits, downloads, leads';
export function blogDigestBlock(numbers) {
  const b = numbers?.blogs;
  if (b?.label !== 'MEASURED' || !Array.isArray(b.rows) || !b.rows.length) return null;
  const v = (x) => (typeof x === 'number' && Number.isFinite(x) ? String(x) : typeof x === 'string' && /^\d+(\.\d+)?$/.test(x) ? x : '—');
  const lines = b.rows.filter((r) => typeof r?.slug === 'string' && r.slug).map((r) => `- ${r.slug}: ${v(r.visits)} visits, ${v(r.downloads)} downloads, ${v(r.leads)} contact-form leads`);
  if (b.leads_without_blog != null) lines.push(`- Not from a blog: ${v(b.leads_without_blog)} contact-form leads`);
  return [BLOG_BLOCK_HEAD, ...lines, '"—" = not available yet; nothing is estimated.'].join('\n');
}

const sentences = (t) => String(t).split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim());
const NUMBER_WORDS = /\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozens?|hundreds?|thousands?|millions?)\b/i;
const VALUE_WORDS = /opportunity value|potential (?:revenue|value|business|deal)|deal (?:value|size)|sales value|order value|conversion value|pipeline value|forecast(?:ed)? (?:sales|value|business)/i;
const ESTIMATE_WORDS = /\bestimat\w*|\bapprox\w*|\broughly\b|~\s?\d|\baround \d|\babout \d|\bprojected\b|\bexpected to reach\b/i;
const NEGATED = /\b(no|not|never|none|nahi)\b/i;

/**
 * The save_digest body against the numbers of the same period. Mirrors the server's text rules and adds: every
 * number in the English and Marathi text is a MEASURED value, lead counts say which count they are, nothing is
 * estimated while there are no estimates, an UNAVAILABLE source is called UNAVAILABLE, and the English report has
 * the seven sections.
 */
export function checkDigest(digest, numbers, { today } = {}) {
  const errors = [];
  const warnings = [];
  const e = (m) => errors.push(m);
  const d = digest && typeof digest === 'object' ? digest : {};
  const kind = str(d.kind), start = str(d.period_start), end = str(d.period_end);
  const english = str(d.english), marathi = str(d.marathi);

  if (!['weekly', 'monthly'].includes(kind)) e('kind must be weekly or monthly');
  if (!realDate(start) || !realDate(end) || end < start) e('period_start and period_end must be dates, end on or after start');
  else {
    if (kind === 'weekly' && !isMonday(start)) e('a weekly digest starts on a Monday');
    if (kind === 'weekly' && end !== addDays(start, 6)) warnings.push('a weekly digest normally runs Monday to Sunday');
    if (kind === 'monthly' && !start.endsWith('-01')) e('a monthly report starts on the 1st');
    if (kind === 'monthly' && end !== addDays(addDays(`${start.slice(0, 7)}-28`, 4).slice(0, 8) + '01', -1)) warnings.push('a monthly report normally runs to the last day of the month');
    if (today && end >= today) warnings.push('the period has not ended yet, so its numbers are not final');
  }
  if (!numbers || typeof numbers !== 'object' || !numbers.measured) e('numbers.json must be the output of public.digest_numbers(period_start, period_end)');
  else if (numbers.period && (str(numbers.period.start) !== start || str(numbers.period.end) !== end)) e(`numbers.json is for ${numbers.period.start} to ${numbers.period.end}, not this period`);
  if (english.length < 10 || english.length > 8000) e('english must be 10-8000 characters');
  if (marathi.length < 10 || marathi.length > 2000) e('marathi must be 10-2000 characters');
  errors.push(...digestTextProblems(english, marathi));

  // Marathi: Roman script, short simple lines
  if (/[ऀ-ॿ]/.test(marathi)) e('write the Marathi summary in Roman letters (no Devanagari)');
  for (const [i, l] of marathi.split('\n').map((x) => x.trim()).filter(Boolean).entries()) {
    const w = l.split(/\s+/).length;
    if (w > 25) e(`Marathi line ${i + 1} has ${w} words; keep each line short and simple (25 words or fewer)`);
  }

  // English report: the seven sections, in any order
  const heads = english.split('\n').map((l) => l.replace(/^[\s#*_>-]+/, '').trim().toLowerCase());
  for (const s of DIGEST_SECTIONS) if (!heads.some((h) => h.startsWith(s.toLowerCase()))) e(`the English report needs a "${s}" section`);

  // Leads per blog: the block must be there exactly as blogDigestBlock(numbers) prints it. Its lines are checked
  // here, against the numbers themselves, so the sentence and number checks below read the report without them.
  const block = blogDigestBlock(numbers);
  let rest = english;
  if (block) {
    const norm = (t) => t.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim());
    const have = norm(english);
    const missing = norm(block).filter((l) => !have.includes(l));
    if (missing.length) e(`paste the "Blogs: visits, downloads, leads" block exactly as \`brief.js blog-block\` prints it (${missing.length} line(s) missing or changed, e.g. "${missing[0].slice(0, 100)}")`);
    const lines = new Set(norm(block));
    rest = english.split('\n').filter((l) => !lines.has(l.trim())).join('\n');
  }
  const all = `${rest}\n${marathi}`;
  if (VALUE_WORDS.test(all)) e(`no lead or deal value of any kind ("${all.match(VALUE_WORDS)[0]}"): leads are generated, reviewed or handed to sales`);
  for (const s of sentences(all)) {
    if (/\d[\d,]*\s+(?:new\s+)?leads?\b/i.test(s) && !/generat|review|handed|sales|accept|reject|meeting|waiting|dismiss|enquir|contact[- ]form/i.test(s)) {
      e(`say which lead count this is (generated, reviewed, handed to sales, accepted, rejected, meetings booked, waiting, or contact-form enquiries from a blog): "${s.trim().slice(0, 120)}"`);
    }
    if (ESTIMATE_WORDS.test(s) && !NEGATED.test(s) && !Object.keys(numbers?.estimates || {}).length) {
      e(`there are no estimates for this period: give the MEASURED number or say UNAVAILABLE ("${s.trim().slice(0, 120)}")`);
    }
    if (NUMBER_WORDS.test(s)) e(`write numbers as digits so they can be checked ("${s.match(NUMBER_WORDS)[0]}" in "${s.trim().slice(0, 120)}")`);
  }
  // A source that is not connected is called UNAVAILABLE, never given a number
  const unavailable = [
    ['search_clicks', /\bclicks?\b/i, 'Search clicks'],
    ['website_sessions', /\bsessions?\b|\bvisits?\b|\bvisitors?\b|\btraffic\b/i, 'Website sessions'],
  ];
  for (const [k, re, label] of unavailable) {
    if (numbers?.[k]?.label === 'MEASURED') continue;
    for (const l of all.split('\n')) if (re.test(l) && !/UNAVAILABLE/.test(l)) e(`${label} are UNAVAILABLE this period: say "UNAVAILABLE" on the line that mentions them ("${l.trim().slice(0, 120)}")`);
  }
  // Every number is a measured value
  const vals = measuredValues(numbers);
  const loose = [...new Set(numbersIn(all).filter((n) => !vals.some((v) => sameNumber(n, v))).map((n) => n.raw))];
  if (loose.length) e(`number(s) ${loose.join(', ')} are not in the MEASURED numbers for this period (use digest_numbers values only; no totals, percentages or changes you worked out)`);
  return result(errors, warnings, { kind, period_start: start, period_end: end });
}

// ---------------------------------------------------------------- competitor proposals (Scout, owner confirms)

export function checkCompetitors(input, { pageText = () => null, existing = [] } = {}) {
  const errors = [];
  const warnings = [];
  const e = (m) => errors.push(m);
  const list = Array.isArray(input) ? input : Array.isArray(input?.competitors) ? input.competitors : [];
  if (list.length < 3 || list.length > 8) e(`propose 3 to 8 competitors (has ${list.length})`);
  const known = new Set((Array.isArray(existing) ? existing : existing?.names || []).map((n) => normTitle(n)));
  const names = new Set();
  const sites = new Set();
  const pageUrls = new Set();
  list.forEach((c, i) => {
    const name = str(c?.name);
    const p = `competitor ${i} (${name || 'no name'})`;
    const website = str(c?.website), evidence = str(c?.evidence_url), why = str(c?.why), quote = str(c?.quote);
    if (!name || name.length > 200) e(`${p}: name required (200 characters max)`);
    if (names.has(normTitle(name))) e(`${p}: proposed twice`);
    names.add(normTitle(name));
    if (known.has(normTitle(name))) warnings.push(`${p}: already in the competitors table (the server will skip it)`);
    if (!isHttps(website)) e(`${p}: website must be an https URL`);
    else if (isLinkedIn(website)) e(`${p}: the website cannot be LinkedIn`);
    else if (sites.has(normUrl(website))) e(`${p}: the same website as another proposal`);
    sites.add(normUrl(website));
    if (!isHttps(evidence)) e(`${p}: evidence_url must be an https URL`);
    if (isLinkedIn(evidence)) e(`${p}: LinkedIn is never evidence`);
    if (why.length < 10 || why.length > 600) e(`${p}: why must be 10-600 characters`);
    if (!quote) e(`${p}: quote required: the words on the evidence page that back "why"`);
    else if (quote.length > 300) e(`${p}: quote must be 300 characters or less`);
    else {
      const page = evidence ? pageText(evidence) : null;
      if (page == null) e(`${p}: evidence page could not be read, so the quote is unchecked`);
      else if (!quoteOnPage(quote, page)) e(`${p}: quote not found on the evidence page`);
    }
    const loose = unbackedNumbers(why, quote ? [quote] : []);
    if (loose.length) e(`${p}: number(s) ${loose.join(', ')} in why are not in the quote`);
    const pages = c?.pages == null ? [] : c.pages;
    if (!Array.isArray(pages)) { e(`${p}: pages must be a list`); return; }
    if (!pages.length) warnings.push(`${p}: no pages to watch yet`);
    if (pages.length > 6) e(`${p}: at most 6 pages to watch (has ${pages.length})`);
    let host = null;
    try { host = new URL(website).hostname.toLowerCase().replace(/^www\./, ''); } catch { /* reported above */ }
    for (const pg of pages) {
      const u = str(pg?.url), label = str(pg?.label);
      if (!isHttps(u) || u.length > 500) e(`${p}: page URL must be https (500 characters max): ${u || '(empty)'}`);
      else if (isLinkedIn(u)) e(`${p}: LinkedIn pages are never watched`);
      else {
        if (pageUrls.has(normUrl(u))) e(`${p}: page ${u} is listed twice`);
        pageUrls.add(normUrl(u));
        const h = new URL(u).hostname.toLowerCase().replace(/^www\./, '');
        if (host && h !== host && !h.endsWith(`.${host}`)) warnings.push(`${p}: page ${u} is not on the competitor's website`);
      }
      if (label.length > 60) e(`${p}: page label must be 60 characters or less`);
    }
  });
  return result(errors, warnings, { competitors: list.length });
}

// ---------------------------------------------------------------- monthly competitor review (Scout)

/**
 * The save_review body. Each strength, weakness and gap is a short string that cites its sources as [n] (1-based
 * into that competitor's sources[]); each source has an https URL, verified_on and a quote found on the page.
 * Numbers in a point must be in the quotes of the sources it cites.
 */
export function checkReview(review, { today, pageText = () => null } = {}) {
  if (!realDate(today)) throw new Error('checkReview needs today as YYYY-MM-DD');
  const errors = [];
  const warnings = [];
  const e = (m) => errors.push(m);
  const r = review && typeof review === 'object' ? review : {};
  const month = str(r.month);
  if (!/^\d{4}-\d{2}-01$/.test(month) || !realDate(month)) e('month must be the first day of the month (YYYY-MM-01)');
  else if (month > today) e('month is in the future');
  const comps = Array.isArray(r.data?.competitors) ? r.data.competitors : null;
  if (!comps) e('data.competitors[] required');
  else if (!comps.length) e('data.competitors[] is empty');
  if (JSON.stringify(r.data ?? {}).length > 60000) e('review too large (60000 characters max)');
  (comps || []).forEach((c, i) => {
    const p = `competitor ${i} (${str(c?.name) || 'no name'})`;
    if (!str(c?.name)) e(`${p}: name required`);
    const srcs = Array.isArray(c?.sources) ? c.sources : [];
    if (!srcs.length) e(`${p}: sources[] required`);
    srcs.forEach((s, j) => {
      const sp = `${p} source [${j + 1}]`;
      const url = str(s?.url), q = str(s?.quote), v = str(s?.verified_on);
      if (!isHttps(url)) e(`${sp}: url must be https`);
      if (isLinkedIn(url)) e(`${sp}: LinkedIn is never a source`);
      if (!realDate(v) || v > today) e(`${sp}: verified_on must be a real date, not in the future`);
      if (!q || q.length > 300) e(`${sp}: quote required (300 characters max)`);
      else {
        const page = url ? pageText(url) : null;
        if (page == null) e(`${sp}: page could not be read, so the quote is unchecked`);
        else if (!quoteOnPage(q, page)) e(`${sp}: quote not found on the page`);
      }
    });
    for (const k of ['strengths', 'weaknesses', 'gaps_for_dhiti']) {
      if (!Array.isArray(c?.[k])) { e(`${p}: ${k}[] required`); continue; }
      c[k].forEach((pt, n) => {
        const t = str(pt);
        const pp = `${p} ${k}[${n}]`;
        if (!t || t.length > 400) { e(`${pp}: must be a sentence of 1-400 characters`); return; }
        const refs = [...t.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
        if (!refs.length) e(`${pp}: cite its source as [n]`);
        for (const x of refs) if (x < 1 || x > srcs.length) e(`${pp}: cites [${x}], which is not in sources`);
        const loose = unbackedNumbers(t.replace(/\[\d+\]/g, ' '), refs.map((x) => str(srcs[x - 1]?.quote)).filter(Boolean));
        if (loose.length) e(`${pp}: number(s) ${loose.join(', ')} are not in the quotes it cites`);
      });
    }
  });
  return result(errors, warnings, { competitors: comps ? comps.length : 0 });
}

// ---------------------------------------------------------------- CLI

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) o[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') || argv[i + 1] == null ? true : argv[++i];
    else o._.push(argv[i]);
  }
  return o;
}
const readJson = (f, what) => {
  if (!f || f === true) throw new Error(`--${what} <file> is required`);
  return JSON.parse(fs.readFileSync(f, 'utf8'));
};
async function pagesFor(dir, urls, fetchImpl) {
  if (!dir || dir === true) throw new Error('--pages <page cache folder> is required');
  const cache = pageCache(dir, fetchImpl ? { fetchImpl } : {});
  await cache.prefetch([...new Set(urls.filter((u) => isHttps(u) && !isLinkedIn(u)))]);
  return cache.get;
}

export async function run(argv, { stdout = process.stdout, stderr = process.stderr, fetchImpl } = {}) {
  const a = args(argv);
  const cmd = a._[0];
  const today = typeof a.today === 'string' ? a.today : istToday();
  let res;
  if (cmd === 'check-brief') {
    const brief = readJson(a.file, 'file');
    const previous = a.previous && a.previous !== true ? JSON.parse(fs.readFileSync(a.previous, 'utf8')) : [];
    const urls = (Array.isArray(brief?.items) ? brief.items : []).filter((it) => str(it?.quote)).map((it) => str(it?.source_url));
    res = checkBrief(brief, { today, previous, pageText: await pagesFor(a.pages, urls, fetchImpl) });
  } else if (cmd === 'check-digest') {
    res = checkDigest(readJson(a.file, 'file'), readJson(a.numbers, 'numbers'), { today });
  } else if (cmd === 'blog-block') {
    const block = blogDigestBlock(readJson(a.numbers, 'numbers'));
    res = result([], block ? [] : ['these numbers have no per-blog rows: leave the Blogs block out'], { block });
    if (block) stderr.write(`${block}\n`);
  } else if (cmd === 'check-competitors') {
    const input = readJson(a.file, 'file');
    const list = Array.isArray(input) ? input : input?.competitors || [];
    const existing = a.existing && a.existing !== true ? JSON.parse(fs.readFileSync(a.existing, 'utf8')) : [];
    res = checkCompetitors(input, { existing, pageText: await pagesFor(a.pages, list.map((c) => str(c?.evidence_url)), fetchImpl) });
  } else if (cmd === 'check-review') {
    const review = readJson(a.file, 'file');
    const urls = (review?.data?.competitors || []).flatMap((c) => (Array.isArray(c?.sources) ? c.sources : []).map((s) => str(s?.url)));
    res = checkReview(review, { today, pageText: await pagesFor(a.pages, urls, fetchImpl) });
  } else {
    throw new Error('usage: check-brief|check-digest|blog-block|check-competitors|check-review --file <json> [--pages <cache>] [--numbers <json>] [--previous <json>] [--existing <json>] [--today YYYY-MM-DD]');
  }
  const out = { check: cmd, today, ...res };
  stdout.write(JSON.stringify(out, null, 1) + '\n');
  const list = [...res.errors.map((m) => `FAIL ${m}`), ...res.warnings.map((m) => `warn ${m}`)];
  stderr.write(`${cmd}: ${res.ok ? 'passed' : `${res.errors.length} problem(s)`}${list.length ? '\n  ' + list.join('\n  ') : ''}\n`);
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run(process.argv.slice(2)).then((s) => process.exit(s.ok ? 0 : 1), (err) => {
    process.stdout.write(JSON.stringify({ ok: false, error: err.message }) + '\n');
    process.exit(1);
  });
}
