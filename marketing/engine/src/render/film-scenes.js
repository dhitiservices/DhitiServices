// Film style: spec-driven scene library. Builds one HTML page (every scene as a layer) plus the keyframe tracks the
// runtime (templates/film/film-runtime.js) seeks frame by frame, the SFX events and the music cues.
//
// Spec (video body with "style": "film"); every visible string is checked against the blog's claims by make-video:
//   scenes: [
//     { type: 'glass',   clip, clip_start?, focus?, zoom?, headline, label?, card: <card>, vo_line, duration? }
//     { type: 'kinetic', eyebrow?, text, sub?, card?: <card rows>, vo_line, duration? }
//     { type: 'cards',   cards: [{ heading, card: <card> }], vo_line, duration? }   (about 1.45 s per card)
//     { type: 'card',    headline, card: <card>, vo_line, duration? }
//     { type: 'stack',   text, vo_line, duration? }      (the earlier cards fly together, collapse into the red dot)
//     { type: 'brand',   intro?, stat?, pills?: [..], payoff?, vo_line, duration? }  (logo reveal, digit roll, ticks)
//   ]
//   + the end card from outro_text / the article URL / outro_vo_line (added automatically, dark, 3.2 s).
// Cards: { kind: 'chat', title?, label?, messages: [{from: 'traveller'|'agent'|'agent2', text, who?}] }
//        { kind: 'rows', title?, label?, caption?, rows: [{label, value?, status?: 'ok'|'warn'|'grey'|'dark'}], foot? }
//        { kind: 'stat', stat: '14 working days', caption? }       (number shown final from its first frame)
//        { kind: 'toggle', switch: 'Credit shell by default', result: 'Passenger chooses' }
//        { kind: 'checklist', title?, label?, rows: ['...'] }
//        { kind: 'timeline', title?, label?, steps: [{label, status?}] }
// Text: "**word**" is the scene's one red key word; "\n" breaks a line.
import { escapeHtml } from '../util.js';
import { wordsOf } from './reel-motion.js';

export const FILM_FPS = 30;
export const FILM_W = 1080;
export const FILM_H = 1920;
export const FILM_TYPES = Object.freeze(['glass', 'kinetic', 'cards', 'card', 'stack', 'brand']);
const DEFAULT_DUR = { glass: 3.4, kinetic: 2.6, card: 2.8, stack: 2.2, brand: 4.4 };
const MIN_DUR = { glass: 2.4, kinetic: 1.8, card: 2.2, stack: 1.8, brand: 3.6 };
const END_DUR = 3.2;
const VO_LEAD = 0.35;
const VO_TAIL = 0.4;
const r3 = (n) => Math.round(n * 1000) / 1000;
const snap = (s) => Math.round(s * FILM_FPS) / FILM_FPS;
const words = (s) => String(s ?? '').replace(/\*\*?/g, '').split(/\s+/).filter(Boolean).length;
const esc = (s) => escapeHtml(String(s ?? ''));

function authored(s) {
  if (s.type === 'cards') return Math.max(2.4, (Array.isArray(s.cards) ? s.cards.length : 1) * 1.45 + 0.1);
  const d = Number(s.duration);
  return Number.isFinite(d) && d > 0 ? d : DEFAULT_DUR[s.type] ?? 3;
}
const minDur = (s) => (s.type === 'cards' ? Math.max(2.2, (s.cards?.length || 1) * 1.05) : MIN_DUR[s.type] ?? 2);

/**
 * Scene timing. Without a voiceover: authored durations (snapped to frames) + the end card. With one: like the
 * classic reel, the recording (from VO_LEAD) is shared by each scene's vo_line word count and the end card takes the
 * outro_vo_line's share; every scene keeps its internal choreography, stretched or squeezed by k = new / authored.
 */
export function planFilm(body, voDuration = null) {
  const raw = (Array.isArray(body?.scenes) ? body.scenes : []).filter(Boolean);
  if (!raw.length) throw new Error('film: body.scenes must be a non-empty array');
  raw.forEach((s, i) => { if (!FILM_TYPES.includes(s.type)) throw new Error(`film: scene ${i + 1} has unknown type "${s.type}" (one of ${FILM_TYPES.join(', ')})`); });
  const base = raw.map(authored);
  let durs = base.slice();
  let endDur = END_DUR;
  if (voDuration) {
    const outroWords = words(body?.outro_vo_line);
    const wc = raw.map((s) => words(s.vo_line));
    const all = wc.reduce((a, b) => a + b, 0) + outroWords;
    const frac = all ? outroWords / all : 0;
    endDur = Math.max(END_DUR, voDuration * frac + VO_TAIL + 0.5);
    const want = VO_LEAD + voDuration * (1 - frac) + (frac ? 0 : VO_TAIL);
    const wsum = wc.reduce((a, b) => a + b, 0);
    durs = raw.map((s, i) => (wsum ? Math.max(minDur(s), (want * wc[i]) / wsum) : base[i]));
    const got = durs.reduce((a, b) => a + b, 0);
    if (got > want + 0.01) {
      const room = durs.reduce((a, d, i) => a + Math.max(0, d - minDur(raw[i])), 0);
      if (room > 0) durs = durs.map((d, i) => d - (Math.max(0, d - minDur(raw[i])) / room) * Math.min(got - want, room));
    }
  }
  let t = 0;
  const scenes = raw.map((s, i) => {
    const dur = snap(durs[i]);
    const sc = { ...s, index: i, a: r3(t), dur, b: r3(t + dur), k: r3(dur / base[i]) };
    t += dur;
    return sc;
  });
  const end = { type: 'end', index: scenes.length, a: r3(t), dur: snap(endDur), b: r3(t + snap(endDur)), k: 1 };
  return { scenes, end, total: r3(end.b) };
}

// ---------------------------------------------------------------------------------------------
// Builder: elements, tracks, SFX
// ---------------------------------------------------------------------------------------------

class Builder {
  constructor() {
    this.n = 0;
    this.tracks = new Map();
    this.sfx = [];
  }
  id(p = 'e') { return `${p}${++this.n}`; }
  /** Adds keys [[t, v, ease]] to prop of element id. */
  k(id, prop, keys) {
    if (this.scope) this.scope.add(id);
    if (!this.tracks.has(id)) this.tracks.set(id, {});
    const tr = this.tracks.get(id);
    (tr[prop] ||= []).push(...keys.map(([t, v, e]) => [r3(t), v, e || 'expo']));
  }
  /** Appear: from {o:0, y, x, s, b} to rest over d seconds. */
  inn(id, t, { d = 0.55, y = 0, x = 0, s = 1, b = 0, r = 0, ease = 'expo', o = true } = {}) {
    if (o) this.k(id, 'o', [[t, 0], [t + Math.min(d, 0.45), 1, 'out']]);
    if (y) this.k(id, 'y', [[t, y], [t + d, 0, ease]]);
    if (x) this.k(id, 'x', [[t, x], [t + d, 0, ease]]);
    if (s !== 1) this.k(id, 's', [[t, s], [t + d, 1, ease]]);
    if (b) this.k(id, 'b', [[t, b], [t + d * 0.8, 0, 'out']]);
    if (r) this.k(id, 'r', [[t, r], [t + d, 0, ease]]);
  }
  /** Disappear: rest to {o:0, y, x, s, b} over d seconds. */
  out(id, t, { d = 0.3, y = 0, x = 0, s = 1, b = 0, ease = 'in', o = true } = {}) {
    if (o) this.k(id, 'o', [[t, 1], [t + d, 0, ease]]);
    if (y) this.k(id, 'y', [[t, 0], [t + d, y, ease]]);
    if (x) this.k(id, 'x', [[t, 0], [t + d, x, ease]]);
    if (s !== 1) this.k(id, 's', [[t, 1], [t + d, s, ease]]);
    if (b) this.k(id, 'b', [[t, 0], [t + d, b, ease]]);
  }
  fx(kind, t, extra = {}) { this.sfx.push({ kind, t: r3(t), ...extra }); }
  data() {
    const els = [];
    for (const [id, tr] of this.tracks) {
      for (const p of Object.keys(tr)) tr[p].sort((a, b) => a[0] - b[0]);
      els.push({ id, t: tr });
    }
    return els;
  }
}

/** Word spans for a line of kinetic text. Returns {html, ids: [{id, red}]}. */
function wordHtml(b, text, { redClass = 'red' } = {}) {
  const ws = wordsOf(text);
  const ids = [];
  const html = ws.map((w) => {
    if (w.br) return '<br>';
    const id = b.id('w');
    ids.push({ id, red: w.hl });
    return `<span class="w${w.hl ? ` ${redClass}` : ''}" id="${id}">${esc(w.w)}</span>`;
  }).join(' ').replace(/ <br> /g, '<br>');
  return { html, ids };
}

/** Word-by-word rise with de-blur (reference: about 0.1 s per word, 0.5 s each). */
function rise(b, ids, t, { stagger = 0.095, d = 0.6, y = 40, blur = 14, s = 1 } = {}) {
  ids.forEach((w, i) => b.inn(w.id, t + i * stagger, { d, y, b: blur, s }));
  return t + (ids.length - 1) * stagger + d;
}

/** The reference's text exit: a quick zoom-up with blur and fade. */
function zoomOut(b, id, t, { d = 0.3, s = 1.22, blur = 26 } = {}) {
  b.out(id, t, { d, s, b: blur, ease: 'in' });
}

// ---------------------------------------------------------------------------------------------
// Icons
// ---------------------------------------------------------------------------------------------
const ICON = {
  chat: '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#EE0800" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/></svg>',
  note: '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#EE0800" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l4 4v14H6z"/><path d="M9 11h7M9 15h7"/></svg>',
  clock: '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#EE0800" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  doc: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#EE0800" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/></svg>',
  check: '<svg viewBox="0 0 52 52"><path class="ckp" d="M15 27l7 7 15-16" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="40" stroke-dashoffset="0"/></svg>',
  grid: '<svg width="30" height="30" viewBox="0 0 24 24" fill="#fff"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>',
  headset: '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"><path d="M4 14v-2a8 8 0 0116 0v2"/><rect x="3" y="14" width="4" height="6" rx="1.5" fill="#fff"/><rect x="17" y="14" width="4" height="6" rx="1.5" fill="#fff"/></svg>',
  shield: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
  cursor: '<svg viewBox="0 0 64 64" width="64" height="64"><path d="M14 8l34 22-15 3 9 18-7 3-9-18-12 10z" fill="#141010" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/></svg>',
};
const PILL_ICONS = [ICON.headset, ICON.grid, ICON.shield];
const tickSvg = (id) => `<svg viewBox="0 0 52 52"><path id="${id}" d="M15 27l7 7 15-16" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="40" stroke-dashoffset="0"/></svg>`;

// ---------------------------------------------------------------------------------------------
// Cards: HTML (final state by default) + staging (tracks that start from the hidden state)
// ---------------------------------------------------------------------------------------------

/** Splits "14 working days" into {num:'14', rest:'working days'}. */
function splitNum(stat) {
  const m = /^\s*([\d][\d,.]*\+?)\s*(.*)$/.exec(String(stat ?? ''));
  return m ? { num: m[1], rest: m[2] } : { num: '', rest: String(stat ?? '') };
}

/**
 * Renders a card. opts.stage=false renders a static copy (for the stack scene). Returns {html, id, stage(t0)
 * -> tEnd} where stage schedules the card's inner build from absolute time t0.
 */
function card(b, c, { left = 90, top = 600, width = 900, glass = false, stage = true, cls = '' } = {}) {
  const id = b.id('card');
  const P = (p) => (stage ? b.id(p) : '');
  const attr = (x) => (x ? ` id="${x}"` : '');
  const parts = [];
  const header = (icon) => {
    if (!c.title && !c.label) return '';
    const hid = P('ch');
    const title = c.title ? `<div class="ct"><span class="ic">${icon}</span>${esc(c.title)}</div>` : '<div></div>';
    const label = c.label ? `<span class="ex">${esc(c.label)}</span>` : '';
    if (hid) parts.push({ id: hid, kind: 'head' });
    return c.title || c.label ? `<div class="ch A" style="position:relative"${attr(hid)}>${title}${label}</div>` : '';
  };
  let inner = '';
  const kind = c.kind;
  if (kind === 'chat') {
    inner += header(ICON.chat);
    inner += '<div class="msgs">';
    (c.messages || []).forEach((m) => {
      const from = m.from === 'traveller' ? 'in' : m.from === 'agent2' ? 'outB' : 'outA';
      const bid = P('bub');
      if (m.who) inner += `<div class="who${from === 'in' ? '' : ' r'}">${esc(m.who)}</div>`;
      inner += `<div class="bub ${from} A" style="position:relative;transform-origin:${from === 'in' ? '0% 100%' : '100% 100%'}"${attr(bid)}>${esc(m.text)}</div>`;
      if (bid) parts.push({ id: bid, kind: 'bubble', from });
    });
    inner += '</div>';
  } else if (kind === 'rows') {
    inner += header(ICON.doc);
    if (c.caption) { const cid = P('cap'); inner += `<div class="cap A" style="position:relative"${attr(cid)}>${esc(c.caption)}</div>`; if (cid) parts.push({ id: cid, kind: 'line' }); }
    (c.rows || []).forEach((r) => {
      const rid = P('row'), vid = P('val');
      const val = r.status
        ? `<span class="chip ${r.status === 'warn' ? 'warn' : r.status === 'dark' ? 'dark' : r.status === 'grey' ? 'grey' : 'ok'} A" style="position:relative"${attr(vid)}>${r.status === 'warn' ? '<i class="dot"></i>' : ''}${esc(r.value ?? '')}</span>`
        : r.value ? `<span class="vv A" style="position:relative"${attr(vid)}>${esc(r.value)}</span>` : '';
      const stackV = r.value && !r.status && String(r.value).length + String(r.label).length > 30;
      inner += stackV
        ? `<div class="row A stack-v" style="position:relative"${attr(rid)}><span class="lb">${esc(r.label)}</span>${val}</div>`
        : `<div class="row A" style="position:relative"${attr(rid)}><span class="lb">${esc(r.label)}</span>${val}</div>`;
      if (rid) parts.push({ id: rid, kind: 'row', val: vid, status: r.status });
    });
    if (c.foot) { const fid = P('fn'); inner += `<div class="foot-note A" style="position:relative"${attr(fid)}>${esc(c.foot)}</div>`; if (fid) parts.push({ id: fid, kind: 'line' }); }
  } else if (kind === 'stat') {
    const { num, rest } = splitNum(c.stat);
    const nid = P('num'), uid = P('unit');
    inner += `<div style="display:flex;align-items:baseline;gap:26px"><span class="big red A" style="position:relative"${attr(nid)}>${esc(num)}</span><span class="unit A" style="position:relative"${attr(uid)}>${esc(rest)}</span></div>`;
    if (nid) parts.push({ id: nid, kind: 'num' }, { id: uid, kind: 'line' });
    const n = Math.min(31, Math.max(0, parseInt(num, 10) || 0));
    if (n) {
      inner += '<div class="segs">';
      for (let i = 0; i < n; i++) { const sid = P('sg'); inner += `<div class="seg"><i class="A"${attr(sid)} style="transform-origin:0 50%"></i></div>`; if (sid) parts.push({ id: sid, kind: 'seg' }); }
      inner += '</div>';
    }
    if (c.caption) { const cid = P('cap'); inner += `<div class="foot-note A" style="position:relative"${attr(cid)}>${esc(c.caption)}</div>`; if (cid) parts.push({ id: cid, kind: 'line' }); }
  } else if (kind === 'toggle') {
    const swid = P('sw'), kid = P('kn'), rid = P('res');
    inner += `<div class="row" style="border:0;padding-top:6px"><span class="lb k">${esc(c.switch)}</span><span class="sw" data-bg-a="rgb(238,8,0)" data-bg-b="rgb(222,214,211)" style="background:rgb(222,214,211)"${attr(swid)}><span class="knob A"${attr(kid)}></span></span></div>`;
    inner += `<div style="margin-top:26px"><span class="chip ok A" style="position:relative;height:76px;font-size:40px"${attr(rid)}>${esc(c.result)}</span></div>`;
    if (swid) parts.push({ id: swid, kind: 'switch', knob: kid }, { id: rid, kind: 'result' });
  } else if (kind === 'checklist') {
    inner += header(ICON.note);
    (c.rows || []).forEach((r) => {
      const rid = P('ck'), fid = P('bf'), tid = P('tk');
      inner += `<div class="ck A" style="position:relative"${attr(rid)}><span class="box"><i class="fill A"${attr(fid)}></i>${tickSvg(tid || b.id('tks'))}</span><span>${esc(r)}</span></div>`;
      if (rid) parts.push({ id: rid, kind: 'check', fill: fid, tick: tid });
    });
  } else if (kind === 'timeline') {
    inner += header(ICON.clock);
    const railId = P('rf');
    inner += `<div class="tl"><i class="rail" style="bottom:40px"></i><i class="railf A" style="bottom:40px"${attr(railId)}></i>`;
    (c.steps || []).forEach((st) => {
      const sid = P('st'), nid = P('nd'), cid = P('sc');
      const chip = st.status ? `<span class="chip ${/track|pend|wait/i.test(st.status) ? 'warn' : 'ok'} A" style="position:relative"${attr(cid)}>${/track|pend|wait/i.test(st.status) ? '<i class="dot"></i>' : ''}${esc(st.status)}</span>` : '';
      inner += `<div class="st A"${attr(sid)}><i class="node"><i class="in A"${attr(nid)}></i></i><span class="lb">${esc(st.label)}</span>${chip}</div>`;
      if (sid) parts.push({ id: sid, kind: 'step', node: nid, chip: cid, warn: /track|pend|wait/i.test(st.status || '') });
    });
    inner += '</div>';
    if (railId) parts.unshift({ id: railId, kind: 'rail' });
  }
  const html = `<div class="card${glass ? ' glass' : ''} A ${cls}" id="${id}" style="left:${left}px;top:${top}px;width:${width}px">${inner}</div>`;

  /** Schedules the inner build from t0; returns the time the card is complete. */
  const doStage = (t0, { pace = 1, sfx = true } = {}) => {
    let t = t0;
    let end = t0;
    const at = (x) => { end = Math.max(end, x); return x; };
    for (const p of parts) {
      if (p.kind === 'head') { b.inn(p.id, at(t), { d: 0.45, y: 16, b: 6 }); t += 0.08 * pace; }
      else if (p.kind === 'line') { b.inn(p.id, at(t), { d: 0.5, y: 18, b: 6 }); t += 0.12 * pace; }
      else if (p.kind === 'bubble') {
        b.inn(p.id, at(t), { d: 0.5, s: 0.6, y: 20, ease: 'spring' });
        if (sfx) b.fx('pop', t, { pan: p.from === 'in' ? -0.3 : 0.3, gain: 1 });
        t += 0.55 * pace;
      } else if (p.kind === 'row') {
        b.inn(p.id, at(t), { d: 0.5, y: 26, b: 8 });
        if (p.val) { b.inn(p.val, at(t + 0.22), { d: 0.45, s: p.status ? 0.7 : 1, x: p.status ? 0 : 16, ease: p.status ? 'spring' : 'expo' }); if (sfx && p.status) b.fx('tick', t + 0.26); }
        t += 0.3 * pace;
      } else if (p.kind === 'num') { b.inn(p.id, at(t), { d: 0.6, y: 50, b: 18, s: 0.92 }); t += 0.12; }
      else if (p.kind === 'seg') { b.k(p.id, 'sx', [[at(t), 0], [at(t + 0.18), 1, 'out']]); t += 0.028 * pace; }
      else if (p.kind === 'switch') {
        // on (red) -> a tap -> off (grey): the default is switched off
        b.k(p.id, 'bg', [[t, 0], [t + 0.22, 0], [at(t + 0.4), 1, 'inout']]);
        b.k(p.knob, 'x', [[t, 56], [t + 0.22, 56], [at(t + 0.46), 0, 'spring']]);
        if (sfx) b.fx('tap', t + 0.2);
        t += 0.4 * pace;
      } else if (p.kind === 'result') { b.inn(p.id, at(t), { d: 0.5, s: 0.7, ease: 'spring' }); if (sfx) b.fx('chime', t + 0.05, { gain: 0.8 }); t += 0.2; }
      else if (p.kind === 'check') {
        b.inn(p.id, at(t), { d: 0.45, y: 22, b: 6 });
        b.k(p.fill, 'o', [[t + 0.18, 0], [at(t + 0.3), 1, 'out']]);
        b.k(p.fill, 's', [[t + 0.18, 0.4], [t + 0.42, 1, 'spring']]);
        b.k(p.tick, 'dash', [[t + 0.24, 40], [at(t + 0.48), 0, 'out']]);
        if (sfx) b.fx('tick', t + 0.24);
        t += 0.34 * pace;
      } else if (p.kind === 'rail') { p.t0 = t; }
      else if (p.kind === 'step') {
        b.inn(p.id, at(t), { d: 0.45, y: 22, b: 6 });
        b.k(p.node, 's', [[t + 0.15, 0], [at(t + 0.45), 1, 'spring']]);
        b.k(p.node, 'o', [[t + 0.15, 0], [t + 0.25, p.warn ? 0.45 : 1, 'out']]);
        if (p.chip) { b.inn(p.chip, at(t + 0.25), { d: 0.45, s: 0.7, ease: 'spring' }); if (sfx) b.fx('tick', t + 0.28); }
        t += 0.42 * pace;
      }
    }
    const rail = parts.find((p) => p.kind === 'rail');
    if (rail) b.k(rail.id, 'sy', [[t0 + 0.1, 0], [at(end), 1, 'soft']]);
    return end;
  };
  return { html, id, stage: doStage, kind };
}

// ---------------------------------------------------------------------------------------------
// Scene builders. Each returns { html } and adds its tracks/SFX; times are absolute film seconds.
// ---------------------------------------------------------------------------------------------

/** Glass card over a short footage moment (the hook uses it with the thumbnail frame). */
function sceneGlass(b, s, ctx) {
  const T = (x) => s.a + x * s.k;
  const L = b.id('L');
  const img = b.id('f');
  const isThumb = s.index === 0 && ctx.thumbnail !== false;
  const enterWindow = s.index > 0;
  const cardTop = s.card_top ?? (s.card?.kind === 'chat' ? 600 : 560);
  const c = card(b, s.card || { kind: 'rows', rows: [] }, { left: 90, top: cardTop, width: 900, glass: true });
  const hw = wordHtml(b, s.headline || '');
  const hid = b.id('h');
  const headTop = s.headline_top ?? 1240;
  ctx.cards.push(s.card);
  ctx.foot.push({ id: img, scene: s.index, a: s.a, dur: s.b - s.a + 0.6 });
  const html = `<div class="L" id="${L}"><div class="A" id="${L}fw" style="left:0;top:0;width:1080px;height:1920px"><img class="foot A" id="${img}" alt=""><div class="shade"></div></div>
<div class="A" id="${L}fg" style="left:0;top:0;width:1080px;height:1920px">${c.html}
<div class="head white A" id="${hid}" data-fit data-lines="2" data-check data-safe-bottom="1500" style="top:${headTop}px;width:880px">${hw.html}</div></div></div>`;
  const sheetExit = s.exit === 'sheet' || (!s.exit && ctx.next && ctx.next.type !== 'glass');
  const layer = { id: L, a: s.a, b: s.b + (sheetExit ? 0.06 : s.exit === 'cut' ? 0 : 0.5) };
  ctx.layers.push(layer);
  // footage: slow push-in for the whole moment
  b.k(img, 's', [[s.a, 1.0], [s.b + 0.5, 1.075, 'lin']]);
  if (enterWindow) {
    // reveal through a rounded window growing from the middle of the frame
    b.k(`${L}fw`, 'clip', [[s.a, [760, 300, 760, 300, 80]], [s.a + 0.55, [0, 0, 0, 0, 0], 'expo']]);
    b.fx('whoosh', s.a - 0.06, { dir: 1 });
  }
  let t0 = T(enterWindow ? 0.35 : 0.55);
  if (isThumb) {
    // 0 - 0.30 s: the designed thumbnail. The runtime shows the card and headline as they stand at the end of the
    // scene ("pose"), then the whole foreground blurs away and the live build starts.
    b.k(`${L}fg`, 'o', [[0.3, 1], [0.44, 0, 'in'], [0.45, 1, 'lin']]);
    b.k(`${L}fg`, 'b', [[0.3, 0], [0.44, 18, 'in'], [0.45, 0, 'lin']]);
    b.k(`${L}fg`, 's', [[0.3, 1], [0.44, 1.04, 'in'], [0.45, 1, 'lin']]);
    b.k(img, 'b', [[0.3, 0], [0.42, 10, 'in'], [0.75, 0, 'out']]);
    b.fx('swish', 0.28, { gain: 0.8 });
    t0 = 0.62;
    b.scope = new Set();
  }
  b.inn(c.id, t0, { d: 0.65, s: 0.94, y: 30, b: 16 });
  b.fx('whoosh', t0 - 0.05, { gain: 0.6 });
  const built = c.stage(t0 + 0.2, { pace: s.k });
  // the headline builds while the card fills
  rise(b, hw.ids, Math.max(t0 + 0.35, T(0.95)), { stagger: 0.1 });
  if (isThumb) {
    ctx.thumb = { until: 0.445, pose: r3(s.b - 0.5), ids: [...b.scope] };
    b.scope = null;
  }
  // exit
  if (sheetExit) {
    // the glass card grows into a white sheet that becomes the warm gradient world of the next scene
    const sh = b.id('sheet');
    ctx.extraHtml.push(`<div class="L" id="${sh}L"><div class="A" id="${sh}" style="left:0;top:0;width:1080px;height:1920px;background:#FBF8F5"></div></div>`);
    ctx.layers.push({ id: `${sh}L`, a: s.b - 0.34, b: s.b + 0.5 });
    b.k(sh, 'clip', [[s.b - 0.34, [cardTop, 90, 1920 - cardTop - 560, 90, 44]], [s.b + 0.05, [0, 0, 0, 0, 0], 'inout']]);
    b.k(sh, 'o', [[s.b + 0.05, 1], [s.b + 0.45, 0, 'soft']]);
    b.out(hid, s.b - 0.38, { d: 0.25, b: 14, y: 20 });
    b.out(c.id, s.b - 0.2, { d: 0.2, s: 1.06 });
    b.fx('whoosh', s.b - 0.34, { gain: 0.9, dir: 1 });
  } else {
    zoomOut(b, hid, s.b - 0.3);
    b.out(c.id, s.b - 0.3, { d: 0.3, b: 20, s: 1.05 });
  }
  void built;
  return html;
}

/** Big kinetic type on the gradient, optional chip and one-row card. */
function sceneKinetic(b, s, ctx) {
  const T = (x) => s.a + x * s.k;
  const L = b.id('L');
  const tw = wordHtml(b, s.text || '');
  const gid = b.id('g');
  const tid = b.id('kt');
  const lines = String(s.text || '').split('\n').length;
  const hasCard = Boolean(s.card);
  const top = hasCard ? 560 : 760 - (lines - 1) * 50;
  let html = `<div class="L" id="${L}"><div class="A" id="${gid}" style="left:0;top:0;width:1080px;height:1920px;transform-origin:50% 40%">`;
  let eid = null;
  if (s.eyebrow) { eid = b.id('eb'); html += `<div class="eyebrow c A" id="${eid}" style="top:${top - 80}px">${esc(s.eyebrow)}</div>`; }
  html += `<div class="head c A" id="${tid}" data-fit data-lines="3" data-check style="top:${top}px;font-size:104px">${tw.html}</div>`;
  let subId = null;
  if (s.sub) { subId = b.id('sub'); html += `<div class="sec A" id="${subId}" style="top:${top + 150 + (lines - 1) * 110}px"><span class="chip grey" style="height:76px;font-size:36px;background:#fff;box-shadow:var(--shadow)">${ICON.doc}<span>${esc(s.sub)}</span></span></div>`; }
  let c = null;
  if (hasCard) { c = card(b, s.card, { left: 120, top: top + 250 + (lines - 1) * 110, width: 840 }); html += c.html; ctx.cards.push(s.card); }
  html += '</div></div>';
  ctx.layers.push({ id: L, a: s.a, b: s.b + 0.05 });
  if (eid) b.inn(eid, T(0.05), { d: 0.5, y: 14, b: 8 });
  const tEnd = rise(b, tw.ids, T(0.08), { stagger: 0.11, y: 54, blur: 16 });
  if (subId) { b.inn(subId, Math.max(T(1.2), tEnd - 0.2), { d: 0.6, y: 30, b: 10, s: 0.94 }); b.fx('swish', T(1.2)); }
  if (c) {
    const tc = Math.max(T(1.15), tEnd - 0.25);
    b.inn(c.id, tc, { d: 0.6, y: 60, b: 14, s: 0.95 });
    b.fx('whoosh', tc - 0.05, { gain: 0.6 });
    c.stage(tc + 0.18, { pace: s.k });
  }
  zoomOut(b, gid, s.b - 0.3, { s: 1.16, blur: 24 });
  b.fx('swish', s.b - 0.3, { gain: 0.7 });
  return html;
}

/** A run of product cards with section titles, swiping left with blur (reference: Confirmations, Invoices ...). */
function sceneCards(b, s, ctx) {
  const L = b.id('L');
  const list = Array.isArray(s.cards) ? s.cards : [];
  const per = (s.b - s.a) / Math.max(1, list.length);
  let html = `<div class="L" id="${L}">`;
  ctx.layers.push({ id: L, a: s.a, b: s.b + 0.05 });
  list.forEach((item, i) => {
    const a = s.a + i * per;
    const bEnd = a + per;
    const secId = b.id('sec');
    const num = String(i + 1).padStart(2, '0');
    html += `<div class="sec A" id="${secId}" style="top:400px" data-check><div class="idx">${num}</div><div class="t">${esc(item.heading || '')}</div></div>`;
    const c = card(b, item.card || {}, { left: 110, top: 640, width: 860 });
    html += c.html;
    ctx.cards.push(item.card);
    const first = i === 0;
    const last = i === list.length - 1;
    if (first) {
      b.inn(c.id, a + 0.02, { d: 0.6, s: 0.92, y: 40, b: 18 });
      b.inn(secId, a + 0.02, { d: 0.5, y: 20, b: 10 });
    } else {
      b.inn(c.id, a - 0.04, { d: 0.5, x: 760, b: 22 });
      b.k(c.id, 'ry', [[a - 0.04, -26], [a + 0.5, 0, 'expo']]);
      b.inn(secId, a + 0.04, { d: 0.45, y: 16, b: 12 });
      b.fx('whoosh', a - 0.1, { dir: -1, gain: 0.75 });
    }
    c.stage(a + 0.22, { pace: Math.min(1, per / 1.45) });
    if (!last) {
      b.out(c.id, bEnd - 0.06, { d: 0.32, x: -820, b: 22, ease: 'in' });
      b.k(c.id, 'ry', [[bEnd - 0.06, 0], [bEnd + 0.26, 26, 'in']]);
      b.out(secId, bEnd - 0.12, { d: 0.18, b: 10 });
    } else {
      zoomOut(b, c.id, s.b - 0.3, { s: 1.1, blur: 22 });
      zoomOut(b, secId, s.b - 0.32, { s: 1.15, blur: 20 });
    }
  });
  html += '</div>';
  return html;
}

/** Headline + one card on the gradient. */
function sceneCard(b, s, ctx) {
  const T = (x) => s.a + x * s.k;
  const L = b.id('L');
  const hw = wordHtml(b, s.headline || '');
  const hid = b.id('h');
  const c = card(b, s.card || {}, { left: 110, top: 640, width: 860 });
  ctx.cards.push(s.card);
  const html = `<div class="L" id="${L}"><div class="head c A" id="${hid}" data-fit data-lines="2" data-check style="top:400px">${hw.html}</div>${c.html}</div>`;
  ctx.layers.push({ id: L, a: s.a, b: s.b + 0.05 });
  rise(b, hw.ids, T(0.1), { stagger: 0.11, y: 50, blur: 16 });
  b.inn(c.id, T(0.3), { d: 0.65, y: 70, s: 0.94, b: 16 });
  b.fx('whoosh', T(0.25), { gain: 0.6 });
  c.stage(T(0.55), { pace: s.k });
  zoomOut(b, hid, s.b - 0.24, { d: 0.24 });
  b.out(c.id, s.b - 0.22, { d: 0.22, y: -40, b: 18, s: 0.96 });
  return html;
}

/** The scene's cards fly together into a pile, then collapse into the red dot that becomes the logo's leaf. */
function sceneStack(b, s, ctx) {
  const T = (x) => s.a + x * s.k;
  const L = b.id('L');
  const tw = wordHtml(b, s.text || '');
  const tid = b.id('st');
  const pile = b.id('pile');
  const dot = b.id('dot');
  let html = `<div class="L" id="${L}"><div class="head c A" id="${tid}" data-fit data-lines="2" data-check style="top:330px;font-size:100px">${tw.html}</div>`;
  html += `<div class="A" id="${pile}" style="left:0;top:0;width:1080px;height:1920px;transform-origin:540px 1000px">`;
  const minis = ctx.cards.filter(Boolean).slice(-6);
  const spots = [[-250, -120, -9], [230, -170, 7], [-200, 210, 6], [250, 170, -8], [0, 30, -2], [10, -40, 3]];
  const froms = [[-900, -500], [900, -600], [-900, 700], [900, 800], [0, 1300], [0, -1200]];
  minis.forEach((m, i) => {
    const mid = b.id('mini');
    const c = card(b, m, { left: 0, top: 0, width: 840, stage: false });
    const [sx, sy, rot] = spots[i % spots.length];
    html += `<div class="mini A" id="${mid}" style="left:${540 - 420}px;top:${1000 - 330}px;width:840px;height:660px">${c.html}</div>`;
    const [fx, fy] = froms[i % froms.length];
    const t = T(0) - 0.04 + i * 0.09;
    b.k(mid, 'x', [[t, fx], [t + 0.7, sx, 'expo']]);
    b.k(mid, 'y', [[t, fy], [t + 0.7, sy, 'expo']]);
    b.k(mid, 'r', [[t, rot * 3], [t + 0.7, rot, 'expo']]);
    b.k(mid, 's', [[t, 0.5], [t + 0.7, 0.42, 'expo']]);
    b.k(mid, 'b', [[t, 14], [t + 0.5, 0, 'out']]);
    b.k(mid, 'o', [[t, 0], [t + 0.2, 1, 'out']]);
    // collapse: towards the centre
    b.k(mid, 'x', [[T(1.25), sx], [T(1.7), 0, 'in']]);
    b.k(mid, 'y', [[T(1.25), sy], [T(1.7), 0, 'in']]);
    b.k(mid, 'r', [[T(1.25), rot], [T(1.7), 0, 'in']]);
    if (i % 2 === 0) b.fx('whoosh', t - 0.04, { gain: 0.55, pan: fx < 0 ? -0.5 : 0.5, dir: fx < 0 ? 1 : -1 });
  });
  html += '</div>';
  html += `<div class="reddot A" id="${dot}" style="left:${540 - 45}px;top:${1000 - 45}px"></div>`;
  // speed lines streak in at the left of the red key word (placed by the runtime after layout)
  const redLast = [...tw.ids].reverse().find((w) => w.red);
  let spd = null;
  if (redLast) {
    const redFirst = tw.ids.find((w) => w.red);
    spd = b.id('spd');
    html += `<div class="speed A" id="${spd}" data-left-of="${redFirst.id}" style="width:170px;transform-origin:100% 50%"><i style="top:8px;width:150px"></i><i style="top:27px;width:170px"></i><i style="top:46px;width:120px"></i></div>`;
  }
  html += '</div>';
  ctx.layers.push({ id: L, a: s.a, b: s.b });
  if (spd) {
    const ts = T(0.04) + tw.ids.findIndex((w) => w.red) * 0.16;
    b.k(spd, 'sx', [[ts, 0], [ts + 0.45, 1, 'expo']]);
    b.k(spd, 'x', [[ts, 60], [ts + 0.6, 0, 'expo']]);
    b.k(spd, 'o', [[ts, 0], [ts + 0.1, 1, 'out'], [T(1.35), 1], [T(1.6), 0, 'in']]);
    b.fx('whoosh', ts - 0.05, { gain: 0.5, dir: 1, dur: 0.3 });
  }
  rise(b, tw.ids, T(0.04), { stagger: 0.16, y: 50, blur: 16 });
  // the pile shrinks into the dot
  b.k(pile, 's', [[T(1.3), 1], [T(1.85), 0.06, 'in']]);
  b.k(pile, 'o', [[T(1.7), 1], [T(1.9), 0, 'in']]);
  b.k(dot, 's', [[T(1.68), 0], [T(1.98), 1, 'spring']]);
  b.k(dot, 'o', [[T(1.68), 0], [T(1.75), 1, 'out']]);
  zoomOut(b, tid, T(1.35), { s: 1.1, blur: 20 });
  b.fx('swish', T(1.35));
  ctx.cues.riser = [Math.max(s.a, s.b - 1.6), s.b + 0.35];
  ctx.dot = { x: 540, y: 1000 };
  return html;
}

/** Brand reveal: dot -> leaf, logo wipe, logo up, digit roll, pills with ticks, payoff word. */
function sceneBrand(b, s, ctx) {
  const T = (x) => s.a + x * s.k;
  const L = b.id('L');
  const logo = ctx.logo;
  const lw = 560;
  const lh = Math.round((lw * logo.h) / logo.w);
  const lx = 540 - lw / 2;
  const ly = 1000 - lh / 2;
  const grp = b.id('lg');
  const lets = b.id('lt');
  const leaf = b.id('lf');
  const dot = b.id('dot');
  const meet = b.id('meet');
  let html = `<div class="L" id="${L}">`;
  html += `<div class="reddot A" id="${dot}" style="left:${540 - 45}px;top:${1000 - 45}px"></div>`;
  if (s.intro) html += `<div class="eyebrow c A" id="${meet}" style="top:${ly - 76}px;font-size:46px;color:#7D716D">${esc(s.intro)}</div>`;
  html += `<div class="A" id="${grp}" style="left:${lx}px;top:${ly}px;width:${lw}px;height:${lh}px;transform-origin:50% 50%">`
    + `<img class="A" id="${lets}" src="${logo.letters}" style="left:0;top:0;width:${lw}px;height:${lh}px" alt="">`
    + `<img class="A" id="${leaf}" src="${logo.leaf}" style="left:0;top:0;width:${lw}px;height:${lh}px;transform-origin:${logo.leafOrigin}" alt=""></div>`;
  // stat (digit roll), pills, payoff
  const statY = 470;
  let statIds = null;
  if (s.stat) {
    const { num, rest } = splitNum(s.stat);
    const digits = num.replace(/\+$/, '').split('');
    const plus = /\+$/.test(num);
    const cols = digits.map((d) => {
      const id = b.id('col');
      const target = Number(d);
      // each column scrolls through two runs of 0-9 and lands on its digit
      const seq = [];
      for (let k = 0; k < 10 + target + 1; k++) seq.push(k % 10);
      return { id, target, n: seq.length, html: `<span class="col" style="position:relative;will-change:transform,filter" id="${id}">${seq.map((x) => `<span>${x}</span>`).join('')}</span>` };
    });
    const plusId = plus ? b.id('plus') : null;
    const slotId = b.id('slot');
    const sid = b.id('stat');
    const labId = b.id('lab');
    html += `<div class="sec A" id="${sid}" style="top:${statY}px"><div class="big" style="font-size:230px;line-height:1"><span class="slot" id="${slotId}" style="will-change:filter,opacity">${cols.map((c) => c.html).join('')}</span>${plusId ? `<span class="red A" id="${plusId}" style="position:relative;display:inline-block">+</span>` : ''}</div></div>`;
    html += `<div class="sec A" id="${labId}" style="top:${statY + 245}px"><span style="font-size:44px;color:var(--ink2);font-weight:500">${esc(rest)}</span></div>`;
    statIds = { sid, cols, plusId, labId, slot: slotId };
  }
  const pills = (s.pills || []).slice(0, 4).map((p, i) => {
    const id = b.id('pill');
    const cid = b.id('pc');
    const tk = b.id('ptk');
    const y = 860 + i * 128;
    html += `<div class="pill A" id="${id}" style="top:${y}px"><span class="pi">${PILL_ICONS[i % PILL_ICONS.length]}</span><span class="pt">${esc(p)}</span><span class="pc A" id="${cid}">${tickSvg(tk)}</span></div>`;
    return { id, cid, tk, y };
  });
  let payId = null;
  let payW = null;
  if (s.payoff) {
    payId = b.id('pay');
    payW = wordHtml(b, `**${String(s.payoff).replace(/\*\*/g, '')}**`);
    const py = 860 + pills.length * 128 + 40;
    html += `<div class="head c A" id="${payId}" data-check style="top:${py}px;font-size:120px;font-weight:600">${payW.html}</div>`;
  }
  html += '</div>';
  ctx.layers.push({ id: L, a: s.a, b: s.b + 0.05 });

  // 1. the dot (continuing from the stack) moves onto the leaf; the leaf grows out of it; letters wipe in
  const leafX = lx + (parseFloat(logo.leafOrigin) / 100) * lw;
  const leafY = ly + (parseFloat(logo.leafOrigin.split(' ')[1]) / 100) * lh;
  const reveal = T(0.35);
  b.k(dot, 'x', [[s.a, 0], [reveal + 0.1, leafX - 540 + 30, 'inout']]);
  b.k(dot, 'y', [[s.a, 0], [reveal + 0.1, leafY - 1000 - 50, 'inout']]);
  b.k(dot, 's', [[s.a, 1], [reveal + 0.1, 0.55, 'inout']]);
  b.k(dot, 'o', [[reveal + 0.02, 1], [reveal + 0.16, 0, 'out']]);
  b.k(leaf, 's', [[reveal - 0.02, 0.2], [reveal + 0.4, 1, 'spring']]);
  b.k(leaf, 'o', [[reveal - 0.02, 0], [reveal + 0.08, 1, 'out']]);
  b.k(lets, 'clip', [[reveal + 0.05, [0, lw, 0, 0, 0]], [reveal + 0.65, [0, 0, 0, 0, 0], 'expo']]);
  if (s.intro) b.inn(meet, T(0.1), { d: 0.5, y: 14, b: 8 });
  ctx.cues.reveal = reveal;
  // 2. the logo rises to the top and gets smaller; the stat rolls in
  const up = T(1.25);
  if (s.intro) b.out(meet, up - 0.1, { d: 0.25, b: 8 });
  b.k(grp, 'y', [[up, 0], [up + 0.6, 300 - 1000, 'expo']]);
  b.k(grp, 's', [[up, 1], [up + 0.6, 0.36, 'expo']]);
  if (statIds) {
    const ts = up + 0.2;
    b.inn(statIds.sid, ts, { d: 0.5, y: 40, b: 10 });
    statIds.cols.forEach((c, i) => {
      const land = ts + 0.55 + i * 0.12;
      b.k(c.id, 'y', [[ts, 0], [land, -(c.n - 1) * 230, 'out']]);
      // heavy motion blur while rolling: the in-between digits are never readable, only the landed value
    });
    b.fx('roll', ts + 0.05);
    const landEnd = ts + 0.55 + (statIds.cols.length - 1) * 0.12;
    // motion blur on the whole slot (soft edges): the in-between digits are never readable, only the landed value
    b.k(statIds.slot, 'b', [[ts, 0], [ts + 0.06, 24, 'lin'], [landEnd - 0.14, 24, 'lin'], [landEnd, 0, 'out']]);
    b.k(statIds.slot, 'o', [[ts, 1], [ts + 0.06, 0.6, 'lin'], [landEnd - 0.14, 0.6, 'lin'], [landEnd, 1, 'out']]);
    // the "+" is on screen from the first frame of the roll, so the stat never reads as less than it is
    if (statIds.plusId) b.k(statIds.plusId, 's', [[landEnd - 0.05, 1], [landEnd + 0.08, 1.18, 'out'], [landEnd + 0.4, 1, 'spring']]);
    b.fx('pop', landEnd);
    b.inn(statIds.labId, landEnd - 0.1, { d: 0.5, y: 16, b: 8 });
  }
  // 3. pills slide in, then tick one by one
  const tp = T(2.0);
  pills.forEach((p, i) => {
    b.inn(p.id, tp + i * 0.14, { d: 0.55, y: 40, b: 10, s: 0.96 });
    const tt = T(2.7) + i * 0.16;
    b.k(p.cid, 's', [[tt, 0], [tt + 0.35, 1, 'spring']]);
    b.k(p.cid, 'o', [[tt, 0], [tt + 0.08, 1, 'out']]);
    b.k(p.tk, 'dash', [[tt + 0.08, 40], [tt + 0.34, 0, 'out']]);
    b.fx('tick', tt + 0.06, { gain: 1.1 });
  });
  if (pills.length) b.fx('whoosh', tp - 0.05, { gain: 0.45 });
  // 4. payoff word
  if (payId) {
    const th = Math.max(T(3.25), T(2.7) + pills.length * 0.16 + 0.15);
    payW.ids.forEach((w) => b.inn(w.id, th, { d: 0.6, s: 0.86, b: 18, y: 20 }));
    b.fx('thud', th, { gain: 0.9 });
    b.fx('chime', th + 0.02, { gain: 0.9 });
    ctx.cues.hits.push(th);
  }
  // exit: everything blurs back
  const ex = s.b - 0.32;
  const all = [grp, ...(statIds ? [statIds.sid, statIds.labId] : []), ...pills.map((p) => p.id), ...(payId ? [payId] : [])];
  for (const id of all) b.k(id, 'b', [[ex, 0], [ex + 0.3, 22, 'in']]);
  for (const id of all) b.k(id, 'o', [[ex + 0.05, 1], [ex + 0.32, 0, 'in']]);
  return html;
}

/** The article address in a rounded box: one line when it fits at 34 px, else split after the domain path. */
function urlHtml(url) {
  const u = String(url || '');
  if (u.length <= 44) return `<span>${esc(u)}</span>`;
  const cut = u.indexOf('/', u.indexOf('/') + 1);
  const at = cut > 0 && cut < u.length - 4 ? cut + 1 : u.indexOf('/') + 1;
  return `<span class="two"><b>${esc(u.slice(0, at))}</b>${esc(u.slice(at))}</span>`;
}

/** Dark end card: rises from the bottom; leaf, logo wipe, CTA words, URL pill. */
function sceneEnd(b, s, ctx) {
  const L = b.id('L');
  const panel = b.id('dk');
  const logo = ctx.logo;
  const lw = 600;
  const lh = Math.round((lw * logo.h) / logo.w);
  const lx = 540 - lw / 2;
  const ly = 640;
  const lets = b.id('lt');
  const leaf = b.id('lf');
  const cta = wordHtml(b, ctx.outroText);
  const cid = b.id('cta');
  const uid = b.id('url');
  const html = `<div class="L" id="${L}"><div class="A dark" id="${panel}" style="left:0;top:0;width:1080px;height:1920px"><div class="glow A" id="${panel}g"></div>
<img class="A" id="${lets}" src="${logo.lettersWhite}" style="left:${lx}px;top:${ly}px;width:${lw}px;height:${lh}px" alt="">
<img class="A" id="${leaf}" src="${logo.leaf}" style="left:${lx}px;top:${ly}px;width:${lw}px;height:${lh}px;transform-origin:${logo.leafOrigin}" alt="">
<div class="head c white A" id="${cid}" data-fit data-lines="2" data-check style="top:${ly + lh + 110}px;font-size:76px;left:90px;width:900px">${cta.html}</div>
<div class="url A" id="${uid}" style="top:${ly + lh + 330}px">${urlHtml(ctx.url)}</div>
</div></div>`;
  ctx.layers.push({ id: L, a: s.a - 0.2, b: s.b + 0.1 });
  b.k(panel, 'clip', [[s.a - 0.2, [1920, 0, 0, 0, 0]], [s.a + 0.25, [0, 0, 0, 0, 0], 'inout']]);
  b.k(`${panel}g`, 'y', [[s.a, 260], [s.a + 1.6, 0, 'expo']]);
  b.k(`${panel}g`, 's', [[s.a + 1.6, 1], [s.b, 1.06, 'soft']]);
  b.fx('whoosh', s.a - 0.24, { gain: 0.8, dur: 0.5 });
  const t = s.a + 0.3;
  b.k(leaf, 's', [[t, 0.2], [t + 0.45, 1, 'spring']]);
  b.k(leaf, 'o', [[t, 0], [t + 0.1, 1, 'out']]);
  b.fx('pop', t + 0.02, { gain: 0.8 });
  b.k(lets, 'clip', [[t + 0.12, [0, lw, 0, 0, 0]], [t + 0.75, [0, 0, 0, 0, 0], 'expo']]);
  rise(b, cta.ids, t + 0.5, { stagger: 0.08, y: 36, blur: 12 });
  b.inn(uid, t + 1.0, { d: 0.6, y: 26, b: 10 });
  b.fx('swish', t + 1.0, { gain: 0.6 });
  ctx.cues.outroAt = s.a;
  return html;
}

// ---------------------------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------------------------

/** Opacity keys for the small wordmark: reverse (white) over footage, colour on the gradient, hidden while the
    brand scene and the end card show the big logo. */
function bugTracks(b, plan, ids) {
  const mode = (s) => (s.type === 'glass' ? 'rev' : s.type === 'brand' || s.type === 'end' ? 'none' : 'col');
  const segs = [...plan.scenes, plan.end].map((s) => ({ a: s.a, b: s.b, m: mode(s) }));
  for (const which of ['col', 'rev']) {
    const keys = [];
    segs.forEach((sg, i) => {
      const on = sg.m === which ? 1 : 0;
      if (i === 0) keys.push([0, on, 'lin']);
      else if ((segs[i - 1].m === which ? 1 : 0) !== on) keys.push([sg.a - 0.12, on ? 0 : 1, 'lin'], [sg.a + 0.18, on, 'soft']);
    });
    b.k(ids[which], 'o', keys);
  }
}

/**
 * buildFilm(plan, body, assets) -> { html, data: {els, layers, foot}, sfx, cues, footage: [{id, scene, a, dur}] }
 * assets: { css, runtime, fontCss, fontFamily, logo: {letters, lettersWhite, leaf, leafOrigin, color, reverse, w, h},
 *           grain, url, outroText }
 */
export function buildFilm(plan, body, assets) {
  const b = new Builder();
  const ctx = {
    layers: [], foot: [], cards: [], extraHtml: [], cues: { hits: [] }, logo: assets.logo, url: assets.url,
    outroText: assets.outroText, thumbnail: body?.thumbnail,
  };
  const BUILD = { glass: sceneGlass, kinetic: sceneKinetic, cards: sceneCards, card: sceneCard, stack: sceneStack, brand: sceneBrand };
  const html = [];
  plan.scenes.forEach((s, i) => {
    ctx.next = plan.scenes[i + 1] || plan.end;
    ctx.extraHtml = [];
    html.push(BUILD[s.type](b, s, ctx), ...ctx.extraHtml);
  });
  html.push(sceneEnd(b, plan.end, ctx));
  ctx.cues.pulseAt = plan.scenes[1]?.a ?? 3;
  const trap = plan.scenes.find((s) => s.trap || (s.type === 'kinetic' && /trap/i.test(String(s.eyebrow || ''))));
  if (trap) ctx.cues.tension = [trap.a, trap.b];
  if (!ctx.cues.reveal) ctx.cues.reveal = plan.end.a;
  if (ctx.cues.riser) ctx.cues.riser[1] = ctx.cues.reveal;

  // background drift and the wordmark bug
  const T = plan.total;
  b.k('orb1', 'x', [[0, 0], [T, 160, 'lin']]);
  b.k('orb1', 'y', [[0, 0], [T, -90, 'lin']]);
  b.k('orb2', 'x', [[0, 0], [T, -180, 'lin']]);
  b.k('orb3', 'x', [[0, -60], [T, 120, 'lin']]);
  bugTracks(b, plan, { col: 'bugc', rev: 'bugr' });

  const data = { els: b.data(), layers: ctx.layers.map((l) => ({ id: l.id, a: r3(l.a), b: r3(l.b) })), foot: [], thumb: ctx.thumb || null };
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8">${assets.fontCss}<style>:root{--font:${assets.fontFamily};}
${assets.css}</style></head><body><div class="F">
<div class="bg"><div class="orb o1 A" id="orb1"></div><div class="orb o2 A" id="orb2"></div><div class="orb o3 A" id="orb3"></div></div>
${html.join('\n')}
<img class="bug A" id="bugc" src="${assets.logo.color}" alt=""><img class="bug A" id="bugr" src="${assets.logo.reverse}" alt="">
<div class="grain" style="background-image:url(${assets.grain})"></div>
</div><script>window.__FILM=__DATA__;</script><script>${assets.runtime}</script></body></html>`;
  return { page, data, sfx: b.sfx, cues: ctx.cues, footage: ctx.foot };
}

/** Plain text of every scene for the timeline / review (the visible words, without markup). */
export function sceneText(s) {
  const strip = (x) => String(x ?? '').replace(/\*\*/g, '').replace(/\n/g, ' ').trim();
  return strip(s.headline || s.text || s.cards?.map((c) => c.heading).join(' / ') || s.payoff || '');
}
