// Blog-ready fixes (owner, 3 Dec 2026: "I only press Approve; everything must be set before Review").
//   1. go-live slots: never past, one blog a day, the weekly cap; reslot --pending for blogs already in Review
//   2. seo_title kept through save and publish; a page title too long for " | Dhiti" fails before Review
//   3. fact-check hashes match the server's (note on non-advice claims) ...
//   4. ... and survive the Postgres jsonb round trip (key order); a failed revision always goes back to Review
//   review fixes: save-blog refuses a draft dated for another day (slot / slot --free), reslot's needs_resave audit,
//   failItem restores status before assets (a landed save keeps its cover), the dashboard default = the engine rules
// Self-contained (DRY_RUN store, local files only): node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const TMP = await fs.mkdtemp(path.join(os.tmpdir(), 'dhiti-blog-ready-'));
process.env.DRY_RUN = '1';
process.env.BLOG_VARIETY_FROM = '2999-01-01'; // these samples use the rules of 2026 posts; test/variety.test.mjs covers the new ones
process.env.LOG_QUIET = '1';
process.env.OUT_DIR = path.join(TMP, 'out');
process.env.SOURCES_DIR = path.join(TMP, 'sources');
delete process.env.RUN_ID;

const store = await import('../src/store.js');
const cl = await import('../src/claims.js');
const sched = await import('../src/schedule.js');
const { checkBlogText, renderFrontmatter } = await import('../src/blogcheck.js');
const { buildMarkdown } = await import('../src/publish/blog.js');
const cli = await import('../src/cli.js');
const { istToUTC, todayIST, addDays, dayName } = await import('../src/util.js');

// ---------------------------------------------------------------------------------------------------------------------
// Fixture: one sourced, derived claim (a worked date), as a writer would hand it in
// ---------------------------------------------------------------------------------------------------------------------

const SRC_URL = 'https://www.example.gov.in/credit-rules';
const SOURCE = 'Credit rules for businesses.\n\nThe last date to claim the credit for an invoice of a financial year is 30 November following the end of that financial year, or the date of the annual return if earlier.\n';
const MARKDOWN = 'For invoices of FY 2025-26, the last date to claim the credit is 30 November 2026.\n';
const FRONTMATTER = { title: 'Invoice credit: what finance teams should know', description: 'What finance teams should know about claiming invoice credit.', imageAlt: 'A finance executive reviewing invoices at a desk' };
const rawClaims = () => [{
  id: ' cutoff ', // stray spaces: the server stores the id trimmed
  kind: 'date',
  claim_text: 'For invoices of FY 2025-26, the last date to claim the credit is 30 November 2026.',
  source_url: SRC_URL,
  source_title: 'Example: Credit rules (Dec 2026)',
  quote: 'The last date to claim the credit for an invoice of a financial year is 30 November following the end of that financial year',
  note: 'worked from the rule, checked by hand', // the server keeps a note only on advice claims
  // keys in writing order; jsonb gives them back as fy, op, date, result
  derived: { steps: [{ op: 'after_fy', fy: '2025-26', date: '30 November', result: '30 November 2026' }] },
}];
const hash = (s) => cl.sha256(s);
const verdicts = (sheet) => sheet.map((r) => ({ id: r.id, claim_hash: r.claim_hash, verdict: 'correct', note: 'checked the quote and the worked date', current: true }));
/** What Postgres hands back: keys in jsonb order (shorter first, then bytewise), through JSON. */
const jsonb = (v) => JSON.parse(JSON.stringify(cl.jsonbOrdered(v)));
const lexer = await cl.markedLexer();
const memSource = async () => {
  const sha = cl.sha256(Buffer.from(SOURCE));
  return { entry: { sha256: sha, text_sha256: sha, fetched_at: '2026-12-01T00:00:00Z', title: 'Credit rules', kind: 'text', url: SRC_URL, text_path: `sources/${sha}/text.txt` }, kind: 'text', text: SOURCE };
};

// ---------------------------------------------------------------------------------------------------------------------
// 3 + 4a: the fact-check hash is the one the server recomputes, first save and every re-check after jsonb
// ---------------------------------------------------------------------------------------------------------------------

test('jsonb key order matches what the live database returned for the stored GST claims', () => {
  // Observed in content_items.body.claims[].derived.steps (3 Dec 2026): jsonb sorts keys by length, then bytewise.
  assert.deepEqual(Object.keys(cl.jsonbOrdered({ op: 1, fy: 1, date: 1, result: 1 })), ['fy', 'op', 'date', 'result']);
  assert.deepEqual(Object.keys(cl.jsonbOrdered({ op: 1, from: 1, months: 1, day: 1, result: 1 })), ['op', 'day', 'from', 'months', 'result']);
  assert.deepEqual(Object.keys(cl.jsonbOrdered({ op: 1, date: 1, from: 1, to: 1 })), ['op', 'to', 'date', 'from']);
  assert.deepEqual(Object.keys(cl.jsonbOrdered({ op: 1, items: [], result: 1 })), ['op', 'items', 'result']);
});

test('old path (the bug): a note on a sourced claim, and jsonb key order, break the fact-check hash', async () => {
  const claims = rawClaims();
  const sheet = claims.map((c) => ({ id: c.id, claim_hash: cl.sha256(cl.claimFingerprint(c)) })); // hashed as written
  const withFc = cl.mergeFactcheck(claims, verdicts(sheet));
  const local = await cl.verifyLedger(withFc, { markdown: MARKDOWN, frontmatter: FRONTMATTER, lexer, getSource: memSource, hash, requireFactcheck: true });
  assert.equal(local.passed, true, local.messages.join(' | '));
  const first = await cl.serverVerifyBlog({ markdown: MARKDOWN, frontmatter: FRONTMATTER, claims: cl.storedClaims(local.claims) }, { lexer, hash, getSource: memSource });
  assert.equal(first.passed, false);
  assert.match(first.messages.join(' '), /different version of this claim/);
  // Without the note the first save passes, but the stored body no longer re-checks after the jsonb round trip.
  const noNote = rawClaims().map(({ note, ...c }) => ({ ...c, id: 'cutoff' }));
  const s2 = noNote.map((c) => ({ id: c.id, claim_hash: cl.sha256(cl.claimFingerprint(c)) }));
  const l2 = await cl.verifyLedger(cl.mergeFactcheck(noNote, verdicts(s2)), { markdown: MARKDOWN, frontmatter: FRONTMATTER, lexer, getSource: memSource, hash, requireFactcheck: true });
  const saved = await cl.serverVerifyBlog({ markdown: MARKDOWN, frontmatter: FRONTMATTER, claims: cl.storedClaims(l2.claims) }, { lexer, hash, getSource: memSource });
  assert.equal(saved.passed, true);
  const again = await cl.serverVerifyBlog(jsonb(saved.body), { lexer, hash, getSource: memSource });
  assert.equal(again.passed, false, 'the jsonb key order changes the claim hash');
});

test('prepareClaims: the sheet, the local check and the server agree, before and after any number of jsonb round trips', async () => {
  const claims = rawClaims();
  const prep = cl.prepareClaims(claims);
  assert.equal(prep.errors.length, 0);
  assert.match(prep.warnings.join(' '), /"note" removed/);
  assert.equal(prep.claims[0].id, 'cutoff');
  assert.equal(prep.claims[0].note, undefined);
  assert.deepEqual(Object.keys(prep.claims[0].derived.steps[0]), ['fy', 'op', 'date', 'result']);
  assert.deepEqual(cl.prepareClaims(prep.claims).claims, prep.claims, 'idempotent');
  // the CLI path: sheet from the raw claims, verdicts merged into the raw claims, verified (prepared inside)
  const sheet = cl.factcheckSheet(claims);
  const withFc = cl.mergeFactcheck(claims, verdicts(sheet));
  const local = await cl.verifyLedger(cl.prepareClaims(withFc).claims, { markdown: MARKDOWN, frontmatter: FRONTMATTER, lexer, getSource: memSource, hash, requireFactcheck: true });
  assert.equal(local.passed, true, local.messages.join(' | '));
  let body = { markdown: MARKDOWN, frontmatter: FRONTMATTER, claims: cl.storedClaims(local.claims) };
  for (let round = 0; round < 3; round++) {
    const r = await cl.serverVerifyBlog(body, { lexer, hash, getSource: memSource });
    assert.equal(r.passed, true, `round ${round}: ${(r.messages || []).join(' | ')}`);
    assert.equal(r.body.claims[0].claim_hash, sheet[0].claim_hash, 'the server hash is the sheet hash');
    body = jsonb(r.body);
  }
  // advice keeps its note (the server stores it), and the note is hashed the same way on both sides
  const advice = cl.prepareClaims([{ id: 'a', kind: 'advice', claim_text: 'We suggest a monthly review.', note: '  a  Dhiti recommendation, not a rule ' }]).claims[0];
  assert.equal(advice.note, 'a Dhiti recommendation, not a rule');
  // numeric keys cannot keep the jsonb order in JavaScript: refused with a clear message
  const bad = cl.prepareClaims([{ id: 'x', kind: 'date', claim_text: 'x y', derived: { steps: [{ op: 'count', 1: 'a' }] } }]);
  assert.match(bad.errors.join(' '), /must be names/);
});

test('check-blog style: verifyClaims reports the dropped note and fails on numeric step keys', async () => {
  const dir = path.join(TMP, 'vc-sources');
  const file = path.join(TMP, 'credit-rules.txt');
  await fs.writeFile(file, SOURCE);
  await cl.recordSource(dir, { url: SRC_URL, buffer: Buffer.from(SOURCE), mime: 'text/plain', origin: 'fetch' });
  const r = await cl.verifyClaims(rawClaims(), { markdown: MARKDOWN, frontmatter: FRONTMATTER, sourcesDir: dir });
  assert.equal(r.passed, true, r.messages.join(' | '));
  assert.match(r.warnings.join(' '), /"note" removed/);
  const bad = rawClaims();
  bad[0].derived.steps[0]['0'] = 'x';
  const rb = await cl.verifyClaims(bad, { markdown: MARKDOWN, frontmatter: FRONTMATTER, sourcesDir: dir });
  assert.equal(rb.passed, false);
  assert.match(rb.messages[0], /keys inside derived.steps must be names/);
});

// ---------------------------------------------------------------------------------------------------------------------
// A verified blog in the DRY_RUN mirror (the mirror stores bodies in jsonb key order, like the live database)
// ---------------------------------------------------------------------------------------------------------------------

let sourceSha = null;
async function seedSource() {
  if (sourceSha) return sourceSha;
  const file = path.join(TMP, 'credit-rules.txt');
  await fs.writeFile(file, SOURCE);
  const meta = await store.seedSource(SRC_URL, file, 'text/plain');
  await cl.recordSource(process.env.SOURCES_DIR, { url: SRC_URL, buffer: Buffer.from(SOURCE), mime: 'text/plain', origin: 'server', server: meta });
  sourceSha = meta.sha256;
  return sourceSha;
}
async function verifiedBody(slug) {
  await seedSource();
  const claims = rawClaims();
  const withFc = cl.mergeFactcheck(claims, verdicts(cl.factcheckSheet(claims)));
  const ledger = await cl.verifyClaims(withFc, { markdown: MARKDOWN, frontmatter: FRONTMATTER, requireFactcheck: true });
  assert.equal(ledger.passed, true, ledger.messages.join(' | '));
  return { slug, frontmatter: { ...FRONTMATTER, category: 'Operations', image: `${slug}.webp`, order: 90, date: '2026-12-09' }, markdown: MARKDOWN, claims: cl.storedClaims(ledger.claims), cover_stock: { id: 1 } };
}
let topicId = null;
async function topic() {
  if (topicId) return topicId;
  const [t] = await store.insertTopics([{ week_start: '2026-11-30', title: 'Invoice credit', primary_keyword: 'invoice credit', category: 'Operations', planned_publish_date: '2026-11-30', priority: 1 }]);
  topicId = t.id;
  return topicId;
}
async function newTopic(planned) {
  const [t] = await store.insertTopics([{ week_start: '2026-11-30', title: 'Own topic', primary_keyword: 'invoice credit', category: 'Operations', planned_publish_date: planned, priority: 2 }]);
  return t.id;
}
async function pendingBlog(slug, scheduledFor, topicOf = null) {
  return store.insertItem({ type: 'blog', topic_id: topicOf ?? (await topic()), title: `Blog ${slug}`, status: 'pending_review', body: await verifiedBody(slug), version: 1, scheduled_for: scheduledFor });
}
/** Makes every re-check fail from now on: the server's copy of the source is gone (as for an old, broken fact list). */
async function hideSource() {
  const root = path.join(process.env.OUT_DIR);
  const hits = [];
  const walk = async (d) => {
    for (const e of await fs.readdir(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) (e.name === sourceSha ? hits.push(f) : await walk(f));
    }
  };
  await walk(root);
  assert.ok(hits.length, 'seeded source found');
  for (const h of hits) await fs.rename(h, `${h}.gone`);
  return async () => {
    for (const h of hits) await fs.rename(`${h}.gone`, h);
  };
}

test('the DRY_RUN mirror stores bodies in jsonb order, and a stored blog still re-checks (no hash drift)', async () => {
  const item = await pendingBlog('credit-roundtrip', istToUTC(addDays(todayIST(), 30)));
  assert.deepEqual(Object.keys(item.body.claims[0].derived.steps[0]), ['fy', 'op', 'date', 'result']);
  assert.ok(await store.verifyBlog(item.body).then((r) => r.passed), 'the stored body re-checks on the server');
  // a status flip that re-checks the stored body works (it failed for the GST blog)
  await store.updateItem(item.id, { status: 'changes_requested' });
  const back = await store.updateItem(item.id, { status: 'pending_review' });
  assert.equal(back.status, 'pending_review');
});

// ---------------------------------------------------------------------------------------------------------------------
// 4b: a failed save always puts the item back, never leaves it in 'generating'
// ---------------------------------------------------------------------------------------------------------------------

test('a failed revision goes back to Review as it was, without re-checking the old version (server v2.10.0)', async () => {
  const item = await pendingBlog('credit-restore', istToUTC(addDays(todayIST(), 30)));
  const stamp = item.body.claims_check.server;
  assert.ok(stamp?.passed);
  // openItem: into 'generating' with the same content and the working mark -> the server keeps its stamp
  const gen = await store.updateItem(item.id, { status: 'generating', body: { ...item.body, generating: { run_id: null, started_at: new Date().toISOString(), prev_status: 'pending_review' } } });
  assert.deepEqual(gen.body.claims_check.server, stamp, 'stamp kept through generating');
  const restoreSource = await hideSource(); // any re-check would now fail
  try {
    const status = await cli.restoreRevision(gen, { prevStatus: 'pending_review', body: item.body, error: 'revision v2 failed: test' });
    assert.equal(status, 'pending_review');
    const now = await store.getItem(item.id);
    assert.equal(now.status, 'pending_review');
    assert.equal(now.body.generating, undefined);
    assert.deepEqual(now.body.claims_check.server, stamp);
    assert.equal(now.body.markdown, MARKDOWN);
  } finally {
    await restoreSource();
  }
});

test('changed content in generating is never restored unchecked; an older server path ends in changes_requested, not generating', async () => {
  const item = await pendingBlog('credit-changed', istToUTC(addDays(todayIST(), 31)));
  const changed = { ...item.body, markdown: `${MARKDOWN}\nOne more line.\n`, generating: { prev_status: 'pending_review' } };
  const gen = await store.updateItem(item.id, { status: 'generating', body: changed });
  assert.equal(gen.body.claims_check?.server, undefined, 'a body with new content loses the stamp');
  const restoreSource = await hideSource();
  try {
    const status = await cli.restoreRevision(gen, { prevStatus: 'pending_review', body: gen.body, error: 'revision v2 failed: test' });
    assert.equal(status, 'changes_requested');
    const now = await store.getItem(item.id);
    assert.equal(now.status, 'changes_requested');
    assert.equal(now.body.claims_check?.server, undefined, 'never stamped without a check');
    assert.match(now.error, /next revisions run saves it again/);
  } finally {
    await restoreSource();
  }
  // a 409 (someone else finished it) is never overwritten
  await assert.rejects(cli.restoreRevision({ ...gen, id: item.id }, { prevStatus: 'pending_review', body: gen.body, error: 'x' }), (e) => e.status === 409);
});

test('failItem: previous asset rows and status come back after a late failure', async () => {
  const item = await pendingBlog('credit-assets', istToUTC(addDays(todayIST(), 32)));
  const old = await store.insertAsset({ content_item_id: item.id, kind: 'blog_cover', storage_path: `items/${item.id}/v1/cover.webp`, mime: 'image/webp', width: 1600, height: 900, position: 0, meta: { stock: [] } });
  const full = await store.getItem(item.id);
  await store.updateItem(item.id, { status: 'generating', body: { ...full.body, generating: { prev_status: 'pending_review' } } });
  // the run swapped the cover rows, then the final save failed
  const added = await store.insertAsset({ content_item_id: item.id, kind: 'blog_cover', storage_path: `items/${item.id}/v2/cover.webp`, mime: 'image/webp', width: 1600, height: 900, position: 0, meta: { stock: [] } });
  await store.deleteAssets(item.id, { ids: [old.id] });
  const ctx = { item: full, isNew: false, version: 2, prevStatus: 'pending_review', prevBody: full.body, prevAssets: full.assets, newAssetRows: [added] };
  await cli.failItem(ctx, new Error('claims check failed on the server'));
  const now = await store.getItem(item.id);
  assert.equal(now.status, 'pending_review');
  assert.deepEqual(now.assets.map((a) => a.storage_path), [`items/${item.id}/v1/cover.webp`]);
  assert.match(now.error, /revision v2 failed/);
});

test('save-blog pre-check: the server refusal is reported before anything is written', async () => {
  const body = await verifiedBody('credit-preflight');
  await cli.serverPreflight(body); // passes
  const broken = { ...body, markdown: 'For invoices of FY 2025-26, the last date to claim the credit is 31 December 2026.\n' };
  await assert.rejects(cli.serverPreflight(broken), /nothing was changed/);
});

// ---------------------------------------------------------------------------------------------------------------------
// 1: go-live slots
// ---------------------------------------------------------------------------------------------------------------------

const SETTINGS = { publish_days: ['Monday', 'Wednesday', 'Friday'], blogs_per_week: 3 };
const blog = (id, status, scheduledFor, extra = {}) => ({ id, type: 'blog', title: id, status, scheduled_for: scheduledFor, ...extra });

test('slot: the GST case (planned 30 Nov, revised 3 Dec) moves to the next free publish day, never tomorrow by default', () => {
  const now = new Date('2026-12-03T10:02:00Z'); // Thursday 15:32 IST
  const others = [
    blog('dgca', 'published', '2026-12-03T12:12:25Z', { published_at: '2026-12-03T12:33:00Z' }),
    blog('hotel-flash', 'approved', istToUTC('2026-12-04')),
    blog('travel-crm', 'approved', istToUTC('2026-12-07')),
    blog('gst', 'pending_review', istToUTC('2026-11-30')),
  ];
  const p = sched.planBlogSlot({ planned: '2026-11-30', others, selfId: 'gst', settings: SETTINGS, now });
  assert.equal(p.date, '2026-12-09'); // Fri 4 and Mon 7 are taken; Wed 9 is free
  assert.equal(p.scheduled_for, '2026-12-09T04:30:00.000Z');
  assert.equal(p.moved, true);
  assert.match(p.reason, /past/);
});

test('slot: kept when safe; lead time, one a day, weekly cap and the settings days', () => {
  const now = new Date('2026-12-07T03:00:00Z'); // Monday 08:30 IST
  // planned today 10:00 IST is only 1.5 h away -> next publish day
  assert.equal(sched.planBlogSlot({ planned: '2026-12-07', settings: SETTINGS, now }).date, '2026-12-09');
  assert.equal(sched.planBlogSlot({ planned: '2026-12-07', settings: SETTINGS, now, leadHours: 1 }).date, '2026-12-07');
  // a free future day is kept, even off the publish days (the planner chose it)
  const kept = sched.planBlogSlot({ planned: '2026-12-10', settings: SETTINGS, now });
  assert.deepEqual([kept.date, kept.moved], ['2026-12-10', false]);
  // a day another blog holds (pending, changes requested, approved, published) is never shared
  for (const st of ['pending_review', 'changes_requested', 'approved', 'published']) {
    assert.equal(sched.planBlogSlot({ planned: '2026-12-09', others: [blog('o', st, istToUTC('2026-12-09'), { published_at: st === 'published' ? istToUTC('2026-12-09') : null })], settings: SETTINGS, now }).date, '2026-12-11', st);
  }
  // rejected / failed / generating do not hold a day; the item itself never blocks its own day
  assert.equal(sched.planBlogSlot({ planned: '2026-12-09', others: [blog('r', 'rejected', istToUTC('2026-12-09')), blog('me', 'pending_review', istToUTC('2026-12-09'))], selfId: 'me', settings: SETTINGS, now }).date, '2026-12-09');
  // weekly cap: three blogs already in the week of 7 Dec -> the next week
  const full = [blog('a', 'approved', istToUTC('2026-12-08')), blog('b', 'approved', istToUTC('2026-12-09')), blog('c', 'published', null, { published_at: istToUTC('2026-12-10') })];
  assert.equal(sched.planBlogSlot({ planned: '2026-12-11', others: full, settings: SETTINGS, now }).date, '2026-12-14');
  assert.equal(sched.planBlogSlot({ planned: '2026-12-11', others: full, settings: { ...SETTINGS, blogs_per_week: 4 }, now }).date, '2026-12-11');
  // settings.publish_days is honoured; no planned date -> next publish day
  assert.equal(sched.planBlogSlot({ planned: '2026-12-01', settings: { publish_days: ['Tuesday', 'Thursday'] }, now }).date, '2026-12-08');
  assert.equal(sched.planBlogSlot({ planned: null, settings: SETTINGS, now }).date, '2026-12-09');
  assert.equal(sched.slotIsStale({ scheduled_for: null }, { now }), true);
  assert.equal(sched.slotIsStale({ scheduled_for: istToUTC('2026-12-09') }, { now }), false);
});

test('reslot --pending: past and clashing blogs in Review get the next free slots; good ones keep theirs; topic follows', async () => {
  const today = todayIST();
  const pubDays = [];
  for (let i = 1; pubDays.length < 6; i++) if (['Monday', 'Wednesday', 'Friday'].includes(dayName(addDays(today, i)))) pubDays.push(addDays(today, i));
  // A: in Review with a past date; B: in Review, its future day is fine; C: approved on the first publish day
  const aTopic = await newTopic(addDays(today, -3));
  const a = await pendingBlog('reslot-a', istToUTC(addDays(today, -3)), aTopic);
  const b = await pendingBlog('reslot-b', istToUTC(pubDays[1]));
  await store.insertItem({ type: 'blog', topic_id: await topic(), title: 'Approved C', status: 'approved', body: { slug: 'reslot-c' }, version: 1, scheduled_for: istToUTC(pubDays[0]) });
  // (when today is a publish day whose 10:00 IST is still ahead, it is held too, so the result never depends on the hour)
  if (['Monday', 'Wednesday', 'Friday'].includes(dayName(today))) await store.insertItem({ type: 'blog', topic_id: await topic(), title: 'Approved D', status: 'approved', body: { slug: 'reslot-d' }, version: 1, scheduled_for: istToUTC(today) });
  const out = [];
  const write = process.stdout.write;
  process.stdout.write = (x, ...rest) => (typeof x === 'string' ? (out.push(x), true) : write.call(process.stdout, x, ...rest));
  let code;
  try {
    code = await cli.main(['reslot', '--pending']);
  } finally {
    process.stdout.write = write;
  }
  assert.equal(code, 0, out.join(''));
  const res = JSON.parse(out.join(''));
  const ra = res.items.find((i) => i.id === a.id);
  const rb = res.items.find((i) => i.id === b.id);
  assert.equal(rb.moved, false, 'a good slot is kept');
  assert.equal(ra.moved, true);
  // first publish day taken by C, second by B -> A goes to the third (the other test blogs hold days 30+ ahead; two of
  // them share a day, so the later one moves too)
  assert.equal(res.moved, 2);
  assert.equal(ra.date, pubDays[2]);
  assert.equal((await store.getItem(a.id)).scheduled_for, istToUTC(pubDays[2]));
  assert.equal((await store.getTopic(aTopic)).planned_publish_date, pubDays[2]);
  assert.equal((await store.getItem(a.id)).status, 'pending_review', 'only the time changes');
});

// ---------------------------------------------------------------------------------------------------------------------
// 2: seo_title
// ---------------------------------------------------------------------------------------------------------------------

function post({ title, seo, description = 'How finance teams can keep invoice credit claims clean every month with a short routine, the right owners and simple checks.' }) {
  const para = (n) => `Paragraph ${n} explains a practical routine for the finance team in plain words. The team keeps one shared log, checks it every week, and writes down who owns each open item so nothing is lost between people and months. Small habits like this keep the month-end calm and make audits short and predictable for everyone involved in the work.`;
  const sections = Array.from({ length: 8 }, (_, i) => `## Section ${i + 1} of the routine\n\n${para(i * 3 + 1)}\n\n${para(i * 3 + 2)}\n\n${para(i * 3 + 3)}\n`);
  return `---\ntitle: ${JSON.stringify(title)}\n${seo ? `seo_title: ${JSON.stringify(seo)}\n` : ''}description: ${JSON.stringify(description)}\ncategory: "Operations"\nimage: "invoice-credit-routine.webp"\nimageAlt: "A finance executive reviewing invoices at a desk in a bright office"\norder: 90\ndate: "2026-12-09"\n---\n\nThe month closes and **one shared log keeps every invoice credit claim on track.** See the [official guidance](https://www.example.gov.in/credit-rules) and the [rule text](https://www.example.gov.in/rules).\n\n${sections.join('\n')}`;
}
const LONG = 'Input tax credit on air tickets: how TMCs stop their clients losing it'; // 69 + " | Dhiti" > 65

test('seo_title: required before Review when the page title would be too long; kept through save and publish', async () => {
  const strictNo = await checkBlogText(post({ title: LONG }), { slug: 'invoice-credit-routine', strictPageTitle: true });
  assert.equal(strictNo.passed, false);
  assert.match(strictNo.messages.join(' '), /add seo_title/);
  const siteRule = await checkBlogText(post({ title: LONG }), { slug: 'invoice-credit-routine' });
  assert.equal(siteRule.messages.some((m) => /seo_title/.test(m)), false, 'the publisher keeps the site rule (warning)');
  assert.ok(siteRule.warnings.some((w) => /seo_title/.test(w)));

  const seo = 'Air ticket input tax credit: a guide for TMCs';
  const ok = await checkBlogText(post({ title: LONG, seo }), { slug: 'invoice-credit-routine', strictPageTitle: true });
  assert.equal(ok.passed, true, ok.messages.join(' | '));
  assert.equal(ok.frontmatter.seo_title, seo, 'seo_title is part of the saved frontmatter');
  const md = buildMarkdown({ slug: 'invoice-credit-routine', frontmatter: ok.frontmatter, markdown: ok.markdown }, { date: '2026-12-09', order: 90 });
  assert.match(md, new RegExp(`^---\\ntitle: ${JSON.stringify(LONG).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\nseo_title: ${JSON.stringify(seo)}\\n`));
  assert.match(renderFrontmatter(ok.frontmatter), /seo_title:/);
  // the published file re-checks (as the publisher does) with the same page title
  const again = await checkBlogText(md, { slug: 'invoice-credit-routine' });
  assert.equal(again.frontmatter.seo_title, seo);

  // a short title needs no seo_title
  assert.equal((await checkBlogText(post({ title: 'Invoice credit: a monthly routine for finance' }), { slug: 'invoice-credit-routine', strictPageTitle: true })).passed, true);
  // seo_title adds no new facts: a number the title and description do not carry is refused
  const extra = await checkBlogText(post({ title: LONG, seo: 'Air ticket ITC: 5 checks every TMC needs now' }), { slug: 'invoice-credit-routine', strictPageTitle: true });
  assert.match(extra.messages.join(' '), /seo_title has "5"/);
  // too long a seo_title is still refused
  const tooLong = await checkBlogText(post({ title: LONG, seo: 'Air ticket input tax credit for TMCs and their corporate clients' }), { slug: 'invoice-credit-routine', strictPageTitle: true });
  assert.match(tooLong.messages.join(' '), /seo_title must make it 30-65/);
});

async function runCli(argv) {
  const out = [];
  const write = process.stdout.write;
  // The CLI prints one JSON string; the test runner's own (binary) reports pass through untouched.
  process.stdout.write = (x, ...rest) => (typeof x === 'string' ? (out.push(x), true) : write.call(process.stdout, x, ...rest));
  let code;
  try {
    code = await cli.main(argv);
  } finally {
    process.stdout.write = write;
  }
  return { code, json: JSON.parse(out.join('')) };
}

test('save-blog end to end: fact-check sheet -> save (slot moved, seo_title kept) -> revision; a server refusal changes nothing', async () => {
  const { default: sharp } = await import('sharp');
  await seedSource();
  const dir = path.join(TMP, 'e2e');
  await fs.mkdir(dir, { recursive: true });
  const words = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel'];
  // The free download every new post needs (blog-writing.md section 11), built from the post's own routine.
  const LEAD = 'lead_magnet:\n  title: "Shared log routine checklist"\n  type: "checklist"\n  items:\n    - "Keep one shared log for the routine."\n    - "Check the shared log every week."\n    - "Write down who owns each open item."\n    - "Keep the month-end calm with small habits."\n';
  const para = (w) => `The team keeps one shared log for the ${w} routine, checks it every week, and writes down who owns each open item so nothing is lost between people and months. Small habits like this keep the month-end calm and make audits short and predictable for everyone involved in the work.`; // about 1,300 words in all (the house length, 1,200 to 1,500)
  // The 10/10 standard (standard.js): the snippet answer, the keyword in an H2, 2 internal links, meta.json, review.json.
  const SNIPPET = 'Air ticket input tax credit stays safe when one person keeps a shared log of every airline invoice, checks it every week against the client list, writes down who owns each open item, and follows up until the record is complete, so the finance team never loses track of a claim.';
  const heading = (w, i) => (i === 0 ? 'Keep air ticket input tax credit in one shared log' : `The ${w} part of the routine`);
  const md = `---\ntitle: ${JSON.stringify(LONG)}\nseo_title: "Air ticket input tax credit: a guide for TMCs"\ndescription: "How TMC finance teams keep air ticket input tax credit claims clean every month with a short routine, the right owners and simple weekly checks."\ncategory: "Operations"\nimage: "invoice-credit-e2e.webp"\nimageAlt: "A finance executive reviewing invoices at a desk in a bright office"\norder: 91\ndate: "2026-11-30"\n${LEAD}---\n\n${MARKDOWN.trim()} **One shared log keeps every claim on track.** Read the [official guidance](${SRC_URL}), the [summary page](https://www.example.gov.in/summary), our [rate parity guide](../hotel-rate-parity/) and our [debit memo guide](../agency-debit-memos/).\n\n${SNIPPET}\n\n${words.map((w, i) => `## ${heading(w, i)}\n\n${para(w)}\n\n${para(`${w} review`)}\n\n${para(`${w} follow-up`)}\n`).join('\n')}`;
  const mdFile = path.join(dir, 'invoice-credit-e2e.md');
  await fs.writeFile(mdFile, md);
  await fs.writeFile(path.join(dir, 'claims.json'), JSON.stringify(rawClaims()));
  const sheet = await runCli(['factcheck-sheet', '--claims', path.join(dir, 'claims.json'), '--out', path.join(dir, 'sheet.json')]);
  assert.equal(sheet.code, 0);
  assert.match(sheet.json.warnings.join(' '), /"note" removed/);
  const rows = JSON.parse(await fs.readFile(path.join(dir, 'sheet.json'), 'utf8'));
  await fs.writeFile(path.join(dir, 'fc.json'), JSON.stringify(rows.map((r) => ({ ...r, verdict: 'correct', note: 'checked the quote and the worked date', current: true }))));
  await sharp({ create: { width: 4200, height: 2400, channels: 3, background: '#887766' } }).jpeg().toFile(path.join(dir, 'cover.jpg'));
  await fs.writeFile(path.join(dir, 'stock.json'), JSON.stringify({ id: 123, title: 'Desk', url_preview: 'https://img.example.com/x.jpg', premium: true }));
  const option = (id) => ({ id, title: `Option ${id}`, url_preview: `https://img.example.com/${id}.jpg`, premium: true, width: 6000, height: 4000 });
  await fs.writeFile(path.join(dir, 'options.json'), JSON.stringify([option(456), option(123), option(789)]));
  const tid = await newTopic('2026-11-30'); // planned in the past, like the GST blog
  await fs.writeFile(path.join(dir, 'meta.json'), JSON.stringify({ primary_keyword: 'air ticket input tax credit', snippet: SNIPPET, market: 'international' }));
  const rs = await runCli(['review-sheet', '--md', mdFile, '--meta', path.join(dir, 'meta.json'), '--out', path.join(dir, 'review.json')]);
  assert.equal(rs.code, 0, JSON.stringify(rs.json));
  const review = JSON.parse(await fs.readFile(path.join(dir, 'review.json'), 'utf8'));
  const scored = (score) => ({ ...review, target_market: 'Finance teams at UK and UAE TMCs', missed_insight: 'Most guides list the rules, but the credit is lost in the hand-off between the booking and finance teams.', benchmark: { keyword: 'air ticket input tax credit', results: [1, 2, 3, 4, 5].map((n) => ({ url: `https://example.com/r${n}`, title: `Result ${n}` })), gaps: ['No result names one owner for the log.', 'No result gives a weekly check.'] }, scores: review.scores.map((c, i) => ({ ...c, score: i === 2 ? score : 10, reason: 'Specific and complete for this line.' })) });
  await fs.writeFile(path.join(dir, 'review.json'), JSON.stringify(scored(10)));
  const args = ['save-blog', '--topic', tid, '--md', mdFile, '--claims', path.join(dir, 'claims.json'), '--factcheck', path.join(dir, 'fc.json'), '--review', path.join(dir, 'review.json'), '--meta', path.join(dir, 'meta.json'), '--cover', path.join(dir, 'cover.jpg'), '--stock', path.join(dir, 'stock.json'), '--cover-options', path.join(dir, 'options.json')];
  // Covers: 3 premium options with the chosen one among them, before anything else is checked.
  const optArgs = (file) => args.map((x) => (x === path.join(dir, 'options.json') ? file : x));
  await fs.writeFile(path.join(dir, 'two.json'), JSON.stringify([option(123), option(456)]));
  await fs.writeFile(path.join(dir, 'free.json'), JSON.stringify([option(123), option(456), { ...option(789), premium: false }]));
  await fs.writeFile(path.join(dir, 'other.json'), JSON.stringify([option(1), option(2), option(3)]));
  assert.match((await runCli(optArgs(path.join(dir, 'two.json')))).json.error, /has 2 option\(s\); shortlist exactly 3/);
  assert.match((await runCli(optArgs(path.join(dir, 'free.json')))).json.error, /cover option 3 \(789\) is not premium stock/);
  assert.match((await runCli(optArgs(path.join(dir, 'other.json')))).json.error, /chosen cover \(123\) is not one of the --cover-options/);
  // The draft was date-checked for 30 Nov, but the go-live day moved: refused before anything is written.
  const s0 = await runCli(args);
  assert.equal(s0.code, 1);
  assert.match(s0.json.error, /Redo the date check .* set date: "\d{4}-\d{2}-\d{2}"/);
  assert.equal(s0.json.details.draft_date, '2026-11-30');
  assert.equal((await store.listItems({ type: 'blog' }, { limit: 500 })).some((i) => i.title === LONG), false, 'nothing saved');
  // `slot` prints the go-live day first; the writer date-checks the post for it and sets it as `date`.
  const sl = await runCli(['slot', '--topic', tid]);
  assert.equal(sl.code, 0, JSON.stringify(sl.json));
  assert.equal(sl.json.date, s0.json.details.slot.date);
  assert.equal(sl.json.moved, true);
  // A new post without its lead magnet is refused before anything is written (strictLeadMagnet).
  await fs.writeFile(mdFile, md.replace('date: "2026-11-30"', `date: "${sl.json.date}"`).replace(LEAD, ''));
  const sNoLead = await runCli(args);
  assert.equal(sNoLead.code, 1);
  assert.match(sNoLead.json.error, /no lead_magnet: every new post needs one free download/);
  await fs.writeFile(mdFile, md.replace('date: "2026-11-30"', `date: "${sl.json.date}"`));
  // The 10/10 standard: no review, or one line under 9, and nothing is saved.
  const sNoReview = await runCli(args.filter((a, i) => a !== '--review' && args[i - 1] !== '--review'));
  assert.equal(sNoReview.code, 1);
  assert.match(sNoReview.json.error, /--review is required|review\.json/);
  await fs.writeFile(path.join(dir, 'review.json'), JSON.stringify(scored(8)));
  const sLow = await runCli(args);
  assert.equal(sLow.code, 1);
  assert.match(sLow.json.error, /"Insight" scored 8; every line must score 9 or 10/);
  await fs.writeFile(path.join(dir, 'review.json'), JSON.stringify(scored(10)));
  const s1 = await runCli(args);
  assert.equal(s1.code, 0, JSON.stringify(s1.json));
  assert.equal(s1.json.slot.date, sl.json.date);
  assert.ok(s1.json.date_warnings.some((w) => /30 November 2026/.test(w)), 'dated lines before the go-live day are listed');
  assert.equal(s1.json.status, 'pending_review');
  assert.equal(s1.json.server_check.passed, true);
  assert.equal(s1.json.slot.moved, true);
  const saved = await store.getItem(s1.json.id);
  assert.equal(saved.body.frontmatter.seo_title, 'Air ticket input tax credit: a guide for TMCs');
  assert.deepEqual([saved.body.review.average, saved.body.review.scores.length, saved.body.meta.market, saved.body.meta.snippet], [10, 10, 'international', SNIPPET]);
  assert.deepEqual(saved.body.cover_options.map((o) => [o.id, o.chosen]), [['123', true], ['456', false], ['789', false]], 'the chosen cover first, then the other two');
  assert.deepEqual(saved.body.frontmatter.lead_magnet, { title: 'Shared log routine checklist', type: 'checklist', items: ['Keep one shared log for the routine.', 'Check the shared log every week.', 'Write down who owns each open item.', 'Keep the month-end calm with small habits.'] });
  assert.equal(saved.body.frontmatter.date, s1.json.slot.date);
  assert.equal((await store.getTopic(tid)).planned_publish_date, s1.json.slot.date);
  assert.ok(Date.parse(saved.scheduled_for) > Date.now() + 2 * 3600e3, 'never in the past');
  assert.ok(['Monday', 'Wednesday', 'Friday'].includes(dayName(s1.json.slot.date)));
  const holders = (await store.listItems({ type: 'blog' }, { limit: 500 })).filter((i) => i.id !== saved.id && sched.SLOT_STATUSES.includes(i.status));
  assert.ok(!holders.some((i) => sched.slotDateOf(i) === s1.json.slot.date), 'nobody else holds that day');
  // a revision keeps its (good) slot and re-checks on the server from the stored (jsonb-ordered) state
  const s2 = await runCli([...args, '--item', s1.json.id]);
  assert.equal(s2.code, 0, JSON.stringify(s2.json));
  assert.deepEqual([s2.json.version, s2.json.slot.moved, s2.json.scheduled_for], [2, false, saved.scheduled_for]);
  // the server refuses the next revision (its copy of a source is gone): the item stays exactly as it was
  const restoreSource = await hideSource();
  try {
    const s3 = await runCli([...args, '--item', s1.json.id]);
    assert.equal(s3.code, 1);
    assert.match(s3.json.error, /nothing was changed/);
  } finally {
    await restoreSource();
  }
  const after = await store.getItem(s1.json.id);
  assert.deepEqual([after.status, after.version, after.body.generating], ['pending_review', 2, undefined]);
  assert.deepEqual(after.assets.map((a) => a.storage_path), [`items/${s1.json.id}/v2/cover.webp`]);
});

// ---------------------------------------------------------------------------------------------------------------------
// Review fixes: a lost answer after a landed save, a failed cover restore, the Review audit, the dashboard default
// ---------------------------------------------------------------------------------------------------------------------

test('failItem: when the final save landed on the server but its answer was lost, the new body and new cover stay', async () => {
  const item = await pendingBlog('credit-landed', istToUTC(addDays(todayIST(), 33)));
  const old = await store.insertAsset({ content_item_id: item.id, kind: 'blog_cover', storage_path: `items/${item.id}/v1/cover.webp`, mime: 'image/webp', width: 1600, height: 900, position: 0, meta: { stock: [] } });
  const full = await store.getItem(item.id);
  await store.updateItem(item.id, { status: 'generating', body: { ...full.body, generating: { prev_status: 'pending_review' } } });
  const added = await store.insertAsset({ content_item_id: item.id, kind: 'blog_cover', storage_path: `items/${item.id}/v2/cover.webp`, mime: 'image/webp', width: 1600, height: 900, position: 0, meta: { stock: [] } });
  await store.deleteAssets(item.id, { ids: [old.id] });
  // the final update_item commits on the server ...
  const newBody = { ...(await verifiedBody('credit-landed')), owner_note: 'version 2' };
  await store.updateItem(item.id, { status: 'pending_review', body: newBody, version: 2 });
  // ... but the client saw a network error (status 0, not retried)
  const lost = Object.assign(new Error('fetch failed'), { status: 0 });
  const ctx = { item: full, isNew: false, version: 2, prevStatus: 'pending_review', prevBody: full.body, prevAssets: full.assets, newAssetRows: [added] };
  await cli.failItem(ctx, lost);
  const now = await store.getItem(item.id);
  assert.equal(now.status, 'pending_review');
  assert.equal(now.version, 2);
  assert.equal(now.body.owner_note, 'version 2', 'the new text stays');
  assert.deepEqual(now.assets.map((a) => a.storage_path), [`items/${item.id}/v2/cover.webp`], 'with its own new cover');
  assert.equal(ctx.saveLanded, true);
  assert.equal(ctx.restoredStatus, undefined);
});

test('failItem: a cover that cannot be put back never leaves the item in generating', async () => {
  const item = await pendingBlog('credit-assetfail', istToUTC(addDays(todayIST(), 34)));
  const old = await store.insertAsset({ content_item_id: item.id, kind: 'blog_cover', storage_path: `items/${item.id}/v1/cover.webp`, mime: 'image/webp', width: 1600, height: 900, position: 0, meta: { stock: [] } });
  const full = await store.getItem(item.id);
  await store.updateItem(item.id, { status: 'generating', body: { ...full.body, generating: { prev_status: 'pending_review' } } });
  const added = await store.insertAsset({ content_item_id: item.id, kind: 'blog_cover', storage_path: `items/${item.id}/v2/cover.webp`, mime: 'image/webp', width: 1600, height: 900, position: 0, meta: { stock: [] } });
  await store.deleteAssets(item.id, { ids: [old.id] });
  // the second previous row is refused by the server (no mime): the first one inserted is removed again
  const prevAssets = [...full.assets, { ...full.assets[0], storage_path: `items/${item.id}/v1/extra.webp`, mime: '' }];
  const ctx = { item: full, isNew: false, version: 2, prevStatus: 'pending_review', prevBody: full.body, prevAssets, newAssetRows: [added] };
  await cli.failItem(ctx, new Error('claims check failed on the server'));
  const now = await store.getItem(item.id);
  assert.equal(now.status, 'pending_review', 'status and content are back first');
  assert.equal(now.body.generating, undefined);
  assert.match(ctx.assetRestoreError, /mime/);
  assert.deepEqual(now.assets.map((a) => a.storage_path), [`items/${item.id}/v2/cover.webp`], 'no half set of rows');
});

test('blogReadiness: a blog written for another day, or with a page title that drops " | Dhiti", needs a re-save', () => {
  const fm = { title: LONG, description: 'd', date: '2026-11-30' };
  const r = sched.blogReadiness({ body: { frontmatter: fm, markdown: 'For 2025-26 the cut-off fell on 30 November 2026.' } }, '2026-12-09');
  assert.equal(r.problems.length, 2);
  assert.match(r.problems[0], /date-checked for 2026-11-30 but goes live 2026-12-09/);
  assert.match(r.problems[1], /add seo_title/);
  assert.ok(r.date_warnings.some((w) => /30 November 2026/.test(w)));
  const ok = sched.blogReadiness({ body: { frontmatter: { ...fm, seo_title: 'Air ticket input tax credit: a guide for TMCs', date: '2026-12-09' }, markdown: 'x' } }, '2026-12-09');
  assert.deepEqual(ok.problems, []);
});

test('reslot audit: blogs in Review that are not safe to approve as they are are listed in needs_resave, with their creatives', async () => {
  const today = todayIST();
  let day = addDays(today, 60);
  while (dayName(day) !== 'Wednesday') day = addDays(day, 1);
  const body = await verifiedBody('credit-audit');
  body.frontmatter = { ...body.frontmatter, title: LONG }; // 70 chars, no seo_title; written for 2026-12-09
  const b = await store.insertItem({ type: 'blog', topic_id: await topic(), title: LONG, status: 'pending_review', body, version: 1, scheduled_for: istToUTC(day) });
  await store.insertItem({ type: 'graphic', topic_id: await topic(), parent_id: b.id, title: 'Graphic', status: 'changes_requested', body: { headline: 'Claim it before 30 November 2026' }, version: 1 });
  const res = await runCli(['reslot', '--item', b.id, '--dry-run']);
  assert.equal(res.code, 0, JSON.stringify(res.json));
  assert.equal(res.json.items[0].moved, false, 'its day is fine');
  const flagged = res.json.needs_resave.find((x) => x.id === b.id);
  assert.ok(flagged, 'listed');
  assert.equal(flagged.date, day);
  assert.ok(flagged.problems.some((p) => p.includes(`date-checked for 2026-12-09 but goes live ${day}`)));
  assert.ok(flagged.problems.some((p) => /add seo_title/.test(p)));
  assert.equal(flagged.creatives.length, 1);
  assert.ok(flagged.creatives[0].date_warnings.some((w) => /30 November 2026/.test(w)));
});

test('dashboard default slot (lib/slots.js) follows the engine rules: never a held day, never over the weekly cap', async () => {
  const dash = await import('../../dashboard/src/lib/slots.js');
  // parity with schedule.js planBlogSlot over many cases
  const settingsList = [SETTINGS, { publish_days: ['Tuesday', 'Thursday'], blogs_per_week: 2 }, {}];
  const statuses = ['pending_review', 'approved', 'published', 'changes_requested', 'rejected'];
  let n = 0;
  for (let k = 0; k < 300; k++) {
    const now = new Date(Date.UTC(2026, 11, 1 + (k % 20), (k * 7) % 24, (k * 13) % 60));
    const base = toIST(now);
    const others = Array.from({ length: k % 6 }, (_, i) => {
      const st = statuses[(k + i) % statuses.length];
      const d = addDays(base, ((k * (i + 3)) % 14) - 2);
      return blog(`o${i}`, st, istToUTC(d), st === 'published' ? { published_at: istToUTC(d) } : {});
    });
    const planned = k % 7 === 0 ? null : addDays(base, (k % 11) - 4);
    const settings = settingsList[k % settingsList.length];
    const eng = sched.planBlogSlot({ planned, others, selfId: 'me', settings, now, leadHours: dash.LEAD_MIN / 60 });
    const ui = dash.planBlogSlot({ planned, others, selfId: 'me', settings, now });
    assert.deepEqual([ui.date, ui.scheduled_for, ui.moved], [eng.date, eng.scheduled_for, eng.moved], `case ${k}`);
    n++;
  }
  assert.equal(n, 300);
  // The reviewer's case: Mon/Wed/Fri; blog A's slot was Mon 7 Dec 10:00; B waits for Wed 9 Dec; the owner approves A
  // on Tue 8 Dec before the daily reslot. The old default (tomorrow 10:00) put A on 9 Dec with B.
  const now = new Date('2026-12-08T03:00:00Z'); // Tue 08:30 IST
  const a = blog('a', 'pending_review', istToUTC('2026-12-07'));
  const b = blog('b', 'pending_review', istToUTC('2026-12-09'));
  const iso = dash.defaultBlogSlot(a, { planned_publish_date: '2026-12-07' }, { items: [a, b], settings: SETTINGS, now });
  assert.equal(iso, istToUTC('2026-12-11'));
  // a future, free scheduled_for is kept exactly
  assert.equal(dash.defaultBlogSlot(b, null, { items: [a, b], settings: SETTINGS, now }), b.scheduled_for);
  // a hand-picked clash is pointed out
  assert.match(dash.slotClash(istToUTC('2026-12-09', '15:00'), a, { items: [a, b], settings: SETTINGS }), /already goes live on this day/);
  assert.equal(dash.slotClash(istToUTC('2026-12-11'), a, { items: [a, b], settings: SETTINGS }), null);
  const week = [blog('x', 'approved', istToUTC('2026-12-14')), blog('y', 'approved', istToUTC('2026-12-16')), blog('z', 'approved', istToUTC('2026-12-18'))];
  assert.match(dash.slotClash(istToUTC('2026-12-19'), a, { items: week, settings: SETTINGS }), /already has 3 blogs/);
});
test('slot --free: the next free go-live days for planning skip held days and respect the weekly cap', async () => {
  const res = await runCli(['slot', '--free', '3']);
  assert.equal(res.code, 0, JSON.stringify(res.json));
  const holders = (await store.listItems({ type: 'blog' }, { limit: 500 })).filter((i) => sched.SLOT_STATUSES.includes(i.status));
  const held = new Set(holders.map(sched.slotDateOf));
  assert.equal(res.json.dates.length, 3);
  assert.equal(new Set(res.json.dates).size, 3);
  for (const d of res.json.dates) {
    assert.ok(d > todayIST());
    assert.ok(['Monday', 'Wednesday', 'Friday'].includes(dayName(d)), d);
    assert.ok(!held.has(d), `${d} is held`);
  }
});
const toIST = (d) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);

test.after(async () => {
  await fs.rm(TMP, { recursive: true, force: true });
});
