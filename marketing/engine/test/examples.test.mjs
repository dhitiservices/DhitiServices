// Example labels (owner, 8 Dec 2026): the word "illustrative" never appears in a post. A made-up example is still
// marked as one: its paragraph's first sentence starts with "For example", "For instance", "Say", "Suppose" or
// "Imagine", or speaks to the reader as their own scenario with "your" (claims-core.js exampleLabelled). check-blog
// fails a post that says "illustrative" anywhere (blogcheck.js illustrativeWordProblems).
import test from 'node:test';
import assert from 'node:assert/strict';

const core = await import('../src/claims-core.js');
const cl = await import('../src/claims.js');
const bc = await import('../src/blogcheck.js');
const std = await import('../src/standard.js');

const SCENE = 'Twenty minutes before your 9:30 meeting, the flash report for your 200-room hotel shows 14 rooms with no rate.';

test('exampleLabelled: the five starts or "your" in the first sentence; never "illustrative", "illustration" or "hypothetical"', () => {
  for (const t of ['For example, a desk handles 40 refunds a week.', 'For instance, a desk handles 40 refunds.', 'Say a desk handles 40 refunds a week.', 'Suppose a desk handles 40 refunds.', 'Imagine a desk with 40 refunds.', '"For example, a desk handles 40 refunds."', SCENE, 'At your 200-room hotel, the threshold is 14 rooms.', 'YOUR desk handles 40 refunds.']) {
    assert.equal(core.exampleLabelled(t), true, t);
  }
  for (const t of ['An illustrative desk handles 40 refunds a week.', 'Illustrative example: a desk handles 40 refunds.', 'Illustration: a desk handles 40 refunds.', 'In a hypothetical month, a desk handles 40 refunds.', 'Take an illustrative case. It is Monday.', 'A desk handles 40 refunds a week. Your desk may differ.', 'Saying no, a desk handles 40 refunds.', 'The desk is yours and handles 40 refunds.']) {
    assert.equal(core.exampleLabelled(t), false, t);
  }
});

const run = (md, claims) => cl.verifyClaims(claims, { markdown: md, frontmatter: {}, faq: [] });
const ill = (id, claim_text) => ({ id, kind: 'illustrative', claim_text });

test('claims: a second-person scene, "At your ..." and "Say ..." label an example; the run continues to the next paragraph', async () => {
  const ok = await run(`${SCENE}\n`, [ill('o', SCENE)]);
  assert.equal(ok.passed, true, ok.messages.join(' | '));
  const at = 'At your 200-room hotel, the threshold is 14 rooms.';
  assert.equal((await run(`${at}\n`, [ill('a', at)])).passed, true);
  const say = 'Say a 200-room hotel finds 14 rooms with no rate on a Monday.';
  const next = 'By Friday, 9 of the 14 rooms still have no rate.';
  const r = await run(`${say}\n\n${next}\n`, [ill('s', say), ill('n', next)]);
  assert.equal(r.passed, true, r.messages.join(' | '));
  // "your" only in the second sentence does not label the paragraph
  const late = 'A 200-room hotel finds 14 rooms with no rate. Your report may differ.';
  assert.match((await run(`${late}\n`, [ill('l', 'A 200-room hotel finds 14 rooms with no rate.'), { id: 'adv', kind: 'advice', claim_text: 'Your report may differ.', note: 'a caution to the reader, not a fact' }])).messages.join(' | '), /made-up example is not labelled/);
});

test('claims: "illustrative", "illustration" and "hypothetical" no longer label an example', async () => {
  for (const t of ['At 9:40 on a Monday, an illustrative London TMC finds 14 refunds with no match.', 'Illustration: a London TMC finds 14 refunds with no match on a Monday.', 'In a hypothetical month, a London TMC finds 14 refunds with no match.']) {
    const r = await run(`${t}\n`, [ill('x', t)]);
    assert.match(r.messages.join(' | '), /claim "x": made-up example is not labelled; start the FIRST sentence .*"For example".*"Say".*"your".*Never write "illustrative"/, t);
  }
});

test('claims: an example still cannot carry money, percentages, law references or rule words', async () => {
  for (const [t, re] of [
    ['For example, your hotel pays ₹500 for each late rate.', /cannot carry law references, document numbers, financial years, percentages or money/],
    ['Say your desk loses 12% of refunds in a month.', /cannot carry law references, document numbers, financial years, percentages or money/],
    ['For example, your desk must file 14 refunds by Friday.', /cannot state a rule/],
    ['At your agency, the deadline for 14 refunds is Friday.', /cannot state a rule/],
  ]) {
    const r = await run(`${t}\n`, [ill('x', t)]);
    assert.equal(r.passed, false, t);
    assert.match(r.messages.join(' | '), re, t);
  }
});

test('openings: a second-person scene passes; "Say ..." stays a banned label start; the last-10 phrase rule still applies', () => {
  const SNIPPET = 'A flash report routine works when one owner reads the report before the morning meeting, checks every room with no rate against the rate plan, records who fixes it and by when, and closes nothing without proof, so revenue is right before the first guest arrives.';
  const body = (opening) => `${opening} **One flash report routine keeps every room rate right.** See [one](../a/) and [two](../b/).\n\n${SNIPPET}\n\n## Run the flash report routine daily\n\nThe team keeps one log.\n`;
  const data = { title: 'Flash report routine: how hotels catch missing rates', description: 'How hotel teams read the flash report before the morning meeting, check every room with no rate and name an owner for each fix before guests arrive.' };
  const errs = (o) => std.standardProblems(body(o), data, { keyword: 'flash report routine', snippet: SNIPPET, market: 'international', publishDate: '2026-12-09', words: 1300, recent: [] }).errors.join(' | ');
  assert.doesNotMatch(errs(SCENE), /first sentence/);
  assert.match(errs('Say a 200-room hotel finds 14 rooms with no rate on a Monday.'), /starts with "say", a connector or stock opener/);
  assert.equal(core.exampleLabelled('Say a 200-room hotel finds 14 rooms with no rate.'), true, '"Say" is still a label start');
  assert.deepEqual(bc.openingProblems(SCENE, []), []);
  assert.match(bc.openingProblems(SCENE, [{ slug: 'older', content: 'Twenty minutes before your 8:00 call, the desk is quiet.\n' }]).join(), /how older starts/);
});

test('check-blog: the word "illustrative" in any form fails the body, title, description, FAQ, snippet and lead magnet', () => {
  const p = bc.illustrativeWordProblems({
    markdown: 'Your desk handles 40 refunds. Illustratively, ...',
    data: { title: 'An illustrative guide', seo_title: 'Fine', description: 'ILLUSTRATIVE numbers', imageAlt: 'A desk', faq: [{ q: 'Is it illustrative?', a: 'Yes.' }], lead_magnet: { title: 'Checklist', items: ['An illustrative step.'] } },
    faq: [{ q: 'Why?', a: 'Because it is illustrative.' }],
    snippet: 'An illustrative snippet.',
  });
  const all = p.join(' | ');
  for (const re of [/the body says "Illustratively"/, /the title says "illustrative"/, /the description says "ILLUSTRATIVE"/, /the FAQ 1 says "illustrative"/, /the FAQ 2 says "illustrative"/, /the meta\.json snippet says "illustrative"/, /the lead_magnet says "illustrative"/]) assert.match(all, re);
  assert.equal(p.length, 7);
  assert.match(p[0], /owner's rule: the word "illustrative" never appears in a post\. Mark a made-up example with "For example", "Say" or "Suppose" at the start of its paragraph, or write it as the reader's own scenario with "your"/);
  assert.deepEqual(bc.illustrativeWordProblems({ markdown: `${SCENE}\n\nFor example, a desk handles 40 refunds.`, data: { title: 'A guide', description: 'Your guide.' }, snippet: 'An example snippet.' }), []);
});

test('derived text: "illustrative" no longer labels a slide or a caption; "For example", "Say" and "your" do', () => {
  const claims = [{ id: 'e', kind: 'illustrative', verified: true, claim_text: 'Say your desk finds 11 of 42 flights with no refund on a Monday.' }];
  const slide = (eyebrow, headline) => [{ name: 'slide 1', fields: [{ field: 'eyebrow', text: eyebrow }, { field: 'headline', text: headline }] }];
  assert.match(core.derivedTextErrors(slide('Illustrative month', '11 of 42 flights have no refund'), claims).join(), /an example number needs a "For example" \/ "Say" label, or the reader's own scenario with "your"/);
  assert.deepEqual(core.derivedTextErrors(slide('Example month', '11 of 42 flights have no refund'), claims), []);
  assert.deepEqual(core.derivedTextErrors(slide('Your month', '11 of 42 flights have no refund'), claims), []);
  assert.deepEqual(core.derivedTextErrors(slide('Refunds', 'Say your desk finds 11 of 42 flights with no refund'), claims), []);
  const caption = (text) => core.socialTextGroups({ caption: text });
  assert.match(core.derivedTextErrors(caption('(An illustrative month.) 11 of 42 flights had no refund.'), claims).join(), /example number needs/);
  assert.deepEqual(core.derivedTextErrors(caption('For example, 11 of 42 flights had no refund.'), claims), []);
});
