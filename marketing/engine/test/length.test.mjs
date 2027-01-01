// Post length and reading time (owner, Dec 2026, step 2 "reading time"): 1,200 to 1,500 words of body text (about a
// 6-minute read); up to 1,800 only with a frontmatter length_reason sentence; never more. check-blog and save-blog
// (strictLength) fail a breach; the publisher only warns, so a blog approved or published earlier still publishes.
// Body text and reading time have ONE definition: scripts/reading-time.mjs (website), blogcheck.js (engine, a verbatim
// copy) and dashboard/src/lib/format.js; this file checks that all three give the same numbers.
// Self-contained (local files only): node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.DRY_RUN = '1';
process.env.LOG_QUIET = '1';

const bc = await import('../src/blogcheck.js');
const { checkBlogText, renderFrontmatter, bodyWords, readMinutes, lengthProblems, lengthReasonProblem, WORDS_PER_MINUTE, BODY_WORDS_MIN, BODY_WORDS_TARGET_MAX, BODY_WORDS_MAX, SITE_WORDS_MIN } = bc;
const site = await import('../../../scripts/reading-time.mjs');
const dash = await import('../../dashboard/src/lib/format.js');

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SLUG = 'reading-length-guide';
const STRICT = { slug: SLUG, strictTables: true, strictPageTitle: true, strictLength: true };
const PUBLISHER = { slug: SLUG };
const REASON = 'The guide covers three separate refund routes with different rules, so each needs its own worked steps.';

/** A post that passes check-blog with exactly `n` words of body text (filler words pad section 1). */
function post(n, { reason } = {}) {
  const para = (i) => `Paragraph ${i} explains a practical routine for the operations team in plain words. The team keeps one shared log and checks it every week.`;
  const sections = Array.from({ length: 8 }, (_, i) => `## Section ${i + 1} of the routine\n\n${para(i * 2 + 1)}\n\n${para(i * 2 + 2)}\n`);
  const intro = 'The month closes and **one shared log keeps every unused ticket in view.** See the [official guidance](https://www.example.gov.in/refunds).';
  const base = `${intro}\n\n${sections.join('\n')}`;
  const pad = n - bodyWords(base);
  assert.ok(pad >= 0, `fixture too long for ${n}`);
  const filler = Array.from({ length: pad }, () => 'routine').join(' ');
  const body = pad ? base.replace('## Section 2', `${filler}\n\n## Section 2`) : base;
  const fm = `---\ntitle: "Refund options: how agencies choose the right one"\ndescription: "How travel agencies choose between a refund, an exchange and a credit for unused tickets, with a short routine and a log."\ncategory: "Travel operations"\nimage: "${SLUG}.webp"\nimageAlt: "A travel agent comparing ticket options on a laptop in a bright office"\norder: 90\ndate: "2026-12-09"\n${reason !== undefined ? `length_reason: ${JSON.stringify(reason)}\n` : ''}---\n\n`;
  const md = fm + body;
  assert.equal(bodyWords(body), n);
  return md;
}
const msgs = (r) => r.messages.join(' | ');

test('body text: what counts and what does not', () => {
  const md = [
    '## Why it matters',
    '',
    'Read the [IATA resolution](https://www.iata.org/very/long/path?with=query) before GSTR-2B closes on 1,200 tickets (18% of them).',
    '',
    '- First item here',
    '* Second item',
    '1. Numbered step',
    '12) Another step',
    '',
    '> **The log:** client, invoice.',
    '',
    '| Error | Fix |',
    '|---|:---:|',
    '| Wrong rate | Check nightly |',
    '',
    '```',
    'code is not body text at all',
    '```',
    '',
    'Inline `code here` is skipped, ![an image](x.webp) too, and <!-- a comment --> too.',
    '',
    '---',
    '',
    '## Frequently asked questions',
    '',
    '**Does the FAQ count?**',
    'Yes, readers read it.',
  ].join('\n');
  // "Why it matters" (3) + the sentence (13: link text counts, the URL does not; "GSTR-2B", "1,200" and "(18%" are
  // one word each) + list items without markers (3 + 2 + 2 + 2) + the blockquote (4) + table cells without the
  // |---| row (2 + 4) + "Inline is skipped, too, and too." (6: code, image and comment dropped; "---" is no word)
  // + the FAQ heading, question and answer (3 + 4 + 4).
  assert.equal(bodyWords(md), 3 + 13 + (3 + 2 + 2 + 2) + 4 + (2 + 4) + 6 + (3 + 4 + 4));
  assert.equal(bodyWords(''), 0);
  assert.equal(bodyWords(undefined), 0);
  assert.equal(bodyWords('GSTR-2B and/or 16(4) e.g. info@dhitiservices.com'), 5);
});

test('website, engine and dashboard count body words and reading time the same way', () => {
  assert.equal(WORDS_PER_MINUTE, 250);
  assert.equal(site.WORDS_PER_MINUTE, WORDS_PER_MINUTE);
  assert.equal(dash.WORDS_PER_MINUTE, WORDS_PER_MINUTE);
  const dir = path.join(REPO, 'content', 'blog');
  const samples = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8').replace(/^---[\s\S]*?\n---\n/, ''));
  assert.ok(samples.length >= 10);
  samples.push(post(1350), '- a\n* b\n+ c\n1. d\n2) e', '|a|b|\n|---|---|\n|c|d|', '> > nested quote here', '~~~\nfenced\n~~~\nafter', '[](https://x.y) [text only](../a/)');
  for (const md of samples) {
    const n = bodyWords(md);
    assert.equal(site.bodyWords(md), n);
    assert.equal(dash.countWords(md), n);
  }
  for (const w of [0, 1, 249, 250, 251, 1200, 1250, 1251, 1350, 1500, 1501, 1800, 1801, 5000]) {
    assert.equal(site.readMinutes(w), readMinutes(w));
    assert.equal(dash.readMinutes(w), readMinutes(w));
  }
  // The engine's copy is verbatim: the function bodies are the same text.
  const fnText = (src) => src.slice(src.indexOf('export function bodyWords'), src.indexOf('export const readMinutes')).replace(/"/g, "'").trim();
  const engineSrc = fs.readFileSync(path.join(REPO, 'marketing/engine/src/blogcheck.js'), 'utf8');
  const siteSrc = fs.readFileSync(path.join(REPO, 'scripts/reading-time.mjs'), 'utf8');
  assert.equal(fnText(engineSrc), fnText(siteSrc));
});

test('reading time: 250 words a minute, rounded up; the house length reads in about 6 minutes', () => {
  assert.equal(readMinutes(0), 1);
  assert.equal(readMinutes(1200), 5);
  assert.equal(readMinutes(1250), 5);
  assert.equal(readMinutes(1251), 6);
  assert.equal(readMinutes(1350), 6);
  assert.equal(readMinutes(1500), 6);
  assert.equal(readMinutes(1800), 8);
  assert.deepEqual([BODY_WORDS_MIN, BODY_WORDS_TARGET_MAX, BODY_WORDS_MAX, SITE_WORDS_MIN], [1200, 1500, 1800, 1000]);
});

test('check-blog reports body words and minutes; 1,200 to 1,500 words pass', async () => {
  for (const n of [1200, 1350, 1500]) {
    const r = await checkBlogText(post(n), STRICT);
    assert.equal(r.passed, true, `${n}: ${msgs(r)}`);
    assert.equal(r.words, n);
    assert.equal(r.minutes, readMinutes(n));
    assert.ok(!r.warnings.some((w) => /body text/.test(w)), r.warnings.join(' | '));
  }
});

test('below 1,200 words fails before Review; the publisher only warns (the site floor of 1,000 always fails)', async () => {
  const short = await checkBlogText(post(1199), STRICT);
  assert.equal(short.passed, false);
  assert.match(msgs(short), /1,199 words of body text is too short; write 1,200 to 1,500 words of body text \(about a 6-minute read/);
  const pub = await checkBlogText(post(1100), PUBLISHER);
  assert.equal(pub.passed, true, msgs(pub));
  assert.ok(pub.warnings.some((w) => /1,100 words of body text is too short/.test(w)));
  for (const opts of [STRICT, PUBLISHER]) {
    const tiny = await checkBlogText(post(999), opts);
    assert.equal(tiny.passed, false);
    assert.match(msgs(tiny), /only 999 words/);
  }
});

test('1,501 to 1,800 words need a length_reason sentence before Review', async () => {
  const none = await checkBlogText(post(1501), STRICT);
  assert.equal(none.passed, false);
  assert.match(msgs(none), /1,501 words of body text is over 1,500; cut it to 1,200 to 1,500 words.*add a frontmatter length_reason/);
  const ok = await checkBlogText(post(1800, { reason: REASON }), STRICT);
  assert.equal(ok.passed, true, msgs(ok));
  assert.equal(ok.frontmatter.length_reason, REASON);
  assert.equal(ok.minutes, 8);
  for (const [reason, re] of [
    ['Needed.', /has 1 word; write one or two plain sentences/],
    ['The topic is long and needs more words to explain', /must end like a sentence/],
    ['Why does this guide need more words than usual, given three routes?', /must end like a sentence \(a full stop\)/],
    ['the topic has three refund routes that each need their own worked steps.', /must start like a sentence/],
    ['', /add a frontmatter length_reason/],
    ['   ', /length_reason must be text/],
    [`${'Each refund route needs its own steps. '.repeat(12).trim()}`, /keep it under 400/],
  ]) {
    const r = await checkBlogText(post(1600, { reason }), STRICT);
    assert.equal(r.passed, false, reason);
    assert.match(msgs(r), re);
  }
  // A number in YAML is not a sentence.
  const num = await checkBlogText(post(1600).replace('date: "2026-12-09"\n', 'date: "2026-12-09"\nlength_reason: 1600\n'), STRICT);
  assert.equal(num.passed, false);
  assert.match(msgs(num), /length_reason must be text/);
  const dash = await checkBlogText(post(1600, { reason: `${REASON.slice(0, -1)} — and more.` }), STRICT);
  assert.equal(dash.passed, false);
  assert.match(msgs(dash), /length_reason: remove em dashes/);
  // The same hidden-character checks as the title and description: the reason is written into the published file.
  for (const [reason, re] of [
    ['The guide needs more words <!-- hidden --> because each route has its own steps.', /HTML comments \("<!--"\) are not allowed in the length_reason/],
    ['The guide needs more\u200b words because each refund route has its own steps.', /invisible character U\+200B in the length_reason/],
    ['The guide covers \u0663 refund routes and each one needs its own worked steps.', /non-ASCII digit .* in the length_reason/],
  ]) {
    const r = await checkBlogText(post(1600, { reason }), STRICT);
    assert.equal(r.passed, false, reason);
    assert.match(msgs(r), re);
  }
});

test('over 1,800 words always fails before Review, even with a reason; the publisher only warns', async () => {
  const r = await checkBlogText(post(1801, { reason: REASON }), STRICT);
  assert.equal(r.passed, false);
  assert.match(msgs(r), /1,801 words of body text is over the 1,800-word maximum/);
  for (const md of [post(1801, { reason: REASON }), post(1900), post(1700)]) {
    const pub = await checkBlogText(md, PUBLISHER);
    assert.equal(pub.passed, true, msgs(pub));
    assert.ok(pub.warnings.some((w) => /words of body text/.test(w)), pub.warnings.join(' | '));
  }
});

test('a length_reason on a post of 1,500 words or fewer is only a warning (remove it)', async () => {
  const r = await checkBlogText(post(1400, { reason: REASON }), STRICT);
  assert.equal(r.passed, true, msgs(r));
  assert.ok(r.warnings.some((w) => /length_reason is only for posts over 1,500 words of body text \(this one has 1,400\); remove it/.test(w)));
});

test('lengthProblems and lengthReasonProblem, directly', () => {
  assert.deepEqual(lengthProblems(1300, {}, { strict: true }), { errors: [], warnings: [] });
  assert.equal(lengthProblems(1700, {}, { strict: true }).errors.length, 1);
  assert.equal(lengthProblems(1700, {}, { strict: false }).errors.length, 0);
  assert.equal(lengthProblems(1700, {}, { strict: false }).warnings.length, 1);
  assert.deepEqual(lengthProblems(1700, { length_reason: REASON }, { strict: true }), { errors: [], warnings: [] });
  assert.equal(lengthReasonProblem(REASON), null);
  assert.match(lengthReasonProblem('Line one is here and it explains why.\nLine two explains the rest of it.'), /one line/);
});

test('length_reason travels with the post: renderFrontmatter writes it after date, and a rebuilt draft passes again', async () => {
  const r = await checkBlogText(post(1650, { reason: REASON }), STRICT);
  assert.equal(r.passed, true, msgs(r));
  const fm = renderFrontmatter(r.frontmatter);
  assert.match(fm, /\ndate: "2026-12-09"\nlength_reason: "The guide covers three separate refund routes[^"]*"\n---\n/);
  // revisions.md section 3 rebuilds the draft exactly like this.
  const again = await checkBlogText(`${fm}\n${r.markdown.trim()}\n`, STRICT);
  assert.equal(again.passed, true, msgs(again));
  assert.equal(again.frontmatter.length_reason, REASON);
  assert.doesNotMatch(renderFrontmatter({ ...r.frontmatter, length_reason: undefined }), /length_reason/);
});

test('published posts are never blocked by the length rule on the publisher path', async () => {
  const dir = path.join(REPO, 'content', 'blog');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.md'))) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    const r = await checkBlogText(text, { file: path.join(dir, file) });
    assert.ok(!r.messages.some((m) => /body text|length_reason/.test(m)), `${file}: ${msgs(r)}`);
    assert.ok(r.words >= SITE_WORDS_MIN, `${file}: ${r.words}`);
    assert.equal(r.minutes, readMinutes(r.words));
  }
});

test('the writer brief (brand.js VOICE_RULES, sent in ctx.json) states the same length rule', async () => {
  const { VOICE_RULES } = await import('../src/brand.js');
  const rules = VOICE_RULES.join('\n');
  // Owner, 1 Jan 2027: new posts follow scripts/blog-variety.mjs, not the 1,200 to 1,500 words of 2026 posts.
  const v = await import('../../../scripts/blog-variety.mjs');
  const n = (x) => x.toLocaleString('en-US');
  assert.ok(rules.includes(`${n(v.VARIETY_WORDS_MIN)} to ${n(v.VARIETY_WORDS_MAX)} words`));
  assert.doesNotMatch(rules, /1600|1,600|sweet spot|at least 1000 words/);
});
