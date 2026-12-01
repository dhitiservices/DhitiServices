// Reel motion layer: one HTML page holds every motion-graphic beat of the reel (thumbnail, footage headlines,
// interludes, wipes, end card, captions). Chromium seeks all Web Animations to each frame time and captures a
// transparent PNG; the frames stream in order into the ffmpeg process that composites them over the footage.
// Identical consecutive frames (holds) are captured once. Several pages capture in parallel.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { config } from '../config.js';
import { getBrowser, htmlDocument, escapeHtml, cleanText, settleAndFit } from './browser.js';
import { r3, FPS } from './reel-plan.js';
import { log } from '../log.js';

const W = 1080;
const H = 1920;
const RUNTIME = () => readFileSync(path.join(config.templatesDir, 'reel-runtime.js'), 'utf8');

// Easing presets (brief: expo-out, spring overshoot 3-6%, word-rise cubic-bezier(.2,.8,.2,1)).
const E = {
  rise: 'cubic-bezier(.2,.8,.2,1)',
  expo: 'cubic-bezier(.16,1,.3,1)',
  spring: 'cubic-bezier(.34,1.32,.64,1)',
  inout: 'cubic-bezier(.65,0,.35,1)',
  sweep: 'cubic-bezier(.7,0,.3,1)',
};

/** Splits "**key** words\nmore" into [{w, hl, br}] keeping the brand's text rules (no em dash, no split codes). */
export function wordsOf(text) {
  const out = [];
  const src = cleanText(text).replace(/([A-Za-z0-9])-(?=[A-Za-z0-9])/g, '$1\u2011');
  let hl = false;
  for (let part of src.split(/(\*\*|\n)/)) {
    if (part === '**') { hl = !hl; continue; }
    if (part === '\n') { out.push({ br: true }); continue; }
    // "**soft**." keeps the full stop with the highlighted word (inside the band), never as a lone word after a space.
    const prev = out[out.length - 1];
    const lead = /^[.,!?;:%)\u2019'"]+/.exec(part);
    if (lead && prev && !prev.br) {
      prev.w += lead[0];
      part = part.slice(lead[0].length);
    }
    for (const w of part.split(/\s+/).filter(Boolean)) out.push({ w, hl });
  }
  return out;
}

class Builder {
  constructor() {
    this.n = 0;
    this.anims = [];
    this.counters = [];
  }
  id(p = 'e') { return `${p}${++this.n}`; }
  anim(id, kf, t, d, e = 'linear') { this.anims.push({ id, kf, t: r3(t), d: Math.round(d), e }); }
}

/**
 * Word spans. Each highlighted word carries data-p (its phrase id); after layout and fitting, the runtime draws ONE
 * band per phrase per line from the first to the last glyph box of that phrase on that line (__bands), so the band
 * never breaks into word blocks, never runs into a trailing space and cannot drift from the text. (A wrapper span
 * with a background would do the same but breaks text-wrap: balance in Chromium.) cls ' m' wraps each word in a
 * line mask (kinetic: colour emphasis, no band). Returns {html, ids:[{id, hl}], bands:[phrase id]}.
 */
function wordSpans(b, text, { cls = '' } = {}) {
  const ws = wordsOf(text);
  const ids = [];
  const bands = [];
  let phrase = null;
  const html = ws.map((x, i) => {
    if (x.br) { phrase = null; return '<br>'; }
    if (x.hl && !phrase) { phrase = b.id('bg'); bands.push(phrase); }
    if (!x.hl) phrase = null;
    const id = b.id('w');
    ids.push({ id, hl: x.hl });
    const inner = `<span class="wt" id="${id}">${escapeHtml(x.w)}</span>`;
    return `<span class="w${x.hl ? ' hl' : ''}${cls}"${x.hl ? ` data-p="${phrase}"` : ''}>${cls.includes('m') ? `<span class="m">${inner}</span>` : inner}</span>`;
  }).join(' ').replace(/ <br> /g, '<br>');
  return { html, ids, bands };
}

const riseIn = (b, ids, t0, { stagger = 0.045, dist = 24, blur = 4, d = 440 } = {}) => {
  ids.forEach((w, i) => b.anim(w.id, [{ opacity: 0, transform: `translateY(${dist}px)`, filter: `blur(${blur}px)` }, { opacity: 1, transform: 'none', filter: 'blur(0px)' }], t0 + i * stagger, d, E.rise));
  return t0 + (ids.length - 1) * stagger + d / 1000;
};
// The band elements of a phrase ([data-band=<phrase id>], one per line) exist only after layout, so the sweep
// targets them by selector; __build() runs after __bands().
const sweepHl = (b, bands, t0, { gap = 0.1, d = 420 } = {}) => {
  bands.forEach((id, k) => b.anims.push({ sel: `[data-band="${id}"]`, kf: [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], t: r3(t0 + gap * k), d, e: E.inout }));
};
const orbs = (b, beat) => {
  const o1 = b.id('o'), o2 = b.id('o');
  const len = (beat.end - beat.start) * 1000;
  b.anim(o1, [{ transform: 'translate(0px,0px) scale(1)' }, { transform: 'translate(-90px,60px) scale(1.08)' }], beat.start, len);
  b.anim(o2, [{ transform: 'translate(0px,0px)' }, { transform: 'translate(80px,-50px)' }], beat.start, len);
  return `<div class="il-bg"><div class="grid"></div><div class="orb o1" id="${o1}"></div><div class="orb o2" id="${o2}"></div></div>`;
};
const openMask = (b, id, t, { from = 'inset(34% 10% 34% 10% round 72px)', d = 480 } = {}) =>
  b.anim(id, [{ clipPath: from }, { clipPath: 'inset(0% 0% 0% 0% round 0px)' }], t, d, E.expo);

function kicker(b, text, t0, animate) {
  if (!text) return '';
  const bar = b.id('kb'), kt = b.id('kt');
  if (animate) {
    b.anim(bar, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], t0, 420, E.expo);
    b.anim(kt, [{ opacity: 0, transform: 'translateX(-14px)' }, { opacity: 1, transform: 'none' }], t0 + 0.06, 420, E.expo);
  }
  return `<div class="kicker"><span class="bar" id="${bar}"></span><span id="${kt}">${escapeHtml(text)}</span></div>`;
}

const FACE = (rect) => (rect ? `<div data-face aria-hidden="true" style="position:absolute;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;visibility:hidden"></div>` : '');

// ---------------------------------------------------------------------------------------------
// Beats
// ---------------------------------------------------------------------------------------------

function thumbBeat(b, beat, ctx) {
  const id = b.id('b');
  const { html } = wordSpans(b, beat.text);
  return {
    id, theme: 'dark', caps: false,
    html: `<div class="beat thumb" id="${id}" data-beat>
      ${ctx.thumbStill ? `<img class="th-img" src="${ctx.thumbStill}" alt="">` : ''}
      <div class="th-shade"></div>
      ${logoBug(ctx)}${FACE(ctx.faces[beat.scene])}
      <div class="t-safe" data-fit-tol="20" data-fit-box="thumb" data-fit-min="0.5" data-text-scope>${kicker(b, beat.eyebrow, 0, false)}<h1 class="ht hook" data-max-lines="3">${html}</h1></div>
    </div>`,
  };
}

/** The wordmark: one fixed corner for the whole reel (thumbnail, hook and every footage scene). */
const logoBug = (ctx) => `<div class="bug ${ctx.logoCorner || 'left'}"><img src="${ctx.brand.logo.reverse}" alt="Dhiti"></div>`;

function textBeat(b, beat, ctx) {
  const id = b.id('b');
  const s = beat.src;
  const { html, ids, bands } = wordSpans(b, s.text);
  const t0 = beat.start + (beat.enterAt || 0);
  const box = b.id('ts');
  if (beat.hook) {
    // Text is up from frame 0 (continues the thumbnail); only the highlight re-sweeps for a beat of motion.
    if (!ctx.hasThumb) sweepHl(b, bands, t0 + 0.12);
  } else {
    const landed = riseIn(b, ids, t0 + 0.08);
    sweepHl(b, bands, landed - 0.1);
  }
  // Clean exit: the headline is gone before the next scene's text starts (no ghosted double text on a cut).
  const exit = 0.16;
  if (beat.end - t0 > 1.2) b.anim(box, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-10px)' }], beat.end - exit, exit * 1000, 'cubic-bezier(.4,0,1,1)');
  return {
    id, theme: 'dark',
    html: `<div class="beat" id="${id}" data-beat><div class="scrim"></div>${logoBug(ctx)}${FACE(ctx.faces[beat.scene])}
      <div class="t-safe" id="${box}" data-fit-tol="20" data-fit-box="scene-${beat.scene + 1}" data-fit-min="0.45" data-text-scope>${kicker(b, s.eyebrow, t0 + 0.02, !beat.hook)}<h1 class="ht${beat.hook ? ' hook' : ''}" data-max-lines="3">${html}</h1></div>
    </div>`,
  };
}

const ICON_DOC = '<svg viewBox="0 0 24 24" fill="none" stroke="#EE0800" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/></svg>';
const PILL = { done: ['ok', 'Done'], matched: ['ok', 'Matched'], verified: ['ok', 'Verified'], checked: ['ok', 'Checked'], flagged: ['bad', 'Flagged'], merged: ['bad', 'Merged'], pending: ['wip', 'In progress'], 'in progress': ['wip', 'In progress'] };

function interludeBeat(b, beat, ctx) {
  const id = b.id('b');
  const type = beat.type;
  const theme = beat.theme || { kinetic: 'dark', counter: 'light', card: 'light', highlight: 'light' }[type];
  const t0 = beat.start;
  openMask(b, id, t0);
  const bgHtml = orbs(b, beat);
  const label = (text, at) => {
    if (!text) return '';
    const bar = b.id('lb'), lt = b.id('lt');
    b.anim(bar, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], at, 420, E.expo);
    b.anim(lt, [{ opacity: 0, transform: 'translateX(-14px)' }, { opacity: 1, transform: 'none' }], at + 0.05, 420, E.expo);
    return `<div class="label"><span class="bar" id="${bar}"></span><span id="${lt}">${escapeHtml(text)}</span></div>`;
  };
  let inner = '';
  ctx.sfx.push({ kind: 'whoosh', t: t0 - 0.12 });
  if (type === 'kinetic') {
    const { html, ids } = wordSpans(b, beat.text, { cls: ' m' });
    ids.forEach((w, i) => b.anim(w.id, [{ transform: 'translateY(108%)' }, { transform: 'translateY(0%)' }], t0 + 0.16 + i * 0.055, 560, E.expo));
    const kt = b.id('kt');
    b.anim(kt, [{ transform: 'scale(1)' }, { transform: 'scale(1.035)' }], t0, (beat.end - beat.start) * 1000, 'linear');
    inner = `<div class="il-c" data-fit-tol="20" data-fit-box="kinetic-${beat.scene + 1}" data-fit-min="0.5">${label(beat.label, t0 + 0.1)}<h2 class="kt" id="${kt}" data-max-lines="3" style="transform-origin:0 100%">${html}</h2></div>`;
  } else if (type === 'highlight') {
    const { html, ids, bands } = wordSpans(b, beat.text);
    const landed = riseIn(b, ids, t0 + 0.12, { stagger: 0.03, d: 400, dist: 20, blur: 4 });
    const at = landed - 0.05;
    sweepHl(b, bands, at, { gap: 0.1, d: 400 });
    if (theme === 'light') ids.filter((w) => w.hl).forEach((w) => b.anim(w.id, [{ color: '#161110' }, { color: '#ffffff' }], at + 0.14, 200, 'linear'));
    ctx.sfx.push({ kind: 'swish', t: at });
    inner = `<div class="il-c" data-fit-tol="20" data-fit-box="highlight-${beat.scene + 1}" data-fit-min="0.5">${label(beat.label, t0 + 0.08)}<h2 class="hs" data-max-lines="3">${html}</h2></div>`;
  } else if (type === 'counter') {
    // v5.1: the final value and its unit are on screen together from their first frame (clean reveal, no
    // in-between numbers). Digits count only with `count: true` (a measured quantity); the unit stays up throughout.
    const num = b.id('cn'), unit = b.id('cu'), line = b.id('cl'), txt = b.id('ct'), row = b.id('cr');
    b.anim(row, [{ opacity: 0, transform: 'translateY(46px) scale(0.96)', filter: 'blur(10px)' }, { opacity: 1, transform: 'none', filter: 'blur(0px)' }], t0 + 0.1, 460, E.expo);
    if (beat.count) {
      const steps = Math.abs(beat.value) * 10 ** (beat.decimals || 0);
      const dur = Math.min(0.8, Math.max(0.2, (2 * steps) / FPS)); // linear: no value is held for more than 2 frames
      b.counters.push({ id: num, start: r3(t0 + 0.1), dur: r3(dur), from: 0, to: beat.value, decimals: beat.decimals || 0, prefix: beat.prefix || '', grouping: Boolean(beat.grouping) });
    }
    b.anim(line, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], t0 + 0.34, 520, E.expo);
    if (beat.text) b.anim(txt, [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], t0 + 0.42, 420, E.rise);
    ctx.sfx.push({ kind: 'tick', t: t0 + 0.16 });
    const value = String(beat.prefix || '') + (beat.grouping ? Number(beat.value).toLocaleString('en-IN') : String(beat.value));
    inner = `<div class="il-c" data-fit-tol="20" data-fit-box="counter-${beat.scene + 1}" data-fit-min="0.5">${label(beat.label, t0 + 0.06)}
      <div class="cn-row" id="${row}"><span class="cn-num" id="${num}">${escapeHtml(value)}</span>${beat.unit ? `<span class="cn-unit" id="${unit}">${escapeHtml(beat.unit)}</span>` : ''}</div>
      <div class="cn-line" id="${line}"></div>${beat.text ? `<div class="cn-text" id="${txt}">${escapeHtml(beat.text)}</div>` : ''}</div>`;
  } else if (type === 'card') {
    const card = b.id('cd');
    // The card and its content arrive together and fast (a white card is never on screen empty).
    b.anim(card, [{ opacity: 0, transform: 'translateY(90px) rotateX(12deg) scale(0.95)' }, { opacity: 1, offset: 0.3 }, { opacity: 1, transform: 'none' }], t0 + 0.02, 560, E.spring);
    const step = Math.min(0.12, Math.max(0.07, ((beat.end - beat.start) - 0.75) / Math.max(1, beat.rows.length)));
    const rows = beat.rows.map((r, i) => {
      const rid = b.id('r'), pid = b.id('p'), tick = b.id('k');
      const at = t0 + 0.1 + i * step;
      b.anim(rid, [{ opacity: 0, transform: 'translateY(26px)' }, { opacity: 1, transform: 'none' }], at, 420, E.expo);
      b.anim(pid, [{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'scale(1)' }], at + 0.12, 420, E.spring);
      const [cls, text] = PILL[r.status] || PILL.done;
      ctx.sfx.push({ kind: 'pop', t: at + 0.12 });
      let mark;
      if (cls === 'ok') {
        b.anim(tick, [{ strokeDashoffset: 30 }, { strokeDashoffset: 0 }], at + 0.14, 360, E.expo);
        mark = `<svg class="ck" viewBox="0 0 46 46"><circle cx="23" cy="23" r="23"/><path id="${tick}" d="M14 23.5l6 6 12-13" style="stroke-dashoffset:30"/></svg>`;
      } else mark = `<span class="dot${cls === 'bad' ? ' red' : ''}"><i></i></span>`;
      return `<div class="row" id="${rid}">${mark}<span class="lb">${escapeHtml(r.label)}</span><span class="pill ${cls}" id="${pid}">${text}</span></div>`;
    }).join('');
    inner = `<div class="cardwrap" data-fit-tol="6" data-fit-box="card-${beat.scene + 1}" data-fit-min="0.9"><div class="card" id="${card}"><div class="card-h"><span class="tile">${ICON_DOC}</span><span class="card-t">${escapeHtml(beat.title)}</span>${beat.example ? '<span class="ex">Example</span>' : ''}</div>${rows}</div></div>`;
  }
  return { id, theme, html: `<div class="beat il theme-${theme}" id="${id}" data-beat>${bgHtml}${inner}</div>` };
}

function wipeBeat(b, beat, ctx) {
  const id = b.id('b');
  const p1 = b.id('w'), p2 = b.id('w'), lab = b.id('wl');
  const len = (beat.end - beat.start) * 1000;
  const kf = [
    { transform: 'skewX(-12deg) translateX(-2400px)', offset: 0 },
    { transform: 'skewX(-12deg) translateX(0px)', offset: 0.42, easing: 'linear' },
    { transform: 'skewX(-12deg) translateX(0px)', offset: 0.6 },
    { transform: 'skewX(-12deg) translateX(2400px)', offset: 1 },
  ];
  b.anims.push({ id: p1, kf: kf.map((k, i) => (i === 0 || i === 2 ? { ...k, easing: E.sweep } : k)), t: r3(beat.start), d: Math.round(len), e: 'linear' });
  b.anims.push({ id: p2, kf: kf.map((k, i) => (i === 0 || i === 2 ? { ...k, easing: E.sweep } : k)), t: r3(beat.start + 0.06), d: Math.round(len - 60), e: 'linear' });
  b.anim(lab, [{ opacity: 0, transform: 'translateY(40px)', offset: 0 }, { opacity: 1, transform: 'none', offset: 0.35 }, { opacity: 1, transform: 'none', offset: 0.7 }, { opacity: 0, transform: 'translateX(60px)', offset: 1 }], beat.start + len / 1000 * 0.3, len * 0.42, E.expo);
  ctx.sfx.push({ kind: 'whoosh', t: beat.start - 0.05 });
  return {
    id, theme: 'red', caps: false,
    html: `<div class="beat wipe" id="${id}" data-beat><div class="wp p1" id="${p1}"></div><div class="wp p2" id="${p2}"></div>${beat.text ? `<div class="wp-label" id="${lab}">${escapeHtml(beat.text)}</div>` : ''}</div>`,
  };
}

function outroBeat(b, beat, ctx, body) {
  const id = b.id('b');
  const t0 = beat.start;
  b.anim(id, [{ clipPath: 'circle(0% at 50% 42%)' }, { clipPath: 'circle(80% at 50% 42%)' }], t0, 560, E.expo);
  const bgHtml = orbs(b, beat);
  const letters = b.id('ol'), leaf = b.id('of'), line = b.id('on'), url = b.id('ou');
  b.anim(letters, [{ clipPath: 'inset(0% 100% 0% 0%)', transform: 'translateY(16px)' }, { clipPath: 'inset(0% 0% 0% 0%)', transform: 'none' }], t0 + 0.22, 760, E.expo);
  const o = ctx.leafOrigin || '25% 55%';
  b.anim(leaf, [{ opacity: 0, transform: 'scale(0.2) rotate(-40deg)', transformOrigin: o }, { opacity: 1, transform: 'scale(1) rotate(0deg)', transformOrigin: o }], t0 + 0.5, 700, E.spring);
  b.anim(line, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], t0 + 0.86, 520, E.expo);
  const { html, ids } = wordSpans(b, body.outro_text || 'Read the full guide');
  const urlHtml = urlParts(ctx.outroUrl || body.outro_url || 'www.dhitiservices.com').map((p) => `<span>${escapeHtml(p)}</span>`).join('<wbr>');
  riseIn(b, ids, t0 + 0.95, { stagger: 0.05 });
  b.anim(url, [{ opacity: 0, transform: 'translateY(24px) scale(0.86)' }, { opacity: 1, transform: 'none' }], t0 + 1.35, 560, E.spring);
  ctx.sfx.push({ kind: 'riser', t: t0 - 1.0 }, { kind: 'impact', t: t0 + 0.02 }, { kind: 'pop', t: t0 + 0.62 }, { kind: 'pop', t: t0 + 1.4 });
  const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  return {
    id, theme: 'dark', caps: false,
    html: `<div class="beat theme-dark" id="${id}" data-beat>${bgHtml}
      <div class="o-wrap" data-fit-tol="20" data-fit-box="outro" data-fit-min="0.8">
        <div class="o-logo"><img id="${letters}" src="${ctx.logoLetters}" alt="Dhiti"><img class="o-leaf" id="${leaf}" src="${ctx.logoLeaf}" alt=""></div>
        <div class="o-line" id="${line}"></div>
        <h2 class="o-tag">${html}</h2>
        <div class="o-url" id="${url}"><span class="o-u">${urlHtml}</span>${ARROW}</div>
      </div></div>`,
  };
}

/** "dhitiservices.com/blog/some-slug" -> ["dhitiservices.com/blog/", "some-slug"] (a line may break between them). */
function urlParts(url) {
  const u = String(url).replace(/^https?:\/\//, '').replace(/\/$/, '');
  const m = /^(.*\/)([^/]+)$/.exec(u);
  return m && m[1].length > 4 ? [m[1], m[2]] : [u];
}

/** Builds the page. ctx = {brand, thumbStill, logoLetters, logoLeaf, leafOrigin, logoCorner, faces[], hasThumb, outroUrl}. */
export function buildMotionPage(plan, captions, body, ctx) {
  const b = new Builder();
  ctx.sfx = [];
  const layers = [];
  const ordered = [...plan.beats].sort((x, y) => (x.kind === 'wipe') - (y.kind === 'wipe') || x.start - y.start);
  for (const beat of ordered) {
    let L = null;
    if (beat.kind === 'thumb') L = thumbBeat(b, beat, ctx);
    else if (beat.kind === 'text') L = textBeat(b, beat, ctx);
    else if (beat.kind === 'interlude') L = interludeBeat(b, beat, ctx);
    else if (beat.kind === 'wipe') L = wipeBeat(b, beat, ctx);
    else if (beat.kind === 'outro') L = outroBeat(b, beat, ctx, body);
    if (L) layers.push({ ...L, start: beat.start, end: beat.end });
  }
  if (plan.beats.some((x) => x.kind === 'thumb')) ctx.sfx.push({ kind: 'impact', t: plan.beats[0].end - 0.02 });
  // Burned-in captions: only the chunks marked show (spoken words that are not already on screen). The active word
  // is marked by opacity (earlier words of the line dim), never by a red band; red is only the scene's one key word.
  const caps = captions.filter((c) => c.show !== false).map((c, i) => {
    const cid = `cap${i}`;
    return {
      data: { id: cid, start: c.start, until: c.until, words: c.words.map((w) => ({ start: w.start, end: w.end })) },
      html: `<div class="cc" id="${cid}" style="display:none">${c.words.map((w) => `<span class="cw${w.key ? ' key' : ''}">${escapeHtml(w.text)}</span>`).join(' ')}</div>`,
    };
  });
  const data = {
    anims: b.anims,
    beats: layers.map((l) => ({ id: l.id, start: l.start, end: l.end, theme: l.theme, caps: l.caps })),
    caps: caps.map((c) => c.data),
    counters: b.counters,
  };
  const html = htmlDocument({
    body: `<div class="R">${layers.map((l) => l.html).join('\n')}<div class="cap dark" id="cap">${caps.map((c) => c.html).join('')}</div></div>
<script>window.__REEL=${JSON.stringify(data).replace(/</g, '\\u003c')};</script><script>${RUNTIME()}</script>`,
    css: ['creative.css', 'reel.css'],
    colors: ctx.brand.colors,
    width: W,
    height: H,
    transparent: true,
  });
  return { html, sfx: ctx.sfx, layers: data.beats };
}

// ---------------------------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------------------------

async function openPage(html) {
  const browser = await getBrowser();
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, colorScheme: 'light' });
  const page = await context.newPage();
  page.setDefaultTimeout(120_000);
  await page.setContent(html, { waitUntil: 'load', timeout: 120_000 });
  const report = await page.evaluate(settleAndFit);
  const lines = await page.evaluate(() => window.__fitLines());
  const shrunk = await page.evaluate(() => window.__clearFaces());
  await page.evaluate(() => window.__bands());
  const bands = await page.evaluate(() => window.__checkBands());
  const faces = await page.evaluate(() => window.__checkFaces());
  await page.evaluate(() => window.__build());
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  return { context, page, cdp, report, faces, shrunk, lines, bands };
}

/**
 * Captures `nFrames` frames (t = f / FPS) and hands each PNG buffer, in order, to `write(buf)` (awaited, so the
 * caller's back-pressure applies). Returns {unique, total, report, faces}. Throws on a text-over-face collision
 * before any frame is captured.
 */
export async function captureFrames(html, nFrames, write, { workers = Math.max(1, Math.min(3, os.cpus().length - 1)), onReady } = {}) {
  const pages = [];
  try {
    pages.push(await openPage(html));
    const first = pages[0];
    if (first.lines.length) log(`reel: headline set smaller to keep it to its line limit: ${first.lines.join(', ')}`);
    if (first.shrunk.length) log.warn(`reel: headline made smaller to clear a face: ${first.shrunk.join(', ')}`);
    if (first.bands.length) log.warn(`reel: highlight band check: ${first.bands.map((x) => `"${x.text}" ${x.issue}`).join('; ')}`);
    if (first.report.overflow.length) log.warn(`reel: text still overflows after fitting: ${JSON.stringify(first.report.overflow)}`);
    if (first.faces.length) {
      const e = new Error(`reel: ${first.faces.map((f) => `the text "${f.text}" crosses the face box`).join('; ')} (move focus, pick another shot, or shorten the text)`);
      e.code = 'TEXT_OVER_FACE';
      throw e;
    }
    // Key pass: which frames differ from the previous one.
    const keys = await first.page.evaluate(({ n, fps }) => {
      const out = [];
      for (let f = 0; f < n; f++) out.push(window.__seek(f / fps));
      return out;
    }, { n: nFrames, fps: FPS });
    const uniq = [];
    for (let f = 0; f < nFrames; f++) if (f === 0 || keys[f] !== keys[f - 1]) uniq.push(f);
    if (onReady) await onReady({ unique: uniq.length });
    for (let i = 1; i < workers; i++) pages.push(await openPage(html));
    const results = new Map();
    const waiters = new Map();
    let next = 0;
    let written = -1;
    let failed = null;
    const AHEAD = 48;
    let gate = null;
    const worker = async (p) => {
      while (!failed) {
        const k = next++;
        if (k >= uniq.length) return;
        const f = uniq[k];
        while (f - written > AHEAD && !failed) await new Promise((r) => { gate = gate || []; gate.push(r); });
        await p.page.evaluate((t) => window.__seek(t), f / FPS);
        const shot = await p.cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, captureBeyondViewport: false });
        const buf = Buffer.from(shot.data, 'base64');
        results.set(f, buf);
        waiters.get(f)?.();
      }
    };
    const runners = pages.map((p) => worker(p).catch((e) => {
      failed = failed || e;
      for (const w of waiters.values()) w();
      if (gate) { const g = gate; gate = null; g.forEach((r) => r()); }
    }));
    let last = null;
    for (let f = 0; f < nFrames; f++) {
      if (failed) throw failed;
      let buf;
      if (f > 0 && keys[f] === keys[f - 1]) buf = last;
      else {
        if (!results.has(f)) await new Promise((r) => waiters.set(f, r));
        if (failed) throw failed;
        buf = results.get(f);
        results.delete(f);
        waiters.delete(f);
      }
      await write(buf);
      last = buf;
      written = f;
      if (gate) { const g = gate; gate = null; g.forEach((r) => r()); }
    }
    await Promise.all(runners);
    if (failed) throw failed;
    return { unique: uniq.length, total: nFrames, report: first.report, bands: first.bands };
  } finally {
    await Promise.all(pages.map((p) => p.context.close().catch(() => {})));
  }
}

/** Renders a single frame at time t (for the poster / tests). */
export async function captureStill(html, t) {
  const p = await openPage(html);
  try {
    await p.page.evaluate((x) => window.__seek(x), t);
    const shot = await p.cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    return Buffer.from(shot.data, 'base64');
  } finally {
    await p.context.close().catch(() => {});
  }
}
