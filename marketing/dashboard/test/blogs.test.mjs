// Leads per blog (owner step 9, Dec 2026): the weekly digest carries a "Blogs: visits, downloads, leads" block that
// the engine builds from digest_numbers().blogs (marketing/engine/src/intel/brief.js blogDigestBlock; check-digest
// requires it word for word). The Reports page shows it through parseReport like the rest of the English report, so
// the dashboard adds no code for it. Made-up slugs and counts only. Pure functions: npm test.
import test from "node:test";
import assert from "node:assert/strict";
import { parseReport, readNumbers } from "../src/lib/market.js";

const BLOCK = [
  "## Blogs: visits, downloads, leads",
  "- fake-alpha-post: 57 visits, 6 downloads, 2 contact-form leads",
  "- fake-beta-post: — visits, — downloads, 0 contact-form leads",
  "- Not from a blog: 1 contact-form leads",
  "\"—\" = not available yet; nothing is estimated.",
].join("\n");

test("the Blogs block reads as a heading, one bullet per blog and the note", () => {
  assert.deepEqual(parseReport(`Headline: a quiet week.\n\n${BLOCK}`), [
    { type: "p", text: "Headline: a quiet week." },
    { type: "h", level: 2, text: "Blogs: visits, downloads, leads" },
    { type: "ul", items: ["fake-alpha-post: 57 visits, 6 downloads, 2 contact-form leads", "fake-beta-post: — visits, — downloads, 0 contact-form leads", "Not from a blog: 1 contact-form leads"] },
    { type: "p", text: "\"—\" = not available yet; nothing is estimated." },
  ]);
});

test("numbers.blogs (v6.4) is not a measured count: the numbers table is unchanged by it", () => {
  const n = { measured: { blogs_published: 1 }, blogs: { label: "MEASURED", rows: [{ slug: "fake-alpha-post", visits: 57, downloads: 6, leads: 2 }] } };
  const r = readNumbers(n);
  assert.deepEqual(r.groups.flatMap((g) => g.rows.map((x) => x.key)), ["blogs_published"]);
});
