// Body text and reading time of a blog post. ONE definition, used in three places that must agree:
//   - the website (scripts/blog-data.mjs): the "N min read" labels, the byline word count, JSON-LD wordCount and the
//     1,000-word floor of scripts/check-blog.mjs;
//   - the marketing engine's check-blog (marketing/engine/src/blogcheck.js keeps a verbatim copy; a test compares them);
//   - the marketing dashboard (marketing/dashboard/src/lib/format.js countWords / readMinutes).
//
// Body text = every word a reader reads in the article under the header: paragraphs, "##" headings, lists, the
// blockquote artefact, table cells and the FAQ section. Not counted: the frontmatter (title, description, alt text,
// which the page shows separately), link URLs (the link text counts), images, code (fenced and inline), HTML comments
// and markdown marks (#, *, >, |, the |---| row of a table, list markers such as "-" or "1."). A word is a run of
// characters between spaces with at least one letter or digit, so "GSTR-2B", "1,200" and "18%" are one word each.
//
// Reading time = body words / 250 words per minute, rounded up, at least 1 minute. 1,251 to 1,500 words shows
// "6 min read", 1,200 to 1,250 shows 5 (the house length is 1,200 to 1,500 words: marketing/playbook/blog-writing.md).
export const WORDS_PER_MINUTE = 250;

export function bodyWords(markdown = '') {
  const text = String(markdown ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[ \t>]*(?:[-*+]|\d{1,9}[.)])[ \t]+/gm, ' ')
    .replace(/\|/g, ' ');
  return text.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)).length;
}

export const readMinutes = (words) => Math.max(1, Math.ceil((Number(words) || 0) / WORDS_PER_MINUTE));
