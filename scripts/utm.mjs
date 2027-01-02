// UTM tags on every Dhiti link we place (owner step 9, Dec 2026: "measure leads per blog").
// ONE definition, used by the website build (scripts/build-site.mjs, check-blog.mjs) and, as a verbatim copy, by the
// engine (marketing/engine/src/utm.js; marketing/engine/test/utm.test.mjs fails if the two ever differ).
//
// The tags (playbook/site-report.md "Leads per blog"):
//   blog     utm_source=blog      utm_medium=cta     the contact/CTA links on a post (never its article links)
//   pdf      utm_source=blog      utm_medium=pdf     the link back to the post inside its lead magnet PDF
//   linkedin utm_source=linkedin  utm_medium=social  the blog link in a LinkedIn first comment
//   youtube  utm_source=youtube   utm_medium=video   the blog link in a reel's caption (the YouTube Shorts description)
//   utm_campaign is always the blog slug.
// Not "organic" for the blog: GA4 files any utm_medium=organic visit under Organic Search.
// Only source attribution travels in a link: never anything about the person.

export const UTM_CHANNELS = Object.freeze({
  blog: Object.freeze({ source: 'blog', medium: 'cta' }),
  pdf: Object.freeze({ source: 'blog', medium: 'pdf' }),
  linkedin: Object.freeze({ source: 'linkedin', medium: 'social' }),
  newsletter: Object.freeze({ source: 'groundwork', medium: 'newsletter' }),
  instagram: Object.freeze({ source: 'instagram', medium: 'social' }),
  youtube: Object.freeze({ source: 'youtube', medium: 'video' }),
});
export const UTM_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];

/** { utm_source, utm_medium, utm_campaign } for a channel and a blog slug. Throws on an unknown channel or bad slug. */
export function utmParams(channel, slug) {
  const c = UTM_CHANNELS[channel];
  if (!c) throw new Error(`unknown UTM channel "${channel}" (use ${Object.keys(UTM_CHANNELS).join(', ')})`);
  if (typeof slug !== 'string' || !UTM_SLUG.test(slug)) throw new Error(`UTM campaign must be a blog slug (got "${slug}")`);
  return { utm_source: c.source, utm_medium: c.medium, utm_campaign: slug };
}

/**
 * The href with the channel's UTM tags (any earlier utm_* replaced; other parameters and the #fragment kept).
 * Works for absolute and relative hrefs alike ("../../contact/index.html" stays relative).
 */
export function withUtm(href, channel, slug) {
  const tags = utmParams(channel, slug);
  const s = String(href ?? '');
  const hashAt = s.indexOf('#');
  const hash = hashAt < 0 ? '' : s.slice(hashAt);
  const noHash = hashAt < 0 ? s : s.slice(0, hashAt);
  const qAt = noHash.indexOf('?');
  const base = qAt < 0 ? noHash : noHash.slice(0, qAt);
  const q = new URLSearchParams(qAt < 0 ? '' : noHash.slice(qAt + 1));
  for (const k of UTM_KEYS) q.delete(k);
  for (const [k, v] of Object.entries(tags)) q.append(k, v);
  return `${base}?${q.toString()}${hash}`;
}

/** true when the href carries utm_source, utm_medium and utm_campaign. */
export function hasUtm(href) {
  const s = String(href ?? '').replaceAll('&amp;', '&').split('#')[0];
  const qAt = s.indexOf('?');
  if (qAt < 0) return false;
  const q = new URLSearchParams(s.slice(qAt + 1));
  return ['utm_source', 'utm_medium', 'utm_campaign'].every((k) => Boolean(q.get(k)));
}

/** A link to Dhiti's contact page (relative, root-relative or absolute on dhitiservices.com). */
export function isContactHref(href) {
  const s = String(href ?? '').trim().split(/[?#]/)[0];
  if (/^https?:\/\//i.test(s)) return /^https?:\/\/(?:www\.)?dhitiservices\.com\/contact(?:\/(?:index\.html)?)?$/i.test(s);
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return false; // mailto:, tel:, other sites
  return /(?:^|\/)contact(?:\/(?:index\.html)?)?$/i.test(s);
}

const DHITI_URL = /https?:\/\/(?:www\.)?dhitiservices\.com(?:\/[^\s<>"'()[\]]*)?/gi;

/** Every https://www.dhitiservices.com/... address in plain text gets the channel's tags (trailing punctuation kept). */
export function tagDhitiLinks(text, channel, slug) {
  utmParams(channel, slug);
  return String(text ?? '').replace(DHITI_URL, (m) => {
    const trail = m.match(/[.,;:!?]+$/)?.[0] || '';
    const url = trail ? m.slice(0, -trail.length) : m;
    return withUtm(url, channel, slug) + trail;
  });
}

/**
 * Contact/CTA links written in a post's markdown (or HTML) that lack UTM tags. Warnings only: the site build tags
 * the template's own contact links itself; a contact link typed into the text must carry
 * utm_source=blog&utm_medium=cta&utm_campaign=<slug> (withUtm(href, 'blog', slug)).
 */
export function ctaUtmWarnings(markdown, slug) {
  const out = [];
  const hrefs = [...String(markdown ?? '').matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|href="([^"]+)"/g)].map((m) => m[1] || m[2]);
  for (const href of hrefs) {
    if (!isContactHref(href)) continue;
    if (!hasUtm(href)) out.push(`contact link ${href} has no UTM tags; use ${UTM_SLUG.test(String(slug)) ? withUtm(href, 'blog', slug) : `${href}?utm_source=blog&utm_medium=cta&utm_campaign=<slug>`} so a lead from this post is counted`);
  }
  return out;
}
