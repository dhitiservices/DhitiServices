import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPack, reconcile, sha256, unbackedNumbers, packLink } from '../src/pack.js';

const ARTICLE = `---\ntitle: "Made-up guide"\ndate: "2026-12-14"\n---\n\nAnswer within 7 days. In a survey, 71% said so. It costs £1,860.\n`;
const filler = (n, w) => Array.from({ length: n }, (_, i) => `${w}${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`).join(' ');
const good = () => ({
  slug: 'made-up-guide', source_sha256: sha256(ARTICLE),
  channels: {
    linkedin: { text: `The reply was late.\n\n${filler(110, 'link')}.\n\n#TravelOperations`, first_comment: 'The full checklist:' },
    newsletter: { title: 'A late reply', subtitle: 'And how to avoid it', intro: filler(60, 'intro'), sections: [{ heading: 'One', text: filler(100, 'news') }, { heading: 'Two', text: filler(100, 'more') }], closing: 'Read the full guide.' },
    carousel: { text: 'Save this routine.', slides: Array.from({ length: 5 }, (_, i) => ({ heading: `Step ${'abcde'[i]}`, text: 'Reply within 7 days.' })), assets: [{ what: 'Cover', source: 'article cover' }] },
    instagram: { caption: 'Keep this for later. #travel', reel: { hook: 'Late again?', shots: [1, 2, 3].map(() => ({ seconds: 6, show: 'A desk', say: 'Reply within 7 days.', screen: '7 days' })), needs: [{ what: 'Voice', source: 'own recording' }] } },
  },
});

test('a complete pack passes', () => { const r = checkPack(good(), ARTICLE); assert.deepEqual(r.errors, []); assert.deepEqual(r.missing, []); });
test('a pack for an older version of the article is refused', () => { assert.match(checkPack(good(), `${ARTICLE} edited`).errors.join(), /article changed/); });
test('numbers must be in the article in the same form', () => {
  assert.deepEqual(unbackedNumbers('71% in 7 days, 1,860', ARTICLE), ['1860']);
  assert.deepEqual(unbackedNumbers('£1,860 and 70%', ARTICLE), ['70%']);
  const p = good(); p.channels.carousel.slides[0].text = 'Saves 40% of time.'; assert.match(checkPack(p, ARTICLE).errors.join(), /40% is not in the article/);
});
test('an empty channel is refused here, not by the database', () => { const p = good(); p.channels.linkedin = null; assert.match(checkPack(p, ARTICLE).errors.join(), /linkedin: is empty/); });
test('client results, hype, links and generated pictures are refused', () => {
  const p = good(); p.channels.instagram.caption = 'We helped our client. Guaranteed! https://x.y'; p.channels.carousel.assets[0].source = 'AI image';
  const e = checkPack(p, ARTICLE).errors.join(' | ');
  for (const re of [/client results/, /Guaranteed/i, /exclamation/, /no links/, /AI image/]) assert.match(e, re);
});
test('two channels cannot carry the same long sentence', () => { const p = good(); const s = filler(16, 'same'); p.channels.carousel.text = s; p.channels.instagram.caption = s; assert.match(checkPack(p, ARTICLE).errors.join(), /share the same sentence/); });
test('each channel link says where the visit came from', () => { assert.match(packLink('newsletter', 'made-up-guide'), /utm_source=groundwork&utm_medium=newsletter&utm_campaign=made-up-guide/); });

test('reconcile: stale update, live slug, past date, future date', () => {
  const now = Date.parse('2027-01-02T00:00:00Z');
  const live = { a: ARTICLE, c: ARTICLE };
  const r = reconcile([
    { id: 1, scheduled_for: '2026-12-16T05:30:00Z', body: { slug: 'a', refresh: { slug: 'a', live: { sha256: 'old' } } } },
    { id: 2, scheduled_for: '2027-01-05T05:30:00Z', body: { slug: 'a', refresh: { slug: 'a', live: { sha256: sha256(ARTICLE) } } } },
    { id: 3, scheduled_for: '2026-12-16T05:30:00Z', body: { slug: 'c' } },
    { id: 4, scheduled_for: '2026-12-14T05:30:00Z', body: { slug: 'new' } },
    { id: 5, scheduled_for: null, body: { slug: 'new2' } },
  ], (s) => live[s] || null, now);
  assert.deepEqual(r.map((x) => x.state), ['stale', 'later', 'exists', 'past', 'undated'], 'a post with no date is due now for the publisher, so it is never called safe');
  assert.equal(r[3].days_late, 18);
});
