// "Before you approve" (owner step 8, Dec 2026): src/lib/approval.js, the numbers, dates, rules and red flags the
// owner sees on a blog before Approve. Pure functions, no browser: npm test.
// The engine's test/before-approve.test.mjs checks the rule words and the length rule against the engine's own.
import test from "node:test";
import assert from "node:assert/strict";
import { tokensOf, sentencesOf, isRule, lengthProblem, factRows, flaggedClaims, beforeApprove } from "../src/lib/approval.js";

const kinds = (s) => tokensOf(s).map((t) => `${t.kind}:${t.text}`);

test("money, dates and numbers are told apart", () => {
  assert.deepEqual(kinds("A memo of ₹9,500 at a 0.6% rate costs ₹1.03 lakh, Rs. 500, INR 2,000, $40 or 3 crore rupees."),
    ["money:₹9,500", "money:0.6%", "money:₹1.03 lakh", "money:Rs. 500", "money:INR 2,000", "money:$40", "money:3 crore"]);
  assert.deepEqual(kinds("File by 31 March 2026 (FY 2025-26), not 1 April; it started in 2024 and on 2026-01-15."),
    ["date:31 March 2026", "date:FY 2025-26", "date:1 April", "date:2024", "date:2026-01-15"]);
  assert.deepEqual(kinds("At 6:40 pm, 1,800 tickets and 12 desks."), ["number:6:40", "number:1,800", "number:12"]);
  // digits inside words are not numbers
  assert.deepEqual(kinds("A B2B desk runs 24x7 on A4 paper."), []);
});

test("a rule sentence names a regulator or a law word (the engine's words)", () => {
  for (const s of ["GST applies from day one.", "The DGCA circular says so.", "Under the Companies Act, it is late.", "Income-tax returns are due.", "IATA-accredited agents only."]) assert.ok(isRule(s), s);
  for (const s of ["Fare rules and field rules matter.", "Act fast.".toLowerCase(), "The GSTIN-less draft.", "A lawyer reads it."]) assert.ok(!isRule(s), s);
});

test("sentences: paragraphs, lists and tables; never headings or code; 'Rs. 500' stays in one sentence", () => {
  const md = "## Fees in 2026\n\nThe fee is Rs. 500 per ticket. It rose in 2025.\n\n- Step 2: check it.\n\n| Fee | ₹300 |\n|---|---|\n\n```\ncode 123\n```";
  assert.deepEqual(sentencesOf(md).map((s) => s.text), ["The fee is Rs. 500 per ticket.", "It rose in 2025.", "Step 2: check it.", "Fee   ₹300"]);
});

test("house length: 1,200 to 1,500 words; up to 1,800 only with a reason", () => {
  assert.equal(lengthProblem(1200), null);
  assert.equal(lengthProblem(1500), null);
  assert.match(lengthProblem(1199), /Under 1,200/);
  assert.match(lengthProblem(1501), /no reason/);
  assert.equal(lengthProblem(1700, "Two worked examples need the room."), null);
  assert.match(lengthProblem(1801, "A reason."), /Over 1,800/);
});

const SRC = "https://www.iata.org/en/services/finance/bsp/";
const body = {
  markdown: [
    "## Why it matters",
    "",
    "Each BSP airline must publish its ADM policy. The memo costs ₹9,500 on average.",
    "",
    "A [study](https://example.org/study) found 40 errors a month. Nobody linked this 12 number.",
    "",
    "Dhiti has more than 200 trained specialists. Our team checks every ticket.",
    "",
    "Illustrative example: an agency issues 1,800 tickets a month.",
    "",
    "A calm desk helps everyone.",
  ].join("\n"),
  sources: [{ title: "Sample study (Jan 2026)", url: "https://example.org/study" }],
  claims: [
    { id: "c1", kind: "law", claim_text: "Each BSP airline must publish its ADM policy.", source_url: SRC, source_title: "IATA BSP", quote: "Each BSP airline must publish its ADM policy.", verified: true },
    { id: "d1", kind: "dhiti", claim_text: "Dhiti has more than 200 trained specialists.", phrase: "more than 200 trained specialists", verified: true },
    { id: "e1", kind: "illustrative", claim_text: "Illustrative example: an agency issues 1,800 tickets a month.", verified: true },
    { id: "c2", kind: "stat", claim_text: "A study found 40 errors a month.", source_url: "https://example.org/study", quote: "", verified: false },
  ],
  claims_check: { warnings: ["claim c2: the fact-checker must compare the quote with the source"] },
};

test("each number, date and rule gets its source, or 'No source'; red flags for rules, money and Dhiti claims", () => {
  const rows = factRows(body);
  const by = (start) => rows.find((r) => r.text.startsWith(start));
  assert.deepEqual(by("Each BSP").flags, ["regulation"]);
  assert.equal(by("Each BSP").source.url, SRC);
  assert.deepEqual(by("The memo costs").flags, ["money"]);
  assert.equal(by("The memo costs").source, null); // no claim, no link: the panel says "No source" in red
  assert.equal(by("A study found").source.title, "Sample study (Jan 2026)"); // claim c2's source
  assert.equal(by("Nobody linked").source, null);
  assert.deepEqual(by("Dhiti has").flags, ["dhiti"]);
  assert.equal(by("Dhiti has").note, "Your approved Dhiti fact");
  assert.deepEqual(by("Our team").flags, ["dhiti"]); // a sentence about Dhiti with no number is still listed
  assert.equal(by("Illustrative example").note, "Made-up example");
  assert.deepEqual(by("Illustrative example").flags, []);
  assert.equal(rows.some((r) => r.text.startsWith("A calm desk") || r.text.startsWith("Why it")), false);
  assert.equal(beforeApprove(body).red.length, 4);
});

test("a fee with an amount is money; a link in the sentence is its source", () => {
  const [r] = factRows({ markdown: "The reissue fee is 25 per cent of the fare, says [the carrier](https://carrier.example/fees)." });
  assert.deepEqual(r.flags, ["money"]);
  assert.deepEqual(r.source, { url: "https://carrier.example/fees", title: "carrier.example" });
  // a link to Dhiti's own site is never a source
  assert.equal(factRows({ markdown: "See [our guide](https://www.dhitiservices.com/blog/x/) for 3 steps." })[0].source, null);
});

test("flagged by the fact check: not checked, changed after an edit, and the claims check's warnings", () => {
  const f = flaggedClaims(body);
  assert.deepEqual(f.map((x) => x.why), ["Not checked", "For the fact-checker to confirm"]);
  assert.equal(f[0].text, "A study found 40 errors a month.");
  assert.deepEqual(flaggedClaims({}), []);
});

test("length, keyword, market and the duplicate-topic check: stored values only, nothing guessed", () => {
  const s = beforeApprove({ markdown: "word ".repeat(10), word_count: 1300, meta: { primary_keyword: "airline ADM" }, frontmatter: {} });
  assert.equal(s.words, 1300);
  assert.equal(s.minutes, 6);
  assert.equal(s.length, null);
  assert.equal(s.keyword, "airline ADM");
  assert.equal(s.market, null); // "Not set"
  assert.equal(s.dup, null); // "Not run"
  // after the owner's edit the text is counted again (the stored count describes the old text)
  assert.equal(beforeApprove({ markdown: "one two three", word_count: 1300, checks: { stale: true } }).words, 3);
  assert.equal(beforeApprove({ meta: { market: "india" } }).market, "India only");
  assert.equal(beforeApprove({ meta: { market: "international" } }).market, "International");
  assert.equal(beforeApprove({}, { primary_keyword: "from the topic" }).keyword, "from the topic");
  assert.deepEqual(beforeApprove({ refresh: { slug: "x" } }).dup, { status: "update" });
  const tc = { status: "close", checks: [{ phrase: "x", status: "close", by: { title: "Other post" } }] };
  assert.equal(beforeApprove({ topic_check: tc }).dup, tc);
});

test("reviewOf: the 10/10 scores, average, pass mark (every line 9+, average 9.5+), missed insight", async () => {
  const { reviewOf } = await import("../src/lib/approval.js");
  assert.equal(reviewOf(undefined), null);
  const scores = (a) => a.map((score, i) => ({ id: `c${i}`, name: `Line ${i + 1}`, score, reason: "Reason." }));
  const ok = reviewOf({ round: 2, scores: scores([10, 10, 9, 10, 9, 10, 10, 9, 10, 10]), missed_insight: "The idea.", target_market: "UK TMCs" });
  assert.deepEqual([ok.average, ok.passed, ok.round, ok.insight, ok.market], [9.7, true, 2, "The idea.", "UK TMCs"]);
  assert.equal(reviewOf({ scores: scores([9, 9, 9, 9, 9, 10, 10, 10, 10, 9]) }).passed, false, "average 9.4");
  assert.equal(reviewOf({ scores: scores([10, 10, 8, 10, 10, 10, 10, 10, 10, 10]) }).passed, false, "one line at 8");
});

test("coversOf: the 3 premium cover options, chosen first, https previews only", async () => {
  const { coversOf } = await import("../src/lib/approval.js");
  assert.deepEqual(coversOf(undefined), []);
  const list = coversOf([
    { id: 1, title: "Front desk", url_preview: "https://img.magnific.com/a.jpg", chosen: true, width: 6000, height: 4000 },
    { id: 2, title: "Bad", url_preview: "javascript:alert(1)" },
    { id: 3, title: "Night audit", url_preview: "https://img.magnific.com/b.jpg" },
  ]);
  assert.deepEqual(list.map((o) => [o.letter, o.id, o.chosen, o.size]), [["A", "1", true, "6000 × 4000"], ["B", "3", false, ""]]);
});
