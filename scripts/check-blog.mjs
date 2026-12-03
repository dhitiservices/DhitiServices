import assert from 'node:assert/strict';
import { loadPosts, pageTitle, TITLE_SUFFIX, TITLE_MIN, TITLE_MAX } from './blog-data.mjs';
// pageTitle() rules: seo_title wins; otherwise the " | Dhiti" suffix is dropped when it would exceed TITLE_MAX.
assert.equal(pageTitle({ title: 'Short title for a guide', seo_title: 'Short SEO title' }), `Short SEO title${TITLE_SUFFIX}`);
assert.equal(pageTitle({ title: 'A title that fits within the limit' }), `A title that fits within the limit${TITLE_SUFFIX}`);
const longTitle = 'A very long article title that would run past the page title limit';
assert.equal(pageTitle({ title: longTitle }), longTitle, 'long title without seo_title drops the suffix');
assert.equal(pageTitle({ title: longTitle, seo_title: 'A shorter SEO title for search' }), `A shorter SEO title for search${TITLE_SUFFIX}`);
const posts = loadPosts();
if (posts.length < 10) throw new Error('At least ten articles are required.');
for (const post of posts) {
  if (post.words < 1000) throw new Error(`${post.slug}: only ${post.words} words`);
  if (post.toc.length < 5) throw new Error(`${post.slug}: add useful sections`);
  if (post.content.includes('—')) throw new Error(`${post.slug}: remove em dashes`);
  if (post.description.length > 160) throw new Error(`${post.slug}: description exceeds 160 characters`);
  if (!/\]\(https:/.test(post.content)) throw new Error(`${post.slug}: missing source reference`);
  if (post.seo_title !== undefined && (typeof post.seo_title !== 'string' || !post.seo_title.trim() || /\n/.test(post.seo_title))) throw new Error(`${post.slug}: seo_title must be a non-empty single-line string`);
  if (String(post.seo_title || '').includes('—')) throw new Error(`${post.slug}: remove em dashes from seo_title`);
  const fullTitle = pageTitle(post);
  if (post.seo_title && (fullTitle.length > TITLE_MAX || fullTitle.length < TITLE_MIN)) throw new Error(`${post.slug}: page title "${fullTitle}" is ${fullTitle.length} characters; seo_title must make it ${TITLE_MIN}-${TITLE_MAX} (main keyword first)`);
  if (!post.seo_title && `${post.title}${TITLE_SUFFIX}`.length > TITLE_MAX) {
    // Never blocks publishing: the build drops the suffix instead. Add a seo_title to get a short, branded title.
    console.warn(`WARNING ${post.slug}: "${post.title}${TITLE_SUFFIX}" exceeds ${TITLE_MAX} characters; the page title falls back to "${fullTitle}" (${fullTitle.length}). Add a seo_title.`);
  }
  console.log(`${post.words} words | ${post.minutes} min | title ${fullTitle.length} chars | ${post.title}`);
}
console.log(`PASS: ${posts.length} articles; ${posts.reduce((n,p) => n+p.words,0)} total words.`);
