import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { LIMITS, nextJob, sessionUsage } from '../src/nextjob.js';

const NOW = Date.parse('2027-01-05T06:00:00Z');
const blog = (o) => ({ id: 'i', type: 'blog', title: 'T', status: 'pending_review', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', body: { slug: 's' }, ...o });
const plan = { articles: [{ slug: 'a', title: 'A', date: '2027-01-08', status: 'planned' }, { slug: 'b', title: 'B', date: '2027-01-12', status: 'planned' }] };

test('a note from the owner comes before anything new', () => {
  assert.equal(nextJob({ items: [blog({ status: 'changes_requested' })], plan }, NOW).job, 'fix');
  assert.equal(nextJob({ sentBack: [{ slug: 'x', channel: 'linkedin', note: 'n' }], plan }, NOW).job, 'channel_fix');
});
test('nothing is written while the owner has a pile, or the week is full', () => {
  assert.equal(nextJob({ items: [1, 2, 3].map(() => blog()), plan }, NOW).skip, true);
  const w = nextJob({ items: [1, 2].map(() => blog({ status: 'approved', scheduled_for: '2027-01-09T00:00:00Z', created_at: '2027-01-04T00:00:00Z' })), plan }, NOW);
  assert.equal(w.skip, true); assert.match(w.why, /weekly limit/); assert.equal(LIMITS.jobs_per_session, 1);
});
test('a live post without channel posts is next, only when that part is switched on', () => {
  const items = [blog({ status: 'published', published_at: '2027-01-04T00:00:00Z', body: { slug: 'new' } })];
  assert.deepEqual(nextJob({ items, packSlugs: [], plan }, NOW).target, { slug: 'new', title: 'T' });
  assert.equal(nextJob({ items, packSlugs: null, plan }, NOW).job, 'write');
  assert.equal(nextJob({ items, packSlugs: ['new'], plan }, NOW).job, 'write');
});
test('the plan is followed in order, skips what exists, and waits when it is early', () => {
  assert.equal(nextJob({ plan }, NOW).target.slug, 'a');
  assert.equal(nextJob({ plan, liveSlugs: ['a'] }, NOW).target.slug, 'b');
  assert.equal(nextJob({ plan: { articles: [{ slug: 'z', date: '2027-02-20', status: 'planned' }] } }, NOW).skip, true);
  assert.equal(nextJob({ plan: { articles: [] } }, NOW).job, 'plan');
});
test('late approvals are reported to the owner, not acted on', () => {
  const r = nextJob({ items: [blog({ status: 'approved', scheduled_for: '2026-12-14T00:00:00Z' })], plan }, NOW);
  assert.equal(r.owner.length, 1); assert.equal(r.job, 'write');
});
test('usage counts each answer once, adds sub-agents and respects the start time', () => {
  const d = mkdtempSync(path.join(tmpdir(), 'usage-')); const f = path.join(d, 's.jsonl');
  const row = (id, out, ts) => JSON.stringify({ timestamp: ts, message: { id, usage: { input_tokens: 1, output_tokens: out, cache_creation_input_tokens: 10, cache_read_input_tokens: 100 } } });
  writeFileSync(f, [row('m0', 999, '2027-01-01T00:00:00Z'), row('m1', 5, '2027-01-02T00:00:00Z'), row('m1', 50, '2027-01-02T00:00:01Z'), '{"usage" cut'].join('\n'));
  mkdirSync(path.join(d, 's', 'subagents', 'workflows', 'w'), { recursive: true });
  writeFileSync(path.join(d, 's', 'subagents', 'workflows', 'w', 'agent-1.jsonl'), row('a1', 7, '2027-01-02T00:10:00Z'));
  const u = sessionUsage(f, '2027-01-02T00:00:00Z');
  assert.deepEqual(u, { measured: true, sub_agents: 1, answers: 2, output_tokens: 57, new_input_tokens: 22, reread_tokens: 200, minutes: 10 });
  assert.equal(sessionUsage(f, '2028-01-01T00:00:00Z').measured, false);
  rmSync(d, { recursive: true });
});

test('a planned topic that needs the owner first is asked about, not written', () => {
  const plan = { articles: [{ slug: 'a', title: 'A', date: '2027-01-08', status: 'planned', ask_owner: 'Say yes or no first.' }, { slug: 'b', title: 'B', date: '2027-01-11', status: 'planned' }] };
  const r = nextJob({ plan }, Date.parse('2027-01-05T00:00:00Z'));
  assert.equal(r.target.slug, 'b'); assert.deepEqual(r.owner.map((o) => o.id), ['a']);
});
