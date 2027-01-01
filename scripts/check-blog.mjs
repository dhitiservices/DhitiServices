import fs from 'node:fs';
import assert from 'node:assert/strict';
import { loadPosts, pageTitle, TITLE_SUFFIX, TITLE_MIN, TITLE_MAX } from './blog-data.mjs';
import { leadMagnetProblems, leadMagnetPdf, leadMagnetFingerprint, LEAD_MAGNET_MANIFEST } from './lead-magnet.mjs';
import { withUtm, hasUtm, ctaUtmWarnings } from './utm.mjs';
import { faqProblems, FAQ_HEADING } from './blog-faq.mjs';
import { varietyProblems, postsBefore, VARIETY_FROM } from './blog-variety.mjs';
// Hard rules (owner, 7 Dec 2026). Every post: the FAQ form (scripts/blog-faq.mjs, so the site can build FAQPage
// schema) and a page title within TITLE_MAX (a title too long for " | Dhiti" needs a seo_title). Posts dated on or
// after RULES_FROM (written under the house rules, marketing/playbook/blog-writing.md sections 9 and 11) also need
// 1,200 to 1,500 words of body text (up to 1,800 with a length_reason) and a lead_magnet. Older posts are listed only.
const RULES_FROM = '2026-12-05';
const BODY_MIN = 1200, BODY_TARGET_MAX = 1500, BODY_MAX = 1800;
// Posts dated on or after VARIETY_FROM follow scripts/blog-variety.mjs instead (owner, 1 Jan 2027): a named format, no
// fixed shape, 1,000 to 2,000 words, and a lead magnet only when it helps.
const fixture = (over = {}) => ({ slug: 'new', format: 'decision', new_here: 'Our own table of who pays in each of the four booking cases.', imageAlt: 'A hotel key on a marble counter', words: 1300, content: `Nobody agrees who pays when software books the wrong room.\n\n## Find out who charged the card\n\nAsk the bank.\n\n## Then look at the rate\n\nRead it.\n\n## What is still open\n\nThe rules may change.\n`, ...over });
const old = (slug, over = {}) => ({ slug, content: `It is 9:40 on a Monday.\n\n${Array.from({ length: 8 }, (_, i) => `## ${slug} part ${i}\n\nText.`).join('\n\n')}\n`, ...over });
const variety = (over, recent = [old('a'), old('b')]) => varietyProblems(fixture(over), recent).join(' | ');
assert.equal(variety(), '', 'a post with its own shape passes');
assert.match(variety({ content: old('c').content }), /same as the last two posts.*weekday or a clock time/);
assert.match(variety({ format: 'guide' }), /format must be one of/);
assert.match(variety({}, [old('a', { format: 'decision' })]), /same as the previous post's/);
assert.match(variety({ format: 'story' }), /people_approved/);
assert.match(variety({ new_here: 'Nice post' }), /new_here/);
assert.match(variety({ imageAlt: 'A manager at a laptop' }), /desk or screen photo/);
assert.match(variety({ content: `${fixture().content}\nDhiti supports hotels with back-office work.\n` }), /stock "Dhiti supports/);
// FAQ form: the questions must be ### headings under "## Frequently asked questions".
assert.deepEqual(faqProblems(`## ${FAQ_HEADING}\n\n### Is it due?\n\nYes.\n`).errors, []);
assert.equal(faqProblems('## Questions teams ask about refunds\n\n**Is it due?**\nYes.\n\n**Is it late?**\nNo.\n').errors.length, 3);
// pageTitle() rules: seo_title wins; otherwise the " | Dhiti" suffix is dropped when it would exceed TITLE_MAX.
assert.equal(pageTitle({ title: 'Short title for a guide', seo_title: 'Short SEO title' }), `Short SEO title${TITLE_SUFFIX}`);
assert.equal(pageTitle({ title: 'A title that fits within the limit' }), `A title that fits within the limit${TITLE_SUFFIX}`);
const longTitle = 'A very long article title that would run past the page title limit';
assert.equal(pageTitle({ title: longTitle }), longTitle, 'long title without seo_title drops the suffix');
assert.equal(pageTitle({ title: longTitle, seo_title: 'A shorter SEO title for search' }), `A shorter SEO title for search${TITLE_SUFFIX}`);
// Lead magnet rules (scripts/lead-magnet.mjs): numbers must come from the post; the PDF is a valid, complete file.
const lmBody = 'Step one: confirm the business date within 30 days. Reconcile payments every night and review the reports.';
const lmGood = { title: 'Night audit checklist', type: 'checklist', items: ['Confirm the business date.', 'Reconcile payments every night.', 'Review the reports within 30 days.', 'Write down what you cannot fix.'] };
assert.deepEqual(leadMagnetProblems(lmGood, lmBody).errors, []);
assert.match(leadMagnetProblems({ ...lmGood, items: [...lmGood.items, 'Close within 48 hours.'] }, lmBody).errors.join(), /"48" is not in the post/);
assert.match(leadMagnetProblems({ ...lmGood, type: 'ebook' }, lmBody).errors.join(), /type must be one of/);
assert.equal(leadMagnetProblems(undefined, lmBody).leadMagnet, null);
const lmPdf = leadMagnetPdf({ slug: 'night-audit', postTitle: 'Night audit', leadMagnet: lmGood }).toString('latin1');
assert(lmPdf.startsWith('%PDF-1.4') && lmPdf.endsWith('%%EOF\n'), 'lead magnet PDF is complete');
const xrefAt = Number(lmPdf.match(/startxref\n(\d+)/)[1]);
assert.equal(lmPdf.slice(xrefAt, xrefAt + 4), 'xref', 'PDF startxref points at the xref table');
// UTM tags (scripts/utm.mjs, owner step 9): contact/CTA links on a post carry utm_source=blog&utm_medium=cta&utm_campaign=<slug>.
assert.equal(withUtm('../../contact/index.html', 'blog', 'night-audit'), '../../contact/index.html?utm_source=blog&utm_medium=cta&utm_campaign=night-audit');
assert(hasUtm('/contact/?utm_source=blog&amp;utm_medium=cta&amp;utm_campaign=night-audit'));
assert.equal(ctaUtmWarnings('[Talk to us](/contact/) or [read](../other-post/)', 'night-audit').length, 1, 'an untagged contact link is reported');
assert.deepEqual(ctaUtmWarnings('[Talk to us](/contact/?utm_source=blog&utm_medium=cta&utm_campaign=night-audit)', 'night-audit'), []);
const posts = loadPosts();
const noLeadMagnet = [];
if (posts.length < 10) throw new Error('At least ten articles are required.');
for (const post of posts) {
  if (post.words < 1000) throw new Error(`${post.slug}: only ${post.words} words`);
  const varied = String(post.date) >= VARIETY_FROM;
  if (varied) {
    const problems = varietyProblems(post, postsBefore(post, posts));
    if (problems.length) throw new Error(`${post.slug}: ${problems.join('; ')} (marketing/playbook/blog-formats.md)`);
  }
  if (!varied && post.toc.length < 5) throw new Error(`${post.slug}: add useful sections`);
  if (post.content.includes('—')) throw new Error(`${post.slug}: remove em dashes`);
  if (post.description.length > 160) throw new Error(`${post.slug}: description exceeds 160 characters`);
  if (!/\]\(https:/.test(post.content)) throw new Error(`${post.slug}: missing source reference`);
  if (post.seo_title !== undefined && (typeof post.seo_title !== 'string' || !post.seo_title.trim() || /\n/.test(post.seo_title))) throw new Error(`${post.slug}: seo_title must be a non-empty single-line string`);
  if (String(post.seo_title || '').includes('—')) throw new Error(`${post.slug}: remove em dashes from seo_title`);
  const fullTitle = pageTitle(post);
  if (post.seo_title && (fullTitle.length > TITLE_MAX || fullTitle.length < TITLE_MIN)) throw new Error(`${post.slug}: page title "${fullTitle}" is ${fullTitle.length} characters; seo_title must make it ${TITLE_MIN}-${TITLE_MAX} (main keyword first)`);
  if (!post.seo_title && `${post.title}${TITLE_SUFFIX}`.length > TITLE_MAX) throw new Error(`${post.slug}: "${post.title}${TITLE_SUFFIX}" is ${post.title.length + TITLE_SUFFIX.length} characters (max ${TITLE_MAX}); add a seo_title (42-57 characters, main keyword first)`);
  // Owner, 8 Dec 2026: the word "illustrative" (any form) never appears in a post. Mark a made-up example with
  // "For example" / "Say" / "Suppose" at the start of its paragraph, or as the reader's own scenario with "your".
  const lm = post.lead_magnet && typeof post.lead_magnet === 'object' ? [post.lead_magnet.title, ...(Array.isArray(post.lead_magnet.items) ? post.lead_magnet.items : [])] : [];
  for (const [name, value] of [['body', post.content], ['title', post.title], ['seo_title', post.seo_title], ['description', post.description], ['imageAlt', post.imageAlt], ['lead_magnet', lm.join(' ')]]) {
    const m = String(value ?? '').match(/illustrativ\w*/i);
    if (m) throw new Error(`${post.slug}: the ${name} says "${m[0]}"; the owner's rule: the word "illustrative" never appears in a post. Mark a made-up example with "For example", "Say" or "Suppose" at the start of its paragraph, or write it as the reader's own scenario with "your"`);
  }
  const faq = faqProblems(post.content);
  if (faq.errors.length) throw new Error(`${post.slug}: ${faq.errors.join('; ')}`);
  if (String(post.date) >= RULES_FROM && !varied) {
    const reason = typeof post.length_reason === 'string' && post.length_reason.trim();
    if (post.words < BODY_MIN || post.words > BODY_MAX || (post.words > BODY_TARGET_MAX && !reason)) throw new Error(`${post.slug}: ${post.words} words of body text; a post dated ${RULES_FROM} or later needs ${BODY_MIN}-${BODY_TARGET_MAX} (up to ${BODY_MAX} only with a length_reason)`);
    if (!post.leadMagnet) throw new Error(`${post.slug}: a post dated ${RULES_FROM} or later needs a valid lead_magnet (marketing/playbook/blog-writing.md section 11)`);
  }
  if (!post.leadMagnet) noLeadMagnet.push(post.slug);
  for (const w of post.leadMagnetWarnings) console.warn(`WARNING ${post.slug}: ${w}`);
  // Never blocks publishing: the build tags the template's own contact links; this is for links typed into a post.
  for (const w of ctaUtmWarnings(post.content, post.slug)) console.warn(`WARNING ${post.slug}: ${w}`);
  console.log(`${post.words} words | ${post.minutes} min | title ${fullTitle.length} chars | ${post.leadMagnet ? `${post.leadMagnet.type} PDF` : 'no lead magnet'}${post.regulationPost ? ` | regulation post, "Last checked" ${post.lastCheck.day} (from ${post.lastCheck.from})` : ''} | ${post.title}`);
}
// Never blocks publishing: posts published before the lead magnet rule (Dec 2026) may not have one yet.
// Designed PDFs (scripts/lead-magnet-render.mjs): a post whose committed PDF is missing or older than its lead magnet
// gets the plain built-in PDF until someone runs `npm run lead-magnets` and commits the result.
const lmManifest = fs.existsSync(LEAD_MAGNET_MANIFEST) ? JSON.parse(fs.readFileSync(LEAD_MAGNET_MANIFEST, 'utf8')) : {};
const plainPdf = posts.filter((p) => p.leadMagnet && (lmManifest[p.slug] !== leadMagnetFingerprint({ slug: p.slug, postTitle: p.title, leadMagnet: p.leadMagnet }) || !fs.existsSync(`public/resources/${p.slug}.pdf`))).map((p) => p.slug);
if (plainPdf.length) console.warn(`WARNING: ${plainPdf.length} lead magnet PDF(s) are not designed yet or are out of date, so the plain PDF is served: ${plainPdf.join(', ')}. Run npm run lead-magnets (needs the SF Pro Display files) and commit public/resources/.`);
if (noLeadMagnet.length) console.warn(`WARNING: ${noLeadMagnet.length} of ${posts.length} posts have no lead_magnet (one downloadable checklist, template or worksheet built from the post's own method; marketing/playbook/blog-writing.md section 11): ${noLeadMagnet.join(', ')}`);
console.log(`PASS: ${posts.length} articles; ${posts.reduce((n,p) => n+p.words,0)} total words.`);
