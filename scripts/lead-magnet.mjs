// Lead magnet: ONE free downloadable resource per post (owner, Dec 2026, step 5), built only from the post's own
// method. It is defined in the post's frontmatter and turned into a branded PDF at build time:
//
//   lead_magnet:
//     title: "Night audit checklist"
//     type: "checklist"            # checklist | template | worksheet
//     items:
//       - "Confirm the business date before you close the day."
//       - ...
//
// - The site (scripts/blog-data.mjs) refuses a malformed lead magnet; scripts/check-blog.mjs warns about posts that
//   have none (posts published before the rule). The build writes dist/resources/<slug>.pdf and links it twice on the
//   post page: after the method (section 4) and in the bottom call-to-action band.
// - The marketing engine (marketing/engine/src/blogcheck.js keeps a verbatim copy of the rules block below; a test
//   compares them) makes a lead magnet REQUIRED for new posts in check-blog and save-blog, and only warns on the
//   publisher's path and for updates of live posts.
// - Downloads are counted by GA4's file-download measurement (no personal data; marketing/playbook/site-report.md).
//
// The PDF is written by hand (no dependency): A4, the PDF reader's built-in Helvetica and Times (the same sans and
// serif fallbacks the site's CSS names), Dhiti colours from public/blog.css, no images, no dates (the same input always
// gives the same bytes).

import { createHash } from 'node:crypto';
import { withUtm } from './utm.mjs';

// ---- lead magnet rules (marketing/engine/src/blogcheck.js keeps a verbatim copy; test/lead-magnet.test.mjs) ----
export const LEAD_MAGNET_TYPES = ['checklist', 'template', 'worksheet'];
// layout "week": a checklist printed as a weekly sheet (checks as rows, Monday to Sunday columns for initials).
export const LEAD_MAGNET_LAYOUTS = ['week'];
export const LEAD_MAGNET_ITEMS_MIN = 4;
export const LEAD_MAGNET_ITEMS_MAX = 12;
export const LEAD_MAGNET_TITLE_MAX = 70;
export const LEAD_MAGNET_ITEM_MAX = 160;
export const leadMagnetPath = (slug) => `/resources/${slug}.pdf`;
// What the PDF's built-in fonts print: plain ASCII plus curly quotes.
const LM_PRINTABLE = /[^\x20-\x7E‘’“”]/;
const LM_STOP = new Set(['about', 'after', 'again', 'before', 'being', 'check', 'every', 'their', 'there', 'these', 'thing', 'those', 'which', 'while', 'where', 'would', 'should', 'could', 'other', 'under', 'until', 'using', 'write', 'without']);
const lmWords = (s) => new Set(String(s).toLowerCase().match(/[a-z]{5,}/g) || []);
/**
 * Problems of a post's `lead_magnet` frontmatter against its own body (markdown). Returns
 * { errors, warnings, leadMagnet } where leadMagnet is the trimmed { title, type, items } or null (none, or invalid).
 * Rules: title (at most LEAD_MAGNET_TITLE_MAX characters), type (LEAD_MAGNET_TYPES) and LEAD_MAGNET_ITEMS_MIN to
 * LEAD_MAGNET_ITEMS_MAX different items (at most LEAD_MAGNET_ITEM_MAX characters each); single-line plain text the PDF
 * can print; no em dashes; every number must already be in the post (a lead magnet adds no new facts or numbers).
 * An item that shares almost no words with the post is a warning (build each item from the post's own steps).
 */
export function leadMagnetProblems(lm, body = '') {
  const errors = [];
  const warnings = [];
  if (lm === undefined || lm === null) return { errors, warnings, leadMagnet: null };
  if (typeof lm !== 'object' || Array.isArray(lm)) {
    errors.push('lead_magnet must be a block with title, type and items');
    return { errors, warnings, leadMagnet: null };
  }
  for (const k of Object.keys(lm)) if (!['title', 'type', 'items', 'layout'].includes(k)) errors.push(`lead_magnet: unknown key "${k}" (use title, type, items and optionally layout)`);
  const plain = String(body).replace(/\]\([^)]*\)/g, ']').replace(/https?:\/\/\S+/g, ' ');
  const bodyWords = lmWords(plain);
  const text = (v, label, max) => {
    if (typeof v !== 'string' || !v.trim()) {
      errors.push(`lead_magnet ${label} must be a non-empty string`);
      return '';
    }
    const s = v.trim();
    if (/[\r\n]/.test(s)) errors.push(`lead_magnet ${label} must be a single line`);
    if (s.length > max) errors.push(`lead_magnet ${label} is ${s.length} characters; keep it to ${max}`);
    if (s.includes('—')) errors.push(`lead_magnet ${label}: remove em dashes`);
    else if (LM_PRINTABLE.test(s)) errors.push(`lead_magnet ${label}: "${s.match(LM_PRINTABLE)[0]}" cannot be printed in the PDF; use plain letters, digits and punctuation`);
    if (/https?:|www\.|\]\(|[<>`]|\*\*/.test(s)) errors.push(`lead_magnet ${label}: plain text only (no links, HTML or markdown)`);
    for (const n of new Set(s.match(/\d+(?:[.,:]\d+)*%?/g) || [])) {
      const at = new RegExp(`(?<![0-9])${n.replace(/[.%]/g, '\\$&')}(?![0-9])`);
      if (!at.test(plain)) errors.push(`lead_magnet ${label}: "${n}" is not in the post; a lead magnet repeats the post's own method and adds no new numbers`);
    }
    return s;
  };
  const title = text(lm.title, 'title', LEAD_MAGNET_TITLE_MAX);
  const type = typeof lm.type === 'string' ? lm.type.trim() : '';
  if (!LEAD_MAGNET_TYPES.includes(type)) errors.push(`lead_magnet type must be one of ${LEAD_MAGNET_TYPES.join(', ')}`);
  const layout = lm.layout === undefined ? null : lm.layout;
  if (layout !== null && !LEAD_MAGNET_LAYOUTS.includes(layout)) errors.push(`lead_magnet layout must be one of ${LEAD_MAGNET_LAYOUTS.join(', ')} (or left out)`);
  if (layout === 'week' && type !== 'checklist') errors.push('lead_magnet layout "week" is for a checklist only');
  const items = [];
  if (!Array.isArray(lm.items)) errors.push(`lead_magnet items must be a list of ${LEAD_MAGNET_ITEMS_MIN} to ${LEAD_MAGNET_ITEMS_MAX} lines`);
  else {
    if (lm.items.length < LEAD_MAGNET_ITEMS_MIN || lm.items.length > LEAD_MAGNET_ITEMS_MAX) errors.push(`lead_magnet has ${lm.items.length} items; use ${LEAD_MAGNET_ITEMS_MIN} to ${LEAD_MAGNET_ITEMS_MAX}`);
    lm.items.forEach((item, i) => {
      const s = text(item, `item ${i + 1}`, LEAD_MAGNET_ITEM_MAX);
      if (!s) return;
      if (items.some((x) => x.toLowerCase() === s.toLowerCase())) errors.push(`lead_magnet item ${i + 1} repeats an earlier item`);
      const own = [...lmWords(s)].filter((w) => !LM_STOP.has(w));
      if (own.length >= 2 && own.filter((w) => bodyWords.has(w)).length < 2) warnings.push(`lead_magnet item ${i + 1} shares almost no words with the post; build every item from the post's own method`);
      items.push(s);
    });
  }
  return { errors, warnings, leadMagnet: errors.length ? null : { title, type, items, ...(layout ? { layout } : {}) } };
}
// ---- end of lead magnet rules ----

// Designed PDFs (scripts/lead-magnet-render.mjs) are committed to public/resources/<slug>.pdf; this manifest holds the
// fingerprint of the lead magnet each one was printed from. A stale or missing one falls back to leadMagnetPdf below.
export const LEAD_MAGNET_MANIFEST = 'public/resources/lead-magnets.json';
export const LEAD_MAGNET_DESIGN = 2;
export const leadMagnetFingerprint = ({ slug, postTitle, leadMagnet }) =>
  createHash('sha256').update(JSON.stringify([LEAD_MAGNET_DESIGN, slug, postTitle, leadMagnet.title, leadMagnet.type, leadMagnet.items, ...(leadMagnet.layout ? [leadMagnet.layout] : [])])).digest('hex').slice(0, 16);

/** Words for the download link and the PDF label: "Download the checklist (PDF)". */
export const leadMagnetNoun = (type) => (LEAD_MAGNET_TYPES.includes(type) ? type : 'resource');

// ---------------------------------------------------------------------------------------------------------------
// PDF writer
// ---------------------------------------------------------------------------------------------------------------
// Widths (1/1000 em) of characters 32..126 in the standard PDF fonts (Adobe AFM metrics), for line wrapping.
const W = {
  F1: [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584],
  F2: [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584],
  F3: [250,333,408,500,500,833,778,180,333,333,500,564,250,333,250,278,500,500,500,500,500,500,500,500,500,500,278,278,564,564,564,444,921,722,667,667,722,611,556,722,722,333,389,722,611,889,722,722,556,722,667,556,611,722,722,944,722,722,611,333,278,333,469,500,333,444,500,444,500,444,333,500,500,278,278,500,278,778,500,500,500,500,333,389,278,500,500,722,500,500,444,480,200,480,541],
};
const FONT_NAMES = { F1: 'Helvetica', F2: 'Helvetica-Bold', F3: 'Times-Roman' };
// Curly quotes are WinAnsi 0x91-0x94.
const WIN = { '‘': '\x91', '’': '\x92', '“': '\x93', '”': '\x94' };
const QUOTE_W = { F1: [222, 222, 333, 333], F2: [278, 278, 500, 500], F3: [333, 333, 444, 444] };
const toWin = (s) => String(s).replace(/[‘’“”]/g, (c) => WIN[c]).replace(/[^\x20-\x7E\x91-\x94]/g, '?');
function textWidth(s, font, size) {
  let w = 0;
  for (const ch of toWin(s)) {
    const c = ch.charCodeAt(0);
    w += c >= 0x91 && c <= 0x94 ? QUOTE_W[font][c - 0x91] : W[font][c - 32] ?? 556;
  }
  return (w * size) / 1000;
}
function wrap(s, font, size, width) {
  const lines = [];
  let line = '';
  for (const word of String(s).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(next, font, size) > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}
const pdfStr = (s) => `(${toWin(s).replace(/[\\()]/g, '\\$&')})`;
const n2 = (x) => (Math.round(x * 100) / 100).toString();
// Dhiti colours (public/blog.css): brand #ee0800, ink #211a18, muted #695e58, line #dfd7cf.
const rgb = (hex) => [1, 3, 5].map((i) => n2(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');
const C = { brand: rgb('#ee0800'), ink: rgb('#211a18'), muted: rgb('#695e58'), line: rgb('#dfd7cf') };

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 56;
const CONTENT_W = PAGE_W - MARGIN * 2;
const BOTTOM = 96;

/**
 * The branded PDF of a post's lead magnet: Buffer. `leadMagnet` is leadMagnetProblems(...).leadMagnet.
 * Page 1: the Dhiti name and a red rule, the type label, the title (serif), a line naming the guide it comes from,
 * then the items (checklist: a tick box per item; template: a field label with lines to fill in; worksheet: a
 * numbered question with lines to answer). Every page ends with the guide's address and the page number.
 */
export function leadMagnetPdf({ slug, postTitle, leadMagnet, origin = 'https://www.dhitiservices.com' }) {
  const { title, type, items } = leadMagnet;
  const url = `${origin.replace(/\/$/, '')}/blog/${slug}/`;
  const pages = [];
  let ops;
  let y;
  const text = (s, x, yy, font, size, color = C.ink) => ops.push(`BT /${font} ${size} Tf ${color} rg ${n2(x)} ${n2(yy)} Td ${pdfStr(s)} Tj ET`);
  const rule = (x1, yy, x2, color = C.line, w = 0.75) => ops.push(`${color} RG ${w} w ${n2(x1)} ${n2(yy)} m ${n2(x2)} ${n2(yy)} l S`);
  const newPage = () => {
    ops = [];
    pages.push(ops);
    ops.push(`${C.brand} rg 0 ${n2(PAGE_H - 6)} ${n2(PAGE_W)} 6 re f`);
    text('Dhiti Services', MARGIN, PAGE_H - 48, 'F2', 12, C.brand);
    const label = `FREE ${leadMagnetNoun(type).toUpperCase()}`;
    text(label, PAGE_W - MARGIN - textWidth(label, 'F2', 8), PAGE_H - 47, 'F2', 8, C.muted);
    rule(MARGIN, PAGE_H - 60, PAGE_W - MARGIN);
    y = PAGE_H - 96;
  };
  const room = (h) => {
    if (y - h < BOTTOM) newPage();
  };
  newPage();
  for (const line of wrap(title, 'F3', 26, CONTENT_W)) {
    text(line, MARGIN, y, 'F3', 26);
    y -= 31;
  }
  y += 6;
  for (const line of wrap(`Built from the Dhiti guide \u201C${postTitle}\u201D.`, 'F1', 10, CONTENT_W)) {
    text(line, MARGIN, y, 'F1', 10, C.muted);
    y -= 14;
  }
  y -= 18;
  items.forEach((item, i) => {
    const indent = type === 'template' ? 0 : 24;
    const font = type === 'template' ? 'F2' : 'F1';
    const lines = wrap(item, font, 11, CONTENT_W - indent);
    const writing = type === 'checklist' ? 0 : type === 'template' ? 2 : 3;
    room(lines.length * 16 + writing * 24 + 14);
    if (type === 'checklist') ops.push(`${C.brand} RG 1 w ${n2(MARGIN)} ${n2(y - 2)} 11 11 re S`);
    if (type === 'worksheet') text(`${i + 1}.`, MARGIN, y, 'F2', 11, C.brand);
    for (const line of lines) {
      text(line, MARGIN + indent, y, font, 11);
      y -= 16;
    }
    for (let k = 0; k < writing; k++) {
      y -= 20;
      rule(MARGIN + indent, y, PAGE_W - MARGIN);
      y -= 4;
    }
    y -= 14;
  });
  const note = 'Adapt this to your own process, risk and team. It is a practical starting point, not a promise of results.';
  room(30);
  y -= 6;
  for (const line of wrap(note, 'F1', 9, CONTENT_W)) {
    text(line, MARGIN, y, 'F1', 9, C.muted);
    y -= 13;
  }
  const footer = url.replace(/^https?:\/\//, '');
  const linkW = textWidth(footer, 'F1', 8.5);
  pages.forEach((p, i) => {
    ops = p;
    rule(MARGIN, 64, PAGE_W - MARGIN);
    text(footer, MARGIN, 46, 'F1', 8.5, C.muted);
    const num = `Page ${i + 1} of ${pages.length}`;
    text(num, PAGE_W - MARGIN - textWidth(num, 'F1', 8.5), 46, 'F1', 8.5, C.muted);
  });

  // Objects: 1 catalog, 2 pages, 3-5 fonts, 6 info, then per page: page, content, link annotation.
  const objs = [];
  const kids = pages.map((_, i) => `${7 + i * 3} 0 R`).join(' ');
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
  ['F1', 'F2', 'F3'].forEach((f, i) => { objs[3 + i] = `<< /Type /Font /Subtype /Type1 /BaseFont /${FONT_NAMES[f]} /Encoding /WinAnsiEncoding >>`; });
  const info = (s) => `(${String(s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E]/g, '?').replace(/[\\()]/g, '\\$&')})`;
  objs[6] = `<< /Title ${info(title)} /Author (Dhiti Services) /Subject ${info(`From the Dhiti guide: ${postTitle}`)} /Creator (dhitiservices.com) >>`;
  pages.forEach((p, i) => {
    const id = 7 + i * 3;
    const stream = p.join('\n');
    objs[id] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${id + 1} 0 R /Annots [${id + 2} 0 R] >>`;
    objs[id + 1] = `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`;
    objs[id + 2] = `<< /Type /Annot /Subtype /Link /Rect [${MARGIN} 42 ${n2(MARGIN + linkW)} 56] /Border [0 0 0] /A << /S /URI /URI ${info(withUtm(url, 'pdf', slug))} >> >>`;
  });
  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [];
  for (let id = 1; id < objs.length; id++) {
    offsets[id] = Buffer.byteLength(out, 'latin1');
    out += `${id} 0 obj\n${objs[id]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objs.length; id++) out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
