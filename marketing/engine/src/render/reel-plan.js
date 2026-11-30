// Reel timeline planner (v5 editing style, DESIGN-SYSTEM-BRIEF "Video plan v2.1").
//
// Turns a reel body into a list of beats on one clock (seconds, 30 fps):
//   thumb      0 .. 0.30 s designed thumbnail (hook text + best still), then a hard cut into the hook
//   shot       stock footage (clip or photo), at most ~3.2 s each: longer scenes are split into a wide shot and a
//              punch-in from a later moment of the same clip ("cut on action")
//   interlude  branded motion-graphic moment, 0.8-2 s: kinetic | counter | card | highlight
//   wipe       brand-red bar sweep centred on the cut into the next scene (0.8 s, takes no time of its own)
//   outro      CTA end card with the logo build
// plus captions (word-by-word, synced to the voiceover or estimated from the script) and SFX cues.
// Pure functions only: no I/O here, so the plan can be unit-tested and printed.
import { cleanText, plainText } from './browser.js';

export const FPS = 30;
export const THUMB = 0.3; // designed thumbnail at the very start (s)
export const MAX_SHOT = 3.2; // longer shots are split into two (wide + punch-in)
export const MIN_SHOT = 1.2;
export const WIPE = 0.8;
export const INTERLUDE_TYPES = ['kinetic', 'counter', 'card', 'highlight', 'wipe'];
const DEFAULT_LEN = { kinetic: 1.4, counter: 1.6, card: 2.0, highlight: 1.4 };
const CARD_STATUS = new Set(['done', 'matched', 'verified', 'flagged', 'pending', 'in progress', 'merged', 'checked']);

export const r3 = (n) => Math.round(n * 1000) / 1000;
export const snap = (s) => Math.round(s * FPS) / FPS;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** "**14 working days**" -> {value: 14, decimals: 0, prefix: '', unit: 'working days'} (null when not a plain number). */
export function parseCounter(phrase) {
  const s = plainText(phrase);
  const m = /^([₹$€£]?)\s*(\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)(\s*%|\s+[A-Za-z][A-Za-z ]{0,24})?$/.exec(s.trim());
  if (!m) return null;
  const raw = m[2].replace(/,/g, '');
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  const decimals = raw.includes('.') ? raw.split('.')[1].length : 0;
  return { value, decimals, prefix: m[1] || '', unit: (m[3] || '').trim(), grouping: m[2].includes(',') };
}

const highlights = (text) => [...String(text || '').matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1]);

/** Normalises scene.interlude (or derives one for older specs). Returns null for none. */
export function normalizeInterlude(scene, raw, { auto = false, next = null } = {}) {
  let it = raw;
  if (typeof it === 'string') it = { type: it };
  if (!it || typeof it !== 'object') {
    if (!auto) return null;
    // Older specs (no interlude anywhere): a counter when the key phrase is a plain number with a unit.
    const hl = highlights(scene.on_screen_text ?? scene.text)[0];
    const c = hl ? parseCounter(hl) : null;
    if (c && c.unit) {
      const rest = cleanText(String(scene.on_screen_text ?? '').replace(/\*\*(.+?)\*\*/, '').replace(/[\s:,.-]+$/, ''));
      return { type: 'counter', ...c, label: cleanText(scene.eyebrow || ''), text: rest, duration: DEFAULT_LEN.counter, auto: true };
    }
    if (next && /\b(fix|how|steps?)\b/i.test(String(next.eyebrow || ''))) return { type: 'wipe', text: cleanText(next.eyebrow), duration: WIPE, auto: true };
    return null;
  }
  const type = String(it.type || '').toLowerCase();
  if (!INTERLUDE_TYPES.includes(type)) throw new Error(`reel: interlude type "${it.type}" is not one of ${INTERLUDE_TYPES.join(', ')}`);
  const out = { type, theme: it.theme === 'dark' || it.theme === 'light' ? it.theme : null };
  out.duration = type === 'wipe' ? WIPE : clamp(Number(it.duration) || DEFAULT_LEN[type], 0.8, 2.0);
  out.text = cleanText(it.text ?? '');
  out.label = cleanText(it.label ?? '');
  if (type === 'counter') {
    const fromValue = it.value !== undefined ? parseCounter(String(it.value) + (it.unit ? ` ${it.unit}` : '')) : null;
    const c = fromValue || parseCounter(highlights(scene.on_screen_text)[0] || '');
    if (!c) throw new Error('reel: a counter interlude needs "value" (a plain number) and usually "unit"');
    Object.assign(out, c, { unit: cleanText(it.unit ?? c.unit ?? '') });
  }
  if (type === 'card') {
    out.title = cleanText(it.title ?? '');
    out.example = it.example !== false;
    const rows = Array.isArray(it.rows) ? it.rows.slice(0, 5) : [];
    if (!out.title || !rows.length) throw new Error('reel: a card interlude needs "title" and 1-5 "rows" [{label, status}]');
    out.rows = rows.map((r) => {
      const row = typeof r === 'string' ? { label: r } : r || {};
      const status = String(row.status || 'done').toLowerCase();
      if (!CARD_STATUS.has(status)) throw new Error(`reel: card row status "${row.status}" must be one of ${[...CARD_STATUS].join(', ')}`);
      return { label: cleanText(row.label ?? ''), status };
    });
  }
  if (type === 'wipe' && !out.text) out.text = cleanText(next?.eyebrow || '');
  if ((type === 'kinetic' || type === 'highlight') && !out.text) out.text = cleanText(scene.on_screen_text ?? '');
  return out;
}

/**
 * Builds the beat list from planned scenes ([{index, duration, text, eyebrow, clip, photo, ...}] with .outro seconds).
 * Returns { beats, shots, total, sceneSpans }.
 */
export function planBeats(scenes, body = {}) {
  const raw = Array.isArray(body.scenes) ? body.scenes : [];
  const anyExplicit = raw.some((s) => s && s.interlude !== undefined);
  const auto = !anyExplicit && body.auto_interludes !== false;
  const useThumb = body.thumbnail !== false;
  const beats = [];
  const shots = [];
  const sceneSpans = [];
  let t = 0;
  if (useThumb) {
    const th = body.thumbnail && typeof body.thumbnail === 'object' ? body.thumbnail : {};
    const si = clamp(Number.isInteger(th.scene) ? th.scene : 0, 0, scenes.length - 1);
    beats.push({ kind: 'thumb', start: 0, end: THUMB, scene: si, text: cleanText(th.text ?? scenes[0].text), eyebrow: cleanText(th.eyebrow ?? scenes[0].eyebrow ?? ''), at: Number.isFinite(Number(th.at)) ? Math.max(0, Number(th.at)) : null });
    t = THUMB;
  }
  let pendingWipe = null;
  scenes.forEach((s, i) => {
    const sceneStart = i === 0 ? 0 : t;
    const end = snap(sceneStart + s.duration);
    const inter = normalizeInterlude(raw[i] || {}, raw[i]?.interlude, { auto, next: raw[i + 1] || null });
    let slot = inter && inter.type !== 'wipe' ? inter.duration : 0;
    const shotTime = end - t - slot;
    if (slot && shotTime < MIN_SHOT + 0.3) {
      slot = Math.max(0, end - t - (MIN_SHOT + 0.3));
      if (slot < 0.8) slot = 0;
    }
    const shotsEnd = snap(end - slot);
    const span = shotsEnd - t;
    const n = span > MAX_SHOT ? Math.min(3, Math.ceil(span / MAX_SHOT)) : 1;
    const textStart = t;
    for (let k = 0; k < n; k++) {
      const a = snap(t + (span * k) / n);
      const b = k === n - 1 ? shotsEnd : snap(t + (span * (k + 1)) / n);
      const shot = { kind: 'shot', start: a, end: b, scene: i, part: k, parts: n, src: s, punch: k > 0 };
      shots.push(shot);
      beats.push(shot);
    }
    beats.push({ kind: 'text', start: textStart, end: shotsEnd, scene: i, src: s, hook: i === 0, enterAt: pendingWipe ? r3(WIPE / 2) : 0 });
    pendingWipe = null;
    if (slot) beats.push({ kind: 'interlude', start: shotsEnd, end, scene: i, ...inter, duration: r3(end - shotsEnd) });
    if (inter?.type === 'wipe' && i < scenes.length - 1) {
      beats.push({ kind: 'wipe', start: snap(end - WIPE / 2), end: snap(end + WIPE / 2), scene: i, text: inter.text, cut: end });
      pendingWipe = true;
    }
    sceneSpans.push({ scene: i, start: sceneStart, end });
    t = end;
  });
  const outroLen = snap(scenes.outro || 3);
  beats.push({ kind: 'outro', start: t, end: snap(t + outroLen) });
  const total = snap(t + outroLen);
  return { beats, shots, total, sceneSpans };
}

/**
 * Base (footage) segments: each shot plays until the next shot starts, so opaque interludes and the end card can
 * open over the running shot. Hidden tails are capped at `tail` seconds and filled with black. A wipe moves the cut
 * to its middle.
 */
export function baseSegments(plan, { tail = 0.7 } = {}) {
  const segs = [];
  const { beats, shots, total } = plan;
  const thumb = beats.find((b) => b.kind === 'thumb');
  let t = 0;
  if (thumb) {
    segs.push({ kind: 'black', start: 0, end: thumb.end });
    t = thumb.end;
  }
  shots.forEach((s, i) => {
    const next = shots[i + 1];
    const until = next ? next.start : total;
    const visibleEnd = s.end;
    const end = until - visibleEnd > tail ? snap(visibleEnd + tail) : until;
    segs.push({ kind: 'shot', shot: s, start: t, end });
    if (end < until) segs.push({ kind: 'black', start: end, end: until });
    t = until;
  });
  return segs.filter((s) => s.end - s.start > 0.5 / FPS);
}

// ---------------------------------------------------------------------------------------------
// Captions
// ---------------------------------------------------------------------------------------------

const tokenise = (line) => plainText(line).split(/\s+/).filter(Boolean);
const weight = (w) => w.replace(/[^\p{L}\p{N}]/gu, '').length + 2;
const pauseAfter = (w) => (/[.!?]$/.test(w) ? 0.32 : /[,:;]$/.test(w) ? 0.14 : 0);

/** Words of every scene's vo_line (+ outro_vo_line), each with its scene index ('outro' for the end card). */
export function scriptWords(body) {
  const out = [];
  (body.scenes || []).forEach((s, i) => {
    const keys = new Set(highlights(s?.on_screen_text).flatMap((h) => tokenise(h).map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))));
    for (const w of tokenise(s?.vo_line || '')) out.push({ text: w, scene: i, key: keys.has(w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')) && w.length > 2 });
  });
  for (const w of tokenise(body.outro_vo_line || '')) out.push({ text: w, scene: 'outro', key: false });
  return out;
}

/** Spreads words over [a, b] by length, with small pauses at punctuation. */
function spread(words, a, b) {
  if (!words.length || b <= a) return;
  const ws = words.map((w) => weight(w.text));
  const ps = words.map((w) => pauseAfter(w.text));
  const total = ws.reduce((x, y) => x + y, 0) + ps.slice(0, -1).reduce((x, y) => x + y * 10, 0);
  const k = (b - a) / total;
  let t = a;
  words.forEach((w, i) => {
    w.start = r3(t);
    t += ws[i] * k;
    w.end = r3(t);
    if (i < words.length - 1) t += ps[i] * 10 * k;
  });
}

/**
 * Estimated timings without a recording: each scene's words spread over its span (the hook starts after the
 * thumbnail). Speech rate follows the scene length, so it matches what the owner will record closely enough
 * for a silent preview.
 */
export function estimateWordTimes(words, plan) {
  const byScene = new Map();
  for (const w of words) {
    if (!byScene.has(w.scene)) byScene.set(w.scene, []);
    byScene.get(w.scene).push(w);
  }
  for (const span of plan.sceneSpans) {
    const ws = byScene.get(span.scene) || [];
    const a = span.scene === 0 ? Math.max(span.start, THUMB) + 0.12 : span.start + 0.1;
    spread(ws, a, span.end - 0.18);
  }
  const outro = plan.beats.find((b) => b.kind === 'outro');
  spread(byScene.get('outro') || [], outro.start + 0.3, outro.end - 0.3);
  return words;
}

/**
 * Aligns script words to a recording from its speech segments (ffmpeg silencedetect): words are laid on the
 * speech-only time axis in proportion to their length, so pauses in the recording fall between words, then
 * mapped back to real time and offset by `lead`. Strong punctuation snaps to the nearest silence when it is close.
 */
export function alignWordTimes(words, speech, { lead = 0 } = {}) {
  const segs = speech.filter((s) => s.end - s.start > 0.04);
  const speechTotal = segs.reduce((a, s) => a + (s.end - s.start), 0);
  if (!words.length || !speechTotal) return words;
  const ws = words.map((w) => weight(w.text));
  const sum = ws.reduce((a, b) => a + b, 0);
  const toReal = (x) => {
    let acc = 0;
    for (const s of segs) {
      const len = s.end - s.start;
      if (x <= acc + len + 1e-6) return s.start + (x - acc);
      acc += len;
    }
    return segs[segs.length - 1].end;
  };
  // Gap boundaries on the speech axis (where one speech segment ends and the next begins).
  const gaps = [];
  let acc = 0;
  for (let i = 0; i < segs.length - 1; i++) {
    acc += segs[i].end - segs[i].start;
    gaps.push(acc);
  }
  let x = 0;
  const bounds = [0];
  ws.forEach((w) => {
    x += (w / sum) * speechTotal;
    bounds.push(x);
  });
  // Snap sentence/phrase ends to a nearby gap (within 0.45 s of speech) so the next phrase starts after the pause.
  for (let i = 1; i < bounds.length - 1; i++) {
    if (!pauseAfter(words[i - 1].text)) continue;
    const g = gaps.reduce((best, gp) => (Math.abs(gp - bounds[i]) < Math.abs(best - bounds[i]) ? gp : best), Infinity);
    if (Math.abs(g - bounds[i]) < 0.45 && g > bounds[i - 1] + 0.05 && g < bounds[i + 1] + 0.45) bounds[i] = g;
  }
  for (let i = 1; i < bounds.length; i++) if (bounds[i] < bounds[i - 1] + 0.05) bounds[i] = bounds[i - 1] + 0.05;
  words.forEach((w, i) => {
    w.start = r3(lead + toReal(bounds[i] + 1e-4));
    w.end = r3(lead + toReal(Math.max(bounds[i] + 1e-4, bounds[i + 1] - 1e-4)));
  });
  return words;
}

/** Groups timed words into caption chunks: one line, at most 3 words / 20 characters, broken at punctuation. */
export function chunkCaptions(words, { maxWords = 3, maxChars = 20 } = {}) {
  const chunks = [];
  let cur = [];
  const flush = () => {
    if (cur.length) chunks.push({ words: cur, start: cur[0].start, end: cur[cur.length - 1].end, scene: cur[0].scene });
    cur = [];
  };
  for (const w of words) {
    if (!Number.isFinite(w.start)) continue;
    const chars = cur.reduce((a, x) => a + x.text.length + 1, 0) + w.text.length;
    if (cur.length && (cur.length >= maxWords || chars > maxChars || w.scene !== cur[0].scene)) flush();
    cur.push(w);
    if (pauseAfter(w.text)) flush();
  }
  flush();
  // Each chunk stays up until the next one starts (or 0.6 s after its last word).
  chunks.forEach((c, i) => {
    const next = chunks[i + 1];
    c.until = r3(next ? Math.min(next.start, c.end + 0.6) : c.end + 0.6);
  });
  return chunks;
}

/** Explicit caption timings from the spec: [{word|text, start, end}] in reel seconds. */
export function explicitWords(list) {
  if (!Array.isArray(list)) return null;
  const out = list
    .map((w) => ({ text: cleanText(w?.word ?? w?.text ?? ''), start: Number(w?.start), end: Number(w?.end), scene: w?.scene ?? 0, key: Boolean(w?.key) }))
    .filter((w) => w.text && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start);
  return out.length ? out : null;
}
