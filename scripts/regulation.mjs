// Regulation posts on the website (owner step 6, Dec 2026: author and trust). A regulation post shows
// "Last checked: <date>" in its byline (scripts/build-blog.mjs); scripts/check-blog.mjs lists each one with that date.
//
// The rule has ONE definition, marketing/engine/src/regulation.js (the 60-day re-check, playbook/revisions.md
// section 9). The block below is a verbatim copy, so the site and the engine always agree on which posts are
// regulation posts and on the last check (marketing/engine/test/author.test.mjs fails if the copies differ).
//   - regulation post: frontmatter `regulation: true`, or a regulator name (DGCA, GST, IATA, BSP, RBI, FEMA, TDS,
//     income tax, DPDP, GDPR) in the title, seo_title, description, slug or a `##`/`###` heading, or a law word (law,
//     regulation, circular, notification, gazette, statute, "data protection", "privacy law", "Act") in the title, seo_title, description or slug;
//     `regulation: false` overrides.
//   - last check (the date shown): the latest of `last_checked`, `updated` and `date`. A post that was never
//     re-checked has no `last_checked` (a new post's `date` is its first check) and shows its updated date, or its
//     published date when it was never updated.

// ---- regulation post rule (scripts/regulation.mjs keeps a verbatim copy for the website; test/author.test.mjs) ----
export const REGULATORS = Object.freeze(['DGCA', 'GST', 'CGST', 'IGST', 'SGST', 'IATA', 'BSP', 'RBI', 'FEMA', 'TDS', 'income tax', 'DPDP', 'GDPR']);
export const LAW_WORDS = Object.freeze(['law', 'laws', 'regulation', 'regulations', 'regulatory', 'circular', 'circulars', 'notification', 'notifications', 'gazette', 'statute', 'statutes', 'statutory', 'data protection', 'privacy law', 'privacy laws']);

const wordsRe = (list) => new RegExp(`(?<![\\p{L}\\p{N}])(${list.map((w) => w.replace(/ /g, '[\\s-]+')).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
const REGULATOR_RE = wordsRe(REGULATORS);
const LAW_RE = wordsRe(LAW_WORDS);
/** "the Companies Act", "Carriage by Air Act": case-sensitive, so "act fast" is not a law. */
const ACT_RE = /(?<![\p{L}\p{N}])(Acts?)(?![\p{L}\p{N}])/gu;
const found = (re, text) => [...String(text ?? '').matchAll(re)].map((m) => m[1].toLowerCase().replace(/[\s-]+/g, ' '));

/** `##`/`###` headings of a markdown body. */
const headings = (md) => String(md ?? '').split('\n').filter((l) => /^#{2,3}\s/.test(l)).map((l) => l.replace(/^#+\s*/, ''));

/** Is the post a regulation post? -> { regulation, why: 'frontmatter' | 'words' | null, matched: [...] } */
export function regulationSignals(post = {}) {
  if (post.regulation === true) return { regulation: true, why: 'frontmatter', matched: [] };
  if (post.regulation === false) return { regulation: false, why: 'frontmatter', matched: [] };
  const meta = [post.title, post.seo_title, post.description, String(post.slug ?? '').replace(/-/g, ' ')].join(' \n ');
  const matched = [...new Set([...found(REGULATOR_RE, `${meta} \n ${headings(post.content).join(' \n ')}`), ...found(LAW_RE, meta), ...found(ACT_RE, [post.title, post.seo_title, post.description].join(' \n '))])];
  return matched.length ? { regulation: true, why: 'words', matched } : { regulation: false, why: null, matched: [] };
}

const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** The post's last check: the latest of last_checked, updated and date. -> { day, from } */
export function lastCheckOf(post = {}) {
  let best = { day: null, from: null };
  for (const k of ['date', 'updated', 'last_checked']) if (isDay(post[k]) && (!best.day || post[k] >= best.day)) best = { day: post[k], from: k };
  return best;
}
// ---- end of regulation post rule ----
