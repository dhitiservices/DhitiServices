// Variety rules for blog posts (owner, 1 Jan 2027: the first 37 posts all had the same shape). Playbook:
// marketing/playbook/blog-formats.md. Used by scripts/check-blog.mjs and by the marketing engine (src/blogcheck.js).
// A post dated on or after VARIETY_FROM names its `format`, says what is `new_here`, and may not repeat the shape,
// opening, headings or sentences of the posts before it. Older posts are never checked.
export const VARIETY_FROM = '2027-01-01';
export const FORMATS = Object.freeze({
  decision: 'Decision guide: the reader has a case in hand and needs to know what to do',
  test: 'Test: we tried something ourselves and publish the method and every result',
  story: 'Story: one real person at Dhiti, in their own words',
  interview: 'Interview: a named person answers hard questions',
  explainer: 'Explainer: one real change in the industry, what it means, what is still unknown',
  tool: 'Tool: a calculator, template or table is the post; the text only helps to use it',
  opinion: 'Opinion: one clear position, the best case against it, and where it stops being true',
  howto: 'How-to: one task from start to finish',
});
// Real people: the words come from them, and the owner has confirmed the day they agreed (frontmatter people_approved).
export const PEOPLE_FORMATS = Object.freeze(['story', 'interview']);
// Formats whose examples are real, so the page may not say "examples are made up" (scripts/build-blog.mjs).
export const REAL_FORMATS = Object.freeze(['test', 'story', 'interview']);
export const VARIETY_WORDS_MIN = 1000, VARIETY_WORDS_MAX = 2000;
export const SECTIONS_MIN = 3, SECTIONS_MAX = 12, RECENT_N = 10, SHARED_RUN = 8;

const DAY_OR_CLOCK = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\b\d{1,2}[:.]\d{2}\b|\b\d{1,2}\s?(?:am|pm|a\.m\.|p\.m\.)(?![a-z])|\bo'clock\b/i;
const DESK_COVER = /\b(?:laptops?|monitors?|computers?|spreadsheets?|desks?|screens?)\b/i;
const FAQ = /^##\s+Frequently asked questions\s*$/im;
const plain = (s) => String(s ?? '').replace(/\r\n/g, '\n').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`>#|]/g, ' ');
const tokens = (s) => plain(s).toLowerCase().replace(/[‘’]/g, "'").match(/[\p{L}\p{N}][\p{L}\p{N}'.,%$£€-]*/gu)?.map((w) => w.replace(/[.,'-]+$/, '')) ?? [];
const key = (s) => tokens(s).join(' ');
export const headings = (md) => [...String(md ?? '').matchAll(/^##\s+(.+?)\s*$/gm)].map((m) => m[1]);
const prose = (md) => String(md ?? '').replace(/\r\n/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p && !/^(#|\||-{3,})/.test(p));
const firstSentence = (md) => { const p = plain(prose(md)[0] ?? '').replace(/\s+/g, ' ').trim(); return /^.*?[.!?](?=\s|$)/.exec(p)?.[0] ?? p; };
const runs = (md) => { const out = new Set(); for (const p of prose(md)) { const t = tokens(p); for (let i = 0; i + SHARED_RUN <= t.length; i++) out.add(t.slice(i, i + SHARED_RUN).join(' ')); } return out; };

/** The posts before `post`, newest first. Posts are { slug, date, order, content, format }. */
export const postsBefore = (post, posts) => posts
  .filter((p) => p.slug !== post.slug && (String(p.date) < String(post.date) || (String(p.date) === String(post.date) && Number(p.order) < Number(post.order))))
  .sort((a, b) => String(b.date).localeCompare(String(a.date)) || Number(b.order) - Number(a.order)).slice(0, RECENT_N);

/** Problems of one post ({ slug, format, new_here, people_approved, imageAlt, content, words }) against `recent` (newest first). */
export function varietyProblems(post, recent = []) {
  const e = [];
  const md = post.content;
  if (!Object.hasOwn(FORMATS, String(post.format))) e.push(`format must be one of ${Object.keys(FORMATS).join(', ')}`);
  else {
    if (recent[0]?.format === post.format) e.push(`format "${post.format}" is the same as the previous post's (${recent[0].slug}); choose another`);
    if (recent.slice(0, 5).filter((p) => p.format === post.format).length >= 2) e.push(`format "${post.format}" was already used twice in the last 5 posts`);
    if (PEOPLE_FORMATS.includes(post.format) && !/^\d{4}-\d{2}-\d{2}$/.test(String(post.people_approved ?? ''))) e.push(`a ${post.format} needs people_approved: the day (YYYY-MM-DD) the person agreed to their name and words; only the owner can give it`);
  }
  if (tokens(post.new_here).length < 8) e.push('new_here must say in one sentence what this post has that no other page has (our own test, figures, a person, a tool, a clearer answer)');
  const h = headings(md);
  if (h.length < SECTIONS_MIN || h.length > SECTIONS_MAX) e.push(`${h.length} "##" sections; use ${SECTIONS_MIN} to ${SECTIONS_MAX}, as many as the subject has parts`);
  const counts = recent.slice(0, 2).map((p) => headings(p.content).length);
  if (counts.length === 2 && counts.every((n) => n === h.length)) e.push(`${h.length} sections, the same as the last two posts; let the subject set the shape`);
  if (Number.isFinite(post.words) && (post.words < VARIETY_WORDS_MIN || post.words > VARIETY_WORDS_MAX)) e.push(`${post.words} words of body text; use ${VARIETY_WORDS_MIN} to ${VARIETY_WORDS_MAX}`);
  const first = firstSentence(md);
  if (DAY_OR_CLOCK.test(first)) e.push(`the first sentence opens on a weekday or a clock time ("${first.slice(0, 70)}"); 21 of the first 37 posts did that`);
  const start = tokens(first).slice(0, 3).join(' ');
  const sameStart = recent.find((p) => start && tokens(firstSentence(p.content)).slice(0, 3).join(' ') === start);
  if (sameStart) e.push(`the first words "${start}" also open ${sameStart.slug}`);
  const last = plain(prose(md).at(-1)).trim();
  if (/^dhiti (?:supports|runs|helps|works)\b/i.test(last) || /we would be glad to help/i.test(last)) e.push('the post ends with the stock "Dhiti supports ... we would be glad to help" paragraph; end on the subject');
  if (FAQ.test(md) && recent.slice(0, 3).filter((p) => FAQ.test(p.content)).length >= 2) e.push('a FAQ section in 3 of 4 posts in a row; leave it out unless readers really ask these questions');
  const mine = new Map(h.filter((t) => !/^frequently asked questions$/i.test(t)).map((t) => [key(t), t]));
  for (const p of recent) for (const t of headings(p.content)) if (mine.has(key(t))) e.push(`heading "${t}" is also in ${p.slug}`);
  const own = runs(md);
  for (const p of recent) { const hit = [...runs(p.content)].find((r) => own.has(r)); if (hit) e.push(`"${hit}" is word for word in ${p.slug}; say it in a new way`); }
  if (DESK_COVER.test(String(post.imageAlt ?? ''))) e.push('the cover is another desk or screen photo; show the subject itself (blog-formats.md section 4)');
  return e;
}
