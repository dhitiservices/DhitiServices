import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import matter from 'gray-matter';
import { marked } from 'marked';
import { bodyWords, readMinutes } from './reading-time.mjs';
import { leadMagnetProblems } from './lead-magnet.mjs';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const esc = (value = '') => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Page <title> of an article: the optional `seo_title` frontmatter (for long headlines) or `title`, plus the suffix.
// Search results cut long titles, so the full <title> should stay within TITLE_MIN..TITLE_MAX characters.
// Safe fallback for posts published without seo_title (e.g. by the marketing engine): when "<title> | Dhiti" would
// exceed TITLE_MAX, the suffix is dropped (og:site_name still carries the brand). The visible H1 always uses `title`.
export const TITLE_SUFFIX = ' | Dhiti';
export const TITLE_MIN = 30;
export const TITLE_MAX = 65;
export function pageTitle(post) {
  if (post.seo_title) return `${post.seo_title}${TITLE_SUFFIX}`;
  const full = `${post.title}${TITLE_SUFFIX}`;
  return full.length > TITLE_MAX ? post.title : full;
}
export const slugify = value => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export function loadPosts() {
  return fs.readdirSync(path.join(root, 'content/blog')).filter(f => f.endsWith('.md')).map(file => {
    const { data, content } = matter(fs.readFileSync(path.join(root, 'content/blog', file), 'utf8'));
    const slug = file.replace(/\.md$/, '');
    for (const key of ['title','description','category','image','imageAlt','order','date']) {
      if (!data[key]) throw new Error(`${file}: missing ${key}`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date)) throw new Error(`${file}: date must be a quoted YYYY-MM-DD value`);
    // Markdown is trusted repository content, not a public input surface.
    // Prohibit raw HTML so articles remain content-only.
    if (/<\/?[a-z][^>]*>/i.test(content)) throw new Error(`${file}: raw HTML is not allowed`);
    // Body text and reading time: one definition for the site, the marketing engine and the dashboard (reading-time.mjs).
    const words = bodyWords(content);
    const toc = [];
    const html = marked.parse(content).replace(/<h2>(.*?)<\/h2>/g, (_, text) => {
      const id = slugify(text.replace(/<[^>]*>/g,''));
      toc.push({ id, text });
      return `<h2 id="${id}">${text}</h2>`;
    }).replace(/<a href="(https?:[^"]+)"/g, '<a target="_blank" rel="noopener noreferrer" href="$1"');
    // Lead magnet (optional here; required for new posts by the marketing engine): a malformed one stops the build.
    const lm = leadMagnetProblems(data.lead_magnet, content);
    if (lm.errors.length) throw new Error(`${file}: ${lm.errors.join('; ')}`);
    return {...data, slug, content, html, toc, words, minutes: readMinutes(words), leadMagnet: lm.leadMagnet, leadMagnetWarnings: lm.warnings};
  }).sort((a,b) => b.date.localeCompare(a.date) || a.order-b.order);
}
