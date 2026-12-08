// The 10/10 standard (owner, 7 Dec 2026; src/standard.js): the mechanical rules and the fresh reviewer's scores.
import test from 'node:test';
import assert from 'node:assert/strict';

const std = await import('../src/standard.js');

const P = (w) => `The team keeps one log for the ${w} routine and checks it every week so nothing is lost between people.`;
const SNIPPET = 'Refund tracking works when one owner keeps every open refund in a single log, checks it every Monday against the airline statement, records who acts next and by when, and closes nothing without proof, so the month-end close takes hours instead of days for the whole team.';
const body = (opening, extra = '') => `${opening} **A refund log routine keeps every refund on track.** See [one](../a/) and [two](../b/).\n\n${SNIPPET}\n\n## Run the refund log routine weekly\n\n${P('weekly')}${extra}\n\n## Who should own the refund log\n\n${P('owner')} The refund log closes with one owner.\n`;
const data = { title: 'Refund log routine: how agencies stop losing refunds', description: 'How travel agencies keep one refund log, check it every Monday and name an owner for each open refund, so no refund is lost between teams or months.' };
const opts = (over = {}) => ({ keyword: 'refund log routine', snippet: SNIPPET, market: 'international', publishDate: '2026-12-09', words: 1300, recent: [], ...over });
const errs = (md, o = {}, d = data) => std.standardProblems(md, d, opts(o)).errors.join(' | ');

test('a post that meets the mechanical rules passes', () => {
  assert.equal(errs(body('At 9:40 on a Monday, the refunds lead at your London agency finds 14 refunds with no match.')), '');
});

test('opening: connectors and stock openers fail; the first sentence needs a number and a scene', () => {
  for (const o of ['Take an illustrative case. It is Monday and 14 refunds wait.', 'For instance, 14 refunds wait on Monday.', 'Imagine 14 refunds on a Monday.', 'Consider 14 refunds on a Monday.', 'Picture this: 14 refunds on a Monday.', 'However, 14 refunds wait on Monday.']) {
    assert.match(errs(body(o)), /connector or stock opener/, o);
  }
  assert.match(errs(body('The refunds lead at your agency finds refunds with no match.')), /no number/);
  assert.match(errs(body('Fourteen refunds are unmatched.')), /no person, time or place/);
});

test('headings and the closing line are not reused from the last 10 posts; one callout; 2 to 4 internal links', () => {
  const md = body('At 9:40 on a Monday, the refunds lead at your London agency finds 14 refunds with no match.');
  const recent = [{ slug: 'old-post', content: '## Run the refund log routine weekly\n\nText.\n\n## End\n\nThe refund log closes with one owner.\n' }];
  const e = errs(md, { recent });
  assert.match(e, /section title "Run the refund log routine weekly" is also used by old-post/);
  assert.match(e, /closing line is the same as old-post's/);
  assert.match(errs(md.replace('\n\n## Who', '\n\n> **Log:** a.\n\n> **Log two:** b.\n\n## Who')), /2 callouts/);
  assert.match(errs(md.replace('See [one](../a/) and [two](../b/).', 'See [one](../a/).')), /1 internal link/);
});

test('SEO: keyword in title, seo_title, first 100 words and one H2; the snippet is its own 40 to 60 word paragraph', () => {
  const md = body('At 9:40 on a Monday, the refunds lead at your London agency finds 14 refunds with no match.');
  assert.match(errs(md, {}, { ...data, title: 'How agencies stop losing money' }), /title does not contain the primary keyword/);
  assert.match(errs(md, {}, { ...data, seo_title: 'Stop losing money on airline returns' }), /seo_title does not contain/);
  assert.match(errs(md.replace('## Run the refund log routine weekly', '## Run it weekly')), /no "##" heading contains/);
  assert.match(errs(md, { snippet: 'Too short to be a snippet answer.' }), /snippet answer is 7 words/);
  assert.match(errs(md.replace(SNIPPET, 'Something else entirely, said in a different paragraph of the post.')), /must be a paragraph of its own/);
  assert.match(errs(md, {}, { ...data, description: 'Too short.' }), /description is 10 characters/);
  assert.match(errs(md, { words: 1520 }), /1520 words of body text/);
});

test('international first: at most 2 India-specific mentions unless India-only; no India-only post before 21 Dec', () => {
  const md = body('At 9:40 on a Monday, the refunds lead at your London agency finds 14 refunds with no match.', ' The agency in Mumbai pays ₹500 and files GST and the DGCA form.');
  assert.match(errs(md), /4 India-specific mentions \(Mumbai, ₹, GST, DGCA\)/);
  assert.doesNotMatch(errs(md, { market: 'india', publishDate: '2026-12-21' }), /India/);
  assert.match(errs(md, { market: 'india', publishDate: '2026-12-16' }), /cannot go live before 2026-12-21/);
  assert.match(errs(md, { market: undefined }), /"market" must be/);
  assert.deepEqual(std.indiaMentions('See [GST](https://gst.gov.in/x) at https://www.gst.gov.in.'), ['GST'], 'link targets do not count');
});

test('review: 10 scores, each 9 or 10, average at least 9.5, round 1 to 3, the missed insight, the benchmark, the exact text', () => {
  const md = 'Body text.';
  const review = (scores, over = {}) => ({ round: 1, text_sha256: std.textHash(md), target_market: 'UK TMCs', missed_insight: 'Most guides skip the owner, and without one the log goes stale within a month.', benchmark: { results: [1, 2, 3, 4, 5].map((n) => ({ url: `https://e.com/${n}` })), gaps: ['No owner named anywhere.', 'No weekly check.'] }, scores: std.CRITERIA.map((c, i) => ({ id: c.id, score: scores[i], reason: 'A one-line reason.' })), ...over });
  const ok = std.reviewProblems(review([10, 10, 9, 10, 9, 10, 10, 9, 10, 10]), { markdown: md });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.summary.average, 9.7);
  assert.match(std.reviewProblems(review([9, 9, 9, 9, 9, 10, 10, 10, 10, 9]), { markdown: md }).errors.join(), /average 9.4; it must be at least 9.5/);
  assert.match(std.reviewProblems(review([10, 10, 8, 10, 10, 10, 10, 10, 10, 10]), { markdown: md }).errors.join(), /"Insight" scored 8/);
  assert.match(std.reviewProblems(review(Array(10).fill(10), { round: 4 }), { markdown: md }).errors.join(), /round must be 1 to 3/);
  assert.match(std.reviewProblems(review(Array(10).fill(10), { missed_insight: '' }), { markdown: md }).errors.join(), /missed_insight/);
  assert.match(std.reviewProblems(review(Array(10).fill(10), { benchmark: { results: [], gaps: [] } }), { markdown: md }).errors.join(), /top 5 Google results.*at least 2 gaps/);
  assert.match(std.reviewProblems(review(Array(10).fill(10)), { markdown: 'Edited text.' }).errors.join(), /another version of the text/);
  assert.deepEqual(std.reviewProblems(review(Array(10).fill(10)), { markdown: 'Edited text.', strictHash: false }).errors, []);
  assert.match(std.reviewProblems(null).errors.join(), /no review/);
});

test('claims: a made-up opening is labelled by the reader\'s own scenario ("your") in its first sentence (claims-core)', async () => {
  const cl = await import('../src/claims.js');
  const line = (who) => `At 9:40 on a Monday, the finance lead at ${who} London TMC finds 14 refunds with no match.`;
  const run = (text) => cl.verifyClaims([{ id: 'o', kind: 'illustrative', claim_text: text }], { markdown: `${text}\n`, frontmatter: {}, faq: [] });
  const ok = await run(line('your'));
  assert.equal(ok.passed, true, ok.messages.join(' | '));
  for (const who of ['a', 'an illustrative', 'a hypothetical']) {
    const bad = await run(line(who));
    assert.match(bad.messages.join(' | '), /made-up example is not labelled.*"For example".*"your".*Never write "illustrative"/, who);
  }
});
