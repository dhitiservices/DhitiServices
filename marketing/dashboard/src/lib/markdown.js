import { Marked } from "marked";

// The website renders blogs with marked (engine/src/publish/blog.js), so the preview uses it too. Sanitising is done
// here with an allowlist walk over an inert <template> (no scripts run and no images load while it is parsed), which
// replaced DOMPurify (about 9 KB gzip, DESIGN-V7 5.1). Blogs never hold raw HTML (engine blogcheck refuses it), so the
// allowlist only has to cover what marked writes; anything else is dropped (dangerous tags with their content) or
// unwrapped (unknown tags keep their text).
const marked = new Marked({ gfm: true, breaks: false, async: false });

const KEEP = {
  P: 0, H1: 0, H2: 0, H3: 0, H4: 0, H5: 0, H6: 0, UL: 0, LI: 0, STRONG: 0, EM: 0, B: 0, I: 0, U: 0, S: 0, DEL: 0,
  CODE: 0, PRE: 0, BLOCKQUOTE: 0, HR: 0, BR: 0, TABLE: 0, THEAD: 0, TBODY: 0, TR: 0, SUP: 0, SUB: 0, SPAN: 0, DIV: 0,
  OL: ["start"], TH: ["align"], TD: ["align"], A: ["href", "title"], IMG: ["src", "alt", "title"],
};
const DROP = /^(SCRIPT|STYLE|IFRAME|FORM|INPUT|BUTTON|OBJECT|EMBED|SVG|MATH|TEMPLATE|NOSCRIPT|TEXTAREA|SELECT|TITLE|LINK|META|BASE|FRAME|FRAMESET|AUDIO|VIDEO|SOURCE|CANVAS)$/;
// Links and images: web, mail, phone, in-page and relative URLs only (no javascript:, data: or vbscript:).
const SAFE_URL = /^(?:(?:https?|mailto|tel):|[^a-z]|[a-z+.-]+(?:[^a-z+.:-]|$))/i;

function clean(parent) {
  for (const node of [...parent.childNodes]) {
    if (node.nodeType === 3) continue;
    if (node.nodeType !== 1) { node.remove(); continue; }
    const tag = node.tagName.toUpperCase();
    if (DROP.test(tag)) { node.remove(); continue; }
    clean(node);
    const allowed = KEEP[tag];
    if (allowed === undefined) { node.replaceWith(...node.childNodes); continue; }
    for (const { name } of [...node.attributes]) {
      const ok = allowed && allowed.includes(name);
      const url = name === "href" || name === "src";
      if (!ok || (url && !SAFE_URL.test(node.getAttribute(name).replace(/[\s\u0000-\u001f]+/g, "")))) node.removeAttribute(name);
    }
    // External links open in a new tab without leaking the dashboard as opener/referrer.
    if (tag === "A" && node.getAttribute("href")) {
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer nofollow");
    }
  }
}

/** Markdown -> sanitised HTML (safe to inject). Raw HTML, scripts, styles, iframes and event handlers are removed. */
export function renderMarkdown(md = "") {
  const t = document.createElement("template");
  t.innerHTML = marked.parse(String(md));
  clean(t.content);
  return t.innerHTML;
}

/** Headings for the in-article outline. */
export function outline(md = "") {
  return String(md)
    .split("\n")
    .filter((l) => /^##\s+/.test(l))
    .map((l) => l.replace(/^##\s+/, "").replace(/[*_`]/g, "").trim());
}
