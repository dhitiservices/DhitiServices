// The 10/10 blog standard (owner, 7 Dec 2026; playbook/blog-editing.md step 1, planning.md, seo.md, quality-bar.md).
//
// Two halves:
// - standardProblems(): the mechanical rules a script can check in the post itself (opening scene, the bold insight
//   line, headings and closing line not reused from the last 10 posts, one callout, 2 to 4 internal links, the primary
//   keyword in the title, seo_title, first 100 words and one H2, the 40 to 60 word snippet answer, 1,200 to 1,500
//   words, and the international-first rule: a post not marked India-only has at most 2 India-specific mentions).
// - reviewProblems(): the fresh reviewer's 10 scores (review.json). Every criterion 9 or 10, average at least 9.5,
//   at most 3 rounds, the "missed insight" sentence, the top-5 benchmark with its gaps, bound to the exact text.
// check-blog, save-blog and the publisher run both through blogcheck.js (HARD_RULES.strictStandard).

import crypto from 'node:crypto';

export const STANDARD_MIN_SCORE = 9;
export const STANDARD_MIN_AVERAGE = 9.5;
export const STANDARD_MAX_ROUNDS = 3;
export const STANDARD_WORDS_MAX = 1500;
export const OPENING_WINDOW_WORDS = 120;
export const KEYWORD_WINDOW_WORDS = 100;
export const SNIPPET_MIN_WORDS = 40;
export const SNIPPET_MAX_WORDS = 60;
export const INTERNAL_LINKS_MIN = 2;
export const INTERNAL_LINKS_MAX = 4;
export const MAX_CALLOUTS = 1;
export const INDIA_MENTIONS_MAX = 2;
// No India-only post before this day, and at most one every 2 weeks, never in two weeks in a row (planning.md 4).
export const INDIA_ONLY_FROM = '2026-12-21';

/** The 10 lines of the standard, in order. The reviewer scores each 1 to 10 with a one-line reason. */
export const CRITERIA = Object.freeze([
  { id: 'topic', name: 'Topic', test: 'A real, costly problem a travel company feels every week; fits one Dhiti service; has search demand; no existing post answers the same question; meets the market rules.' },
  { id: 'opening', name: 'Opening', test: 'The first two sentences give the reader the real point, fact or person; no weekday or clock scene; no connector or stock opener; nothing like the last 10 posts.' },
  { id: 'insight', name: 'Insight', test: 'Something no competing page has: our own test, figures, tool, a real person, or a clearer answer (the new_here line of the post is true). The reviewer states it in one sentence (missed_insight), or this scores below 9.' },
  { id: 'practical', name: 'Practical value', test: 'The reader can decide or do something after reading. What that is follows from the format (playbook/blog-formats.md), not from a fixed list of parts.' },
  { id: 'evidence', name: 'Evidence', test: 'Every number, date and rule comes from a fetched primary or credible independent source in the claims ledger; at most 1 vendor source; the source is named in the sentence; nothing invented.' },
  { id: 'voice', name: 'Voice', test: 'Reads like a senior operations person, not AI: short paragraphs, varied sentences, concrete nouns, no banned phrases, no sentence, opening, ending or section title that could belong to one of the last 10 posts.' },
  { id: 'structure', name: 'Structure and length', test: 'The shape comes from the subject and the format, and differs from the last two posts; 1,000 to 2,000 words with no padding; easy to skim.' },
  { id: 'seo', name: 'SEO', test: 'Primary keyword in the title, seo_title and first 100 words; a 40 to 60 word direct answer near the top; a FAQ only when readers ask those questions; 1 to 4 internal links with descriptive anchors; title, seo_title and description lengths pass.' },
  { id: 'visuals', name: 'Visuals and lead magnet', test: 'A cover that shows this subject and no other (real Dhiti photo, own data graphic, or a licensed photo of the place or object), never a person at a desk; a download only when it helps.' },
  { id: 'business', name: 'Business result', test: 'A buyer would trust Dhiti more after reading. Dhiti is mentioned only where it fits, in words written for this post; UTM tags on every link.' },
]);
export const CRITERIA_IDS = Object.freeze(CRITERIA.map((c) => c.id));

// ---- text helpers ----------------------------------------------------------------------------------------------

const NUMBER_WORDS = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dozen|half';
const HAS_NUMBER = new RegExp(`\\d|\\b(${NUMBER_WORDS})\\b`, 'i');
const TIME_CUE = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|afternoon|evening|night|midnight|noon|dawn|weekend|week|month|quarter|shift|january|february|march|april|may|june|july|august|september|october|november|december)\b|\b\d{1,2}[:.]\d{2}\b|\b\d{1,2}\s?(am|pm)\b/i;
const PERSON_CUE = /\b(manager|lead|head|agent|clerk|executive|accountant|controller|director|owner|founder|receptionist|auditor|analyst|coordinator|consultant|team|staff|desk|officer|supervisor|planner|booker|traveller|traveler|guest|client|customer|cashier|associate|specialist|editor|reservations|revenue|finance|operations)\b/i;
const PLACE_CUE = /\b(office|hotel|airport|lobby|counter|terminal|inbox|queue|branch|floor|tmc|agency|ota|dmc|operator|group|chain|property|resort)\b/i;
// Connectors and stock openers that never start a post (owner list plus the usual AI connectors).
export const BANNED_OPENING_STARTS = Object.freeze([
  'take an illustrative case', 'for instance', 'for example', 'consider', 'imagine', 'picture this', 'picture', 'suppose',
  'say', 'illustrative', 'an illustrative', 'in an illustrative', 'hypothetically', 'let us', "let's", 'however', 'but',
  'and', 'so', 'also', 'additionally', 'moreover', 'furthermore', 'meanwhile', 'now', 'today', "in today's", 'in today',
  'when it comes to', 'have you ever', 'what if', 'did you know', 'as we', 'in the world of', 'in an era',
]);

const stripMd = (s) => String(s ?? '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
const norm = (s) => stripMd(s).toLowerCase().replace(/[‘’]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim();
const words = (s) => stripMd(s).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
const SMALL = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'for', 'to', 'in', 'on', 'at', 'by', 'with', 'how', 'what', 'why', 'vs', 'is', 'your', 'from']);
const stem = (w) => w.replace(/'s$/, '').replace(/(?<=[a-z]{3})(ies)$/, 'y').replace(/(?<=[a-z]{3})(es|s)$/, '');
const contentWords = (s) => norm(s).split(' ').filter((w) => w && !SMALL.has(w)).map(stem);
/** True when every content word of `keyword` appears in `text` (simple plurals folded). */
export function hasKeyword(text, keyword) {
  const need = contentWords(keyword);
  if (!need.length) return false;
  const have = new Set(contentWords(text));
  return need.every((w) => have.has(w));
}

/** Paragraph blocks of the body before the first `##`, and the `##` sections after it. */
function split(markdown) {
  const md = String(markdown ?? '').replace(/\r\n/g, '\n');
  const parts = md.split(/^##\s+/m);
  const intro = parts[0];
  const sections = parts.slice(1).map((p) => {
    const nl = p.indexOf('\n');
    return { title: (nl < 0 ? p : p.slice(0, nl)).trim(), body: nl < 0 ? '' : p.slice(nl + 1) };
  });
  return { md, intro, sections };
}
const paragraphs = (s) => String(s ?? '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
const proseParas = (s) => paragraphs(s).filter((p) => !/^(#|\||!\[|```|~~~|-{3,}|<)/.test(p));
const firstSentenceOf = (p) => (/^.*?[.!?](?=\s|$)/.exec(stripMd(p))?.[0] ?? stripMd(p)).trim();

/** The body's last sentence (the closing line). */
export function closingLine(markdown) {
  const paras = proseParas(String(markdown ?? '').replace(/^>\s?/gm, ''));
  const last = stripMd(paras[paras.length - 1] || '');
  const sentences = last.match(/[^.!?]+[.!?]+(?=\s|$)/g) || [last];
  return sentences[sentences.length - 1].trim();
}

/** `##` headings of the body except the FAQ heading. */
export const sectionTitles = (markdown) => split(markdown).sections.map((s) => s.title).filter((t) => norm(t) !== 'frequently asked questions');

/** Count of India-specific mentions (rupee, INR, lakh/crore, Indian cities, GST, UPI, DGCA, DPDP), with the matches. */
const INDIA_RE = /₹|\bINR\b|\bRs\.?\s?\d|\blakhs?\b|\bcrores?\b|\bGST(?:IN|R-?\w*)?\b|\bUPI\b|\bDGCA\b|\bDPDP\b|\b(?:Mumbai|New Delhi|Delhi|Bengaluru|Bangalore|Chennai|Hyderabad|Kolkata|Pune|Ahmedabad|Goa|Jaipur|Kochi|Lucknow|Chandigarh|Noida|Gurugram|Gurgaon|Surat|Indore|Nagpur|Thiruvananthapuram|Coimbatore|Varanasi|Amritsar)\b/g;
export function indiaMentions(text) {
  const plain = String(text ?? '').replace(/\]\([^)]*\)/g, ']').replace(/https?:\/\/\S+/g, '');
  return plain.match(INDIA_RE) || [];
}

/** sha256 of the body text the reviewer scored (CRLF folded, trimmed). */
export const textHash = (markdown) => crypto.createHash('sha256').update(String(markdown ?? '').replace(/\r\n/g, '\n').trim()).digest('hex');

// ---- the mechanical half ---------------------------------------------------------------------------------------

/**
 * Mechanical rules of the standard -> { errors, warnings }.
 * opts: { keyword, snippet, market ('india'|'international'), recent: [{slug, content}] (last 10 posts), words,
 *         varied (a post dated from 2027: no fixed opening, bold line, length or keyword heading; blog-variety.mjs),
 *         publishDate, mode: 'full' (a new post or a rewrite) | 'update' (a changed live post: opening and market only) }
 */
export function standardProblems(markdown, data = {}, opts = {}) {
  const errors = [];
  const warnings = [];
  const full = opts.mode !== 'update';
  const { intro, sections } = split(markdown);
  const introParas = proseParas(intro);

  // 2. Opening: the first sentence starts inside a scene with a number.
  const first = firstSentenceOf(introParas[0] || '');
  const firstNorm = norm(first);
  const starts = BANNED_OPENING_STARTS.find((b) => firstNorm === b || firstNorm.startsWith(`${b} `));
  if (!first) errors.push('standard: the post has no opening paragraph');
  else {
    if (starts) errors.push(`standard: the first sentence starts with "${starts}", a connector or stock opener; start inside the scene (a person, a time or place, a number), e.g. "Twenty minutes before your 9:30 meeting, the flash report for your 200-room hotel shows 14 rooms with no rate." (blog-writing.md section 3)`);
    if (!opts.varied && !HAS_NUMBER.test(first)) errors.push('standard: the first sentence has no number; the opening scene needs one (a time, a count, an amount; blog-writing.md section 3)');
    const proper = /\s[A-Z][a-z]{2,}/.test(` ${first.split(/\s+/).slice(1).join(' ')}`);
    if (!opts.varied && !TIME_CUE.test(first) && !PERSON_CUE.test(first) && !PLACE_CUE.test(first) && !proper) errors.push('standard: the first sentence has no person, time or place; open inside a specific scene (blog-writing.md section 3)');
  }
  if (!full) {
    if (opts.market === 'international') {
      const hits = indiaMentions([data.title, data.seo_title, data.description, data.imageAlt, markdown].filter(Boolean).join('\n'));
      if (hits.length > INDIA_MENTIONS_MAX) errors.push(`standard: ${hits.length} India-specific mentions (${[...new Set(hits)].slice(0, 6).join(', ')}) in a post not marked India-only; at most ${INDIA_MENTIONS_MAX}`);
    }
    return { errors, warnings };
  }
  // The bold insight line starts within the first 120 words of the body.
  const bodyWordsBefore = (idx) => words(String(markdown).slice(0, idx)).length;
  const bold = /\*\*([^*\n]{20,})\*\*/.exec(String(markdown));
  if (!opts.varied && (!bold || bodyWordsBefore(bold.index) > OPENING_WINDOW_WORDS)) errors.push(`standard: no bold insight line (**...**) in the first ${OPENING_WINDOW_WORDS} words; the opening ends with one bold sentence that states the core insight`);

  // 6. Headings and the closing line are not reused from the last 10 posts.
  const recent = Array.isArray(opts.recent) ? opts.recent : [];
  const mine = new Set(sectionTitles(markdown).map(norm));
  for (const p of recent) {
    const shared = sectionTitles(p.content).filter((t) => mine.has(norm(t)));
    if (shared.length) errors.push(`standard: section title "${shared[0]}" is also used by ${p.slug} (one of the last 10 posts); write a new one`);
  }
  const close = norm(closingLine(markdown));
  const sameClose = recent.find((p) => close && norm(closingLine(p.content)) === close);
  if (sameClose) errors.push(`standard: the closing line is the same as ${sameClose.slug}'s; write a closing line for this post`);

  // 7. Structure: at most 1 callout (blockquote), 1,200 to 1,500 words.
  const quotes = paragraphs(markdown).filter((p) => /^>/.test(p)).length;
  if (quotes > MAX_CALLOUTS) errors.push(`standard: ${quotes} callouts (blockquotes); at most ${MAX_CALLOUTS}, the copyable artefact`);
  if (!opts.varied && Number.isFinite(opts.words) && opts.words > STANDARD_WORDS_MAX) errors.push(`standard: ${opts.words} words of body text; the standard is 1,200 to ${STANDARD_WORDS_MAX.toLocaleString('en-GB')} (no length_reason exceptions)`);

  // 8. SEO: internal links, keyword placement, snippet answer, description length.
  const internal = new Set([...String(markdown).matchAll(/\]\((?:\.\.\/|\/blog\/)([a-z0-9-]+)\/?[^)]*\)/g)].map((m) => m[1]));
  if (internal.size < (opts.varied ? 1 : INTERNAL_LINKS_MIN) || internal.size > INTERNAL_LINKS_MAX) errors.push(`standard: ${internal.size} internal link(s) to other posts; ${INTERNAL_LINKS_MIN} to ${INTERNAL_LINKS_MAX} with descriptive anchors`);
  const kw = String(opts.keyword ?? '').trim();
  if (!kw) errors.push('standard: no primary_keyword (meta.json); the keyword checks cannot run');
  else {
    if (!hasKeyword(data.title, kw)) errors.push(`standard: the title does not contain the primary keyword "${kw}"`);
    if (data.seo_title && !hasKeyword(data.seo_title, kw)) errors.push(`standard: the seo_title does not contain the primary keyword "${kw}"`);
    if (!hasKeyword(words(markdown).slice(0, KEYWORD_WINDOW_WORDS).join(' '), kw)) errors.push(`standard: the primary keyword "${kw}" is not in the first ${KEYWORD_WINDOW_WORDS} words`);
    if (!opts.varied && !sections.some((s) => hasKeyword(s.title, kw))) errors.push(`standard: no "##" heading contains the primary keyword "${kw}"`);
  }
  const snippet = stripMd(opts.snippet ?? '');
  if (!snippet) errors.push('standard: no snippet answer (meta.json "snippet": the 40 to 60 word paragraph that answers the main question)');
  else {
    const n = words(snippet).length;
    if (n < SNIPPET_MIN_WORDS || n > SNIPPET_MAX_WORDS) errors.push(`standard: the snippet answer is ${n} words; it must be ${SNIPPET_MIN_WORDS} to ${SNIPPET_MAX_WORDS}`);
    const early = [intro, sections[0] ? sections[0].body : ''].join('\n\n');
    if (!proseParas(early).some((p) => norm(p) === norm(snippet))) errors.push('standard: the snippet answer (meta.json "snippet") must be a paragraph of its own, word for word, in the opening or the first section');
  }
  const desc = String(data.description ?? '').trim();
  if (desc && (desc.length < 130 || desc.length > 155)) errors.push(`standard: description is ${desc.length} characters; 130 to 155`);

  // Part 2: international first.
  const market = opts.market;
  if (market !== 'india' && market !== 'international') errors.push('standard: meta.json "market" must be "india" (India-only) or "international"');
  if (market === 'international') {
    const hits = indiaMentions([data.title, data.seo_title, data.description, data.imageAlt, markdown].filter(Boolean).join('\n'));
    if (hits.length > INDIA_MENTIONS_MAX) errors.push(`standard: ${hits.length} India-specific mentions (${[...new Set(hits)].slice(0, 6).join(', ')}) in a post not marked India-only; at most ${INDIA_MENTIONS_MAX}. Use USD, GBP, EUR or AED and international places and rules, or mark the post "market": "india" (planning.md section 4)`);
  }
  if (market === 'india' && opts.publishDate && String(opts.publishDate) < INDIA_ONLY_FROM) errors.push(`standard: an India-only post cannot go live before ${INDIA_ONLY_FROM} (owner rule, 7 Dec 2026); plan an international topic for ${opts.publishDate}`);
  return { errors, warnings };
}

// ---- the reviewer half -----------------------------------------------------------------------------------------

/** A blank review sheet for the fresh reviewer (cli.js review-sheet). */
export function reviewSheet({ markdown, frontmatter = {}, meta = {}, words: n, minutes, round = 1 }) {
  return {
    version: 1,
    round,
    text_sha256: textHash(markdown),
    title: frontmatter.title ?? '',
    primary_keyword: meta.primary_keyword ?? '',
    target_market: '',
    words: n ?? null,
    minutes: minutes ?? null,
    benchmark: { keyword: meta.primary_keyword ?? '', results: [], gaps: [] },
    missed_insight: '',
    scores: CRITERIA.map((c) => ({ id: c.id, name: c.name, test: c.test, score: null, reason: '' })),
    history: [],
    reviewer: 'a fresh sub-agent that did not write the post',
  };
}

/**
 * Checks review.json -> { errors, warnings, summary }. opts: { markdown (the text it must be bound to), strictHash }.
 * summary: { average, min, round, scores: [{id, score, reason}], missed_insight, target_market, benchmark, history }.
 */
export function reviewProblems(review, opts = {}) {
  const errors = [];
  const warnings = [];
  if (!review || typeof review !== 'object' || Array.isArray(review)) return { errors: ['standard: no review (review.json from a fresh reviewer, blog-editing.md step 1)'], warnings, summary: null };
  const round = Number(review.round);
  if (!Number.isInteger(round) || round < 1 || round > STANDARD_MAX_ROUNDS) errors.push(`standard: review round must be 1 to ${STANDARD_MAX_ROUNDS}; after round ${STANDARD_MAX_ROUNDS} the topic is dropped and replaced`);
  const list = Array.isArray(review.scores) ? review.scores : [];
  const byId = new Map(list.map((s) => [String(s?.id), s]));
  const scores = [];
  for (const c of CRITERIA) {
    const s = byId.get(c.id);
    const v = Number(s?.score);
    const reason = String(s?.reason ?? '').trim();
    if (!s || !Number.isInteger(v) || v < 1 || v > 10) { errors.push(`standard: review has no 1-10 score for "${c.id}"`); continue; }
    if (reason.length < 10 || reason.length > 300) errors.push(`standard: the reason for "${c.id}" must be one line of 10 to 300 characters`);
    if (v < STANDARD_MIN_SCORE) errors.push(`standard: "${c.name}" scored ${v}; every line must score ${STANDARD_MIN_SCORE} or 10 (rewrite, then a new reviewer scores again)`);
    scores.push({ id: c.id, name: c.name, score: v, reason: reason.slice(0, 300) });
  }
  if (list.length !== CRITERIA.length || byId.size !== CRITERIA.length) errors.push(`standard: review must have exactly ${CRITERIA.length} scores (${CRITERIA_IDS.join(', ')})`);
  const average = scores.length ? Math.round((scores.reduce((n, s) => n + s.score, 0) / CRITERIA.length) * 100) / 100 : 0;
  if (scores.length === CRITERIA.length && average < STANDARD_MIN_AVERAGE) errors.push(`standard: average ${average}; it must be at least ${STANDARD_MIN_AVERAGE}`);
  const insight = String(review.missed_insight ?? '').trim();
  const insightWords = words(insight).length;
  if (insightWords < 8 || insightWords > 60 || (insight.match(/[.!?](\s|$)/g) || []).length > 1) errors.push('standard: missed_insight must be one sentence (8 to 60 words) stating the idea most competing articles miss');
  const market = String(review.target_market ?? '').trim();
  if (market.length < 3) errors.push('standard: target_market is empty (who the post is for, e.g. "UK and UAE TMC finance teams")');
  const bench = review.benchmark && typeof review.benchmark === 'object' ? review.benchmark : {};
  const results = Array.isArray(bench.results) ? bench.results : [];
  const urls = new Set(results.map((r) => String(r?.url ?? '')).filter((u) => /^https:\/\/[^\s]+$/.test(u)));
  if (urls.size < 5) errors.push('standard: benchmark needs the top 5 Google results for the keyword (5 distinct https urls)');
  const gaps = (Array.isArray(bench.gaps) ? bench.gaps : []).map((g) => String(g ?? '').trim()).filter((g) => g.length >= 10);
  if (gaps.length < 2) errors.push('standard: benchmark needs at least 2 gaps (what the top 5 miss, which the post covers)');
  if (opts.markdown != null) {
    const want = textHash(opts.markdown);
    if (review.text_sha256 !== want) (opts.strictHash === false ? warnings : errors).push('standard: the review was made for another version of the text (text_sha256 differs); every rewrite is scored again by a new reviewer');
  }
  const history = (Array.isArray(review.history) ? review.history : []).slice(0, STANDARD_MAX_ROUNDS).map((h) => ({ round: Number(h?.round) || null, average: Number(h?.average) || null, below: Array.isArray(h?.below) ? h.below.map(String).slice(0, 10) : [] }));
  return {
    errors,
    warnings,
    summary: { round: Number.isInteger(round) ? round : null, average, min: scores.length ? Math.min(...scores.map((s) => s.score)) : null, scores, missed_insight: insight.slice(0, 400), target_market: market.slice(0, 160), benchmark: { keyword: String(bench.keyword ?? '').slice(0, 120), results: results.slice(0, 5).map((r) => ({ url: String(r?.url ?? ''), title: String(r?.title ?? '').slice(0, 200) })), gaps: gaps.slice(0, 8).map((g) => g.slice(0, 300)) }, history, text_sha256: String(review.text_sha256 ?? '') },
  };
}
