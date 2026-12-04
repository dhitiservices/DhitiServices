// "Before you approve" in Review (owner step 8, Dec 2026). The engine side: save-blog stores the duplicate-topic
// check (search-insights.js topicCheck -> body.topic_check) and the target market (marketOf -> body.meta.market).
// The dashboard side (dashboard/src/lib/approval.js) must flag rules with the engine's words and length with the
// engine's rule; this file checks both against the engine. Self-contained: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.DRY_RUN = '1';
process.env.LOG_QUIET = '1';

const reg = await import('../src/regulation.js');
const bc = await import('../src/blogcheck.js');
const { topicCheck } = await import('../src/search-insights.js');
const { marketOf } = await import('../src/cli.js');
const dash = await import('../../dashboard/src/lib/approval.js');

test('the dashboard flags a regulation exactly when the engine finds a rule sentence', () => {
  const samples = [];
  for (const w of [...reg.REGULATORS, ...reg.LAW_WORDS]) {
    samples.push(`The ${w} sets this.`, `THE ${w.toUpperCase()} SETS THIS.`, `x${w} is not it.`, `${w}x is not it.`, `${w}-based check.`);
  }
  samples.push('Under the Companies Act, it is late.', 'Two Acts apply.', 'act fast.', 'Fare rules and field rules matter.', 'income-tax return.', 'Income   tax is due.', 'A lawyer reads it.');
  for (const s of samples) assert.equal(dash.isRule(s), reg.ruleSentences(s).length > 0, s);
});

test('the dashboard length flag follows the engine house length rule', () => {
  const reason = 'The topic needs two worked examples to show both methods clearly.';
  for (const words of [0, 1199, 1200, 1350, 1500, 1501, 1700, 1800, 1801, 2500]) {
    for (const r of [undefined, reason]) {
      if (r && words <= 1500) continue; // a reason on a short post is only an engine warning, not a length breach
      const engine = bc.lengthProblems(words, { length_reason: r }, { strict: true }).errors.length > 0;
      assert.equal(dash.lengthProblem(words, r) !== null, engine, `${words} words, reason: ${Boolean(r)}`);
    }
  }
});

const posts = [{ slug: 'airline-adm-prevention', title: 'How to stop airline ADMs' }, { slug: 'corporate-hotel-rate-loading', title: 'Corporate hotel rate loading' }];
const rooming = { id: 'item-1', type: 'blog', status: 'pending_review', topic_id: 't1', body: { slug: 'group-rooming-list', frontmatter: { title: 'Group rooming list checklist' }, meta: { primary_keyword: 'group rooming list checklist' } } };

test('topicCheck: covered, close or clear against live posts, other blog items and planned topics', () => {
  const a = topicCheck({ keyword: 'airline ADM prevention', title: 'A second-check desk', slug: 'new-post', posts, now: new Date('2026-12-04T10:00:00Z') });
  assert.equal(a.status, 'covered');
  assert.equal(a.checked_at, '2026-12-04T10:00:00.000Z');
  assert.equal(a.checks[0].by.slug, 'airline-adm-prevention');
  assert.equal(a.checks[1].status, 'none');

  const b = topicCheck({ keyword: 'corporate hotel rate errors', title: '', slug: 'new-post', posts });
  assert.equal(b.status, 'close');
  assert.deepEqual(b.checks.map((c) => c.phrase), ['corporate hotel rate errors']);

  assert.equal(topicCheck({ keyword: 'travel visa letters', title: 'Visa letters for groups', posts, items: [rooming] }).status, 'clear');
  // another open blog item on the same topic is a duplicate; a rejected one is not
  assert.equal(topicCheck({ keyword: 'group rooming list checklist', posts, items: [rooming] }).status, 'covered');
  assert.equal(topicCheck({ keyword: 'group rooming list checklist', posts, items: [{ ...rooming, status: 'rejected' }] }).status, 'clear');
});

test('topicCheck never matches the post itself, its own topic or its own live slug', () => {
  const topics = [{ id: 't1', status: 'producing', title: 'Group rooming list checklist', primary_keyword: 'group rooming list checklist' }];
  const own = { keyword: 'group rooming list checklist', title: 'Group rooming list checklist', slug: 'group-rooming-list' };
  assert.equal(topicCheck({ ...own, items: [rooming], topics, selfId: 'item-1', topicId: 't1' }).status, 'clear');
  assert.equal(topicCheck({ ...own, topics, topicId: 'another-topic' }).status, 'covered');
  assert.equal(topicCheck({ ...own, posts: [{ slug: 'group-rooming-list', title: 'Group rooming list checklist' }] }).status, 'clear');
});

test('marketOf: india or international, nothing guessed, anything else refused', () => {
  assert.equal(marketOf('India'), 'india');
  assert.equal(marketOf(' international '), 'international');
  for (const v of [undefined, null, '']) assert.equal(marketOf(v), null);
  assert.throws(() => marketOf('global'), /market must be "india" or "international"/);
});
