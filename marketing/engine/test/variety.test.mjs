// Variety rules (owner, 1 Jan 2027; scripts/blog-variety.mjs, playbook/blog-formats.md) inside the engine's checks.
import test from 'node:test';
import assert from 'node:assert/strict';

const { checkBlogText, HARD_RULES } = await import('../src/blogcheck.js');
const SNIPPET = 'When booking software picks the wrong hotel room, the first question is who charged the card, because the dispute starts there. Next, check who set the rate rules and what the guest was shown. The card networks have not agreed one answer yet, so the saved record of the booking matters most.';
const para = (n) => Array.from({ length: 9 }, (_, i) => `Point ${n}${'abcdefghi'[i]} concerns record ${n * 7 + i} kept for case ${n * 11 + i} by person ${n * 13 + i} and source ${n * 17 + i}, which differs from record ${n * 19 + i}.`).join(' ');
const post = ({ date = '2027-01-05', extra = '', format = 'format: "decision"\nnew_here: "One table that shows who pays in each of the four booking cases."\n', open = 'Nobody has agreed who pays for AI hotel booking errors yet.' } = {}) => `---
title: "AI hotel booking errors: who pays for the wrong room"
description: "Who pays when an AI assistant books the wrong hotel room? Follow the charge, the rate rules and the record, and see what is still not settled in 2027."
category: "Hotel operations"
image: "ai-booking-errors.webp"
imageAlt: "A hotel room key lying on a marble counter next to a folded city map"
order: 99
date: "${date}"
${format}---

${open} See [the rules](https://usa.visa.com/rules).

${SNIPPET}

## Follow the charge

${para(1)} ${para(2)}

## Read the rate next

${para(3)} ${para(4)} See [chargebacks](../travel-agency-chargebacks/).

## What nobody has settled

${para(5)} ${para(6)}${extra}
`;
const old = (n) => ({ slug: `old-${n}`, date: '2026-12-20', order: n, content: `Old ${n} starts here.\n\n${Array.from({ length: 8 }, (_, i) => `## Old ${n} part ${i}\n\nText ${n} ${i}.`).join('\n\n')}\n` });
const run = (md) => checkBlogText(md, { ...HARD_RULES, slug: 'ai-booking-errors', recentPosts: [old(1), old(2)], standard: { keyword: 'ai hotel booking errors', snippet: SNIPPET, market: 'international', publishDate: '2027-01-05' } });
const shape = /words of body text|no lead_magnet|add useful sections|no number|bold insight|heading contains|variety:/;

test('a 2027 post needs no fixed length, lead magnet, scene, bold line or keyword heading', async () => {
  const r = await run(post());
  assert.equal(r.messages.filter((m) => shape.test(m)).join(' | '), '');
  assert.equal(r.frontmatter.format, 'decision');
});
test('a 2027 post without a format, with a weekday opening or the stock ending fails', async () => {
  const all = async (o) => (await run(post(o))).messages.join(' | ');
  assert.match(await all({ format: '' }), /variety: format must be one of/);
  assert.match(await all({ open: 'The guest arrives on Friday and nobody can find the AI hotel booking errors.' }), /variety: the first sentence opens on a weekday/);
  assert.match(await all({ extra: '\n\nDhiti supports hotels with back-office work.' }), /variety: the post ends with the stock/);
});
test('a post dated in 2026 keeps the old rules', async () => {
  assert.match((await run(post({ date: '2026-12-30' }))).messages.join(' | '), /no lead_magnet/);
});
