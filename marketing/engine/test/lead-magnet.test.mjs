// Lead magnet (owner, Dec 2026, step 5): one free download per post, built only from the post's own method
// (playbook/blog-writing.md section 11). The rules have ONE definition, scripts/lead-magnet.mjs (website), with a
// verbatim copy in src/blogcheck.js; the website builds the PDF; GA4's file_download events count the downloads.
// Self-contained (local files only): node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.DRY_RUN = '1';
process.env.LOG_QUIET = '1';

const bc = await import('../src/blogcheck.js');
const { checkBlogText, renderFrontmatter, bodyWords, leadMagnetProblems } = bc;
const site = await import('../../../scripts/lead-magnet.mjs');
const { collectGa4, leadMagnetFile } = await import('../src/site/google.js');

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SLUG = 'refund-log-routine';
const STRICT = { slug: SLUG, strictTables: true, strictPageTitle: true, strictLength: true, strictLeadMagnet: true };
const PUBLISHER = { slug: SLUG };
const LEAD = {
  title: 'Refund log checklist',
  type: 'checklist',
  items: ['Keep one shared refund log for the team.', 'Check the shared log every week.', 'Close or escalate every refund older than 30 days.', 'Write down who owns each open refund.'],
};
const yamlLead = ({ title, type, items, ...rest }) => `lead_magnet:\n  title: ${JSON.stringify(title)}\n  type: ${JSON.stringify(type)}\n  items:\n${items.map((x) => `    - ${JSON.stringify(x)}`).join('\n')}\n${Object.entries(rest).map(([k, v]) => `  ${k}: ${JSON.stringify(v)}\n`).join('')}`;

/** A post that passes the strict checks (1,300 words of body text), with an optional lead magnet block. */
function post(lead = LEAD) {
  const para = (i) => `Paragraph ${i} explains a practical refund routine for the operations team in plain words. The team keeps one shared refund log and checks it every week, and every refund older than 30 days is closed or escalated by the person who owns it.`;
  const sections = Array.from({ length: 8 }, (_, i) => `## Section ${i + 1} of the routine\n\n${para(i * 2 + 1)}\n\n${para(i * 2 + 2)}\n`);
  const intro = 'The month closes and **one shared log keeps every open refund in view.** See the [official guidance](https://www.example.gov.in/refunds) and the [summary](https://www.example.gov.in/summary).';
  const base = `${intro}\n\n${sections.join('\n')}`;
  const filler = Array.from({ length: 1300 - bodyWords(base) }, () => 'routine').join(' ');
  const body = base.replace('## Section 2', `${filler}\n\n## Section 2`);
  const fm = `---\ntitle: "Refund log routine: how agencies keep refunds moving"\ndescription: "How travel agencies keep every open refund moving with one shared log, a weekly check and a clear owner for each refund."\ncategory: "Travel operations"\nimage: "${SLUG}.webp"\nimageAlt: "A travel agent reviewing a refund log on a laptop in a bright office"\norder: 90\ndate: "2026-12-09"\n${lead ? yamlLead(lead) : ''}---\n\n`;
  return fm + body;
}

test('the rules block in src/blogcheck.js is a verbatim copy of scripts/lead-magnet.mjs', () => {
  const block = (src) => src.slice(src.indexOf('// ---- lead magnet rules'), src.indexOf('// ---- end of lead magnet rules ----'));
  const siteBlock = block(fs.readFileSync(path.join(REPO, 'scripts/lead-magnet.mjs'), 'utf8'));
  assert.ok(siteBlock.length > 1000);
  assert.equal(block(fs.readFileSync(new URL('../src/blogcheck.js', import.meta.url), 'utf8')), siteBlock);
  assert.deepEqual(bc.LEAD_MAGNET_TYPES, site.LEAD_MAGNET_TYPES);
});

test('check-blog: a new post needs a lead magnet; the publisher and live-post updates only warn', async () => {
  const strict = await checkBlogText(post(null), STRICT);
  assert.equal(strict.passed, false);
  assert.ok(strict.messages.some((m) => /^no lead_magnet: every new post needs one free download/.test(m)));
  const pub = await checkBlogText(post(null), PUBLISHER);
  assert.equal(pub.passed, true, pub.messages.join('; '));
  assert.ok(pub.warnings.some((w) => /^no lead_magnet/.test(w)));
  assert.equal(pub.frontmatter.lead_magnet, undefined);
  const ok = await checkBlogText(post(), STRICT);
  assert.equal(ok.passed, true, ok.messages.join('; '));
  assert.deepEqual(ok.frontmatter.lead_magnet, LEAD);
  assert.ok(!ok.warnings.some((w) => /lead_magnet/.test(w)), ok.warnings.join('; '));
});

test('check-blog: a malformed lead magnet is an error even on the publisher path (the site build would refuse it)', async () => {
  const cases = [
    [{ ...LEAD, items: [...LEAD.items, 'Close every refund within 48 hours.'] }, /"48" is not in the post/],
    [{ ...LEAD, items: [...LEAD.items, 'Close 30% of refunds first.'] }, /"30%" is not in the post/],
    [{ ...LEAD, type: 'ebook' }, /type must be one of checklist, template, worksheet/],
    [{ ...LEAD, items: LEAD.items.slice(0, 3) }, /has 3 items; use 4 to 12/],
    [{ ...LEAD, items: [...LEAD.items, LEAD.items[0].toUpperCase()] }, /item 5 repeats an earlier item/],
    [{ ...LEAD, title: 'Refund log — checklist' }, /title: remove em dashes/],
    [{ ...LEAD, items: [...LEAD.items, 'Keep ₹ amounts in the log.'] }, /"₹" cannot be printed in the PDF/],
    [{ ...LEAD, items: [...LEAD.items, 'Read the [guide](https://example.com) first.'] }, /plain text only/],
    [{ ...LEAD, notes: 'x' }, /unknown key "notes"/],
    [{ ...LEAD, title: 'x'.repeat(71) }, /title is 71 characters; keep it to 70/],
  ];
  for (const [lm, re] of cases) {
    const r = await checkBlogText(post(lm), PUBLISHER);
    assert.equal(r.passed, false, `${re} should fail`);
    assert.match(r.messages.join('\n'), re);
    assert.equal(r.frontmatter.lead_magnet, undefined, 'an invalid lead magnet never travels with the post');
  }
  // Numbers are matched whole: "3" is not found inside "30".
  assert.match(leadMagnetProblems({ ...LEAD, items: [...LEAD.items, 'Review 3 refunds a day.'] }, 'older than 30 days').errors.join(), /"3" is not in the post/);
  // A number only in a link address is not in the post either.
  assert.match(leadMagnetProblems({ ...LEAD, items: [...LEAD.items, 'Use form 2024.'] }, 'See [form](https://x.gov.in/2024/) here.').errors.join(), /"2024" is not in the post/);
  // An item with almost nothing from the post is a warning (build every item from the post's method).
  const w = await checkBlogText(post({ ...LEAD, items: [...LEAD.items, 'Celebrate quarterly milestones with pizza parties.'] }), STRICT);
  assert.equal(w.passed, true, w.messages.join('; '));
  assert.ok(w.warnings.some((x) => /item 5 shares almost no words with the post/.test(x)));
});

test('renderFrontmatter keeps the lead magnet through save and publish (round trip)', async () => {
  const r = await checkBlogText(post(), STRICT);
  const text = `${renderFrontmatter({ ...r.frontmatter, length_reason: undefined })}\n${r.markdown}`;
  assert.match(text, /\nlead_magnet:\n {2}title: "Refund log checklist"\n {2}type: "checklist"\n {2}items:\n {4}- "Keep one shared refund log for the team\."/);
  const again = await checkBlogText(text, STRICT);
  assert.equal(again.passed, true, again.messages.join('; '));
  assert.deepEqual(again.frontmatter.lead_magnet, LEAD);
  assert.ok(!renderFrontmatter({ ...r.frontmatter, lead_magnet: undefined }).includes('lead_magnet'));
});

test('the website PDF: valid structure, the brand, every item, several pages when needed, same bytes for the same input', async () => {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const items = Array.from({ length: 12 }, (_, i) => `Question ${i + 1}: who owns the shared log this week, and which open refunds older than 30 days need a decision from the team’s lead?`);
  const lm = { title: 'Refund review worksheet', type: 'worksheet', items };
  const buf = site.leadMagnetPdf({ slug: SLUG, postTitle: 'Refund log routine', leadMagnet: lm });
  assert.deepEqual(buf, site.leadMagnetPdf({ slug: SLUG, postTitle: 'Refund log routine', leadMagnet: lm }), 'deterministic');
  const raw = buf.toString('latin1');
  // every xref offset points at its object
  const xref = Number(raw.match(/startxref\n(\d+)/)[1]);
  const table = raw.slice(xref).split('\n').slice(3).filter((l) => /^\d{10} 00000 n $/.test(l));
  table.forEach((l, i) => assert.ok(raw.startsWith(`${i + 1} 0 obj`, Number(l.slice(0, 10))), `object ${i + 1} offset`));
  assert.ok(!/SF Pro|SFPro|FontFile/.test(raw), 'built-in fonts only, nothing embedded');
  const doc = await getDocumentProxy(new Uint8Array(buf));
  assert.ok(doc.numPages >= 2, `12 worksheet questions take more than one page (${doc.numPages})`);
  const { text } = await extractText(doc, { mergePages: true });
  const flat = text.replace(/\s+/g, ' ');
  for (const s of ['Dhiti Services', 'FREE WORKSHEET', 'Refund review worksheet', 'Refund log routine', `www.dhitiservices.com/blog/${SLUG}/`, `Page 1 of ${doc.numPages}`]) assert.ok(flat.includes(s), s);
  for (const n of [1, 12]) assert.ok(flat.includes(`Question ${n}: who owns`), `question ${n}`);
  assert.ok(flat.includes('team’s lead'), 'curly apostrophe survives');
});

test('GA4: lead magnet downloads per PDF for 7 days from file_download events; a refusal drops only those rows', async () => {
  const calls = [];
  const fake = (downloadStatus) => async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const json = (status, o) => new Response(JSON.stringify(o), { status });
    const dim = body.dimensions?.[0]?.name;
    if (dim === 'date') return json(200, { metricHeaders: body.metrics.map((m) => ({ name: m.name })), rows: [{ dimensionValues: [{ value: '20261129' }], metricValues: body.metrics.map(() => ({ value: '5' })) }] });
    if (dim === 'linkUrl') {
      if (downloadStatus !== 200) return json(downloadStatus, { error: { message: 'Field linkUrl is not valid.' } });
      // made-up sample counts
      return json(200, { rows: [['https://www.dhitiservices.com/resources/hotel-flash-report.pdf', '4'], ['/resources/hotel-flash-report.pdf?utm_source=x', '1'], ['https://www.dhitiservices.com/resources/year-end.pdf', '2'], ['https://other.example/files/x.pdf', '9']]
        .map(([v, n]) => ({ dimensionValues: [{ value: v }], metricValues: [{ value: n }] })) });
    }
    return json(200, { rows: [] });
  };
  const r = await collectGa4({ token: 't', propertyId: '4242424', today: '2026-11-30', fetchImpl: fake(200) });
  assert.equal(r.source.status, 'ok');
  assert.deepEqual(r.metrics.filter((m) => m.metric === 'lead_magnet_downloads_7d').map((m) => [m.dimension, m.value, m.day]),
    [['/resources/hotel-flash-report.pdf', 5, '2026-11-29'], ['/resources/year-end.pdf', 2, '2026-11-29']]);
  const q = calls.find((b) => b.dimensions?.[0]?.name === 'linkUrl');
  assert.deepEqual(q.metrics, [{ name: 'eventCount' }]);
  assert.deepEqual(q.dateRanges, [{ startDate: '2026-11-23', endDate: '2026-11-29' }]);
  assert.match(JSON.stringify(q.dimensionFilter), /"fieldName":"eventName".*"value":"file_download"/);
  assert.ok(!/lead magnet/.test(r.source.detail));
  const r2 = await collectGa4({ token: 't', propertyId: '4242424', today: '2026-11-30', fetchImpl: fake(400) });
  assert.equal(r2.source.status, 'ok');
  assert.ok(r2.metrics.some((m) => m.metric === 'sessions'), 'daily rows kept');
  assert.equal(r2.metrics.filter((m) => m.metric === 'lead_magnet_downloads_7d').length, 0);
  assert.match(r2.source.detail, /; lead magnet downloads unavailable \(/);
  assert.ok(!r2.source.detail.includes('4242424'), 'the property ID is not printed');
  assert.equal(leadMagnetFile('https://www.dhitiservices.com/resources/A-b.pdf#p=2'), '/resources/a-b.pdf');
  assert.equal(leadMagnetFile('https://www.dhitiservices.com/blog/x/'), '');
});
