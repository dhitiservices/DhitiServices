// Lead magnet PDFs, designed (owner, 7 Dec 2026): Dhiti logo top-left, SF Pro Display, Dhiti red as an accent only,
// the guide's title and link in the footer of every page.
//   - checklist: A4 portrait, a tick box per item.
//   - template:  A4 landscape table, the items are the column headers, 15 to 20 empty rows, the header row repeated on
//                every page.
//   - worksheet: A4 portrait, numbered questions with lines to answer.
// Never a near-empty last page: the layout is tightened until the last page is at least a third full, or the
// document fits one page.
//
// Chromium (Playwright) prints the HTML below. SF Pro Display is licensed to the owner and never committed: it is read
// from LM_FONT_DIR or marketing/engine/templates/fonts/private/ (git-ignored), and the renderer refuses to run without it.
// The PDFs are committed to public/resources/<slug>.pdf with public/resources/lead-magnets.json (a fingerprint of each
// lead magnet); the site build keeps a committed PDF whose fingerprint matches and falls back to the plain built-in
// PDF (scripts/lead-magnet.mjs) for one that is missing or stale. check-blog warns about those.
//
//   node scripts/lead-magnet-render.mjs [slug ...]       (no slug: every post with a lead magnet)

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { leadMagnetFingerprint, leadMagnetNoun, LEAD_MAGNET_MANIFEST } from './lead-magnet.mjs';
import { withUtm } from './utm.mjs';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const TEMPLATE_ROWS_MIN = 15;
export const TEMPLATE_ROWS_MAX = 20;

/** SF Pro Display Regular, Medium and Bold as data: URLs, or throws naming what is missing. */
export function loadFonts(dir) {
  const dirs = [dir, process.env.LM_FONT_DIR, path.resolve('marketing/engine/templates/fonts/private')].filter(Boolean);
  const out = {};
  for (const d of dirs) {
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) {
      const m = f.match(/SF.?PRO.?DISPLAY.?(REGULAR|MEDIUM|BOLD)\.(OTF|TTF|WOFF2?)$/i);
      if (m && !out[m[1].toLowerCase()]) out[m[1].toLowerCase()] = `data:font/${m[2].toLowerCase()};base64,${fs.readFileSync(path.join(d, f)).toString('base64')}`;
    }
  }
  const missing = ['regular', 'medium', 'bold'].filter((w) => !out[w]);
  if (missing.length) throw new Error(`SF Pro Display ${missing.join(', ')} not found; put the owner's font files in LM_FONT_DIR or marketing/engine/templates/fonts/private/`);
  return out;
}

/** "Consent source: where the agreement was given" -> ["Consent source", "where the agreement was given"]. */
const splitHead = (s) => {
  const i = s.indexOf(': ');
  return i > 0 && i < 48 ? [s.slice(0, i), s.slice(i + 2)] : [s, ''];
};

export function leadMagnetHtml({ slug, postTitle, leadMagnet, origin = 'https://www.dhitiservices.com', fonts, logo, rows = TEMPLATE_ROWS_MAX }) {
  const { title, type, items } = leadMagnet;
  const url = `${origin.replace(/\/$/, '')}/blog/${slug}/`;
  const link = withUtm(url, 'pdf', slug);
  const week = leadMagnet.layout === 'week';
  const landscape = type === 'template' || week;
  const noun = leadMagnetNoun(type);
  let body;
  if (week) {
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const lead = (t) => { const [h, rest] = splitHead(t); return rest ? `<b>${esc(h)}:</b> ${esc(rest)}` : esc(t); };
    body = `<p class="weekof">Week of <i></i> Property <i></i></p><table class="log week"><thead><tr><th class="n">#</th><th class="what">Check</th>${days.map((d) => `<th class="day">${d}</th>`).join('')}</tr></thead><tbody>${items.map((t, i) => `<tr><td class="n">${i + 1}</td><td class="what">${lead(t)}</td>${days.map(() => '<td></td>').join('')}</tr>`).join('')}<tr class="sign"><td class="n"></td><td class="what"><b>Signed off before the meeting</b> (initials)</td>${days.map(() => '<td></td>').join('')}</tr></tbody></table>`;
  } else if (type === 'checklist') {
    const lead = (t) => { const [h, rest] = splitHead(t); return rest ? `<b>${esc(h)}:</b> ${esc(rest)}` : esc(t); };
    body = `<ol class="check">${items.map((t) => `<li><span class="box" aria-hidden="true"></span><span>${lead(t)}</span></li>`).join('')}</ol>`;
  } else if (type === 'template') {
    const heads = items.map((t) => { const [h, sub] = splitHead(t); return `<th><b>${esc(h)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</th>`; }).join('');
    const empty = `<tr><td class="n"></td>${items.map(() => '<td></td>').join('')}</tr>`;
    body = `<table class="log"><thead><tr><th class="n">#</th>${heads}</tr></thead><tbody>${Array.from({ length: rows }, (_, i) => empty.replace('<td class="n"></td>', `<td class="n">${i + 1}</td>`)).join('')}</tbody></table>`;
  } else {
    body = `<ol class="work">${items.map((t) => `<li><p>${esc(t)}</p><i></i><i></i><i></i></li>`).join('')}</ol>`;
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@font-face{font-family:SFD;font-weight:400;src:url(${fonts.regular})}
@font-face{font-family:SFD;font-weight:500;src:url(${fonts.medium})}
@font-face{font-family:SFD;font-weight:700;src:url(${fonts.bold})}
@page{size:A4 ${landscape ? 'landscape' : 'portrait'};margin:15mm 16mm 20mm}
:root{--ink:#211a18;--muted:#695e58;--line:#dfd7cf;--brand:#ee0800;--gap:1}
*{box-sizing:border-box;margin:0;padding:0}
html{font-family:SFD,system-ui,sans-serif;color:var(--ink);font-size:${landscape ? 9.5 : 11}pt;line-height:1.4;-webkit-print-color-adjust:exact;print-color-adjust:exact}
header{display:flex;align-items:center;justify-content:space-between;padding-bottom:calc(10pt * var(--gap));border-bottom:.75pt solid var(--line)}
header img{height:${landscape ? 26 : 30}pt;width:auto}
header span{font-size:7.5pt;font-weight:500;letter-spacing:.14em;color:var(--muted)}
.intro{padding:calc(${landscape ? 14 : 24}pt * var(--gap)) 0 calc(${landscape ? 12 : 20}pt * var(--gap))}
.intro i{display:block;width:28pt;height:3pt;background:var(--brand);margin-bottom:10pt}
h1{font-weight:700;font-size:${landscape ? 22 : 27}pt;line-height:1.12;letter-spacing:-.01em}
.intro p{margin-top:6pt;color:var(--muted);font-size:${landscape ? 9 : 10}pt}
.intro a{color:var(--muted)}
.check{list-style:none;border-top:.75pt solid var(--line)}
.check li{display:flex;gap:12pt;align-items:flex-start;padding:calc(11pt * var(--gap)) 0;border-bottom:.75pt solid var(--line);break-inside:avoid}
.check b{font-weight:500}
.check .box{flex:none;width:13pt;height:13pt;border:1.1pt solid var(--ink);border-radius:2pt;margin-top:1.5pt}
.work{list-style:none;counter-reset:q}
.work li{counter-increment:q;break-inside:avoid;padding-bottom:calc(14pt * var(--gap))}
.work p{font-weight:500;padding-left:22pt;position:relative}
.work p::before{content:counter(q) ".";position:absolute;left:0;color:var(--brand);font-weight:700}
.work i{display:block;height:calc(22pt * var(--gap));border-bottom:.75pt solid var(--line);margin-left:22pt}
.log{width:100%;border-collapse:collapse;table-layout:fixed}
.log thead{display:table-header-group}
.log th{text-align:left;vertical-align:top;font-weight:700;font-size:8pt;line-height:1.25;padding:6pt 5pt 7pt;border-bottom:1.2pt solid var(--ink)}
.log th small{display:block;font-weight:400;color:var(--muted);font-size:7pt;margin-top:2pt}
.log td{height:calc(25pt * var(--gap));border-bottom:.75pt solid var(--line);border-right:.75pt solid var(--line)}
.log td:last-child{border-right:0}
.log .n{width:20pt;color:var(--muted);font-size:7.5pt;text-align:center;vertical-align:middle}
.log tr{break-inside:avoid}
.week .what{width:auto;font-size:9pt;line-height:1.35;padding:calc(6pt * var(--gap)) 8pt;vertical-align:middle}
.week th.what{font-size:8pt}
.week .what b{font-weight:500}
.week .day{width:44pt;text-align:center}
.week td{height:calc(26pt * var(--gap))}
.week tr.sign td{border-top:1.2pt solid var(--ink)}
.weekof{display:flex;gap:8pt;align-items:flex-end;font-size:9pt;color:var(--muted);margin-bottom:calc(10pt * var(--gap))}
.weekof i{display:inline-block;width:130pt;border-bottom:.75pt solid var(--ink);margin-right:18pt}
.notes{margin-top:calc(22pt * var(--gap));break-inside:avoid}
.notes h2{font-size:8pt;font-weight:500;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.notes i{display:block;height:24pt;border-bottom:.75pt solid var(--line)}
.note{margin-top:calc(14pt * var(--gap));font-size:8pt;color:var(--muted);break-inside:avoid}
</style></head><body>
<header><img src="${logo}" alt="Dhiti Services"><span>FREE ${esc(noun.toUpperCase())}</span></header>
<section class="intro"><i></i><h1>${esc(title)}</h1><p>From the Dhiti guide <a href="${esc(link)}">“${esc(postTitle)}”</a>.</p></section>
${body}
<p class="note">Adapt this to your own process, risk and team. It is a practical starting point, not a promise of results.</p>
</body></html>`;
}

const footer = ({ postTitle, url, fonts }) => `<style>@font-face{font-family:SFD;src:url(${fonts.regular})}</style>
<div style="font-family:SFD,sans-serif;font-size:7.5pt;color:#695e58;width:100%;margin:0 16mm;display:flex;justify-content:space-between;border-top:.75pt solid #dfd7cf;padding-top:6pt">
<span>${esc(postTitle)} · ${esc(url.replace(/^https?:\/\//, ''))}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;

/**
 * Prints one lead magnet: { pdf: Buffer, pages, lastFill, rows, gap }. Tightens the layout (--gap, and the template's
 * rows between 12 and 20) until the document is one page or its last page is at least a third full.
 */
export async function renderLeadMagnet(browser, { slug, postTitle, leadMagnet, origin = 'https://www.dhitiservices.com', fonts, logo }) {
  const url = `${origin.replace(/\/$/, '')}/blog/${slug}/`;
  const week = leadMagnet.layout === 'week';
  const landscape = leadMagnet.type === 'template' || week;
  const page = await browser.newPage();
  // Printable height in CSS px: A4 minus the @page margins (15 mm + 20 mm).
  const pageH = ((landscape ? 210 : 297) - 35) * (96 / 25.4);
  const width = ((landscape ? 297 : 210) - 32) * (96 / 25.4);
  await page.setViewportSize({ width: Math.round(width), height: 1000 });
  // A template prefers one page (rows of at least 20 pt, as many as fit from 20 down to 15; a tall header with many
  // columns may leave room for 12 to 14); a list keeps its spacing unless its last page would be less than a third full.
  const tries = [];
  if (landscape && !week) for (const band of [[20, 19, 18, 17, 16, 15], [14, 13, 12]]) for (const gap of [1, 0.9, 0.8]) for (const rows of band) tries.push({ rows, gap, onePage: true });
  for (const gap of [1, 0.9, 0.8, 0.72]) tries.push({ rows: landscape && !week ? TEMPLATE_ROWS_MAX : 0, gap });
  let best = null;
  for (const t of tries) {
    await page.setContent(leadMagnetHtml({ slug, postTitle, leadMagnet, origin, fonts, logo, rows: t.rows || undefined }), { waitUntil: 'load' });
    await page.evaluate((g) => document.documentElement.style.setProperty('--gap', String(g)), t.gap);
    await page.evaluate(() => document.fonts.ready);
    await page.emulateMedia({ media: 'print' });
    const h = await page.evaluate(() => document.body.getBoundingClientRect().height);
    const pages = Math.max(1, Math.ceil(h / pageH - 0.001));
    const lastFill = pages === 1 ? 1 : (h - (pages - 1) * pageH) / pageH;
    if (t.onePage && pages > 1) continue;
    best = { rows: t.rows, gap: t.gap, pages, lastFill };
    if (pages === 1 || lastFill >= 1 / 3) break;
  }
  // A checklist or worksheet fills the rest of its last page with ruled lines for notes. The estimate ignores the space
  // that page breaks leave (items never split), so the printed page count is checked and the lines trimmed until the
  // notes add no page.
  const print = () => page.pdf({ format: 'A4', landscape, printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footer({ postTitle, url, fonts }) });
  const countPages = (buf) => (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  let pdf = await print();
  const printed = countPages(pdf);
  if (!landscape || week) {
    const free = pageH * best.pages - (await page.evaluate(() => document.body.getBoundingClientRect().height));
    const line = 24 * (96 / 72);
    for (let k = Math.min(Math.floor((free - 60) / line), 14); k >= 3; k -= 1) {
      await page.evaluate((n) => {
        document.querySelector('section.notes')?.remove();
        const sec = document.createElement('section');
        sec.className = 'notes';
        sec.innerHTML = `<h2>Notes</h2>${'<i></i>'.repeat(n)}`;
        document.querySelector('.note').before(sec);
      }, k);
      const withNotes = await print();
      if (countPages(withNotes) <= printed) { pdf = withNotes; break; }
      await page.evaluate(() => document.querySelector('section.notes')?.remove());
    }
  }
  best.pages = countPages(pdf);
  await page.close();
  return { pdf, ...best };
}

async function main() {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  process.chdir(root);
  const { loadPosts } = await import(pathToFileURL(path.join(root, 'scripts/blog-data.mjs')).href);
  const want = new Set(process.argv.slice(2));
  const posts = loadPosts().filter((p) => p.leadMagnet && (!want.size || want.has(p.slug)));
  if (want.size && posts.length !== want.size) throw new Error(`no lead magnet for: ${[...want].filter((s) => !posts.some((p) => p.slug === s)).join(', ')}`);
  const fonts = loadFonts();
  const logo = `data:image/webp;base64,${fs.readFileSync(path.join(root, 'src/assets/logos/dhiti-logo.webp')).toString('base64')}`;
  const outDir = path.join(root, 'public/resources');
  fs.mkdirSync(outDir, { recursive: true });
  const manifestFile = path.join(root, LEAD_MAGNET_MANIFEST);
  const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : {};
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch();
  try {
    for (const p of posts) {
      const r = await renderLeadMagnet(browser, { slug: p.slug, postTitle: p.title, leadMagnet: p.leadMagnet, fonts, logo });
      fs.writeFileSync(path.join(outDir, `${p.slug}.pdf`), r.pdf);
      manifest[p.slug] = leadMagnetFingerprint({ slug: p.slug, postTitle: p.title, leadMagnet: p.leadMagnet });
      console.log(JSON.stringify({ slug: p.slug, type: p.leadMagnet.type, pages: r.pages, last_page_fill: Math.round(r.lastFill * 100) / 100, ...(r.rows ? { rows: r.rows } : {}), gap: r.gap, bytes: r.pdf.length }));
    }
  } finally {
    await browser.close();
  }
  const sorted = Object.fromEntries(Object.keys(manifest).sort().map((k) => [k, manifest[k]]));
  fs.writeFileSync(manifestFile, `${JSON.stringify(sorted, null, 2)}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
