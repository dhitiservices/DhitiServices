// Film-style reel sound, made entirely in code (no samples, no AI, no licence): an original music bed composed
// from the film's own timeline (soft pad, mallet arpeggio, sub bass, light pulse, riser into the reveal, a hit on the
// payoff word, a resolving tail) and subtle UI SFX (whooshes, taps, ticks, pops, a confirm chime, a digit roll).
// Everything is deterministic: the same timeline always gives the same samples.
//
//   composeFilmAudio({ total, cues, events, bpm, key, dir }) -> { music: wav, sfx: wav }
//   mixFilmAudio({ music, sfx, voice?, voiceLead, total, dir, target }) -> { file, stats }
//
// The mix is mastered to about -16 LUFS integrated (true peak -1.5 dBTP). With the owner's voiceover the voice is
// normalised on its own and the music is ducked under it with a sidechain compressor (about -28 LUFS under speech).
import fs from 'node:fs/promises';
import path from 'node:path';
import { runFfmpeg } from './ffmpeg.js';

const SR = 48000;
const TAU = Math.PI * 2;
const r3 = (n) => Math.round(n * 1000) / 1000;
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
const dbToGain = (db) => 10 ** (db / 20);

/** Small deterministic PRNG (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Stereo {
  constructor(seconds) {
    this.n = Math.ceil(seconds * SR);
    this.L = new Float32Array(this.n);
    this.R = new Float32Array(this.n);
  }
  add(i, l, r) {
    if (i >= 0 && i < this.n) { this.L[i] += l; this.R[i] += r; }
  }
}

// ---------------------------------------------------------------------------------------------
// DSP building blocks
// ---------------------------------------------------------------------------------------------

/** One-cycle wavetable of a soft, warm saw (band-limited additive with a gentle roll-off). */
function warmTable(size = 4096, harmonics = 14, roll = 3.2) {
  const t = new Float32Array(size);
  for (let h = 1; h <= harmonics; h++) {
    const a = (1 / h) * Math.exp(-(h - 1) / roll);
    for (let i = 0; i < size; i++) t[i] += a * Math.sin((TAU * h * i) / size);
  }
  let m = 0;
  for (const v of t) m = Math.max(m, Math.abs(v));
  for (let i = 0; i < size; i++) t[i] /= m;
  return t;
}
const PAD_TABLE = warmTable(4096, 12, 2.6);

/** Chamberlin state-variable filter (band/low/high), per-sample cutoff allowed. */
class SVF {
  constructor() { this.low = 0; this.band = 0; }
  run(x, fc, q = 0.7) {
    const f = 2 * Math.sin(Math.PI * Math.min(fc, SR / 6) / SR);
    const damp = 1 / q;
    this.low += f * this.band;
    const high = x - this.low - damp * this.band;
    this.band += f * high;
    return { low: this.low, band: this.band, high };
  }
}

/** One-pole low-pass. */
class LP1 {
  constructor(fc) { this.set(fc); this.z = 0; }
  set(fc) { this.a = Math.exp((-TAU * fc) / SR); }
  run(x) { this.z = x * (1 - this.a) + this.z * this.a; return this.z; }
}

/** Freeverb-style stereo reverb (8 damped combs + 4 allpasses per channel). */
function reverb(inL, inR, { room = 0.84, damp = 0.3, width = 1 } = {}) {
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map((d) => Math.round((d * SR) / 44100));
  const alls = [556, 441, 341, 225].map((d) => Math.round((d * SR) / 44100));
  const spread = Math.round((23 * SR) / 44100);
  const n = inL.length;
  const outL = new Float32Array(n);
  const outR = new Float32Array(n);
  const chan = (input, out, off) => {
    const cb = combs.map((d) => ({ buf: new Float32Array(d + off), i: 0, store: 0 }));
    const ab = alls.map((d) => ({ buf: new Float32Array(d + off), i: 0 }));
    for (let s = 0; s < n; s++) {
      const x = input[s] * 0.015;
      let acc = 0;
      for (const c of cb) {
        const y = c.buf[c.i];
        c.store = y * (1 - damp) + c.store * damp;
        c.buf[c.i] = x + c.store * room;
        if (++c.i >= c.buf.length) c.i = 0;
        acc += y;
      }
      for (const a of ab) {
        const b = a.buf[a.i];
        a.buf[a.i] = acc + b * 0.5;
        if (++a.i >= a.buf.length) a.i = 0;
        acc = b - acc;
      }
      out[s] = acc;
    }
  };
  chan(inL, outL, 0);
  chan(inR, outR, spread);
  if (width < 1) {
    for (let s = 0; s < n; s++) {
      const m = (outL[s] + outR[s]) / 2;
      outL[s] = m + (outL[s] - m) * width;
      outR[s] = m + (outR[s] - m) * width;
    }
  }
  return { L: outL, R: outR };
}

const panGains = (p) => {
  const a = ((p + 1) / 2) * (Math.PI / 2);
  return [Math.cos(a), Math.sin(a)];
};

// ---------------------------------------------------------------------------------------------
// Music
// ---------------------------------------------------------------------------------------------

// Keys: tonic MIDI note (octave 3) and a warm I - vi - IV - V(sus) progression as chord tones (semitones from tonic).
const KEYS = { C: 48, Db: 49, D: 50, Eb: 51, E: 52, F: 53 };
const PROGRESSION = [
  { root: 0, tones: [0, 4, 7, 11, 14] },   // Imaj9
  { root: 9, tones: [9, 12, 16, 19, 23] },  // vi7(add9 feel)
  { root: 5, tones: [5, 9, 12, 16, 19] },   // IVmaj7
  { root: 7, tones: [7, 12, 14, 19, 21] },  // V sus4/9
];
const TENSION = { root: 9, tones: [9, 12, 16, 21, 24] }; // vi held through the "trap" section

/**
 * Sections from the film's cues: [{start, end, energy: 'intro'|'pulse'|'tension'|'build'|'full'|'outro'}].
 * cues: { pulseAt, tension: [a,b], riser: [a,b], reveal, hits: [t], end }.
 */
function energyAt(t, cues) {
  if (t < cues.pulseAt) return 'intro';
  if (cues.tension && t >= cues.tension[0] && t < cues.tension[1]) return 'tension';
  if (cues.riser && t >= cues.riser[0] && t < cues.riser[1]) return 'build';
  if (cues.outroAt && t >= cues.outroAt) return 'outro';
  if (cues.reveal && t >= cues.reveal) return 'full';
  return 'pulse';
}

function composeMusic(total, cues, { bpm = 104, key = 'D', seed = 7 } = {}) {
  const out = new Stereo(total + 2.5);
  const send = new Stereo(total + 2.5); // reverb send
  const beat = 60 / bpm;
  const bar = beat * 4;
  const tonic = KEYS[key] ?? KEYS.D;
  const rand = rng(seed);
  const chordAt = (t) => {
    if (cues.tension && t >= cues.tension[0] && t < cues.tension[1]) return TENSION;
    const idx = Math.floor(t / (bar * 2)) % PROGRESSION.length;
    // the reveal always lands on the tonic: re-anchor the progression there
    if (cues.reveal && t >= cues.reveal) return PROGRESSION[Math.floor((t - cues.reveal) / (bar * 2)) % PROGRESSION.length];
    return PROGRESSION[idx];
  };

  // --- Pad: chord changes every 2 bars (or at the reveal / tension edges), slow attack, long release.
  const changes = [];
  for (let t = 0; t < total; t += bar * 2) changes.push(t);
  if (cues.tension) changes.push(cues.tension[0], cues.tension[1]);
  if (cues.reveal) for (let t = cues.reveal; t < total; t += bar * 2) changes.push(t);
  const uniq = [...new Set(changes.map((t) => r3(t)))].sort((a, b) => a - b)
    .filter((t, i, a) => i === 0 || t - a[i - 1] > 0.6);
  const lp = [new LP1(1400), new LP1(1400)];
  uniq.forEach((start, ci) => {
    const end = Math.min(total + 1.6, (uniq[ci + 1] ?? total) + 1.2);
    const chord = chordAt(start + 0.01);
    // warm voicing: the root low (octave 3), three chord tones above it
    let low = tonic + chord.root;
    while (low > 57) low -= 12;
    const notes = [low, ...chord.tones.slice(1, 4).map((s) => tonic + 12 + s)];
    notes.forEach((m, ni) => {
      [-7, 0, 7].forEach((cents, vi) => {
        const f = mtof(m) * 2 ** (cents / 1200);
        const [gl, gr] = panGains([-0.55, 0, 0.55][vi] * (ni % 2 ? -1 : 1));
        let ph = rand();
        const i0 = Math.floor(start * SR);
        const i1 = Math.floor(end * SR);
        const att = 0.9 * SR, rel = 1.2 * SR;
        const amp = 0.055 / (1 + ni * 0.12);
        for (let i = i0; i < i1 && i < out.n; i++) {
          const k = i - i0;
          let env = Math.min(1, k / att);
          env = env * env * (3 - 2 * env);
          const toEnd = i1 - i;
          if (toEnd < rel) env *= toEnd / rel;
          ph += f / SR;
          if (ph >= 1) ph -= 1;
          const v = PAD_TABLE[(ph * 4096) | 0] * amp * env;
          out.L[i] += v * gl;
          out.R[i] += v * gr;
        }
      });
    });
  });
  // Pad filter: closed in the intro and the tension, opening through the build to bright after the reveal.
  for (let i = 0; i < out.n; i++) {
    const t = i / SR;
    const e = energyAt(t, cues);
    let fc = { intro: 1500, pulse: 2100, tension: 1100, build: 1100, full: 3600, outro: 2600 }[e];
    if (e === 'build') fc = 1100 + 3200 * ((t - cues.riser[0]) / (cues.riser[1] - cues.riser[0])) ** 2;
    fc *= 1 + 0.08 * Math.sin(TAU * 0.11 * t);
    lp[0].set(fc); lp[1].set(fc);
    out.L[i] = lp[0].run(out.L[i]);
    out.R[i] = lp[1].run(out.R[i]);
    send.L[i] += out.L[i] * 0.55;
    send.R[i] += out.R[i] * 0.55;
  }

  // --- Mallet arpeggio (8ths), soft FM mallet with a dotted-8th echo; sparse in intro / tension / outro.
  const pattern = [0, 2, 4, 3, 1, 3, 4, 2];
  const echo = new Stereo(total + 2.5);
  const eighth = beat / 2;
  for (let s = 0, t = 0; t < total + 0.2; s++, t = s * eighth) {
    const e = energyAt(t, cues);
    if (e === 'intro' && s % 2) continue;
    if (e === 'tension' && s % 4) continue;
    if (e === 'outro' && (s % 2 || t > total - 1.6)) continue;
    if (e === 'build' && t > cues.riser[1] - beat) continue;
    const chord = chordAt(t + 0.01);
    const tone = chord.tones[pattern[s % pattern.length] % chord.tones.length];
    const m = tonic + 24 + tone + (e === 'full' && s % 8 === 7 ? 12 : 0);
    const f = mtof(m);
    const vel = (s % 4 === 0 ? 1 : s % 2 === 0 ? 0.78 : 0.6) * (e === 'full' ? 1.05 : e === 'intro' ? 0.8 : 0.9) * (0.92 + 0.08 * rand());
    const [gl, gr] = panGains(s % 2 ? 0.32 : -0.32);
    const i0 = Math.floor(t * SR);
    const len = Math.floor(0.9 * SR);
    for (let k = 0; k < len; k++) {
      const tt = k / SR;
      const env = (1 - Math.exp(-tt / 0.003)) * Math.exp(-tt / 0.32);
      const modI = 1.4 * Math.exp(-tt / 0.06);
      const v = Math.sin(TAU * f * tt + modI * Math.sin(TAU * f * 3.0 * tt)) * 0.75 + 0.25 * Math.sin(TAU * f * 2 * tt) * Math.exp(-tt / 0.12);
      const a = v * env * vel * 0.07;
      out.add(i0 + k, a * gl, a * gr);
      echo.add(i0 + k, a * gl, a * gr);
      send.add(i0 + k, a * 0.6, a * 0.6);
    }
  }
  // dotted-8th ping-pong echo of the mallets, darker each repeat
  const dly = Math.round(beat * 0.75 * SR);
  const eLP = [new LP1(3000), new LP1(3000)];
  const tapL = new Float32Array(out.n), tapR = new Float32Array(out.n); // the echo taps only (no dry signal)
  for (let i = dly; i < out.n; i++) {
    // ping-pong: left repeats come from the right line and vice versa, each repeat darker and quieter
    tapL[i] = eLP[0].run((echo.R[i - dly] + tapR[i - dly]) * 0.34);
    tapR[i] = eLP[1].run((echo.L[i - dly] + tapL[i - dly]) * 0.34);
    out.L[i] += tapL[i] * 0.8;
    out.R[i] += tapR[i] * 0.8;
    send.L[i] += tapL[i] * 0.3;
    send.R[i] += tapR[i] * 0.3;
  }

  // --- Pulse: soft kick on the beat, sub bass on the root (pumping), light hats on the off-beats.
  const pump = new Float32Array(out.n).fill(1);
  for (let b = 0, t = 0; t < total; b++, t = b * beat) {
    const e = energyAt(t, cues);
    if (!['pulse', 'full'].includes(e)) continue;
    const i0 = Math.floor(t * SR);
    const kickVel = e === 'full' ? 0.5 : 0.34;
    for (let k = 0; k < 0.32 * SR; k++) {
      const tt = k / SR;
      const f = 46 + 95 * Math.exp(-tt / 0.035);
      const ph = TAU * (46 * tt + 95 * 0.035 * (1 - Math.exp(-tt / 0.035)));
      const v = Math.sin(ph) * Math.exp(-tt / 0.16) * kickVel + (k < 90 ? (rand() * 2 - 1) * 0.02 * (1 - k / 90) : 0);
      out.add(i0 + k, v, v);
      void f;
    }
    for (let k = 0; k < 0.4 * SR && i0 + k < out.n; k++) pump[i0 + k] = Math.min(pump[i0 + k], 0.55 + 0.45 * (1 - Math.exp(-(k / SR) / 0.09)));
    // off-beat hat
    const ih = Math.floor((t + beat / 2) * SR);
    const hp = { z: 0, x: 0 };
    for (let k = 0; k < 0.06 * SR; k++) {
      const x = rand() * 2 - 1;
      const y = x - hp.x + 0.86 * hp.z; // one-pole high-pass
      hp.x = x; hp.z = y;
      const v = y * Math.exp(-(k / SR) / 0.018) * (e === 'full' ? 0.03 : 0.022);
      out.add(ih + k, v * 0.8, v);
    }
  }
  // Sub bass (8th pulses of the chord root, pumped by the kick)
  for (let s = 0, t = 0; t < total; s++, t = s * eighth) {
    const e = energyAt(t, cues);
    if (!['pulse', 'full', 'build'].includes(e)) continue;
    const chord = chordAt(t + 0.01);
    const f = mtof(tonic - 12 + chord.root + (chord.root > 6 ? -12 : 0) + 12);
    const i0 = Math.floor(t * SR);
    const len = Math.floor(eighth * SR * 0.95);
    const vel = (s % 2 ? 0.7 : 1) * (e === 'build' ? 0.6 : 1);
    for (let k = 0; k < len; k++) {
      const tt = k / SR;
      const env = (1 - Math.exp(-tt / 0.006)) * Math.exp(-tt / 0.22) * Math.min(1, (len - k) / 300);
      const v = (Math.sin(TAU * f * tt) + 0.18 * Math.sin(TAU * 2 * f * tt)) * env * vel * 0.13;
      out.add(i0 + k, v, v);
    }
  }
  for (let i = 0; i < out.n; i++) { out.L[i] *= pump[i]; out.R[i] *= pump[i]; }

  // --- Riser into the reveal, impact on the reveal, bell hits on the payoff words.
  if (cues.riser) addRiser(out, send, cues.riser[0], cues.riser[1], rand);
  if (cues.reveal) addImpact(out, send, cues.reveal, 1, rand);
  for (const h of cues.hits || []) addBellHit(out, send, h, tonic + 24, rand);

  // Reverb, then a slow fade at the very end.
  const wet = reverb(send.L, send.R, { room: 0.86, damp: 0.32 });
  for (let i = 0; i < out.n; i++) { out.L[i] += wet.L[i] * 0.9; out.R[i] += wet.R[i] * 0.9; }
  const fadeIn = 0.25 * SR, fadeOut = 1.4 * SR, endI = Math.floor(total * SR);
  for (let i = 0; i < out.n; i++) {
    let g = Math.min(1, i / fadeIn);
    if (i > endI - fadeOut) g *= Math.max(0, (endI - i) / fadeOut) ** 1.5;
    out.L[i] *= g; out.R[i] *= g;
  }
  return out;
}

function addRiser(out, send, a, b, rand) {
  const i0 = Math.floor(a * SR), i1 = Math.floor(b * SR);
  const svf = [new SVF(), new SVF()];
  for (let i = i0; i < i1; i++) {
    const p = (i - i0) / (i1 - i0);
    const fc = 300 + 7000 * p * p;
    const amp = 0.11 * p ** 2.2;
    const nl = svf[0].run(rand() * 2 - 1, fc, 2.2).band;
    const nr = svf[1].run(rand() * 2 - 1, fc * 1.03, 2.2).band;
    const tone = Math.sin(TAU * (160 * (i - i0) / SR + 260 * ((i - i0) / SR) ** 2 / Math.max(0.1, (i1 - i0) / SR))) * 0.25 * p ** 3;
    out.add(i, (nl + tone) * amp, (nr + tone) * amp);
    send.add(i, nl * amp * 0.8, nr * amp * 0.8);
  }
}

function addImpact(out, send, t, gain, rand) {
  const i0 = Math.floor(t * SR);
  const lp = new LP1(900);
  for (let k = 0; k < 1.8 * SR; k++) {
    const tt = k / SR;
    const sub = Math.sin(TAU * (38 * tt + 30 * 0.08 * (1 - Math.exp(-tt / 0.08)))) * Math.exp(-tt / 0.55) * 0.42;
    const body = lp.run(rand() * 2 - 1) * Math.exp(-tt / 0.09) * 0.5;
    const v = (sub + body) * gain;
    out.add(i0 + k, v, v);
    send.add(i0 + k, body * 0.9, body * 0.9);
  }
}

function addBellHit(out, send, t, m, rand) {
  const i0 = Math.floor(t * SR);
  const chord = [m, m + 4, m + 7, m + 12];
  chord.forEach((n, j) => {
    const f = mtof(n);
    const [gl, gr] = panGains([-0.4, 0.2, -0.1, 0.4][j]);
    for (let k = 0; k < 2.2 * SR; k++) {
      const tt = k / SR;
      const env = (1 - Math.exp(-tt / 0.002)) * Math.exp(-tt / 0.7);
      const v = (Math.sin(TAU * f * tt) + 0.3 * Math.sin(TAU * f * 2.76 * tt) * Math.exp(-tt / 0.25) + 0.12 * Math.sin(TAU * f * 5.4 * tt) * Math.exp(-tt / 0.1)) * env * 0.045;
      out.add(i0 + k, v * gl, v * gr);
      send.add(i0 + k, v * 0.9, v * 0.9);
    }
  });
  void rand;
}

// ---------------------------------------------------------------------------------------------
// SFX
// ---------------------------------------------------------------------------------------------

/** Each recipe writes one hit into the stereo buffer at sample i0 with gain g and pan p. */
const SFX = {
  whoosh(out, i0, g, p, rand, { dur = 0.42, dir = 1 } = {}) {
    const n = Math.floor(dur * SR);
    const svf = [new SVF(), new SVF()];
    for (let k = 0; k < n; k++) {
      const x = k / n;
      const env = Math.sin(Math.PI * x) ** 1.6;
      const fc = 500 + 2600 * Math.sin(Math.PI * Math.min(1, x * 1.1));
      const a = svf[0].run(rand() * 2 - 1, fc, 1.4).band;
      const b = svf[1].run(rand() * 2 - 1, fc * 1.05, 1.4).band;
      const pan = Math.max(-1, Math.min(1, p + dir * (x - 0.5) * 1.2));
      const [gl, gr] = panGains(pan);
      out.add(i0 + k, a * env * g * gl * 0.55, b * env * g * gr * 0.55);
    }
  },
  swish(out, i0, g, p, rand) {
    const n = Math.floor(0.24 * SR);
    const svf = new SVF();
    const [gl, gr] = panGains(p);
    for (let k = 0; k < n; k++) {
      const x = k / n;
      const env = Math.sin(Math.PI * x) ** 2;
      const v = svf.run(rand() * 2 - 1, 4200 + 3000 * x, 0.9).band * env * g * 0.4;
      out.add(i0 + k, v * gl, v * gr);
    }
  },
  pop(out, i0, g, p) {
    const [gl, gr] = panGains(p);
    for (let k = 0; k < 0.09 * SR; k++) {
      const tt = k / SR;
      const v = Math.sin(TAU * (520 * tt + 900 * 0.02 * (1 - Math.exp(-tt / 0.02)))) * Math.exp(-tt / 0.028) * g * 0.6;
      out.add(i0 + k, v * gl, v * gr);
    }
  },
  tap(out, i0, g, p, rand) {
    const [gl, gr] = panGains(p);
    for (let k = 0; k < 0.07 * SR; k++) {
      const tt = k / SR;
      const click = k < 120 ? (rand() * 2 - 1) * (1 - k / 120) * 0.35 : 0;
      const thump = Math.sin(TAU * 190 * tt) * Math.exp(-tt / 0.018) * 0.7;
      const v = (click + thump) * g * 0.6;
      out.add(i0 + k, v * gl, v * gr);
    }
  },
  tick(out, i0, g, p) {
    const [gl, gr] = panGains(p);
    for (let k = 0; k < 0.05 * SR; k++) {
      const tt = k / SR;
      const v = (Math.sin(TAU * 2300 * tt) * 0.7 + Math.sin(TAU * 3650 * tt) * 0.3) * Math.exp(-tt / 0.009) * g * 0.55;
      out.add(i0 + k, v * gl, v * gr);
    }
  },
  chime(out, i0, g, p) {
    const [gl, gr] = panGains(p);
    [[1318.5, 0], [1975.5, 0.085]].forEach(([f, d]) => {
      const j0 = i0 + Math.floor(d * SR);
      for (let k = 0; k < 1.1 * SR; k++) {
        const tt = k / SR;
        const env = (1 - Math.exp(-tt / 0.002)) * Math.exp(-tt / 0.32);
        const v = (Math.sin(TAU * f * tt) + 0.25 * Math.sin(TAU * f * 2.01 * tt) * Math.exp(-tt / 0.08)) * env * g * 0.32;
        out.add(j0 + k, v * gl, v * gr);
      }
    });
  },
  roll(out, i0, g, p) {
    // a quick run of soft ticks, slowing down (a digit roll)
    let t = 0;
    for (let j = 0; j < 11; j++) {
      SFX.tick(out, i0 + Math.floor(t * SR), g * (0.45 + 0.05 * j), p);
      t += 0.026 + j * 0.006;
    }
  },
  thud(out, i0, g, p, rand) {
    const [gl, gr] = panGains(p);
    const lp = new LP1(500);
    for (let k = 0; k < 0.35 * SR; k++) {
      const tt = k / SR;
      const v = (Math.sin(TAU * (60 * tt + 50 * 0.04 * (1 - Math.exp(-tt / 0.04)))) * Math.exp(-tt / 0.12) * 0.8 + lp.run(rand() * 2 - 1) * Math.exp(-tt / 0.04) * 0.5) * g;
      out.add(i0 + k, v * gl, v * gr);
    }
  },
};
export const SFX_KINDS = Object.freeze(Object.keys(SFX));

// Default peak-ish gains per kind (linear, before the mix gain): quiet on purpose.
const SFX_GAIN = { whoosh: 0.34, swish: 0.16, pop: 0.2, tap: 0.26, tick: 0.16, chime: 0.18, roll: 0.14, thud: 0.3 };

function renderSfx(total, events, seed = 3) {
  const out = new Stereo(total + 1.5);
  const send = new Stereo(total + 1.5);
  const rand = rng(seed);
  for (const e of [...events].sort((a, b) => a.t - b.t)) {
    const fn = SFX[e.kind];
    if (!fn || e.t < -0.5 || e.t > total) continue;
    const i0 = Math.max(0, Math.floor(e.t * SR));
    const g = (SFX_GAIN[e.kind] ?? 0.2) * (e.gain ?? 1);
    fn(out, i0, g, e.pan ?? 0, rand, e);
    if (e.kind === 'chime' || e.kind === 'whoosh') fn(send, i0, g * 0.5, e.pan ?? 0, rand, e);
  }
  const wet = reverb(send.L, send.R, { room: 0.78, damp: 0.4 });
  for (let i = 0; i < out.n; i++) { out.L[i] += wet.L[i] * 0.6; out.R[i] += wet.R[i] * 0.6; }
  return out;
}

// ---------------------------------------------------------------------------------------------
// WAV I/O, analysis, mix
// ---------------------------------------------------------------------------------------------

async function writeWav(file, st, seconds) {
  const n = Math.min(st.n, Math.ceil(seconds * SR));
  const buf = Buffer.alloc(44 + n * 8);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 8, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(3, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 8, 28); buf.writeUInt16LE(8, 32); buf.writeUInt16LE(32, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 8, 40);
  for (let i = 0; i < n; i++) { buf.writeFloatLE(st.L[i], 44 + i * 8); buf.writeFloatLE(st.R[i], 48 + i * 8); }
  await fs.writeFile(file, buf);
  return file;
}

/** Integrated loudness, true peak and LRA of a file (ffmpeg ebur128). */
export async function measureLoudness(file) {
  const { stderr } = await runFfmpeg(['-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { label: 'ebur128', allowFail: true });
  const tail = stderr.slice(stderr.lastIndexOf('Summary:'));
  const num = (re) => { const m = re.exec(tail); return m ? Number(m[1]) : null; };
  return { lufs: num(/I:\s*(-?[\d.]+) LUFS/), lra: num(/LRA:\s*(-?[\d.]+) LU/), true_peak: num(/Peak:\s*(-?[\d.]+) dBFS/) };
}

/**
 * Composes the music bed and the SFX stem for a film timeline. cues: {pulseAt, tension:[a,b], riser:[a,b], reveal,
 * hits:[t], outroAt}. events: [{kind, t, gain?, pan?, dir?, dur?}]. Returns {music, sfx} WAV paths (float, 48 kHz).
 */
export async function composeFilmAudio({ total, cues = {}, events = [], bpm = 104, key = 'D', dir, music = true }) {
  const out = {};
  if (music) out.music = await writeWav(path.join(dir, 'film-music.wav'), composeMusic(total, cues, { bpm, key }), total);
  out.sfx = await writeWav(path.join(dir, 'film-sfx.wav'), renderSfx(total, events), total);
  return out;
}

/**
 * Mixes music + SFX (+ the owner's voice) and masters to `target` LUFS (default -16, true peak -1.5 dBTP).
 * Without a voice the music sits at about -17 LUFS and the SFX on top; with a voice the voice is normalised to the
 * target and the music is ducked under it (sidechain), so the bed is about -28 LUFS under speech and lifts in gaps.
 * Two-pass loudnorm (measure, then linear gain) keeps the dynamics of the mix.
 */
export async function mixFilmAudio({ music = null, sfx = null, voice = null, voiceLead = 0.35, total, dir, target = -16 }) {
  const args = ['-y', '-loglevel', 'error'];
  const chains = [];
  const mixIn = [];
  let idx = 0;
  const T = r3(total);
  let vIdx = null;
  if (voice) {
    args.push('-i', voice);
    vIdx = idx++;
    chains.push(`[${vIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,highpass=f=70,acompressor=threshold=0.125:ratio=2.5:attack=8:release=160:makeup=1.5,loudnorm=I=${target}:TP=-2:LRA=9,aresample=48000,adelay=${Math.round(voiceLead * 1000)}:all=1,apad,atrim=0:${T}${music ? ',asplit=2[vo][vkey]' : '[vo]'}`);
    mixIn.push('[vo]');
  }
  if (music) {
    args.push('-i', music);
    const m = idx++;
    chains.push(`[${m}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${T},volume=${voice ? -6 : 0}dB[mus0]`);
    // measured with a speech-shaped test signal: the bed sits about -29 LUFS under continuous speech
    if (voice) chains.push('[mus0][vkey]sidechaincompress=threshold=0.06:ratio=3:attack=20:release=380:makeup=1[mus]');
    else chains.push('[mus0]anull[mus]');
    mixIn.push('[mus]');
  }
  if (sfx) {
    args.push('-i', sfx);
    const s = idx++;
    chains.push(`[${s}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${T},volume=${voice ? -3 : 0}dB[sfx]`);
    mixIn.push('[sfx]');
  }
  if (!mixIn.length) return null;
  const pre = path.join(dir, 'film-premix.wav');
  chains.push(`${mixIn.join('')}${mixIn.length > 1 ? `amix=inputs=${mixIn.length}:normalize=0:duration=first,` : ''}acompressor=threshold=0.18:ratio=2:attack=15:release=250:makeup=1,apad,atrim=0:${T}[mix]`);
  args.push('-filter_complex', chains.join(';'), '-map', '[mix]', '-c:a', 'pcm_f32le', '-ar', '48000', '-ac', '2', pre);
  await runFfmpeg(args, { label: 'film audio premix' });
  // Master: measure, then a static gain to the target and a true-peak limiter (keeps the mix's dynamics).
  const m1 = await measureLoudness(pre);
  const gain = m1.lufs != null && Number.isFinite(m1.lufs) ? target - m1.lufs : 0;
  const out = path.join(dir, 'film-mix.wav');
  await runFfmpeg(['-y', '-loglevel', 'error', '-i', pre, '-af', `volume=${r3(gain)}dB,alimiter=limit=${dbToGain(-1.6).toFixed(4)}:attack=2:release=60:level=disabled,aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${T}`, '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', out], { label: 'film audio master' });
  const stats = await measureLoudness(out);
  return { file: out, stats: { ...stats, premix_lufs: m1.lufs, gain_db: r3(gain) } };
}

export const FILM_SR = SR;
