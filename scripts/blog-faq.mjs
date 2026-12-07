// FAQ form on the website (owner, 7 Dec 2026). scripts/build-blog.mjs faqFrom() builds FAQPage structured data only
// from a "## Frequently asked questions" section whose questions are "### Question?" headings; scripts/check-blog.mjs
// fails a post with a FAQ in any other form.
//
// The rule has ONE definition, marketing/engine/src/blogcheck.js (the engine's check-blog, save-blog and publisher).
// The block below is a verbatim copy (marketing/engine/test/hard-rules.test.mjs fails if the copies differ).

// ---- FAQ form rule (scripts/blog-faq.mjs keeps a verbatim copy for the website; test/hard-rules.test.mjs) ----
// Owner, 7 Dec 2026: the site turns a FAQ into FAQPage structured data (scripts/build-blog.mjs faqFrom()) only when it
// is a `## Frequently asked questions` section whose questions are `### Question?` headings, each followed by its
// answer. Any other FAQ-like section (a custom heading such as "Questions travel teams ask about ...", or questions
// written as bold lines) gets no FAQ rich result, so it is an error everywhere (site check, engine checks, publisher).
export const FAQ_HEADING = 'Frequently asked questions';
/** A `##` heading that announces a FAQ ("FAQ", "Frequently asked ...", "Questions ... ask", "Common questions"). */
const FAQ_LIKE_H2 = /\bfaqs?\b|frequently[\s-]+asked|^(?:common |key |top |your )?questions\b/i;
/** A line that is only a bold question: "**How long does it take?**". */
const BOLD_QUESTION = /^\s*(?:[-*+]\s+|\d+[.)]\s+)?\*\*[^*\n]+\?\s*\*\*\s*$/;

/**
 * FAQ form problems of a markdown body -> { errors, faq: [{ q, a }], section: heading | null }.
 * A section is FAQ-like when its `##` heading reads like a FAQ, or it holds 2+ bold question lines or 2+ `###`
 * question headings. At most one FAQ-like section; it must be headed exactly `## Frequently asked questions`, every
 * question must be a `###` heading ending in "?" with answer text under it, and there must be at least one.
 */
export function faqProblems(markdown = '') {
  const errors = [];
  const sections = [];
  let cur = null;
  let fence = false;
  for (const line of String(markdown ?? '').replace(/\r\n/g, '\n').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) continue;
    const h2 = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (h2 && !/^###/.test(line)) {
      cur = { title: h2[1].trim(), h3: [], bold: 0 };
      sections.push(cur);
      continue;
    }
    if (!cur) continue;
    const h3 = /^###\s+(.+?)\s*#*\s*$/.exec(line);
    if (h3 && !/^####/.test(line)) cur.h3.push({ q: h3[1].trim(), a: '' });
    else if (BOLD_QUESTION.test(line)) cur.bold += 1;
    else if (cur.h3.length && line.trim()) cur.h3[cur.h3.length - 1].a += `${line.trim()} `;
  }
  const faqLike = sections.filter((s) => FAQ_LIKE_H2.test(s.title) || s.bold >= 2 || s.h3.filter((h) => /\?$/.test(h.q)).length >= 2);
  if (faqLike.length > 1) errors.push(`${faqLike.length} FAQ-like sections (${faqLike.map((s) => `"## ${s.title}"`).join(', ')}); use one "## ${FAQ_HEADING}" section`);
  const s = faqLike[0];
  if (!s) return { errors, faq: [], section: null };
  const how = `write the FAQ as "## ${FAQ_HEADING}" with each question as a "### Question?" heading and its answer under it (playbook/blog-writing.md section 6), or the site builds no FAQPage schema`;
  if (s.title !== FAQ_HEADING) errors.push(`FAQ heading "## ${s.title}" must be exactly "## ${FAQ_HEADING}": ${how}`);
  if (s.bold) errors.push(`the FAQ has ${s.bold} question(s) written as bold lines: ${how}`);
  const qs = s.h3.filter((h) => h.q);
  if (!qs.length) errors.push(`the FAQ has no "### Question?" headings: ${how}`);
  for (const h of qs) {
    if (!/\?$/.test(h.q)) errors.push(`FAQ heading "### ${h.q}" must be a question ending in "?"`);
    if (!h.a.trim()) errors.push(`FAQ question "### ${h.q}" has no answer under it`);
  }
  return { errors, faq: qs.map((h) => ({ q: h.q, a: h.a.trim() })), section: s.title };
}
// ---- end of FAQ form rule ----
