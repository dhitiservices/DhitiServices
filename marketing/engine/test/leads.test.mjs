// Module 1 (Sales Intelligence): checks, score and SQL for leads. Fictional data only (the repo is public).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normaliseLead, checkLead, normText } from '../src/leads/checks.js';
import { scoreLead } from '../src/leads/score.js';
import { leadSql } from '../src/leads/cli.js';

const TODAY = '2026-12-03';
const URL1 = 'https://news.example.com/example-tours-expands';
const PAGE = `Example Tours Ltd, a Pune tour operator, will open two new offices and hire 40 people, said Asha Example, CEO. “We are growing fast,” she said.`;

function raw(over = {}) {
  return {
    company: { name: 'Example Tours Ltd', website: null, domain: null, hq_city: 'Pune', hq_country: 'India', regions_served: ['India'],
      category: 'tour_operator', size_band: 'unknown', size_source_url: null, summary: 'Fictional tour operator.' },
    evidence: [
      { kind: 'expansion', claim: 'Opening two offices.', source_url: URL1, source_title: 'Example', published_date: '2026-11-20', verified_on: TODAY,
        quote: 'will open two new offices and hire 40 people', is_hypothesis: false },
      { kind: 'hiring', claim: 'Hiring 40.', source_url: URL1, source_title: 'Example', published_date: '2026-11-20', verified_on: TODAY,
        quote: '"We are growing fast," she said.', is_hypothesis: false },
    ],
    pain_hypothesis: { text: 'More bookings to check.', label: 'HYPOTHESIS', evidence_refs: [0, 1] },
    service_match: { service: 'Back-office operations', audience: 'DMCs, tour operators and agencies', why: 'New offices [0] and hiring [1].' },
    contacts: [{ name: 'Asha Example', title: 'CEO', source_url: URL1, source_type: 'news', verified_on: TODAY }],
    approach: { angle: 'Growth', channel_suggestion: 'Website contact form', outreach_draft: 'Hello Asha, congratulations on the new offices. Would a short call help?' },
    confidence: { level: 'medium', reason: 'Dated news.' },
    _meta: { file_key: 'example-tours' },
    ...over,
  };
}
const pageText = (u) => (u === URL1 ? PAGE : null);

test('normalise: 0-based research refs become 1-based, [n] in why shifted', () => {
  const l = normaliseLead(raw());
  assert.deepEqual(l.pain.refs, [1, 2]);
  assert.equal(l.service_why, 'New offices [1] and hiring [2].');
  assert.deepEqual(l.evidence.map((e) => e.idx), [1, 2]);
});

test('checks pass for a clean lead; curly quotes match straight quotes', () => {
  const r = checkLead(normaliseLead(raw()), { today: TODAY, pageText });
  assert.deepEqual(r.errors, []);
  assert.equal(r.ok, true);
  assert.deepEqual(r.quote_checks, { 1: 'match', 2: 'match' });
  assert.equal(normText('“a”  ’b'), `"a" 'b`);
});

test('checks fail: quote not on page, unreadable page, linkedin, email, future date, bad service', () => {
  const bad = raw();
  bad.evidence[0].quote = 'will open ten offices';
  bad.evidence[1].source_url = 'https://down.example.com/x';
  bad.contacts = [{ name: 'Asha Example', title: 'CEO', source_url: 'https://www.linkedin.com/in/asha', source_type: 'news', verified_on: TODAY, email: 'asha@example.com' }];
  bad.evidence[0].published_date = '2027-01-01';
  bad.service_match.service = 'Consulting';
  const r = checkLead(normaliseLead(bad), { today: TODAY, pageText });
  assert.equal(r.ok, false);
  const all = r.errors.join('\n');
  for (const s of ['quote not found', 'could not be read', 'LinkedIn is not an allowed source', 'not allowed (no emails', 'published_date', 'six services']) {
    assert.match(all, new RegExp(s.replace(/[()]/g, '\\$&')), s);
  }
  assert.equal(r.quote_checks[1], 'no_match');
  assert.equal(r.quote_checks[2], 'not_checked');
});

test('checks fail: draft too long or banned words, EVIDENCED pain citing a hypothesis, duplicates', () => {
  const bad = raw();
  bad.approach.outreach_draft = 'We leverage seamless solutions! ' + 'word '.repeat(120);
  bad.evidence[1].is_hypothesis = true;
  bad.pain_hypothesis.label = 'EVIDENCED';
  const r = checkLead(normaliseLead(bad), { today: TODAY, pageText, knownNames: ['example tours'], knownSlugs: ['example-tours'] });
  const all = r.errors.join('\n');
  for (const s of ['words \\(max 120\\)', '"leverag"', '"seamless"', '"!"', 'EVIDENCED', 'duplicate: slug', 'duplicate: company']) assert.match(all, new RegExp(s), s);
});

test('dates are not mistaken for phone numbers', () => {
  const r = checkLead(normaliseLead(raw()), { today: TODAY, pageText });
  assert.ok(!r.errors.some((e) => /phone/.test(e)));
});

test('score: weights add up, every part within its max, deterministic', () => {
  const l = normaliseLead(raw());
  const r = checkLead(l, { today: TODAY, pageText });
  const s = scoreLead(l, { today: TODAY, quoteChecks: r.quote_checks });
  const max = Object.values(s.parts).reduce((a, p) => a + p.max, 0);
  assert.equal(max, 100);
  for (const p of Object.values(s.parts)) assert.ok(p.points >= 0 && p.points <= p.max);
  // ICP: audience 10 + India 10 + unknown size 4; need: expansion 9 + hiring 9; service: 2 refs 20; timing 13 days 15;
  // data: contact 4 + hq 1 + quotes 1
  assert.deepEqual(Object.fromEntries(Object.entries(s.parts).map(([k, v]) => [k, v.points])), { icp: 24, need: 18, service: 20, timing: 15, data_confidence: 6 });
  assert.equal(s.score, 83);
  assert.deepEqual(scoreLead(l, { today: TODAY, quoteChecks: r.quote_checks }), s);
});

test('score: hypotheses and failed quotes earn nothing; old news scores low on timing', () => {
  const x = raw();
  x.evidence[1].is_hypothesis = true;
  x.evidence[0].published_date = '2025-06-01';
  x.evidence[1].published_date = '2025-06-01';
  const l = normaliseLead(x);
  const s = scoreLead(l, { today: TODAY, quoteChecks: { 1: 'no_match', 2: 'match' } });
  assert.equal(s.parts.need.points, 0);
  assert.equal(s.parts.service.points, 5);
  assert.equal(s.parts.timing.points, 0);
});

test('SQL: values are quoted, one statement per lead, no email columns', () => {
  const x = raw();
  x.company.summary = "O'Brien's tours";
  const l = normaliseLead(x);
  const r = checkLead(l, { today: TODAY, pageText });
  const sql = leadSql(l, r, scoreLead(l, { today: TODAY, quoteChecks: r.quote_checks }), 'test');
  assert.match(sql, /'O''Brien''s tours'/);
  assert.match(sql, /insert into public\.lead_activity/);
  assert.doesNotMatch(sql, /email/i);
});

test('payload: function body has checks and 1-based evidence, no email fields', async () => {
  const { leadPayload } = await import('../src/leads/cli.js');
  const l = normaliseLead(raw());
  const r = checkLead(l, { today: TODAY, pageText });
  const p = leadPayload(l, r, scoreLead(l, { today: TODAY, quoteChecks: r.quote_checks }));
  assert.equal(p.checks.ok, true);
  assert.deepEqual(p.evidence.map((e) => e.idx), [1, 2]);
  assert.equal(p.company.score, 83);
  assert.doesNotMatch(JSON.stringify(p), /email|phone/i);
});
