// Tables in blog posts (owner, Dec 2026, step 1 "fix the tables conflict"): at most 2 simple markdown tables per post,
// only to compare things or list checks/errors (playbook/blog-writing.md section 5, seo.md section 3, quality-bar.md
// section 4). check-blog and save-blog (strictTables) fail more than 2, HTML tables and tables that are not simple;
// the publisher only warns, so a blog the owner already approved still publishes. The site styles tables (blog.css).
// Self-contained (local files only): node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.DRY_RUN = '1';
process.env.LOG_QUIET = '1';

const { checkBlogText, tableProblems, MAX_TABLES, MAX_TABLE_COLUMNS, MAX_TABLE_CELL_CHARS } = await import('../src/blogcheck.js');
const cl = await import('../src/claims.js');
const { marked } = await import('marked');

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SLUG = 'refund-options-guide';
const STRICT = { slug: SLUG, strictTables: true, strictPageTitle: true };

const COMPARE = `| Option | When it fits | Watch out for |
|---|---|---|
| Refund | Refundable fare, or a schedule change that allows one | Track it until the money arrives |
| Exchange | The same traveller will fly the airline again soon | Fare difference and change fees |`;
const CHECKS = `| Error | Usual cause | Fix |
|---|---|---|
| Wrong room rate | Corporate rate not loaded on the booking | Check rate variance every night |
| Uncharged no-show | Guarantee not checked | Review every guaranteed no-show |`;

/** A post that passes check-blog, with `extra[i]` appended to section i + 1. */
function post(extra = []) {
  const para = (n) => `Paragraph ${n} explains a practical routine for the operations team in plain words. The team keeps one shared log, checks it every week, and writes down who owns each open item so nothing is lost between people and months. Small habits like this keep the month-end calm and make audits short and predictable for everyone involved in the work.`;
  const sections = Array.from({ length: 8 }, (_, i) => `## Section ${i + 1} of the routine\n\n${para(i * 3 + 1)}\n\n${para(i * 3 + 2)}\n\n${para(i * 3 + 3)}\n${extra[i] ? `\n${extra[i]}\n` : ''}`);
  return `---\ntitle: "Refund options: how agencies choose the right one"\ndescription: "How travel agencies choose between a refund, an exchange and a credit for unused tickets, with a short routine and a log."\ncategory: "Travel operations"\nimage: "${SLUG}.webp"\nimageAlt: "A travel agent comparing ticket options on a laptop in a bright office"\norder: 90\ndate: "2026-12-09"\n---\n\nThe month closes and **one shared log keeps every unused ticket in view.** See the [official guidance](https://www.example.gov.in/refunds) and the [rule text](https://www.example.gov.in/rules).\n\n${sections.join('\n')}`;
}
const msgs = (r) => r.messages.join(' | ');

test('no table, one table and two simple tables pass check-blog; the count is reported', async () => {
  const none = await checkBlogText(post(), STRICT);
  assert.equal(none.passed, true, msgs(none));
  assert.equal(none.tables, 0);
  const one = await checkBlogText(post([null, null, COMPARE]), STRICT);
  assert.equal(one.passed, true, msgs(one));
  assert.equal(one.tables, 1);
  const two = await checkBlogText(post([null, null, COMPARE, null, CHECKS]), STRICT);
  assert.equal(two.passed, true, msgs(two));
  assert.equal(two.tables, 2);
  assert.equal(MAX_TABLES, 2);
});

test('more than 2 tables fail before Review; the publisher only warns', async () => {
  const md = post([COMPARE, null, CHECKS, null, COMPARE.replace('Option', 'Choice')]);
  const strict = await checkBlogText(md, STRICT);
  assert.equal(strict.passed, false);
  assert.equal(strict.tables, 3);
  assert.match(msgs(strict), /3 tables found; a post may have at most 2/);
  const publisher = await checkBlogText(md, { slug: SLUG });
  assert.equal(publisher.passed, true, msgs(publisher));
  assert.ok(publisher.warnings.some((w) => /3 tables found/.test(w)));
});

test('an HTML table always fails (raw HTML), with a message that names the table rule', async () => {
  const html = '<table><tr><td>Refund</td><td>Exchange</td></tr></table>';
  for (const opts of [STRICT, { slug: SLUG }]) {
    const r = await checkBlogText(post([null, html]), opts);
    assert.equal(r.passed, false);
    assert.match(msgs(r), /raw HTML is not allowed/);
  }
  assert.match((await checkBlogText(post([null, html]), STRICT)).messages.join(' '), /HTML tables are not allowed; write a simple markdown pipe table/);
});

test('merged, missing, extra and empty cells are not simple', async () => {
  const missing = '| Option | When it fits | Watch out for |\n|---|---|---|\n| Refund | Refundable fare |\n| Exchange | Same traveller | Change fees |';
  const extra = '| Option | When it fits |\n|---|---|\n| Refund | Refundable fare | Track it |\n| Exchange | Same traveller |';
  const merged = '| Option | When it fits | Watch out for |\n|---|---|---|\n| Refund | Refundable fare or a schedule change ||\n| Exchange | Same traveller | Change fees |';
  const empty = '| Option | When it fits | Watch out for |\n|---|---|---|\n| Refund |  | Track it |\n| Exchange | Same traveller | Change fees |';
  const emptyHeader = '| Option |  | Watch out for |\n|---|---|---|\n| Refund | Refundable fare | Track it |';
  for (const [table, re] of [
    [missing, /row 1 has 2 cells but the header has 3; merged or missing cells are not allowed/],
    [extra, /row 1 has 3 cells but the header has 2/],
    [merged, /row 1 has an empty cell/],
    [empty, /row 1 has an empty cell/],
    [emptyHeader, /empty header cell/],
  ]) {
    const r = await checkBlogText(post([null, table]), STRICT);
    assert.equal(r.passed, false, table);
    assert.match(msgs(r), re);
  }
});

test('a table marked cannot read (header and |---| row disagree, or no |---| row) fails before Review; the publisher only warns', async () => {
  const miscounted = '| A | B | C |\n|---|---|\n| x | y | z |';
  const noDelimiter = '| A | B |\n| x | y |';
  for (const table of [miscounted, noDelimiter]) {
    assert.match(marked.parse(table), /^<p>\| A \| B/, 'marked shows it as raw pipe text');
    const tp = tableProblems(table, marked);
    assert.equal(tp.count, 0);
    assert.match(tp.errors.join(' '), /a line starting with "\|" is not read as a table: the header row, the \|---\| row and every row must have the same number of cells/);
    const strict = await checkBlogText(post([null, table]), STRICT);
    assert.equal(strict.passed, false, table);
    assert.match(msgs(strict), /is not read as a table/);
    const publisher = await checkBlogText(post([null, table]), { slug: SLUG });
    assert.equal(publisher.passed, true, msgs(publisher));
    assert.ok(publisher.warnings.some((w) => /is not read as a table/.test(w)));
  }
  // the same broken rows inside a list or a blockquote are caught too
  assert.match(tableProblems(`- Options:\n  ${noDelimiter.replace('\n', '\n  ')}`, marked).errors.join(' '), /is not read as a table/);
  assert.match(tableProblems(noDelimiter.split('\n').map((l) => `> ${l}`).join('\n'), marked).errors.join(' '), /is not read as a table/);
  // ordinary text with a pipe in it is not a table row
  assert.deepEqual(tableProblems('Status | owner is a field pair, and | marks a column in the export.', marked).errors, []);
});

test('a line of text right after a table (no blank line) fails, and the message says how to fix it', async () => {
  const r = await checkBlogText(post([null, `${CHECKS}\nThis line belongs after the table.`]), STRICT);
  assert.equal(r.passed, false);
  assert.match(msgs(r), /row 3 has 1 cells but the header has 3; .*\(or a line of text right after the table: leave a blank line after the table\)/);
});

test('columns: 2 to 4, so a table reads on a phone; cells stay short; rows exist', async () => {
  const five = '| A | B | C | D | E |\n|---|---|---|---|---|\n| 1a | 1b | 1c | 1d | 1e |';
  const four = '| Check | Who | When | Where |\n|---|---|---|---|\n| Rate variance | Night auditor | Every night | Front office system |';
  const oneCol = '| Report to check |\n|---|\n| Rate variance |\n| High balance |';
  const noRows = '| Option | When it fits |\n|---|---|';
  const long = `| Option | When it fits |\n|---|---|\n| Refund | ${'A refundable fare or a schedule change that the airline accepts as a reason, '.repeat(2).trim()} |`;
  assert.equal(MAX_TABLE_COLUMNS, 4);
  assert.equal((await checkBlogText(post([null, four]), STRICT)).passed, true);
  assert.match(msgs(await checkBlogText(post([null, five]), STRICT)), /has 5 columns; use at most 4 so it reads on a phone/);
  assert.match(msgs(await checkBlogText(post([null, oneCol]), STRICT)), /has 1 column; a one-column table is a list/);
  assert.match(msgs(await checkBlogText(post([null, noRows]), STRICT)), /has no rows under its header/);
  const lr = await checkBlogText(post([null, long]), STRICT);
  assert.match(msgs(lr), new RegExp(`keep cells short \\(at most ${MAX_TABLE_CELL_CHARS}\\)`));
});

test('a table stands on its own: never inside a list or a blockquote', async () => {
  const inQuote = COMPARE.split('\n').map((l) => `> ${l}`).join('\n');
  const inList = `1. The options:\n\n   ${COMPARE.split('\n').join('\n   ')}`;
  assert.match(msgs(await checkBlogText(post([null, inQuote]), STRICT)), /is inside a blockquote/);
  assert.match(msgs(await checkBlogText(post([null, inList]), STRICT)), /is inside a list/);
});

test('an escaped pipe, a link and bold text inside a cell are fine', async () => {
  const table = '| Field | Example |\n|---|---|\n| Status \\| owner | Open \\| accounts team |\n| Source | [the airline\'s refund page](https://www.example.gov.in/refunds) and **the fare rule** |';
  const r = await checkBlogText(post([null, table]), STRICT);
  assert.equal(r.passed, true, msgs(r));
  assert.equal(tableProblems(table, marked).errors.length, 0);
});

test('every published post with tables already meets the new rule (nothing that works breaks)', async () => {
  const dir = path.join(REPO, 'content', 'blog');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
  let withTables = 0;
  for (const f of files) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    const tp = tableProblems(text.replace(/^---[\s\S]*?\n---\n/, ''), marked);
    assert.deepEqual(tp.errors, [], f);
    if (tp.count) withTables += 1;
  }
  assert.ok(withTables >= 2, 'hotel-night-audit-checklist and unused-airline-tickets use tables');
});

test('the site renders a pipe table as a real <table>, and blog.css styles it for phones', () => {
  const html = marked.parse(CHECKS);
  assert.match(html, /<table>\s*<thead>\s*<tr>\s*<th>Error<\/th>/);
  assert.match(html, /<tbody>[\s\S]*<td>Wrong room rate<\/td>/);
  const css = fs.readFileSync(path.join(REPO, 'public', 'blog.css'), 'utf8');
  assert.match(css, /\.db-prose table\{[^}]*border-collapse:collapse/);
  assert.match(css, /\.db-prose th,\.db-prose td\{[^}]*border-bottom:1px solid var\(--line\)/);
  // a long unbroken word must not widen a column past a phone screen
  assert.match(css, /\.db-prose th,\.db-prose td\{[^}]*overflow-wrap:anywhere/);
});

test('the claims check reads a table row as one sentence, cells joined with " | " (as blog-writing.md 1b says)', async () => {
  const md = `Take an illustrative month.\n\n${CHECKS}\n| Late refund | The airline must refund within 7 days | Track it until the money arrives |\n`;
  const uncovered = await cl.verifyClaims([], { markdown: md, sourcesDir: '/nonexistent' });
  assert.ok(uncovered.messages.some((m) => m.includes('"Late refund | The airline must refund within 7 days | Track it until the money arrives"')), uncovered.messages.join(' | '));
  // a plain row of advice words carries no fact, so it needs no claim
  assert.equal(uncovered.messages.some((m) => m.includes('Wrong room rate')), false);
});
