// Leads per blog (owner step 9, Dec 2026): UTM tags on every Dhiti link we place, the website's first-touch source
// for an enquiry, and per-blog visits, downloads and leads in the weekly digest. Fake fixtures only: no lead data.
// Self-contained (local files only): node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.DRY_RUN = '1';
process.env.LOG_QUIET = '1';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const utm = await import('../src/utm.js');
const { commentLink } = await import('../src/social.js');
const { checkBlogText } = await import('../src/blogcheck.js');
const { checkDigest, measuredValues, blogDigestBlock, run: briefRun } = await import('../src/intel/brief.js');
const { leadMagnetPdf } = await import('../../../scripts/lead-magnet.mjs');

test('one definition: the engine copy of the UTM helper is the website file, byte for byte', () => {
  assert.equal(fs.readFileSync(path.join(REPO, 'marketing/engine/src/utm.js'), 'utf8'), fs.readFileSync(path.join(REPO, 'scripts/utm.mjs'), 'utf8'));
});

test('the tags: source per channel, medium per channel, campaign = blog slug', () => {
  assert.deepEqual(utm.utmParams('blog', 'night-audit'), { utm_source: 'blog', utm_medium: 'cta', utm_campaign: 'night-audit' });
  assert.deepEqual(utm.utmParams('linkedin', 'night-audit'), { utm_source: 'linkedin', utm_medium: 'social', utm_campaign: 'night-audit' });
  assert.deepEqual(utm.utmParams('youtube', 'night-audit'), { utm_source: 'youtube', utm_medium: 'video', utm_campaign: 'night-audit' });
  assert.deepEqual(utm.utmParams('pdf', 'night-audit'), { utm_source: 'blog', utm_medium: 'pdf', utm_campaign: 'night-audit' });
  // never "organic": GA4 would count the visit as Organic Search
  for (const c of Object.values(utm.UTM_CHANNELS)) assert.notEqual(c.medium, 'organic');
  assert.throws(() => utm.utmParams('facebook', 'x'), /unknown UTM channel/);
  assert.throws(() => utm.utmParams('blog', 'Not A Slug'), /blog slug/);
});

test('withUtm keeps relative paths, other parameters and the fragment; replaces older utm_*; is idempotent', () => {
  assert.equal(utm.withUtm('../../contact/index.html', 'blog', 'a-b'), '../../contact/index.html?utm_source=blog&utm_medium=cta&utm_campaign=a-b');
  const once = utm.withUtm('https://www.dhitiservices.com/blog/x/?service=data&utm_source=old&utm_content=z#faq', 'linkedin', 'x');
  assert.equal(once, 'https://www.dhitiservices.com/blog/x/?service=data&utm_source=linkedin&utm_medium=social&utm_campaign=x#faq');
  assert.equal(utm.withUtm(once, 'linkedin', 'x'), once);
  assert.ok(utm.hasUtm(once) && utm.hasUtm(once.replaceAll('&', '&amp;')) && !utm.hasUtm('/contact/?utm_source=blog'));
});

test('LinkedIn first-comment link is unchanged (LINKEDIN.md 5.4) and built by the helper', () => {
  assert.equal(commentLink('hotel-night-audit-checklist'),
    'https://www.dhitiservices.com/blog/hotel-night-audit-checklist/?utm_source=linkedin&utm_medium=social&utm_campaign=hotel-night-audit-checklist');
  // the linkedin function (validate.ts) and the dashboard preview set the same three tags
  for (const f of ['marketing/supabase/functions/linkedin/validate.ts', 'marketing/dashboard/src/lib/linkedin.js']) {
    const src = fs.readFileSync(path.join(REPO, f), 'utf8');
    for (const [k, v] of [['utm_source', 'linkedin'], ['utm_medium', 'social']]) assert.match(src, new RegExp(`set\\(["']${k}["'], ["']${v}["']\\)`), f);
  }
});

test('a reel caption (the YouTube Shorts description) gets youtube tags on its Dhiti links only', () => {
  const caption = 'Night audit in 5 steps.\nFull guide: https://www.dhitiservices.com/blog/night-audit/.\nSource: https://example.org/report';
  const out = utm.tagDhitiLinks(caption, 'youtube', 'night-audit');
  assert.equal(out, 'Night audit in 5 steps.\nFull guide: https://www.dhitiservices.com/blog/night-audit/?utm_source=youtube&utm_medium=video&utm_campaign=night-audit.\nSource: https://example.org/report');
  assert.equal(utm.tagDhitiLinks(out, 'youtube', 'night-audit'), out);
  // the end card still finds the article address in the tagged caption
  const cli = fs.readFileSync(path.join(REPO, 'marketing/engine/src/cli.js'), 'utf8');
  assert.match(cli, /tagDhitiLinks\(body\.caption, 'youtube', parent\.body\.slug\)/);
  assert.equal(/dhitiservices\.com\/blog\/([a-z0-9][a-z0-9-]*)/i.exec(out)[1], 'night-audit');
});

test('contact links: recognised in any form; check-blog warns when one typed into a post has no tags', async () => {
  for (const h of ['/contact/', '../contact/index.html', '../../contact/', 'https://www.dhitiservices.com/contact/', 'https://dhitiservices.com/contact?x=1']) assert.ok(utm.isContactHref(h), h);
  for (const h of ['mailto:info@dhitiservices.com', '../contact-centre-tips/', '/blog/contact/x/', 'https://other.example/contact/']) assert.ok(!utm.isContactHref(h), h);
  assert.equal(utm.ctaUtmWarnings('[Talk to us](/contact/) and [a guide](../other-post/)', 'night-audit').length, 1);
  assert.deepEqual(utm.ctaUtmWarnings('[Talk to us](/contact/?utm_source=blog&utm_medium=cta&utm_campaign=night-audit)', 'night-audit'), []);
  const post = `---\ntitle: "Fake post"\nslug: "fake-utm-post"\n---\n\nSome text. [Talk to us](/contact/).\n`;
  const r = await checkBlogText(post, { slug: 'fake-utm-post' });
  assert.ok(r.warnings.some((w) => /contact link \/contact\/ has no UTM tags; use \/contact\/\?utm_source=blog&utm_medium=cta&utm_campaign=fake-utm-post/.test(w)), r.warnings.join('\n'));
});

test('the lead magnet PDF links back to its post with pdf tags; the printed address stays clean', () => {
  const pdf = leadMagnetPdf({ slug: 'night-audit', postTitle: 'Night audit', leadMagnet: { title: 'Night audit checklist', type: 'checklist', items: ['One.', 'Two.', 'Three.', 'Four.'] } }).toString('latin1');
  assert.ok(pdf.includes('/URI (https://www.dhitiservices.com/blog/night-audit/?utm_source=blog&utm_medium=pdf&utm_campaign=night-audit)'));
  assert.ok(!/\(www\.dhitiservices\.com\/blog\/night-audit\/\?/.test(pdf));
});

// The website's first-touch function, run from public/site.js itself (between its markers).
const siteJs = fs.readFileSync(path.join(REPO, 'public/site.js'), 'utf8');
const fnSrc = siteJs.slice(siteJs.indexOf('/* attribution:start */'), siteJs.indexOf('/* attribution:end */'));
const attributionFrom = new Function(`${fnSrc}; return attributionFrom;`)();
const HOST = 'www.dhitiservices.com';

test('site.js: the source of a visit is the blog slug and utm_* tags, nothing else', () => {
  assert.deepEqual(attributionFrom('', '/blog/night-audit/', '', HOST), { source_blog: 'night-audit', utm_source: null, utm_medium: null, utm_campaign: null });
  assert.deepEqual(attributionFrom('?utm_source=linkedin&utm_medium=social&utm_campaign=night-audit', '/blog/night-audit/', 'https://www.linkedin.com/', HOST),
    { source_blog: 'night-audit', utm_source: 'linkedin', utm_medium: 'social', utm_campaign: 'night-audit' });
  // a post's contact link lands on /contact/: the slug comes from the tags
  assert.deepEqual(attributionFrom('?utm_source=blog&utm_medium=cta&utm_campaign=night-audit', '/contact/index.html', '', HOST),
    { source_blog: 'night-audit', utm_source: 'blog', utm_medium: 'cta', utm_campaign: 'night-audit' });
  // same-site referrer from a post; another site's referrer is ignored
  assert.equal(attributionFrom('', '/contact/', 'https://www.dhitiservices.com/blog/night-audit/index.html', HOST).source_blog, 'night-audit');
  assert.equal(attributionFrom('', '/contact/', 'https://other.example/blog/night-audit/', HOST), null);
  // nothing to say: nothing stored
  assert.equal(attributionFrom('?service=data', '/services/', '', HOST), null);
  // odd values are dropped, not stored (no free text, no e-mail addresses)
  assert.deepEqual(attributionFrom('?utm_source=a%40b.com&utm_medium=Social%20Media&utm_campaign=x', '/', '', HOST), { source_blog: null, utm_source: null, utm_medium: null, utm_campaign: 'x' });
  assert.equal(attributionFrom('?utm_campaign=' + 'a'.repeat(101), '/', '', HOST), null);
});

test('site.js sends counts only: the lead_sources row has the form and the source, never the person', () => {
  const rec = siteJs.slice(siteJs.indexOf('function recordLeadSource'), siteJs.indexOf('const form = document.querySelector'));
  const body = rec.match(/JSON\.stringify\(\{([^}]*)\}\)/)[1];
  assert.deepEqual(body.split(',').map((x) => x.split(':')[0].trim()), ['form', 'source_blog', 'utm_source', 'utm_medium', 'utm_campaign']);
  assert.ok(!/\b(name|email|phone|message|org|fields)\b/i.test(body), body);
  assert.match(siteJs, /sessionStorage/);
  assert.ok(!/document\.cookie|localStorage\.setItem\(['"]dhiti_first/.test(siteJs));
  // recorded only after Web3Forms confirmed delivery, and never in a preview
  assert.ok(siteJs.indexOf('recordLeadSource(career') > siteJs.indexOf("throw new Error('Delivery not confirmed')"));
  assert.ok(siteJs.indexOf('recordLeadSource(career') > siteJs.indexOf("document.body.dataset.preview === 'true'"));
});

test('migration v6_4: insert-only for the website, no personal columns, counts read through a team-guarded function', () => {
  const sql = fs.readFileSync(path.join(REPO, 'marketing/supabase/migrations/v6_6_leads_per_blog.sql'), 'utf8');
  const code = sql.replace(/--[^\n]*/g, '');
  const table = code.match(/create table if not exists public\.lead_sources \(([\s\S]*?)\n\);/)[1];
  const cols = [...table.matchAll(/^\s+([a-z_]+) /gm), ...code.matchAll(/add column if not exists ([a-z_]+)/g)].map((m) => m[1]);
  assert.deepEqual(cols.sort(), ['created_day', 'form', 'id', 'source_blog', 'utm_campaign', 'utm_medium', 'utm_source']);
  assert.match(code, /alter table public\.lead_sources enable row level security;/);
  assert.match(code, /revoke all on public\.lead_sources from anon, authenticated;/);
  assert.match(code, /grant insert \(form, source_blog, utm_source, utm_medium, utm_campaign\) on public\.lead_sources to anon;/);
  assert.ok(!/grant (select|update|delete|all)[^;]*on public\.lead_sources to (anon|authenticated)/i.test(code));
  assert.ok(!/for (select|update|delete|all) [^;]*on public\.lead_sources|on public\.lead_sources for (select|update|delete|all)/i.test(code));
  for (const fn of ['blog_numbers', 'digest_numbers']) {
    const body = code.slice(code.indexOf(`function public.${fn}(p_start date, p_end date)`));
    assert.match(body.slice(0, 1500), /security definer set search_path = public/);
    assert.match(body.slice(0, 1500), /or public\.is_team\(\)[\s\S]*raise exception 'not allowed'/);
    assert.match(code, new RegExp(`revoke all on function public\\.${fn}\\(date, date\\) from public, anon;`));
  }
  // digest_numbers is v6_3's, plus the blogs key
  const v63 = fs.readFileSync(path.join(REPO, 'marketing/supabase/migrations/v6_3_market_and_digest.sql'), 'utf8');
  const fnOf = (s) => s.slice(s.indexOf('create or replace function public.digest_numbers'), s.indexOf("grant execute on function public.digest_numbers"));
  assert.equal(fnOf(code).replace("    'blogs', public.blog_numbers(p_start, p_end),\n", ''), fnOf(v63.replace(/--[^\n]*/g, '')));
});

test('digest check: per-blog numbers are MEASURED values; "—" is not a number; invented ones still fail', () => {
  const numbers = {
    period: { start: '2026-11-30', end: '2026-12-06', timezone: 'Asia/Kolkata' },
    measured: { blogs_published: 2, blogs_approved: 3, blogs_waiting_review: 1, leads_generated: 12, leads_reviewed: 7, leads_handed_to_sales: 4,
      leads_accepted_by_sales: 0, leads_meetings_booked: 0, leads_rejected_by_sales: 0, leads_waiting_review: 5, site_issues_open_high: 0,
      site_issues_open: 6, site_issues_fixed: 0, market_items: 0, opportunities_new: 0, opportunities_queued: 0, competitor_changes: 0,
      runs_total: 9, runs_failed: 0, site_checks: 7, storage_pct: 41.23 },
    search_clicks: { label: 'MEASURED', value: 88 },
    website_sessions: { label: 'MEASURED', value: 310 },
    blogs: { label: 'MEASURED', rows: [{ slug: 'fake-alpha-post', visits: 57, downloads: 6, leads: 2 }, { slug: 'fake-beta-post', visits: null, downloads: null, leads: 0 }], leads_without_blog: 1 },
    estimates: {},
  };
  assert.deepEqual(measuredValues(numbers).slice(-5), [57, 6, 2, 0, 1]);
  const english = `Headline: 2 blogs went live.
Content: 2 blogs published, 3 approved, 1 waiting for your review. Top blog: fake-alpha-post, 57 visits, 6 downloads, 2 contact-form leads.
Leads: 12 leads generated, 7 reviewed by you, 4 handed to sales. Generated leads are not pipeline.
Website: 6 open issues, 0 high. 88 search clicks and 310 website sessions.
Market: nothing material.
System health: 9 runs, 0 failed. Storage at 41% of the free plan.
What needs you: review 1 blog and 5 leads waiting for review.`;
  const marathi = 'Ya aathavdyat 2 blog live zale.\n12 leads generate zale, 4 sales la dile.';
  const block = blogDigestBlock(numbers);
  assert.equal(block, ['## Blogs: visits, downloads, leads',
    '- fake-alpha-post: 57 visits, 6 downloads, 2 contact-form leads',
    '- fake-beta-post: — visits, — downloads, 0 contact-form leads',
    '- Not from a blog: 1 contact-form leads',
    '"—" = not available yet; nothing is estimated.'].join('\n'));
  const d = { kind: 'weekly', period_start: '2026-11-30', period_end: '2026-12-06', english: `${english}\n\n${block}`, marathi };
  const ok = checkDigest(d, numbers, { today: '2026-12-07' });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  // the block is required, word for word
  assert.match(checkDigest({ ...d, english }, numbers, { today: '2026-12-07' }).errors.join('\n'), /paste the "Blogs: visits, downloads, leads" block/);
  assert.match(checkDigest({ ...d, english: d.english.replace('- fake-alpha-post: 57 visits, 6', '- fake-alpha-post: 57 visits, 9') }, numbers, { today: '2026-12-07' }).errors.join('\n'), /1 line\(s\) missing or changed/);
  // an invented number elsewhere still fails
  assert.equal(checkDigest({ ...d, english: d.english.replace('Top blog: fake-alpha-post, 57 visits', 'Top blog: fake-alpha-post, 75 visits') }, numbers, { today: '2026-12-07' }).ok, false);
  // no blogs part (numbers written before v6.4): no block, nothing required
  const { blogs, ...old } = numbers;
  assert.equal(blogDigestBlock(old), null);
  assert.equal(checkDigest({ ...d, english: english.replace(' Top blog: fake-alpha-post, 57 visits, 6 downloads, 2 contact-form leads.', '') }, old, { today: '2026-12-07' }).ok, true);
  assert.ok(blogs);
});

test('brief.js blog-block prints the block from numbers.json', async () => {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'blog-block-'));
  const f = path.join(dir, 'numbers.json');
  fs.writeFileSync(f, JSON.stringify({ blogs: { label: 'MEASURED', rows: [{ slug: 'fake-post', visits: 3, downloads: null, leads: null }] } }));
  let out = '';
  const r = await briefRun(['blog-block', '--numbers', f], { stdout: { write: (x) => { out += x; } }, stderr: { write: () => {} } });
  assert.equal(r.ok, true);
  assert.equal(JSON.parse(out).block, '## Blogs: visits, downloads, leads\n- fake-post: 3 visits, — downloads, — contact-form leads\n"—" = not available yet; nothing is estimated.');
  fs.rmSync(dir, { recursive: true, force: true });
});
