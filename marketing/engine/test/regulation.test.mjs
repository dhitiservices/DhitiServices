// Owner step 4 (Dec 2026): regulation posts are re-checked every 60 days (playbook/revisions.md section 9).
//   - the rule that makes a post a regulation post (frontmatter regulation: true/false, regulator and law words)
//   - regulation-due: due 60 days after the last check (last_checked, updated or date); other posts keep ~6 months
//   - no rule changed -> a check-only update in Review: after approval only last_checked changes on the live post
//   - a changed rule -> save-blog --refresh --reason regulation: an update in Review with the old text, the new text
//     and the official link for each changed rule; the live page changes only after the owner approves it
// Self-contained: a temporary website repo (REPO_ROOT), the DRY_RUN store, a fixture official source.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const TMP = await fs.mkdtemp(path.join(os.tmpdir(), 'dhiti-regulation-'));
const REPO = path.join(TMP, 'repo');
process.env.DRY_RUN = '1';
process.env.LOG_QUIET = '1';
process.env.OUT_DIR = path.join(TMP, 'out');
process.env.SOURCES_DIR = path.join(TMP, 'sources');
process.env.REPO_ROOT = REPO;
process.env.GIT_PUSH = '0';
delete process.env.RUN_ID;
delete process.env.DRY_RUN_KIND;

const { default: sharp } = await import('sharp');
const rg = await import('../src/regulation.js');
const store = await import('../src/store.js');
const cl = await import('../src/claims.js');
const { checkBlogText, renderFrontmatter, listExistingPosts } = await import('../src/blogcheck.js');
const { publishBlog } = await import('../src/publish/blog.js');
const cli = await import('../src/cli.js');
const { todayIST, addDays } = await import('../src/util.js');

const TODAY = todayIST();

// ---------------------------------------------------------------------------------------------------------------------
// Fixture website: a GST post with an out-of-date rule, a GST post that is still right, a flagged post, an old
// operations post (not a regulation post: "field rules" do not count)
// ---------------------------------------------------------------------------------------------------------------------

const SRC_URL = 'https://www.example.gov.in/gst/credit-rules';
const SOURCE = 'Credit rules for businesses.\n\nThe last date to claim the credit for an invoice of a financial year is 30 November following the end of that financial year, or the date of the annual return if earlier.\n';
const QUOTE = 'The last date to claim the credit for an invoice of a financial year is 30 November following the end of that financial year';
const NEW_SENTENCE = 'For invoices of FY 2025-26, the last date to claim the credit is 30 November 2026.';
const OLD_SENTENCE = 'For invoices of FY 2025-26, the last date to claim the credit is 20 October 2026.';
const rawClaims = () => [{
  id: 'cutoff',
  kind: 'date',
  claim_text: NEW_SENTENCE,
  source_url: SRC_URL,
  source_title: 'Example: GST credit rules (Dec 2026)',
  quote: QUOTE,
  derived: { steps: [{ op: 'after_fy', fy: '2025-26', date: '30 November', result: '30 November 2026' }] },
}];

const para = (w) => `The team keeps one shared log for the ${w} routine, checks it every week, and writes down who owns each open item so nothing is lost between people and months. Small habits like this keep the month-end calm and make audits short and predictable for everyone involved in the work.`;
const WORDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel'];
const bodyText = (first = NEW_SENTENCE) => `${first} **One shared log keeps every claim on track.** Read the [official guidance](${SRC_URL}) and the [summary page](https://www.example.gov.in/summary).\n\n${WORDS.map((w) => `## The ${w} part of the routine\n\n${para(w)}\n\n${para(`${w} review`)}\n\n${para(`${w} follow-up`)}\n`).join('\n')}`;

const SLUG = 'gst-credit-routine'; // the rule changed: an update
const GST_FM = {
  title: 'GST input credit: a monthly routine for finance',
  description: 'How finance teams can keep GST input credit claims clean every month with a short routine, the right owners and simple checks.',
  category: 'Operations',
  image: 'service-data.webp',
  imageAlt: 'A finance executive reviewing invoices at a desk in a bright office',
  order: 5,
  date: '2026-09-01',
};
const OK_SLUG = 'gst-credit-deadline'; // the rule is still right: a check date
const OK_FM = { ...GST_FM, title: 'GST credit claims: a weekly checklist for finance teams', order: 6, date: '2026-08-20' };
const FLAG_FM = { ...GST_FM, title: 'A refund desk routine for travel agencies', description: 'How travel agencies run a refund desk with clear owners, a shared log and a weekly follow-up routine for every open case.', order: 7, date: addDays(TODAY, -10), regulation: true };
const OPS_FM = { ...GST_FM, title: 'Data entry quality starts before the first keystroke', description: 'Build data quality checks around the way records will be used, with clear field rules, exception handling and a practical review routine.', order: 8, date: '2026-03-02' };

const liveText = `${renderFrontmatter(GST_FM)}\n${bodyText(OLD_SENTENCE)}`;
// Each fixture post starts differently (owner rule, 7 Dec 2026: an opening phrase may not repeat one of the last 10
// published posts); every body still states NEW_SENTENCE.
const OK_BODY = bodyText(`Finance teams track this one closely. ${NEW_SENTENCE}`);
const okText = `${renderFrontmatter(OK_FM)}\n${OK_BODY}`;
// An update that changes the body meets every hard rule, the lead magnet included.
const LEAD_MAGNET = { title: 'Shared log checklist', type: 'checklist', items: ['Keep one shared log for the routine.', 'Check the log every week.', 'Write down who owns each open item.', 'Keep audits short and predictable.'] };

const git = (...a) => execFileSync('git', a, { cwd: REPO, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' } }).trim();
await fs.mkdir(path.join(REPO, 'content/blog'), { recursive: true });
await fs.mkdir(path.join(REPO, 'src/assets/photos'), { recursive: true });
await fs.mkdir(path.join(REPO, 'scripts'), { recursive: true });
await fs.writeFile(path.join(REPO, 'scripts/check-blog.mjs'), "console.log('Checked blog posts (stub)');\n");
await fs.symlink(path.resolve(here, '../node_modules'), path.join(REPO, 'node_modules'), 'dir');
await fs.writeFile(path.join(REPO, '.gitignore'), 'node_modules\n');
await fs.writeFile(path.join(REPO, `content/blog/${SLUG}.md`), liveText);
await fs.writeFile(path.join(REPO, `content/blog/${OK_SLUG}.md`), okText);
await fs.writeFile(path.join(REPO, 'content/blog/refund-desk-routine.md'), `${renderFrontmatter(FLAG_FM)}\n${bodyText(`Refund desks follow one routine. ${NEW_SENTENCE}`)}`);
await fs.writeFile(path.join(REPO, 'content/blog/data-entry-quality-checks.md'), `${renderFrontmatter(OPS_FM)}\n${bodyText(`Data entry needs one routine. ${NEW_SENTENCE}`)}`);
await fs.writeFile(path.join(REPO, 'src/assets/photos/service-data.webp'), await sharp({ create: { width: 1140, height: 641, channels: 3, background: '#557799' } }).webp().toBuffer());
git('init', '-q', '-b', 'main');
git('add', '-A');
git('commit', '-qm', 'init');

async function seedOfficialSource() {
  const file = path.resolve(process.env.SOURCES_DIR, 'gst-credit-rules.txt');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, SOURCE);
  const meta = await store.seedSource(SRC_URL, file, 'text/plain');
  await cl.recordSource(process.env.SOURCES_DIR, { url: SRC_URL, buffer: Buffer.from(SOURCE), mime: 'text/plain', origin: 'server', server: meta });
}

async function runCli(argv) {
  const out = [];
  const write = process.stdout.write;
  process.stdout.write = (x, ...rest) => (typeof x === 'string' ? (out.push(x), true) : write.call(process.stdout, x, ...rest));
  let code;
  try {
    code = await cli.main(argv);
  } finally {
    process.stdout.write = write;
  }
  return { code, json: JSON.parse(out.join('')) };
}

const sha = (t) => cl.sha256(Buffer.from(t, 'utf8'));
const writeJson = async (file, v) => (await fs.mkdir(path.dirname(file), { recursive: true }), fs.writeFile(file, JSON.stringify(v)));

/** The official source, the claims ledger and the independent fact-check for the current rule (NEW_SENTENCE). */
async function ledger(dir) {
  await seedOfficialSource();
  await writeJson(path.join(dir, 'claims.json'), rawClaims());
  const sheet = await runCli(['factcheck-sheet', '--claims', path.join(dir, 'claims.json'), '--out', path.join(dir, 'sheet.json')]);
  assert.equal(sheet.code, 0, JSON.stringify(sheet.json));
  const rows = JSON.parse(await fs.readFile(path.join(dir, 'sheet.json'), 'utf8'));
  await writeJson(path.join(dir, 'fc.json'), rows.map((x) => ({ ...x, verdict: 'correct', note: 'checked the official page', current: true })));
}

// ---------------------------------------------------------------------------------------------------------------------
// Pure rules
// ---------------------------------------------------------------------------------------------------------------------

test('regulation post rule: regulator and law words, the frontmatter flag both ways, "rules" alone does not count', () => {
  const s = (p) => rg.regulationSignals(p);
  assert.deepEqual(s({ slug: 'dgca-refund-rules-agent-bookings', title: 'DGCA refund rules for agent bookings' }).matched, ['dgca']);
  assert.equal(s({ slug: 'x', title: 'Month-end close', content: '## How BSP billing settles\n\ntext' }).regulation, true, 'a regulator in a heading');
  assert.equal(s({ slug: 'x', title: 'Month-end close', content: 'We use IATA codes in passing.' }).regulation, false, 'a regulator only in the body text');
  assert.equal(s({ slug: 'rbi-rules', title: 'x' }).regulation, true, 'slug words');
  assert.equal(s({ slug: 'x', title: 'Income tax on agency commissions' }).matched.includes('income tax'), true);
  assert.equal(s({ slug: 'x', title: 'What the new circular means for agents' }).regulation, true);
  assert.equal(s({ slug: 'x', title: 'The Carriage by Air Act for travel desks' }).regulation, true, 'Act with a capital A');
  assert.equal(s({ slug: 'x', title: 'Act fast on unused tickets' }).regulation, true, 'a title-case "Act" is read as a law name (set regulation: false to override)');
  assert.equal(s({ slug: 'x', title: 'Why teams act late on refunds' }).regulation, false, 'lowercase "act" is a verb');
  assert.equal(s({ slug: 'x', title: 'Data entry', description: 'clear field rules and matching rules' }).regulation, false);
  assert.equal(s({ slug: 'unused-airline-tickets', title: 'Unused tickets', description: 'check fare rules' }).regulation, false);
  assert.deepEqual(s({ slug: 'x', title: 'Refund desk', regulation: true }), { regulation: true, why: 'frontmatter', matched: [] });
  assert.equal(s({ slug: 'gst-guide', title: 'GST guide', regulation: false }).regulation, false, 'regulation: false wins over the words');
  assert.equal(s({ slug: 'x', title: 'Gastronomy', description: 'BSPx and GSTIN-free' }).regulation, false, 'whole words only');
  assert.deepEqual(rg.ruleSentences('Keep a log. Under the GST law, the credit lapses after the cut-off. Ask [the RBI](https://www.rbi.org.in/x) page.'), ['Under the GST law, the credit lapses after the cut-off.', 'Ask the RBI page.']);
});

test('official sources only: https on gov.in, nic.in, rbi.org.in or iata.org (and their subdomains)', () => {
  for (const u of ['https://dgca.gov.in/x.pdf', 'https://www.cbic-gst.gov.in/', 'https://egazette.nic.in/a', 'https://www.rbi.org.in/Scripts/x', 'https://www.iata.org/en/services/finance/bsp/', 'https://gov.in/']) assert.equal(rg.isOfficialSource(u), true, u);
  for (const u of ['http://dgca.gov.in/x', 'https://notgov.in/x', 'https://dgca.gov.in.example.com/x', 'https://www.taxblog.com/gst', 'https://user@dgca.gov.in/x', 'javascript:alert(1)', '', null]) assert.equal(rg.isOfficialSource(u), false, String(u));
});

test('due: 60 days after the last check for regulation posts, ~6 months for others; open updates skipped; per-run cap', () => {
  const post = (slug, fm) => ({ slug, content: '', ...fm });
  const posts = [
    post('gst-a', { title: 'GST a', date: '2026-01-10', updated: '2026-03-01', last_checked: '2026-05-01' }), // due 2026-06-30
    post('gst-b', { title: 'GST b', date: '2026-05-10' }), // due 2026-07-09
    post('gst-c', { title: 'GST c', date: '2026-05-01', last_checked: '2026-06-20' }), // due 2026-08-19: not due
    post('gst-d', { title: 'GST d', date: '2026-01-01' }), // open update
    post('ops', { title: 'Ops', date: '2026-01-01' }), // other: 2026-07-03
    post('ops-new', { title: 'Ops', date: '2026-05-01' }), // other, not yet
    { slug: 'broken', error: 'bad yaml' },
  ];
  const items = [{ id: 'u1', status: 'pending_review', body: { refresh: { slug: 'gst-d' } } }, { id: 'u0', status: 'published', body: { refresh: { slug: 'gst-a' } } }];
  const r = rg.regulationDue({ posts, items, today: '2026-07-10', options: { max: 1 } });
  assert.deepEqual(r.due.map((d) => [d.slug, d.last_check, d.last_check_from, d.due_on, d.days_overdue]), [['gst-a', '2026-05-01', 'last_checked', '2026-06-30', 10], ['gst-b', '2026-05-10', 'date', '2026-07-09', 1]]);
  assert.deepEqual(r.this_run, ['gst-a']);
  assert.match(r.waiting, /1 more due post/);
  assert.deepEqual(r.not_due.map((d) => [d.slug, d.due_on]), [['gst-c', '2026-08-19']]);
  assert.deepEqual(r.skipped.map((d) => d.slug), ['gst-d', 'broken']);
  assert.match(r.skipped[0].reason, /already open/);
  assert.deepEqual(r.other_posts_due.map((d) => [d.slug, d.due_on]), [['ops', '2026-07-03']]);
  assert.deepEqual(r.interval_days, { regulation: 60, other: 183 });
  assert.equal(rg.regulationDue({ posts, items, today: '2026-06-29' }).due.length, 0, 'day 59: not yet');
});

test('frontmatter: last_checked is a quoted real date on or after date; regulation is unquoted true/false; both kept', async () => {
  const base = { ...GST_FM, image: 'x.webp' };
  const ok = await checkBlogText(`${renderFrontmatter({ ...base, last_checked: '2026-10-01', regulation: true })}\n${bodyText()}`, { slug: 'x', allowExisting: true });
  assert.equal(ok.passed, true, ok.messages.join('; '));
  assert.deepEqual([ok.frontmatter.last_checked, ok.frontmatter.regulation], ['2026-10-01', true]);
  assert.match(renderFrontmatter({ ...base, updated: '2026-09-05', last_checked: '2026-10-01', regulation: false }), /date: "2026-09-01"\nupdated: "2026-09-05"\nlast_checked: "2026-10-01"\nregulation: false\n---/);
  const bad = async (raw) => (await checkBlogText(raw, { slug: 'x', allowExisting: true })).messages.join(' ');
  const fm = renderFrontmatter(base);
  assert.match(await bad(`${fm.replace('date: "2026-09-01"', 'date: "2026-09-01"\nlast_checked: 2026-10-01')}\n${bodyText()}`), /last_checked must be quoted/);
  assert.match(await bad(`${fm.replace('date: "2026-09-01"', 'date: "2026-09-01"\nlast_checked: "2026-08-01"')}\n${bodyText()}`), /last_checked 2026-08-01 is before date/);
  assert.match(await bad(`${fm.replace('date: "2026-09-01"', 'date: "2026-09-01"\nregulation: "yes"')}\n${bodyText()}`), /regulation must be true or false/);
});

// ---------------------------------------------------------------------------------------------------------------------
// CLI on the fixture website
// ---------------------------------------------------------------------------------------------------------------------

test('regulation-due on the fixture site: GST posts by their words, the flagged post by frontmatter, ops post apart', async () => {
  const r = await runCli(['regulation-due', '--day', TODAY, '--out', path.join(TMP, 'due.json')]);
  assert.equal(r.code, 0, JSON.stringify(r.json));
  assert.deepEqual(r.json.due.map((d) => d.slug), [OK_SLUG, SLUG], 'oldest first');
  assert.equal(r.json.due[1].live_sha256, sha(liveText));
  assert.deepEqual(r.json.not_due.map((d) => [d.slug, d.why]), [['refund-desk-routine', 'frontmatter regulation: true']]);
  assert.deepEqual(r.json.other_posts_due.map((d) => d.slug), ['data-entry-quality-checks']);
  assert.ok(JSON.parse(await fs.readFile(path.join(TMP, 'due.json'), 'utf8')).due.length === 2);
  assert.equal((await runCli(['regulation-due', '--day', '7 Dec'])).code, 1);
  assert.equal((await runCli(['regulation-due', '--max', 'two'])).code, 1);
  assert.deepEqual((await runCli(['regulation-due', '--day', TODAY, '--max', '1'])).json.this_run, [OK_SLUG]);
});

test('no rule changed: a check-only update in Review; after approval only last_checked changes on the live post', async () => {
  const dir = path.join(TMP, 'chk');
  await ledger(dir);
  const rule = { rule: 'GST credit deadline for FY 2025-26', status: 'unchanged', old_text: NEW_SENTENCE, source_url: SRC_URL, source_title: 'Example: GST credit rules', quote: QUOTE };
  const rc = (over = {}, ruleOver = {}) => ({ slug: OK_SLUG, checked_on: TODAY, live_sha256: sha(okText), rules: [{ ...rule, ...ruleOver }], ...over });
  const rcFile = path.join(dir, 'recheck.json');
  const mdFile = path.join(dir, 'draft.md');
  const draft = async (fm, body = OK_BODY) => fs.writeFile(mdFile, `${renderFrontmatter(fm)}\n${body}`);
  await draft({ ...OK_FM, last_checked: TODAY });
  const base = ['save-blog', '--refresh', OK_SLUG, '--reason', 'regulation', '--recheck', rcFile, '--md', mdFile, '--claims', path.join(dir, 'claims.json'), '--factcheck', path.join(dir, 'fc.json')];
  const blogCount = async () => (await store.listItems({ type: 'blog' }, { limit: 500 })).length;
  const n0 = await blogCount();
  const refused = async (v, re) => {
    await writeJson(rcFile, v);
    const r = await runCli(base);
    assert.equal(r.code, 1, JSON.stringify(r.json));
    assert.match(r.json.error, re);
  };
  // official, freshly fetched, quoted sources only; the sentence must be on the live page
  await refused(rc({}, { source_url: 'https://www.taxblog.com/gst-credit' }), /official site/);
  await refused(rc({}, { source_url: 'https://www.cbic-gst.gov.in/not-fetched' }), /not fetched by the engine/);
  await refused(rc({}, { quote: 'The last date to claim the credit is 31 December' }), /the quote is not on/);
  await refused(rc({}, { old_text: 'The deadline is in March.' }), /old_text is not on the live page/);
  await refused(rc({ live_sha256: 'a'.repeat(64) }), /live post changed after this re-check/);
  await refused(rc({ checked_on: addDays(TODAY, -30) }), /within the last 7 days/);
  await refused(rc({ rules: [] }), /rules must list every rule/);
  await refused(rc({}, { new_text: 'Something else.' }), /an unchanged rule has no new_text/);
  // a check-only update changes nothing but last_checked
  await writeJson(rcFile, rc());
  await draft({ ...OK_FM, last_checked: TODAY, lead_magnet: LEAD_MAGNET }, OK_BODY.replace('One shared log', 'A shared log'));
  assert.match((await runCli(base)).json.error, /check-only update: the text, title/);
  await draft({ ...OK_FM, last_checked: TODAY, updated: TODAY });
  assert.match((await runCli(base)).json.error, /a check-only update has no updated date/);
  await draft(OK_FM);
  assert.match((await runCli(base)).json.error, /sets last_checked: "\d{4}-\d{2}-\d{2}"/);
  assert.equal(await blogCount(), n0, 'nothing saved');

  await draft({ ...OK_FM, last_checked: TODAY });
  const s1 = await runCli(base);
  assert.equal(s1.code, 0, JSON.stringify(s1.json));
  assert.equal(s1.json.status, 'pending_review');
  assert.equal(s1.json.refresh.check_only, true);
  assert.equal(s1.json.refresh.updated, null);
  const item = await store.getItem(s1.json.id);
  assert.equal(item.body.refresh.check_only, true);
  assert.equal(item.title, `Re-check: ${OK_FM.title}`);
  assert.equal(item.body.frontmatter.updated, undefined);
  assert.match(item.body.owner_note, /RE-CHECK of a post that is already live/);
  assert.match(item.body.owner_note, /found every rule unchanged \(1 checked against the official sources\)/);
  assert.ok(item.body.owner_note.includes(`GST credit deadline for FY 2025-26 (${SRC_URL})`));
  assert.equal(await fs.readFile(path.join(REPO, `content/blog/${OK_SLUG}.md`), 'utf8'), okText, 'the site is untouched until approval');
  assert.match((await runCli(['regulation-due', '--day', TODAY])).json.skipped.find((d) => d.slug === OK_SLUG).reason, /already open/);

  // the owner approves; the publisher adds only last_checked (updated is not set: the text did not change)
  await store.updateItem(s1.json.id, { status: 'approved' });
  const approved = await store.getItem(s1.json.id);
  const cover = await store.downloadFile(approved.assets[0].storage_path);
  const pub = await publishBlog({ item: approved, cover, repoRoot: REPO, push: false, today: TODAY });
  assert.equal(pub.alreadyPublished, false);
  const written = await fs.readFile(path.join(REPO, `content/blog/${OK_SLUG}.md`), 'utf8');
  assert.equal(written, okText.replace('date: "2026-08-20"\n', `date: "2026-08-20"\nlast_checked: "${TODAY}"\n`), 'one line added, nothing else');
  assert.equal(git('log', '-1', '--format=%s'), `Blog check: ${OK_FM.title} (rules unchanged)`);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal((await publishBlog({ item: approved, cover, repoRoot: REPO, push: false, today: TODAY })).alreadyPublished, true, 'idempotent');
  await store.updateItem(s1.json.id, { status: 'published' });
  const due = await runCli(['regulation-due', '--day', TODAY]);
  assert.deepEqual(due.json.due.map((d) => d.slug), [SLUG]);
  assert.deepEqual(due.json.not_due.find((d) => d.slug === OK_SLUG).last_check_from, 'last_checked');
  assert.equal(due.json.not_due.find((d) => d.slug === OK_SLUG).due_on, addDays(TODAY, 60));
});

// ---------------------------------------------------------------------------------------------------------------------
// A changed rule: an update in Review with the old text, the new text and the official link
// ---------------------------------------------------------------------------------------------------------------------

test('a changed rule: an update in Review (old text, new text, official link); live only after approval', async () => {
  const dir = path.join(TMP, 'upd');
  await ledger(dir);
  const recheck = {
    slug: SLUG,
    checked_on: TODAY,
    live_sha256: sha(liveText),
    rules: [{ rule: 'GST credit deadline for FY 2025-26', status: 'changed', old_text: OLD_SENTENCE, new_text: NEW_SENTENCE, source_url: SRC_URL, source_title: 'Example: GST credit rules', quote: QUOTE }],
  };
  const rcFile = path.join(dir, 'recheck.json');
  await writeJson(rcFile, recheck);

  const sl = await runCli(['slot', '--refresh', SLUG]);
  assert.equal(sl.code, 0, JSON.stringify(sl.json));
  const draftFm = { ...GST_FM, updated: sl.json.date, last_checked: TODAY, lead_magnet: LEAD_MAGNET };
  const mdFile = path.join(dir, 'draft.md');
  const draft = async (fm, body = bodyText()) => fs.writeFile(mdFile, `${renderFrontmatter(fm)}\n${body}`);
  await draft(draftFm);
  const base = ['save-blog', '--refresh', SLUG, '--md', mdFile, '--claims', path.join(dir, 'claims.json'), '--factcheck', path.join(dir, 'fc.json')];
  const blogCount = async () => (await store.listItems({ type: 'blog' }, { limit: 500 })).length;
  const n0 = await blogCount();

  // refusals before anything is written
  assert.match((await runCli([...base, '--reason', 'regulation'])).json.error, /--recheck <recheck.json> is required/);
  assert.match((await runCli([...base, '--reason', 'fresh'])).json.error, /is not one of low_ctr, boost, regulation/);
  await writeJson(rcFile, { ...recheck, rules: [{ ...recheck.rules[0], source_url: 'https://www.taxnews.example.com/gst' }] });
  assert.match((await runCli([...base, '--reason', 'regulation', '--recheck', rcFile])).json.error, /official site/);
  await writeJson(rcFile, { ...recheck, rules: [{ ...recheck.rules[0], status: 'unchanged', new_text: undefined }] });
  assert.match((await runCli([...base, '--reason', 'regulation', '--recheck', rcFile])).json.error, /check-only update: the text, title/);
  await writeJson(rcFile, recheck);
  await draft(draftFm, bodyText(OLD_SENTENCE));
  assert.match((await runCli([...base, '--reason', 'regulation', '--recheck', rcFile])).json.error, /new_text is not in the update|old sentence is still in the update|claims check failed/);
  await draft({ ...draftFm, last_checked: undefined });
  assert.match((await runCli([...base, '--reason', 'regulation', '--recheck', rcFile])).json.error, /sets last_checked: "\d{4}-\d{2}-\d{2}"/);
  await draft({ ...draftFm, regulation: true });
  assert.match((await runCli([...base, '--reason', 'regulation', '--recheck', rcFile])).json.error, /keeps the live post's regulation flag/);
  assert.equal(await blogCount(), n0, 'nothing saved');

  await draft(draftFm);
  const cb = await runCli(['check-blog', mdFile, '--refresh', SLUG, '--reason', 'regulation', '--recheck', rcFile, '--claims', path.join(dir, 'claims.json')]);
  assert.equal(cb.code, 0, JSON.stringify(cb.json));
  const s1 = await runCli([...base, '--reason', 'regulation', '--recheck', rcFile]);
  assert.equal(s1.code, 0, JSON.stringify(s1.json));
  assert.equal(s1.json.status, 'pending_review');
  assert.deepEqual(s1.json.refresh.reasons, ['regulation']);
  const item = await store.getItem(s1.json.id);
  assert.equal(item.title, `Update: ${GST_FM.title}`);
  const reg = item.body.refresh.regulation;
  assert.deepEqual([reg.checked_on, reg.live_sha256, reg.rules[0].old_text, reg.rules[0].new_text, reg.rules[0].source_url], [TODAY, sha(liveText), OLD_SENTENCE, NEW_SENTENCE, SRC_URL]);
  const note = item.body.owner_note;
  assert.match(note, /UPDATE of a post that is already live/);
  assert.match(note, /60-day re-check of this regulation post on \d{4}-\d{2}-\d{2} found 1 rule\(s\) changed \(0 unchanged\)/);
  assert.ok(note.includes(`OLD: "${OLD_SENTENCE}" NEW: "${NEW_SENTENCE}" Official source: ${SRC_URL}`), note);
  assert.equal(item.body.frontmatter.last_checked, TODAY);
  assert.equal(await fs.readFile(path.join(REPO, `content/blog/${SLUG}.md`), 'utf8'), liveText, 'the site is untouched');

  // while the update is open: not due, and no check date may be written over it
  const due = await runCli(['regulation-due', '--day', TODAY]);
  assert.match(due.json.skipped.find((d) => d.slug === SLUG).reason, /already open/);
  // a revision (owner's "Request changes") keeps the re-check record
  const s2 = await runCli([...base, '--item', s1.json.id]);
  assert.equal(s2.code, 0, JSON.stringify(s2.json));
  assert.equal((await store.getItem(s1.json.id)).body.refresh.regulation.rules[0].new_text, NEW_SENTENCE);

  // the owner approves; the publisher writes it over the live file with last_checked kept
  await store.updateItem(s1.json.id, { status: 'approved' });
  const approved = await store.getItem(s1.json.id);
  const cover = await store.downloadFile(approved.assets[0].storage_path);
  const pub = await publishBlog({ item: approved, cover, repoRoot: REPO, push: false, today: TODAY });
  assert.equal(pub.alreadyPublished, false);
  const written = await fs.readFile(path.join(REPO, `content/blog/${SLUG}.md`), 'utf8');
  assert.match(written, new RegExp(`date: "2026-09-01"\\nupdated: "${TODAY}"\\nlast_checked: "${TODAY}"\\nlead_magnet:[\\s\\S]*?\\n---`));
  assert.ok(written.includes(NEW_SENTENCE) && !written.includes(OLD_SENTENCE));
});
