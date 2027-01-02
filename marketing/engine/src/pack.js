// Channel packs (Studio v8): from one live article, one coherent set of posts for the channels people read us on:
// a LinkedIn company post, an issue of the weekly Groundwork newsletter, a carousel brief, and an Instagram caption with
// a reel production brief. This file only checks text. Saving needs save_channel_pack on the engine server and the v8_0
// migration; approving happens per channel in the dashboard; nothing here can post.
//
// pack.json: { slug, source_sha256, channels: {
//   linkedin:   { text, first_comment },
//   newsletter: { title, subtitle, intro, sections: [{ heading, text }], closing },
//   carousel:   { text, slides: [{ heading, text }], assets: [{ what, source }] },
//   instagram:  { caption, reel: { hook, shots: [{ seconds, show, say, screen }], needs: [{ what, source }] } } } }
import { createHash } from 'node:crypto';
import { validateCaption, validateFirstComment, TAG_LINE } from './social.js';
import { withUtm } from './utm.js';

export const PACK_CHANNELS = ['linkedin', 'newsletter', 'carousel', 'instagram'];
/** Where a picture or clip may come from. Everything else (generated people, client photos without consent) is refused. */
export const ASSET_SOURCES = ['article cover', 'own design', 'own photo', 'own recording', 'licensed stock'];
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const str = (v) => String(v ?? '').replace(/\r\n?/g, '\n').trim();
const words = (t) => str(t).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}]/u;

/** The article's text without links' addresses, so a year inside a URL never backs a number. */
export const articleText = (md) => str(md).replace(/^---\n[\s\S]*?\n---\n/, '').replace(/\]\([^)]*\)/g, ']');
const NUM = /(?:[£$€₹]\s?)?\d[\d,]*(?:\.\d+)?(?:\s?%)?/g;
const normNum = (s) => s.replace(/[\s,]/g, '');
/** Numbers in `text` that the article does not contain in the same form (71% is not backed by 71). */
export function unbackedNumbers(text, article) {
  const have = new Set((articleText(article).match(NUM) || []).map(normNum));
  return [...new Set((str(text).match(NUM) || []).map(normNum))].filter((n) => !have.has(n));
}

/** House rules for any text of a pack. */
function textProblems(label, text, article, { numbers = true } = {}) {
  const t = str(text); const out = [];
  if (!t) return [`${label}: is empty`];
  if (/[—–]/.test(t)) out.push(`${label}: no long dashes`);
  if (t.includes('!')) out.push(`${label}: no exclamation marks`);
  if (EMOJI.test(t)) out.push(`${label}: no emojis`);
  if (/\billustrative\b/i.test(t)) out.push(`${label}: label an example with "For example" or "Say", not "illustrative"`);
  if (/\b(our clients?|we helped|case study|client story|testimonial)\b/i.test(t)) out.push(`${label}: no client results or stories (none are recorded)`);
  if (/\b(guarantee[ds]?|world[- ]class|game[- ]chang\w+|revolutioni[sz]e\w*|unlock|seamless(ly)?|24\/7)\b/i.test(t)) out.push(`${label}: promise or hype word "${t.match(/\b(guarantee[ds]?|world[- ]class|game[- ]chang\w+|revolutioni[sz]e\w*|unlock|seamless(ly)?|24\/7)\b/i)[0]}"`);
  if (/https?:\/\/|www\./i.test(t)) out.push(`${label}: no links in the text; the tagged article link is added for you`);
  if (numbers) { const n = unbackedNumbers(t, article); if (n.length) out.push(`${label}: ${n.join(', ')} ${n.length === 1 ? 'is' : 'are'} not in the article`); }
  return out;
}
/** Two channels must not carry the same 14 words in a row: each is written for its own readers. */
function sharedRun(a, b, k = 14) {
  const w = (t) => str(t).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).filter(Boolean);
  const x = w(a); const y = ` ${w(b).join(' ')} `;
  for (let i = 0; i + k <= x.length; i++) { const s = x.slice(i, i + k).join(' '); if (y.includes(` ${s} `)) return s; }
  return null;
}

/** -> { ok, errors, warnings, channels: [...] }. `article` is the live markdown file's full text. */
export function checkPack(pack, article) {
  const errors = []; const warnings = [];
  const c = pack?.channels || {};
  const names = Object.keys(c);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(pack?.slug || '')) errors.push('slug is missing');
  if (!names.length) errors.push('the pack has no channels');
  for (const n of names) if (!PACK_CHANNELS.includes(n)) errors.push(`unknown channel "${n}"`);
    else if (!c[n] || typeof c[n] !== 'object' || Array.isArray(c[n])) errors.push(`${n}: is empty; leave the channel out instead`);
  if (pack?.source_sha256 !== sha256(article)) errors.push('the article changed after this pack was written (source_sha256); read it again and update the pack');

  if (c.linkedin) {
    const e = validateCaption(c.linkedin.text); if (e) errors.push(`linkedin: ${e}`);
    const f = validateFirstComment(c.linkedin.first_comment); if (f) errors.push(`linkedin: ${f}`);
    errors.push(...textProblems('linkedin', c.linkedin.text, article), ...textProblems('linkedin first comment', c.linkedin.first_comment, article));
    const n = str(c.linkedin.text).length; if (n < 700 || n > 1300) warnings.push(`linkedin: ${n} characters; 700 to 1,300 reads best`);
    if (!TAG_LINE.test(str(c.linkedin.text).split('\n').pop())) warnings.push('linkedin: add 1 to 3 hashtags on the last line');
  }
  if (c.newsletter) {
    const x = c.newsletter; const sec = Array.isArray(x.sections) ? x.sections : [];
    for (const [k, v] of [['title', x.title], ['subtitle', x.subtitle], ['intro', x.intro], ['closing', x.closing]]) errors.push(...textProblems(`newsletter ${k}`, v, article));
    sec.forEach((s, i) => errors.push(...textProblems(`newsletter section ${i + 1}`, `${s?.heading || ''}\n${s?.text || ''}`, article)));
    if (sec.length < 2 || sec.length > 5) errors.push('newsletter: 2 to 5 sections');
    if (str(x.title).length > 100) errors.push('newsletter: title over 100 characters');
    const n = words([x.intro, ...sec.map((s) => `${s?.heading} ${s?.text}`), x.closing].join(' ')); if (n < 250 || n > 700) errors.push(`newsletter: ${n} words; 250 to 700`);
  }
  const assets = (label, list) => {
    if (!Array.isArray(list) || !list.length) return errors.push(`${label}: list the pictures or clips it needs and where each comes from`);
    for (const a of list) { if (!str(a?.what)) errors.push(`${label}: an asset has no description`); if (!ASSET_SOURCES.includes(a?.source)) errors.push(`${label}: asset source "${a?.source}" is not allowed (${ASSET_SOURCES.join(', ')})`); }
    return null;
  };
  if (c.carousel) {
    const s = Array.isArray(c.carousel.slides) ? c.carousel.slides : [];
    if (s.length < 5 || s.length > 10) errors.push('carousel: 5 to 10 slides');
    errors.push(...textProblems('carousel post text', c.carousel.text, article));
    s.forEach((x, i) => {
      errors.push(...textProblems(`carousel slide ${i + 1}`, `${x?.heading || ''}\n${x?.text || ''}`, article));
      if (str(x?.heading).length > 70) errors.push(`carousel slide ${i + 1}: heading over 70 characters`);
      if (str(x?.text).length > 220) errors.push(`carousel slide ${i + 1}: text over 220 characters`);
    });
    assets('carousel', c.carousel.assets);
  }
  if (c.instagram) {
    const r = c.instagram.reel || {}; const shots = Array.isArray(r.shots) ? r.shots : [];
    errors.push(...textProblems('instagram caption', c.instagram.caption, article));
    if (str(c.instagram.caption).length > 2200) errors.push('instagram: caption over 2,200 characters');
    if ((str(c.instagram.caption).match(/#/g) || []).length > 5) errors.push('instagram: 5 hashtags at most');
    errors.push(...textProblems('reel hook', r.hook, article));
    if (shots.length < 3) errors.push('reel: at least 3 shots');
    let total = 0;
    shots.forEach((x, i) => {
      const sec = Number(x?.seconds); total += sec || 0;
      if (!(sec >= 1 && sec <= 20)) errors.push(`reel shot ${i + 1}: 1 to 20 seconds`);
      if (!str(x?.show)) errors.push(`reel shot ${i + 1}: say what is on screen`);
      errors.push(...textProblems(`reel shot ${i + 1}`, `${x?.say || ''}\n${x?.screen || ''}`, article));
      const pace = words(x?.say) / (sec || 1); if (pace > 3.2) warnings.push(`reel shot ${i + 1}: ${words(x.say)} words in ${sec} s is too fast to say`);
    });
    if (total < 15 || total > 60) errors.push(`reel: ${total} seconds; 15 to 60`);
    assets('reel', r.needs);
  }
  const body = { linkedin: c.linkedin?.text, newsletter: c.newsletter && [c.newsletter.intro, ...(c.newsletter.sections || []).map((s) => s.text)].join('\n'), carousel: c.carousel?.text, instagram: c.instagram?.caption };
  const have = PACK_CHANNELS.filter((n) => body[n]);
  for (let i = 0; i < have.length; i++) for (let j = i + 1; j < have.length; j++) { const run = sharedRun(body[have[i]], body[have[j]]); if (run) errors.push(`${have[i]} and ${have[j]} share the same sentence ("${run.slice(0, 60)}..."); write each for its own readers`); }
  return { ok: errors.length === 0, slug: pack?.slug || null, channels: names.filter((n) => PACK_CHANNELS.includes(n)), missing: PACK_CHANNELS.filter((n) => !names.includes(n)), errors, warnings };
}

/** The tagged link each channel carries, so GA4 and the enquiry form can tell which one brought the visit. */
export const packLink = (channel, slug) => withUtm(`https://www.dhitiservices.com/blog/${slug}/`, { linkedin: 'linkedin', newsletter: 'newsletter', carousel: 'linkedin', instagram: 'instagram' }[channel], slug);

/* ------------------------------------------------------------------ reconcile */
/**
 * Approved posts against the website files, before anyone restarts publishing. Read only. state:
 *   stale   an update written from an older version of the live post (the publisher refuses it)
 *   exists  a new post whose slug is already live          past    its date passed: it would go out on the next run
 *   undated approved with no date: the publisher reads that as due now
 *   ready   nothing in the way                             later   its date has not come
 */
export function reconcile(items, liveFile, now = Date.now()) {
  return items.map((i) => {
    const slug = i.body?.refresh?.slug || i.body?.slug || null;
    const live = slug ? liveFile(slug) : null;
    const due = i.scheduled_for ? Date.parse(i.scheduled_for) <= now : false;
    const days = due ? Math.floor((now - Date.parse(i.scheduled_for)) / 86400000) : 0;
    const base = { id: i.id, title: i.title, slug, update: Boolean(i.body?.refresh), scheduled_for: i.scheduled_for, days_late: days };
    if (i.body?.refresh) {
      const from = i.body.refresh.live?.sha256;
      if (!live) return { ...base, state: 'stale', advice: 'The live post was not found. Do not publish; write the update again.' };
      if (sha256(live) !== from) return { ...base, state: 'stale', advice: 'The live post changed since. Do not publish; take it back and write the update from the live text.' };
    } else if (live) return { ...base, state: 'exists', advice: 'This address is already live. Do not publish; compare the two and take this one back.' };
    if (!i.scheduled_for) return { ...base, state: 'undated', advice: 'It has no date, so it would go out on the first run. Give it a date or take it back.' };
    if (!due) return { ...base, state: 'later', advice: 'Goes out on its date when publishing runs.' };
    return { ...base, state: days >= 1 ? 'past' : 'ready', advice: days >= 1 ? 'Would go out on the first run. Read it again, then give it a new date or take it back.' : 'Goes out on the next run.' };
  });
}
