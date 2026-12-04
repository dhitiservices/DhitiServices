// Author and trust (owner, Dec 2026, step 6): every post carries the "Dhiti Operations Team" author box, and regulation
// posts show "Last checked: <date>". The website decides which posts are regulation posts with a verbatim copy of the
// engine's rule (scripts/regulation.mjs <- src/regulation.js), so the byline and the 60-day re-check always agree.
// Self-contained (local files only): node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.DRY_RUN = '1';
process.env.LOG_QUIET = '1';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const rg = await import('../src/regulation.js');
const site = await import('../../../scripts/regulation.mjs');
const { loadPosts, AUTHOR } = await import('../../../scripts/blog-data.mjs');

test('the regulation post rule in scripts/regulation.mjs is a verbatim copy of src/regulation.js', () => {
  const block = (src) => src.slice(src.indexOf('// ---- regulation post rule'), src.indexOf('// ---- end of regulation post rule ----'));
  const engineBlock = block(fs.readFileSync(path.join(REPO, 'marketing/engine/src/regulation.js'), 'utf8'));
  assert.ok(engineBlock.length > 1000);
  assert.equal(block(fs.readFileSync(path.join(REPO, 'scripts/regulation.mjs'), 'utf8')), engineBlock);
  assert.deepEqual(site.REGULATORS, rg.REGULATORS);
  assert.deepEqual(site.LAW_WORDS, rg.LAW_WORDS);
});

test('site and engine agree on every live post: regulation or not, and the last check', () => {
  const posts = loadPosts();
  assert.ok(posts.length >= 10);
  for (const p of posts) {
    assert.deepEqual(site.regulationSignals(p), rg.regulationSignals(p), p.slug);
    assert.equal(p.regulationPost, rg.regulationSignals(p).regulation, p.slug);
    assert.deepEqual(p.lastCheck, rg.lastCheckOf(p), p.slug);
  }
  assert.ok(posts.some((p) => p.regulationPost), 'at least one live regulation post (dgca-refund-rules-agent-bookings)');
});

test('"Last checked" date: last_checked, else updated, else date (the latest of the three)', () => {
  assert.deepEqual(site.lastCheckOf({ date: '2026-01-10' }), { day: '2026-01-10', from: 'date' });
  assert.deepEqual(site.lastCheckOf({ date: '2026-01-10', updated: '2026-03-01' }), { day: '2026-03-01', from: 'updated' });
  assert.deepEqual(site.lastCheckOf({ date: '2026-01-10', updated: '2026-03-01', last_checked: '2026-05-01' }), { day: '2026-05-01', from: 'last_checked' });
  assert.deepEqual(site.lastCheckOf({ date: '2026-01-10', updated: '2026-06-01', last_checked: '2026-05-01' }), { day: '2026-06-01', from: 'updated' }, 'an update re-verifies every claim');
});

test('author: a team, the owner\'s wording, no invented figure, house rules', () => {
  assert.equal(AUTHOR.name, 'Dhiti Operations Team');
  assert.match(AUTHOR.line, /200\+ trained specialists/);
  assert.deepEqual(AUTHOR.line.match(/\d+/g), ['200'], 'the only number is the published 200+');
  assert.doesNotMatch(AUTHOR.line, /[—–!]/);
  assert.ok(AUTHOR.line.length <= 160, 'one short line');
});
