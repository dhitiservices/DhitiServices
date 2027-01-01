// Hard rules (owner, 7 Dec 2026): a post that breaks one is refused by check-blog and save-blog and STOPPED by the
// publisher (not published, left approved, reported), never only warned about. The rules: length, lead magnet, page
// title, FAQ form (scripts/blog-faq.mjs is a verbatim copy of the engine's rule), opening phrase, vendor sources.
// Self-contained (dry-run store, a fixture website in a temp dir): node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT_REAL = path.resolve(here, '../../..');
const TMP = await fs.mkdtemp(path.join(os.tmpdir(), 'dhiti-hard-rules-'));
const REPO = path.join(TMP, 'repo');
process.env.DRY_RUN = '1';
process.env.BLOG_VARIETY_FROM = '2999-01-01'; // these samples use the rules of 2026 posts; test/variety.test.mjs covers the new ones
process.env.LOG_QUIET = '1';
process.env.OUT_DIR = path.join(TMP, 'out');
process.env.REPO_ROOT = REPO;
process.env.GIT_PUSH = '0';
delete process.env.RUN_ID;
delete process.env.DRY_RUN_KIND;

const { default: sharp } = await import('sharp');
const bc = await import('../src/blogcheck.js');
const std = await import('../src/standard.js');
const site = await import('../../../scripts/blog-faq.mjs');
const store = await import('../src/store.js');
const cli = await import('../src/cli.js');
const { publishBlog } = await import('../src/publish/blog.js');

const { renderFrontmatter, checkBlogText, faqProblems, openingProblems, openingPhrase, vendorSourceProblems, HARD_RULES } = bc;

// ---------------------------------------------------------------------------------------------------------------------
// Pure rules
// ---------------------------------------------------------------------------------------------------------------------

test('the FAQ form rule in scripts/blog-faq.mjs is a verbatim copy of src/blogcheck.js', async () => {
  const block = (src) => src.slice(src.indexOf('// ---- FAQ form rule'), src.indexOf('// ---- end of FAQ form rule ----'));
  const engine = block(await fs.readFile(path.join(REPO_ROOT_REAL, 'marketing/engine/src/blogcheck.js'), 'utf8'));
  assert.ok(engine.length > 1000);
  assert.equal(block(await fs.readFile(path.join(REPO_ROOT_REAL, 'scripts/blog-faq.mjs'), 'utf8')), engine);
  assert.equal(site.FAQ_HEADING, bc.FAQ_HEADING);
});

test('FAQ form: only "## Frequently asked questions" with "### Question?" headings passes', () => {
  const good = '## Why it matters\n\nText.\n\n## Frequently asked questions\n\n### Who refunds the ticket?\n\nThe airline.\n\n### How long does it take?\n\nIt depends.\n\n## Who should own it\n\nText.\n';
  assert.deepEqual(faqProblems(good).errors, []);
  assert.deepEqual(faqProblems(good).faq.map((f) => f.q), ['Who refunds the ticket?', 'How long does it take?']);
  // the three live posts' old form: a custom heading and bold question lines
  const old = '## Questions support teams ask about DGCA refund rules\n\n**Who refunds a ticket?**\nThe airline.\n\n**Is there a limit?**\nYes.\n\n## Who should own it\n\nText.\n';
  const e = faqProblems(old).errors.join(' | ');
  assert.match(e, /must be exactly "## Frequently asked questions"/);
  assert.match(e, /2 question\(s\) written as bold lines/);
  assert.match(e, /no "### Question\?" headings/);
  // bold questions under any heading, or ### questions under a custom heading, are a FAQ too
  assert.match(faqProblems('## Common problems\n\n**Is it late?**\nNo.\n\n**Is it due?**\nYes.\n').errors.join(), /bold lines/);
  assert.match(faqProblems('## Your questions answered\n\n### Is it late?\n\nNo.\n').errors.join(), /must be exactly/);
  assert.match(faqProblems('## Frequently asked questions\n\n### Is it late?\n\n### Is it due?\n\nYes.\n').errors.join(), /"### Is it late\?" has no answer/);
  assert.match(faqProblems('## Frequently asked questions\n\n### Lateness\n\nNo.\n').errors.join(), /must be a question ending in "\?"/);
  // a heading that merely contains "question" is not a FAQ; no FAQ at all is not an error here
  assert.deepEqual(faqProblems('## The look-in question is where desks get caught\n\nText.\n').errors, []);
  assert.equal(faqProblems('## Why it matters\n\nText.\n').section, null);
  for (const md of [good, old]) assert.deepEqual(site.faqProblems(md), faqProblems(md));
});

test('openings: banned phrase and the opening phrase of a recent post fail', () => {
  const recent = [{ slug: 'a', content: 'For example, the night auditor opens the report.\n' }, { slug: 'b', content: '**It is Monday.** The desk is busy.\n' }];
  assert.equal(openingPhrase('**It is Monday at the desk.** More.'), 'it is monday at');
  assert.match(openingProblems('Take an illustrative case. It is the 15th of the month.', []).join(), /banned opening/);
  assert.match(openingProblems('For example, the night auditor closes the day.', recent).join(), /how a starts/);
  assert.deepEqual(openingProblems('For example, the billing file arrives on a Monday.', recent), []);
  assert.deepEqual(openingProblems('## Heading first\n\nText.', []).length, 1, 'a post needs an opening paragraph');
  // the last 10 published posts, newest first by updated/date, without the post itself
  const posts = Array.from({ length: 12 }, (_, i) => ({ slug: `p${i}`, date: `2026-11-${String(10 + i).padStart(2, '0')}`, order: i, content: 'x' }));
  const r = bc.recentPosts([...posts, { slug: 'p0', date: '2026-12-01', updated: '2026-12-06', content: 'y' }], { exclude: 'p11' });
  assert.equal(r.length, 10);
  assert.equal(r[0].slug, 'p0');
  assert.ok(!r.some((p) => p.slug === 'p11'));
});

test('vendor sources: at most one software vendor page; airlines and regulators are not vendors', () => {
  assert.equal(bc.vendorDomain('https://help-platform.siteminder.com/en/articles/1'), 'siteminder.com');
  assert.equal(bc.vendorDomain('https://www.bitrix24.com/articles/x.php'), 'bitrix24.com');
  assert.equal(bc.vendorDomain('https://www.dgca.gov.in/x'), null);
  assert.equal(bc.vendorDomain('https://pro.delta.com/x'), null);
  const one = 'See [the guide](https://www.bitrix24.com/a) and [it again](https://www.bitrix24.com/a#part) and [PIB](https://pib.gov.in/x).';
  assert.deepEqual(vendorSourceProblems(one), []);
  const three = '[a](https://help-platform.siteminder.com/1) [b](https://help.hotellinksolutions.com/2) [c](https://www.mews.com/en/blog/3)';
  assert.match(vendorSourceProblems(three).join(), /3 vendor sources/);
});

// ---------------------------------------------------------------------------------------------------------------------
// A fixture website, a good post and a post that breaks the rules
// ---------------------------------------------------------------------------------------------------------------------

const WORDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];
const para = (w) => `The team keeps one shared log for the ${w} routine, checks it every week, and writes down who owns each open item so nothing is lost between people and months. Small habits like this keep the month-end calm and make audits short and predictable for everyone involved in the work.`;
const section = (w) => `## The ${w} part of the routine\n\n${para(w)}\n\n${para(`${w} review`)}\n\n${para(`${w} follow-up`)}\n\n${para(`${w} sign-off`)}\n`;
const FAQ = '## Frequently asked questions\n\n### Who keeps the shared log?\n\nOne owner keeps it and checks it every week.\n\n### How often is the log checked?\n\nEvery week, by the owner.\n';
const bodyOf = (opening, { faq = FAQ, link = 'https://www.example.gov.in/guidance' } = {}) =>
  `${opening} **One shared log keeps every open item on track.** Read the [official guidance](${link}).\n\n${WORDS.map(section).join('\n')}\n${faq}\n## Who should own the routine\n\n${para('ownership')}\n`;
const LEAD_MAGNET = { title: 'Shared log checklist', type: 'checklist', items: ['Keep one shared log for the routine.', 'Check the log every week.', 'Write down who owns each open item.', 'Keep audits short and predictable.'] };
// A post that meets the 10/10 standard too (standard.js): a scene opening with a number, the bold line and the snippet
// answer in the first 120 words, its own headings and closing line, 2 internal links, the keyword where it belongs.
const SNIPPET = 'A shared log routine works when one owner keeps every open item in a single log, checks it every Monday, writes down who acts next and by when, and closes nothing without proof, so the month-end close and the audit take hours instead of days for the whole finance team.';
const goodBody = (tag) => `At 9:40 on a Monday, the finance lead at your London agency finds 14 open items in the ${tag} log. **One shared log routine keeps every open item on track.** Read the [official guidance](https://www.example.gov.in/guidance), the [night report guide](../live-post/) and the [second report guide](../second-post/).\n\n${SNIPPET}\n\n## Run the shared log routine every week\n\n${para(`${tag} weekly`)}\n\n${WORDS.slice(1).map((w) => `## The ${w} step of the ${tag} log\n\n${para(w)}\n\n${para(`${w} review`)}\n\n${para(`${w} follow-up`)}\n\n${para(`${w} sign-off`)}\n`).join('\n')}\n${FAQ}\n## Who should own the ${tag} log\n\n${para('ownership')} The ${tag} log stays calm with one named owner.\n`;
const goodReview = (markdown, over = {}) => ({ version: 1, round: 1, text_sha256: std.textHash(markdown), target_market: 'Finance teams at UK and UAE travel agencies', missed_insight: 'Most guides list what to log, but the log only works when one owner closes nothing without proof.', benchmark: { keyword: 'shared log routine', results: [1, 2, 3, 4, 5].map((n) => ({ url: `https://example.com/result-${n}`, title: `Result ${n}` })), gaps: ['No guide names one owner for the log.', 'No guide gives a weekly check with exact fields.'] }, scores: std.CRITERIA.map((c) => ({ id: c.id, score: 10, reason: `Meets the ${c.name} line with specifics.` })), ...over });
const goodStandard = (markdown, over = {}) => ({ keyword: 'shared log routine', snippet: SNIPPET, market: 'international', publishDate: '2026-12-01', review: goodReview(markdown), requireReview: true, ...over });
const fm = (slug, over = {}) => ({ title: 'A shared log routine for finance teams', description: 'How finance teams keep one shared log, check it every week and name an owner for every open item, so month-end closes and audits stay short and calm.', category: 'Operations', image: `${slug}.webp`, imageAlt: 'A finance executive reviewing a shared log on a laptop in an office', order: 1, date: '2026-12-01', lead_magnet: LEAD_MAGNET, ...over });

const git = (...a) => execFileSync('git', a, { cwd: REPO, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' } }).trim();
await fs.mkdir(path.join(REPO, 'content/blog'), { recursive: true });
await fs.mkdir(path.join(REPO, 'src/assets/photos'), { recursive: true });
await fs.mkdir(path.join(REPO, 'scripts'), { recursive: true });
await fs.writeFile(path.join(REPO, 'scripts/check-blog.mjs'), "console.log('Checked blog posts (stub)');\n");
await fs.symlink(path.resolve(here, '../node_modules'), path.join(REPO, 'node_modules'), 'dir');
await fs.writeFile(path.join(REPO, '.gitignore'), 'node_modules\n');
await fs.writeFile(path.join(REPO, 'content/blog/live-post.md'), `${renderFrontmatter(fm('live-post', { order: 1 }))}\n${bodyOf('For example, the night auditor opens the report.')}`);
await fs.writeFile(path.join(REPO, 'content/blog/second-post.md'), `${renderFrontmatter(fm('second-post', { order: 9 }))}\n${bodyOf('For example, the second report arrives late.')}`);
git('init', '-q', '-b', 'main');
git('add', '-A');
git('commit', '-qm', 'init');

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

const COVER = await sharp({ create: { width: 1600, height: 900, channels: 3, background: '#557799' } }).jpeg().toBuffer();
async function approvedBlog(slug, frontmatter, markdown, extra = {}) {
  const item = await store.insertItem({ type: 'blog', title: frontmatter.title, body: { slug, frontmatter, markdown, ...extra } });
  const storagePath = `items/${item.id}/cover.jpg`;
  await store.uploadFile(storagePath, COVER, 'image/jpeg');
  await store.insertAsset({ content_item_id: item.id, kind: 'blog_cover', storage_path: storagePath, mime: 'image/jpeg' });
  await store.updateItem(item.id, { status: 'approved', scheduled_for: new Date(Date.now() - 60_000).toISOString() });
  return store.getItem(item.id);
}

test('check-blog and save-blog rules: HARD_RULES make every rule an error; a good post passes', async () => {
  const goodMd = goodBody('billing');
  const good = `${renderFrontmatter(fm('good-post'))}\n${goodMd}`;
  const g = await checkBlogText(good, { slug: 'good-post', ...HARD_RULES, standard: goodStandard(goodMd) });
  assert.ok(g.words >= 1200 && g.words <= 1500, `fixture length ${g.words}`);
  assert.deepEqual(g.messages, []);
  // owner, 8 Dec 2026: the word "illustrative" never appears in a post (body, title, description, FAQ, snippet)
  const illusMd = goodMd.replace('your London agency', 'an illustrative London agency');
  const il = await checkBlogText(`${renderFrontmatter(fm('good-post', { description: `${fm('good-post').description.slice(0, 120)} Illustratively.` }))}\n${illusMd}`, { slug: 'good-post', ...HARD_RULES, faq: [{ q: 'Is this a hypothetical?', a: 'It is illustrative.' }], standard: goodStandard(illusMd, { snippet: `${SNIPPET} Illustrative.` }) });
  const ilAll = il.messages.join(' | ');
  for (const re of [/the body says "illustrative"/, /the description says "Illustratively"/, /the FAQ 1 says "illustrative"/, /the meta\.json snippet says "Illustrative"/]) assert.match(ilAll, re);
  assert.match(ilAll, /owner's rule: the word "illustrative" never appears in a post\. Mark a made-up example with "For example", "Say" or "Suppose".*"your"/);
  // an update that leaves the live body as it is still fails on the word
  const ilSame = await checkBlogText(`${renderFrontmatter(fm('good-post'))}\n${illusMd}`, { slug: 'good-post', allowExisting: true, liveBody: illusMd, ...HARD_RULES });
  assert.match(ilSame.messages.join(' | '), /the body says "illustrative"/);
  const badMd = bodyOf('For example, the night auditor opens the day.', { faq: '## Questions teams ask about logs\n\n**Who keeps it?**\nOne owner.\n\n**How often?**\nWeekly.\n' })
    .replace('Read the [official guidance](https://www.example.gov.in/guidance).', 'See [one](https://www.bitrix24.com/a) and [two](https://www.zoho.com/b).');
  const badFm = fm('bad-post', { title: 'A shared log routine for finance teams that is far too long for the page', lead_magnet: undefined });
  const b = await checkBlogText(`${renderFrontmatter(badFm)}\n${badMd}`, { slug: 'bad-post', ...HARD_RULES, strictStandard: false });
  const all = b.messages.join(' | ');
  // with the 10/10 standard on as well: the stock opener, the missing keyword data and the missing review
  const bs = await checkBlogText(`${renderFrontmatter(badFm)}\n${badMd}`, { slug: 'bad-post', ...HARD_RULES, standard: { requireReview: true } });
  for (const re of [/starts with "for example", a connector or stock opener/, /no primary_keyword/, /no snippet answer/, /"market" must be/, /no review/, /internal link/]) assert.match(bs.messages.join(' | '), re);
  for (const re of [/no lead_magnet/, /add seo_title/, /must be exactly "## Frequently asked questions"/, /how live-post starts/, /2 vendor sources/]) assert.match(all, re);
  // without the strict options (the old publisher path) the same post only warned: the gap that let a post through
  const lax = await checkBlogText(`${renderFrontmatter(badFm)}\n${badMd}`, { slug: 'bad-post' });
  assert.ok(!/no lead_magnet|add seo_title|vendor sources|how live-post starts/.test(lax.messages.join(' | ')));
  // an update that leaves the live body exactly as it is: those rules are warnings (FAQ form stays an error)
  const same = await checkBlogText(`${renderFrontmatter({ ...badFm, title: 'A shared log routine for finance teams' })}\n${badMd}`, { slug: 'bad-post', allowExisting: true, liveBody: badMd, ...HARD_RULES });
  assert.deepEqual(same.messages.filter((m) => !/Frequently asked questions|bold lines|Question\?/.test(m)), []);
});

test('the publisher STOPS a post that breaks a hard rule: not published, still approved, reported; others still publish', async () => {
  const bad = await approvedBlog('bad-post', fm('bad-post', { lead_magnet: undefined, order: 2 }), bodyOf('Take an illustrative case. It is billing day.'));
  const goodMd = goodBody('billing');
  const good = await approvedBlog('good-post', fm('good-post', { order: 3 }), goodMd, { meta: { primary_keyword: 'shared log routine', snippet: SNIPPET, market: 'international' }, review: goodReview(goodMd) });
  // publishBlog itself throws a `stopped` error and writes nothing
  await assert.rejects(publishBlog({ item: bad, cover: COVER, repoRoot: REPO, push: false }), (e) => e.stopped && !e.permanent && e.problems.some((p) => /no lead_magnet/.test(p)) && e.problems.some((p) => /banned opening/.test(p)));
  assert.equal(git('status', '--porcelain'), '');

  const summary = path.join(TMP, 'summary.md');
  const run = await runCli(['publish', '--summary', summary]);
  assert.equal(run.code, 1, 'a stopped post makes the run fail (red Action), after the others published');
  assert.deepEqual(run.json.published.map((p) => p.id), [good.id]);
  assert.deepEqual(run.json.stopped.map((s) => s.id), [bad.id]);
  assert.deepEqual(run.json.failed, []);
  const after = await store.getItem(bad.id);
  assert.equal(after.status, 'approved', 'a stopped post stays approved');
  assert.match(after.error, /Stopped by the publisher, not published.*no lead_magnet/);
  assert.equal((await store.getItem(good.id)).status, 'published');
  await assert.rejects(fs.stat(path.join(REPO, 'content/blog/bad-post.md')));
  const md = await fs.readFile(summary, 'utf8');
  assert.match(md, /1 post\(s\) STOPPED: not published, still approved/);
  assert.match(md, /no lead_magnet/);
  assert.match(md, /Published: A shared log routine/);
  const runs = await store.listRuns({ kind: 'publish' });
  assert.equal(runs.find((r) => r.id === run.json.run_id)?.status, 'failed', 'the run record shows the stop');
});
