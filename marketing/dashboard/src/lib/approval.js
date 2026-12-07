// "Before you approve" (owner step 8, Dec 2026): what the owner reads on a blog before Approve. Pure functions.
//   - length: the shared body-word counter (format.js countWords = the engine's and the site's) and the house rule
//     (1,200 to 1,500 words; up to 1,800 only with a frontmatter length_reason; engine blogcheck.js BODY_WORDS_*);
//   - every sentence of the body with a number, a date or a rule, matched to its source: the claim it belongs to
//     (body.claims, the engine's verified fact list), else a link in the sentence, else "No source";
//   - RED FLAGS: a regulation (the engine's rule words, engine/src/regulation.js), a money amount, or a claim about
//     Dhiti. Flags inform; they never block Approve (the owner decides).
// marketing/dashboard/test/approval.test.mjs tests this file; marketing/engine/test/before-approve.test.mjs keeps the
// rule words, the length rule and the word count equal to the engine's.
import { countWords, readMinutes, hostOf } from "./format.js";
import { claimSummary, isDhiti, isExample, strictForm, stripInline } from "./claims.js";

// The engine's rule words (engine/src/regulation.js REGULATORS and LAW_WORDS, whole words, any case; "Act"/"Acts" with
// a capital A) and the same sentence test as its ruleSentences(). The engine's test/before-approve.test.mjs checks
// every one of its words against this, so a word added there fails the test until it is added here.
// No lookbehind anywhere in this file: Safari before 16.4 cannot parse it and the whole Review screen would fail.
const RULE_RE = /(?:^|[^\p{L}\p{N}])(?:DGCA|[CIS]?GST|IATA|BSP|RBI|FEMA|TDS|income[\s-]+tax|DPDP|GDPR|laws?|regulations?|regulatory|circulars?|notifications?|gazette|statutes?|statutory|data[\s-]+protection|privacy[\s-]+laws?)(?![\p{L}\p{N}])/iu;
const ACT_RE = /(?:^|[^\p{L}\p{N}])Acts?(?![\p{L}\p{N}])/u;
/** A sentence that states a rule a regulator or a law sets. */
export const isRule = (s) => RULE_RE.test(s) || ACT_RE.test(s);

/** null when the length follows the house rule (engine blogcheck.js BODY_WORDS_*: 1,200 to 1,500, 1,800 with a reason). */
export function lengthProblem(words, reason) {
  if (words < 1200) return "Under 1,200 words";
  if (words > 1800) return "Over 1,800 words";
  return words > 1500 && !String(reason || "").trim() ? "Over 1,500 words with no reason given" : null;
}

const N = "\\b\\d+(?:,\\d+)*(?:\\.\\d+)?";
const MONEY_RE = new RegExp(`(?:₹|\\bRs\\.?|\\bINR|\\$|\\bUSD|€|£|\\bAED)\\s?${N}(?:\\s?(?:lakh|crore|million|billion)\\b)?|${N}\\s?(?:lakh|crore|rupees|dollars)\\b|${N}\\s?(?:%|per\\s?cent)`, "gi");
const MONTH = "(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)";
const DATE_RE = new RegExp(`\\b\\d{4}-\\d\\d-\\d\\d\\b|\\b(?:\\d{1,2}\\s)?${MONTH}\\b(?:\\s\\d{1,2}\\b)?(?:,?\\s(?:19|20)\\d\\d\\b)?|\\bFY\\s?\\d{2,4}(?:-\\d{2,4})?\\b|\\b(?:19|20)\\d\\d(?:-\\d\\d)?\\b`, "g");
const NUMBER_RE = /\b\d+(?::\d\d|(?:,\d{2,3})*(?:\.\d+)?)\b/g;
const MONEY_WORD = /\b(?:fees?|fines?|penalt|charges?|prices?|costs?|salar|commissions?|refunds?|budgets?|revenue)/i;
const DHITI_RE = /\bDhiti\b|\bour (?:teams?|specialists?|experts?|staff|people|clients?|accountants?|analysts?)\b|\bwe(?:'ve| have)? (?:help|handle|serve|support|work with|process|manage|train)/i;

/** Money, dates and other numbers of one plain sentence, in that order: [{ text, kind: 'money'|'date'|'number' }]. */
export function tokensOf(text) {
  let rest = String(text || "");
  const out = [];
  for (const [re, kind] of [[MONEY_RE, "money"], [DATE_RE, "date"], [NUMBER_RE, "number"]]) {
    rest = rest.replace(re, (m) => {
      out.push({ text: m.trim(), kind });
      return " ";
    });
  }
  return out;
}

/** Sentences of a markdown body: [{ md, text }] (paragraphs, list items, quotes and table rows; not headings or code). */
export function sentencesOf(markdown) {
  const out = [];
  let fence = false;
  for (const raw of String(markdown || "").split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(raw)) { fence = !fence; continue; }
    if (fence || /^\s{0,3}#|^\s*\|?\s*:?-{3,}/.test(raw)) continue;
    const line = raw.replace(/^\s{0,3}(?:[-*+]\s+|\d+[.)]\s+|>\s?)+/, "").replace(/\|/g, " ").trim();
    if (!line) continue;
    // A sentence ends at . ! or ? before a capital, a digit, a quote or a link; "Rs. 500" and "e.g. X" do not end one.
    const cut = line.replace(/([.!?])\s+(?=[A-Z0-9"'“(*₹$[])/g, (m, p, i) => (p === "." && /(?:^|\W)(?:Rs|No|e\.g|i\.e|vs)$/.test(line.slice(0, i)) ? m : `${p}\n`));
    for (const md of cut.split("\n")) {
      const text = stripInline(md).trim();
      if (text) out.push({ md, text });
    }
  }
  return out;
}

/**
 * Every sentence of the body with a number, a date, a rule or a Dhiti claim, with its source and red flags.
 * -> [{ text, tokens, flags: ['regulation'|'money'|'dhiti'], source: { url, title } | null, note }]
 * `note`: why a row needs no outside source (a labelled made-up example, the owner's approved Dhiti fact).
 */
export function factRows(b = {}) {
  const claims = (claimSummary(b)?.list || []).map((c) => ({ c, key: strictForm(stripInline(c.claim_text || "")) })).filter((x) => x.key.length >= 12);
  const titles = new Map((Array.isArray(b.sources) ? b.sources : []).map((s) => [s?.url, s?.title]));
  const rows = [];
  for (const { md, text } of sentencesOf(b.markdown)) {
    const key = strictForm(text);
    const mine = claims.filter((x) => key.includes(x.key) || (key.length >= 12 && x.key.includes(key))).map((x) => x.c);
    const tokens = tokensOf(text);
    const rule = isRule(text);
    const dhiti = mine.some(isDhiti) || DHITI_RE.test(text);
    if (!tokens.length && !rule && !dhiti) continue;
    const money = tokens.some((t) => t.kind === "money") || (tokens.length > 0 && MONEY_WORD.test(text));
    const flags = [rule && "regulation", money && "money", dhiti && "dhiti"].filter(Boolean);
    const sourced = mine.find((c) => c.source_url);
    // else the first outside link in the sentence (its title from body.sources, the post's source list)
    const link = md.match(/\]\((https:\/\/(?!(?:www\.)?dhitiservices\.com)[^)\s]+)\)/)?.[1];
    const url = sourced?.source_url || link;
    const source = url ? { url, title: sourced?.source_title || titles.get(url) || hostOf(url) } : null;
    const note = source ? null
      : mine.some(isExample) ? "Made-up example"
      : mine.some(isDhiti) ? "Your approved Dhiti fact" : null;
    rows.push({ text, tokens, flags, source, note });
  }
  return rows;
}

/**
 * What the fact check flagged: a fact not checked or changed after an edit, and every warning the claims check left
 * for the fact-checker (body.claims_check.warnings). A verdict other than "correct" never gets here: save-blog refuses it.
 */
export function flaggedClaims(b = {}) {
  const out = (claimSummary(b)?.unchecked || []).map((c) => ({ text: c.claim_text || "", why: c.changed ? "Changed after the check" : "Not checked" }));
  for (const w of b.claims_check?.warnings || []) out.push({ text: String(w), why: "For the fact-checker to confirm" });
  return out;
}

const MARKETS = { india: "India only", international: "International" };

/** Everything the panel shows. topic: the blog's topic row (its primary keyword when the body has none). */
export function beforeApprove(b = {}, topic = null) {
  // The engine's stored count (the same counter); the text itself after the owner's edit (checks.stale).
  const words = (!b.checks?.stale && Number(b.word_count)) || countWords(b.markdown || "");
  const rows = factRows(b);
  const red = rows.filter((r) => r.flags.length);
  return {
    words,
    minutes: readMinutes(words),
    length: lengthProblem(words, b.frontmatter?.length_reason),
    keyword: b.meta?.primary_keyword || topic?.primary_keyword || null,
    // body.meta.market: save-blog stores it from meta.json or the draft's frontmatter `market` (india | international)
    market: MARKETS[b.meta?.market] || null,
    rows,
    red,
    flagged: flaggedClaims(b),
    dup: b.refresh ? { status: "update" } : b.topic_check?.status ? b.topic_check : null,
    review: reviewOf(b.review),
    covers: coversOf(b.cover_options),
  };
}

/**
 * The fresh reviewer's 10/10 scores (owner, 7 Dec 2026; engine src/standard.js, saved by save-blog as body.review):
 * every line 9 or 10 and an average of at least 9.5 pass. None -> null (an older post; the panel says so).
 */
export function reviewOf(r) {
  if (!r || !Array.isArray(r.scores) || !r.scores.length) return null;
  const scores = r.scores.map((x) => ({ name: String(x.name || x.id || ""), score: Number(x.score) || 0, reason: String(x.reason || "") }));
  const average = Math.round((scores.reduce((n, x) => n + x.score, 0) / scores.length) * 10) / 10;
  return { scores, average, passed: scores.length === 10 && scores.every((x) => x.score >= 9) && average >= 9.5, round: Number(r.round) || null, insight: r.missed_insight || "", market: r.target_market || "", gaps: Array.isArray(r.benchmark?.gaps) ? r.benchmark.gaps : [] };
}

/**
 * The 3 premium cover options the writer shortlisted (owner, 7 Dec 2026; save-blog --cover-options, saved as
 * body.cover_options with the chosen one first). Only https previews are shown. None -> [] (an older post).
 */
export function coversOf(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((o) => o && /^https:\/\//.test(String(o.url_preview || "")))
    .slice(0, 3)
    .map((o, i) => ({ letter: "ABC"[i], id: String(o.id ?? ""), title: String(o.title || ""), url: String(o.url_preview), chosen: o.chosen === true, size: o.width && o.height ? `${o.width} × ${o.height}` : "" }));
}
