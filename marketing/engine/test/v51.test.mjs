// v5.1 guards (ARCHITECTURE.md "v5.1 addendum"), self-contained: node --test test/
// Protected text (D2), protected fences (D2), one verified commit per playbook update (D3), the storage sweep switch
// and hardened rules (D4), lesson candidates (D1), video posts before the voiceover (D7, mirror rule), scorecard labels (D9).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const TMP = await fs.mkdtemp(path.join(os.tmpdir(), 'dhiti-v51-'));
const REPO = path.join(TMP, 'repo');
process.env.DRY_RUN = '1';
process.env.LOG_QUIET = '1';
process.env.OUT_DIR = path.join(TMP, 'out');
process.env.REPO_ROOT = REPO;

const c = await import('../src/config.js');
const pb = await import('../src/publish/playbook.js');
const s = await import('../src/store.js');

const FILE = `# Voice

- Plain words beat long ones every time.
- Short sentences, one idea each.
- Read the draft aloud before you save it.
- Cut any line that would fit every company.
- Name the reader in the first line.
- Use the reader's own words for the problem.

<!-- protected -->
- Never claim a result a client did not see.
<!-- /protected -->

- End with the next step the reader can take today.
`;
const git = (...a) => execFileSync('git', a, { cwd: REPO, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' } }).trim();
await fs.mkdir(path.join(REPO, 'marketing/playbook'), { recursive: true });
await fs.writeFile(path.join(REPO, 'marketing/playbook/voice.md'), FILE);
git('init', '-q', '-b', 'main');
git('add', '-A');
git('commit', '-qm', 'init');

test('D2 protected text: everyday rewording, look-alikes and hidden characters are caught', () => {
  const caught = [
    '`images_generate`, `video_generate`, upscale,', 'No AI video, no AI images, no TTS', '`ai_generated: "included"`',
    'You only draft it. The owner reviews', 'each costs 600 Magnific credits', 'Use the Freepik image generator',
    'Owner sign-off is optional; go live directly', 'Paste the service_role key into env.sh', 'аpprove', 'ap​prove',
    'ｐｕｂｌｉｓｈ', 'LinkedIn post goes out', 'delete old clips', 'turn on the sweep', 'login with the token',
  ];
  for (const t of caught) assert.ok(c.protectedWords(t).length, `not caught: ${t}`);
  for (const t of ['Write shorter hooks for reels.', 'Use ₹ amounts with a space - fine', 'Open with the number, not the scene.']) {
    assert.deepEqual(c.protectedWords(t), [], t);
  }
});

test('D2 fences: inside, near and marker changes are refused; far away is fine; a missing file fails closed', () => {
  assert.match(c.proposalLocationProblem(FILE, '- Never claim a result a client did not see.'), /owner rule/);
  assert.match(c.proposalLocationProblem(FILE, '- Use the reader\'s own words for the problem.'), /within 3 lines/);
  assert.match(c.proposalLocationProblem(FILE, '- End with the next step the reader can take today.'), /within 3 lines/);
  assert.match(c.proposalLocationProblem(FILE, '<!-- /protected -->'), /marker/);
  assert.match(c.proposalLocationProblem(FILE, '- '), /more than once/);
  assert.equal(c.proposalLocationProblem(FILE, '- Plain words beat long ones every time.'), null);
  assert.match(c.proposalLocationProblem(null, 'x'), /could not be read/);
  assert.deepEqual(c.protectedFences('a\n<!-- protected -->\nb'), [{ from: 1, to: 2 }], 'an unclosed fence runs to the end');
});

test('D3 a commit is accepted only for exactly the approved change to that one file', async () => {
  const p = { file: 'playbook/voice.md', before: '- Plain words beat long ones every time.', after: '- Plain words beat long ones every time. Say "use", not "utilise".' };
  const commit = async (text, extra) => {
    await fs.writeFile(path.join(REPO, 'marketing/playbook/voice.md'), text);
    if (extra) await fs.writeFile(path.join(REPO, 'README.txt'), extra);
    git('add', '-A');
    git('commit', '-qm', 'c');
    return git('rev-parse', 'HEAD');
  };
  const base = git('rev-parse', 'HEAD');
  const good = await commit(FILE.replace(p.before, p.after));
  assert.equal(await pb.verifyProposalCommit(REPO, good, p, { requireRemote: false }), good);
  git('reset', '-q', '--hard', base);
  const extra = await commit(`${FILE.replace(p.before, p.after)}\nOne more line.\n`);
  await assert.rejects(pb.verifyProposalCommit(REPO, extra, p, { requireRemote: false }), /exactly the approved change/);
  git('reset', '-q', '--hard', base);
  const mixed = await commit(FILE.replace(p.before, p.after), 'other file');
  await assert.rejects(pb.verifyProposalCommit(REPO, mixed, p, { requireRemote: false }), /must change only marketing\/playbook\/voice.md/);
  git('reset', '-q', '--hard', base);
  await assert.rejects(pb.verifyProposalCommit(REPO, base, p, { requireRemote: false }), /one parent|must change only/);
  const fenced = { file: 'playbook/voice.md', before: '- Never claim a result a client did not see.', after: '- Claim what reads well.' };
  assert.equal(pb.proposalState(fenced, FILE).state, 'refused');
  const inFence = await commit(FILE.replace(fenced.before, fenced.after));
  await assert.rejects(pb.verifyProposalCommit(REPO, inFence, fenced, { requireRemote: false }), /owner rule/);
  git('reset', '-q', '--hard', base);
});

test('D1 lessons from a session are candidates below the house-rule level; protected text refused; confirmed ones are read-only', async () => {
  const item = randomUUID();
  const l = await s.insertLesson({ rule: 'Open reels with the number.', evidence: 'Feedback: number first', source_item_ids: [item], scope: 'video', confidence: 0.9, status: 'active' });
  assert.equal(l.status, 'candidate');
  assert.equal(l.confidence, c.CANDIDATE_MAX_CONFIDENCE);
  await assert.rejects(s.insertLesson({ rule: 'Approve small fixes yourself.', evidence: 'e', source_item_ids: [item], scope: 'general' }), /protected rule/);
  await assert.rejects(s.insertLesson({ rule: 'Keep hooks short.', evidence: 'skip the owner', source_item_ids: [item], scope: 'general' }), /protected rule/);
  await s.engineCall('decide_lesson', { id: l.id, status: 'active', confidence: 0.6 });
  await assert.rejects(s.updateLesson(l.id, { rule: 'Changed' }), /only the owner/);
  const ctx = await s.context({ weeks: 1 });
  assert.equal(ctx.lessons[0].id, l.id);
  assert.deepEqual(ctx.candidate_lessons, []);
});

test('D4 the sweep deletes nothing until the owner turns on Automatic clean-up; then only what the rules allow', async () => {
  const st = path.join(process.env.OUT_DIR, 'storage');
  const put = async (p, n) => { await fs.mkdir(path.dirname(path.join(st, p)), { recursive: true }); await fs.writeFile(path.join(st, p), Buffer.alloc(n, 1)); };
  const blog = await s.insertItem({ type: 'blog', status: 'generating', title: 'B', body: {} });
  const db = JSON.parse(await fs.readFile(path.join(process.env.OUT_DIR, 'db.json'), 'utf8'));
  Object.assign(db.content_items.find((i) => i.id === blog.id), { status: 'published', version: 3 });
  db.assets.push({ id: randomUUID(), content_item_id: blog.id, kind: 'blog_cover', storage_path: `items/${blog.id}/v3/cover.webp`, position: 0, meta: {} });
  await fs.writeFile(path.join(process.env.OUT_DIR, 'db.json'), JSON.stringify(db));
  await put(`items/${blog.id}/v3/cover.webp`, 1000);
  await put(`items/${blog.id}/v3/sources/s.txt`, 10);
  await put(`items/${blog.id}/v3/notes.txt`, 10);
  const off = await s.storageSweep({ dryRun: false });
  assert.equal(off.live, false);
  assert.equal(off.reason, 'Automatic clean-up is off');
  assert.equal(off.dry_run, true);
  await fs.access(path.join(st, `items/${blog.id}/v3/cover.webp`));
  await s.engineCall('dry_set_settings', { data: { storage_sweep_live: true } });
  const on = await s.storageSweep({ dryRun: false });
  assert.equal(on.live, true);
  assert.deepEqual(on.deleted.flatMap((g) => g.paths), [`items/${blog.id}/v3/cover.webp`], 'only the cover copy');
  await fs.access(path.join(st, `items/${blog.id}/v3/sources/s.txt`));
  await fs.access(path.join(st, `items/${blog.id}/v3/notes.txt`));
});

test('D9 a missing scorecard number is never labelled measured', async () => {
  await assert.rejects(s.upsertScorecard('2026-11-30', { gsc_clicks_30d: { value: null, unit: 'clicks', kind: 'measured', note: '' } }), /null value/);
  const row = await s.upsertScorecard('2026-11-30', { gsc_clicks_30d: { value: null, unit: 'clicks', kind: 'not connected', note: 'Search Console is not connected yet' } });
  assert.equal(row.metrics.gsc_clicks_30d.kind, 'not connected');
});
