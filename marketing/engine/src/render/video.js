// Reel renderer (v5 editing style): 1080x1920, 30 fps, H.264 yuv420p, +faststart, AAC 128k.
//
//   renderVideo(body, {brand, workDir}) -> { mp4, poster, posterMime, duration, width, height, fps, timeline, beats, srt }
//
// Editing style (DESIGN-SYSTEM-BRIEF.md "Video plan v2.1", "Reel direction update", "House visual language"):
//   - 0 to 0.30 s: a designed thumbnail (the sharpest still of the hook footage + the hook text + wordmark), then a
//     hard cut into the hook. The poster is this frame.
//   - Footage-led: stock shots stay up 3.2 s at most; a longer scene becomes a wide shot plus a punch-in from a later
//     moment of the same clip. Every shot gets a slow push-in and the warm "Dhiti grade" (one ffmpeg look for all).
//   - Branded motion-graphic interludes (0.8-2 s) between shots: kinetic | counter | card | highlight, plus a
//     brand-red wipe over a cut. Headlines rise word by word with one continuous red highlight band per phrase and
//     fade out before the next scene's text; the wordmark keeps one corner for the whole reel. Captions follow the
//     voiceover word by word but only where the speech is not already on screen (active word by opacity, no band);
//     counters reveal the final value with its unit (digits count only with `count: true`); CTA end card with a
//     logo build and the article URL.
//   - Procedural SFX (ffmpeg noise sweeps and tones: no samples, no AI), the owner's voiceover at -14 LUFS and an
//     optional owner-licensed music bed ducked under the voice.
// Pipeline:
//   1. planScenes (durations; re-timed to the voiceover by vo_line word counts) -> planBeats (reel-plan.js).
//   2. Footage base: each shot encoded on its own (crop, push-in, grade), black where an opaque card is up; joined
//      losslessly.
//   3. Motion layer: one HTML page with every beat as Web Animations, seeked frame by frame in Chromium (transparent
//      PNG, several pages in parallel, identical holds captured once), streamed into the final ffmpeg pass that
//      composites it over the base and encodes once (libx264 CRF 23, preset medium) with the audio mix.
// Stock only: footage and photos are local Magnific stock or owner Library files. Nothing here generates imagery.
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { resolveBrand, loadPhoto, parseFocus, coverCropRect, clipCropRect, subjectInOutput, photoSize, cleanText, plainText } from './browser.js';
import { runFfmpeg, probeMedia, spawnFfmpegPipe, FFMPEG_PATH } from './ffmpeg.js';
import { planBeats, baseSegments, scriptWords, estimateWordTimes, alignWordTimes, chunkCaptions, explicitWords, captionVisibility, THUMB } from './reel-plan.js';
import { buildMotionPage, captureFrames } from './reel-motion.js';
import { mixAudio, speechSegments } from './reel-audio.js';
import { log } from '../log.js';

export { runFfmpeg, probeMedia, FFMPEG_PATH };

export const VIDEO_SIZE = Object.freeze({ width: 1080, height: 1920 });
const W = VIDEO_SIZE.width;
const H = VIDEO_SIZE.height;
const FPS = 30;
const OUTRO_SECONDS = 3;
// Wordmark boxes (output px) for the two allowed corners, used for the saliency pick.
const LOGO_BOX = { left: { x: 90, y: 270, w: 260, h: 90 }, right: { x: 730, y: 270, w: 260, h: 90 } };
const MIN_TOTAL = 20;
const MAX_TOTAL = 40;
const MAX_SCENES = 12;
const MAX_TOTAL_VO = 90; // with a voiceover the reel follows the recording (up to this length)
const VO_LEAD = 0.35; // voiceover starts just after the thumbnail cut (s)
const VO_TAIL = 0.45; // breathing room after the last word before the outro (s)
const BG = '0x120C0B'; // deep warm black behind opaque cards

/**
 * The "Dhiti grade": one warm, slightly filmic look for every clip and still (gentle S-curve, lifted blacks, warm
 * mids and highlights, a touch less saturation, soft vignette, fine grain). Runs in RGB, returns BT.709 yuv420p.
 */
export const DHITI_GRADE = [
  'format=gbrp',
  "curves=master='0/0.035 0.25/0.225 0.5/0.5 0.75/0.775 1/0.97'",
  'colorbalance=rs=0.025:gs=0.0:bs=-0.03:rm=0.03:gm=0.005:bm=-0.03:rh=0.02:gh=0.0:bh=-0.035',
  'eq=saturation=0.9:contrast=1.03',
  'vignette=angle=0.42',
  'noise=alls=3:allf=t',
].join(',');
const TO_YUV = `scale=w=${W}:h=${H}:out_color_matrix=bt709:out_range=tv,format=yuv420p`;
const INTERMEDIATE = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '15', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-an', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
// v5 contract: final libx264 CRF 23, preset medium, max 1080x1920, +faststart, AAC 128k.
const FINAL = [
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
  '-r', String(FPS), '-g', String(FPS * 2), '-keyint_min', String(FPS),
  '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
  '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
  '-movflags', '+faststart', '-metadata', 'title=Dhiti Services', '-metadata', 'comment=www.dhitiservices.com',
];

const r3 = (n) => Math.round(n * 1000) / 1000;
const frames = (s) => Math.max(1, Math.round(s * FPS));
const fileOk = (p) => typeof p === 'string' && p.trim() && existsSync(path.resolve(p.trim()));

/** Runs async jobs with a concurrency limit, keeping result order. */
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k], k);
    }
  }));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Scene planning (spec format unchanged: scenes[] with duration, on_screen_text, vo_line, clip|photo, ...)
// ---------------------------------------------------------------------------------------------

const words = (s) => String(s ?? '').replace(/\*\*?/g, '').split(/\s+/).filter(Boolean).length;

function planScenes(body, voDuration = null) {
  const raw = Array.isArray(body?.scenes) ? body.scenes.filter(Boolean) : [];
  if (!raw.length) throw new Error('renderVideo: body.scenes must be a non-empty array');
  if (raw.length > MAX_SCENES) log.warn(`renderVideo: ${raw.length} scenes, keeping the first ${MAX_SCENES}`);
  const scenes = raw.slice(0, MAX_SCENES).map((s, i) => {
    const clip = fileOk(s.clip) ? path.resolve(s.clip.trim()) : null;
    const photo = fileOk(s.photo) ? path.resolve(s.photo.trim()) : null;
    if (s.clip && !clip) log.warn(`renderVideo: scene ${i + 1} clip not found: ${s.clip}`);
    if (s.photo && !photo) log.warn(`renderVideo: scene ${i + 1} photo not found: ${s.photo}`);
    const dur = Number(s.duration);
    return {
      index: i,
      duration: Math.min(12, Math.max(1.5, Number.isFinite(dur) && dur > 0 ? dur : 4)),
      text: cleanText(s.on_screen_text ?? s.text ?? ''),
      eyebrow: cleanText(s.eyebrow ?? ''),
      clip,
      clipStart: Number.isFinite(Number(s.clip_start)) ? Math.max(0, Number(s.clip_start)) : null,
      photo: clip ? null : photo,
      focus: s.focus ?? null,
      zoom: Math.min(3, Math.max(1, Number(s.zoom) || 1)),
      subject: s.subject ?? null,
      logo: s.logo === 'left' || s.logo === 'right' ? s.logo : null, // v5.1: ignored (one corner per reel)
      motion: typeof s.motion === 'string' ? s.motion : null,
    };
  });
  scenes.outro = OUTRO_SECONDS;
  if (voDuration) {
    // Re-time to the voiceover: content = lead + voiceover + tail, split by each scene's vo_line word count
    // (scenes without a vo_line keep their relative duration as weight). Minimum 1.5 s per scene.
    // An outro_vo_line (the spoken call to action) is voiced over the end card: the outro takes its share of the
    // recording (at least OUTRO_SECONDS) and the scenes share the rest.
    const outroWords = words(body?.outro_vo_line);
    const allWords = raw.slice(0, MAX_SCENES).reduce((a, s) => a + words(s.vo_line), 0) + outroWords;
    const frac = outroWords && allWords ? outroWords / allWords : 0;
    if (frac) scenes.outro = Math.max(OUTRO_SECONDS, frames(voDuration * frac + VO_TAIL + 0.3) / FPS);
    const want = Math.min(MAX_TOTAL_VO - scenes.outro, frac ? VO_LEAD + voDuration * (1 - frac) : VO_LEAD + voDuration + VO_TAIL);
    const wc = raw.slice(0, MAX_SCENES).map((s) => words(s.vo_line));
    const totalWords = wc.reduce((a, b) => a + b, 0);
    const baseDur = scenes.reduce((a, s) => a + s.duration, 0);
    const weights = scenes.map((s, i) => (totalWords > 0 ? (wc[i] || 0) / totalWords : s.duration / baseDur));
    const fixed = scenes.map((s, i) => (totalWords > 0 && !wc[i] ? 1.5 : 0));
    const flexible = Math.max(0, want - fixed.reduce((a, b) => a + b, 0));
    scenes.forEach((s, i) => {
      s.duration = fixed[i] || Math.max(1.5, flexible * weights[i]);
    });
    const got = scenes.reduce((a, s) => a + s.duration, 0);
    if (got > want + 0.01) {
      const over = got - want;
      const room = scenes.reduce((a, s) => a + Math.max(0, s.duration - 1.5), 0);
      if (room > 0) for (const s of scenes) s.duration -= (Math.max(0, s.duration - 1.5) / room) * Math.min(over, room);
    }
    for (const s of scenes) s.duration = frames(s.duration) / FPS;
    return scenes;
  }
  const content = scenes.reduce((a, s) => a + s.duration, 0);
  const total = content + OUTRO_SECONDS;
  const target = Math.min(MAX_TOTAL, Math.max(MIN_TOTAL, total));
  if (Math.abs(target - total) > 0.01) {
    const k = (target - OUTRO_SECONDS) / content;
    log.warn(`renderVideo: total ${total.toFixed(1)}s outside ${MIN_TOTAL}-${MAX_TOTAL}s, scaling scenes by ${k.toFixed(2)}`);
    for (const s of scenes) s.duration *= k;
  }
  for (const s of scenes) s.duration = frames(s.duration) / FPS;
  return scenes;
}

// ---------------------------------------------------------------------------------------------
// Scene geometry: where the subject lands, which corner the wordmark takes
// ---------------------------------------------------------------------------------------------

async function sceneGeometry(scene, clipInfo) {
  if (scene.clip) {
    const info = clipInfo.get(scene.clip);
    if (!info?.width) return null;
    return { iw: info.width, ih: info.height, crop: clipCropRect(info.width, info.height, { width: W, height: H, focus: scene.focus, zoom: scene.zoom }) };
  }
  if (!scene.photo) return null;
  const { width: iw, height: ih } = await photoSize(scene.photo);
  const c = coverCropRect(iw, ih, { width: W * 2, height: H * 2, focus: scene.focus });
  if (!c) return { iw, ih, crop: null };
  return { iw, ih, crop: { ...c, scale: c.scale / 2 } };
}

async function sampleFrame(scene, dir) {
  const w = W / 4, h = H / 4;
  if (scene.clip) {
    const f = parseFocus(scene.focus);
    const fx = typeof f === 'object' ? f.x : 0.5, fy = typeof f === 'object' ? f.y : 0.5;
    const out = path.join(dir, `sample-${scene.index}.png`);
    const z = scene.zoom || 1;
    await runFfmpeg(['-y', '-loglevel', 'error', '-ss', String(r3(scene.clipStart ?? 0)), '-i', scene.clip, '-frames:v', '1',
      '-vf', `scale=${Math.round(w * z)}:${Math.round(h * z)}:force_original_aspect_ratio=increase,crop=${w}:${h}:(iw-${w})*${fx}:(ih-${h})*${fy}`, out], { label: 'sample' });
    return sharp(out).greyscale().raw().toBuffer({ resolveWithObject: true });
  }
  if (scene.photo) return (await loadPhoto(scene.photo, { width: w, height: h, focus: scene.focus })).greyscale().raw().toBuffer({ resolveWithObject: true });
  return null;
}

/** Detail (mean absolute Laplacian) + brightness penalty inside an output-px box of a grey sample. */
function busyness(sample, box = { x: 0, y: 0, w: W, h: H }) {
  const { data, info } = sample;
  const k = info.width / W;
  const x0 = Math.max(1, Math.round(box.x * k)), x1 = Math.min(info.width - 2, Math.round((box.x + box.w) * k));
  const y0 = Math.max(1, Math.round(box.y * k)), y1 = Math.min(info.height - 2, Math.round((box.y + box.h) * k));
  let lap = 0, lum = 0, n = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * info.width + x;
      const v = data[i];
      lap += Math.abs(4 * v - data[i - 1] - data[i + 1] - data[i - info.width] - data[i + info.width]);
      lum += v;
      n++;
    }
  }
  if (!n) return { lap: 0, lum: 0 };
  return { lap: lap / n, lum: lum / n };
}

const overlaps = (a, b) => a && b && a.left < b.x + b.w && a.left + a.width > b.x && a.top < b.y + b.h && a.top + a.height > b.y;

/**
 * One wordmark corner for the whole reel (v5.1: the logo never jumps sides on a cut). body.logo 'left'|'right'
 * forces it. Otherwise the corner that no declared face box touches in any scene; when both are free (or both are
 * hit) the calmer one over all scenes (detail + brightness), left on a tie.
 */
async function pickLogoCorner(body, scenes, faces, dir) {
  if (body?.logo === 'left' || body?.logo === 'right') return body.logo;
  const per = scenes.filter((s) => s.logo);
  if (per.length) log.warn(`renderVideo: per-scene "logo" is ignored; the wordmark keeps one corner for the whole reel (set top-level "logo" to force it)`);
  const hits = { left: 0, right: 0 };
  scenes.forEach((s) => {
    if (overlaps(faces[s.index], LOGO_BOX.left)) hits.left++;
    if (overlaps(faces[s.index], LOGO_BOX.right)) hits.right++;
  });
  if (hits.left !== hits.right) return hits.left < hits.right ? 'left' : 'right';
  let l = 0, r = 0;
  for (const s of scenes) {
    try {
      const sample = await sampleFrame(s, dir);
      if (!sample) continue;
      const score = (b) => { const x = busyness(sample, b); return x.lap + Math.max(0, x.lum - 150) * 0.25; };
      l += score(LOGO_BOX.left);
      r += score(LOGO_BOX.right);
    } catch (err) {
      log.warn(`renderVideo: saliency sample failed for scene ${s.index + 1}: ${err.message.split('\n')[0]}`);
    }
  }
  return r + 1.5 * scenes.length < l ? 'right' : 'left';
}

/**
 * The end card URL: the article itself when the spec names it or its caption links it (a bare blog index URL is
 * upgraded to the article), shown without the scheme, e.g. "dhitiservices.com/blog/<slug>".
 */
export function outroUrl(body) {
  const clean = (u) => String(u).trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '');
  const given = body?.outro_url ? clean(body.outro_url) : '';
  if (given && !/^dhitiservices\.com(\/blog)?$/i.test(given)) return given;
  const m = /dhitiservices\.com\/blog\/([a-z0-9][a-z0-9-]*)/i.exec(String(body?.caption || ''));
  if (m) return `dhitiservices.com/blog/${m[1].toLowerCase()}`;
  return given || 'dhitiservices.com';
}

// ---------------------------------------------------------------------------------------------
// Footage base
// ---------------------------------------------------------------------------------------------

// Push-in presets for stills (zoom z0 -> z1 while drifting; fractions of the spare area).
const STILL_MOVES = [
  { z0: 1.0, z1: 1.07, x0: 0.5, x1: 0.5, y0: 0.5, y1: 0.46 },
  { z0: 1.07, z1: 1.01, x0: 0.62, x1: 0.42, y0: 0.5, y1: 0.5 },
  { z0: 1.02, z1: 1.09, x0: 0.4, x1: 0.56, y0: 0.55, y1: 0.45 },
];

async function prepareStill(src, out, focus) {
  const img = await loadPhoto(src, { width: W * 2, height: H * 2, focus });
  await img.jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toFile(out);
  return out;
}

/** Encodes one base segment (a shot with its hidden tail, or black). */
async function encodeSegment(seg, k, { dir, clipInfo, stills }) {
  const out = path.join(dir, `base-${String(k).padStart(3, '0')}.mp4`);
  const n = frames(seg.end) - frames(seg.start) || 1;
  const args = ['-y', '-loglevel', 'error'];
  if (seg.kind === 'black') {
    args.push('-f', 'lavfi', '-i', `color=c=${BG}:s=${W}x${H}:r=${FPS}`, '-vf', `setsar=1,${TO_YUV}`, '-frames:v', String(n), ...INTERMEDIATE, out);
    await runFfmpeg(args, { label: 'base black' });
    return out;
  }
  const shot = seg.shot;
  const s = shot.src;
  const visible = shot.end - shot.start;
  const p = `(on/${Math.max(1, frames(visible) - 1)})`; // 0..1 over the visible part, keeps going in the tail
  let chain;
  if (s.clip) {
    const f = parseFocus(s.focus);
    const fx = typeof f === 'object' ? f.x : 0.5;
    const fy = typeof f === 'object' ? f.y : 0.5;
    const z0 = shot.punch ? 1.16 : 1.0;
    const z1 = shot.punch ? 1.21 : 1.06;
    const zw = Math.round(W * 2 * s.zoom), zh = Math.round(H * 2 * s.zoom);
    const len = seg.end - seg.start;
    if (seg.loop) args.push('-stream_loop', '-1');
    args.push('-ss', String(r3(seg.in)), '-t', String(r3(len + 0.5)), '-i', s.clip);
    chain = `[0:v]setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709,fps=${FPS},scale=${zw}:${zh}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W * 2}:${H * 2}:(iw-${W * 2})*${fx}:(ih-${H * 2})*${fy},`
      + `zoompan=z='${z0}+${r3(z1 - z0)}*${p}':x='(iw-iw/zoom)*${fx}':y='(ih-ih/zoom)*${fy}':d=1:s=${W}x${H}:fps=${FPS},setsar=1,${DHITI_GRADE},${TO_YUV},trim=end_frame=${n},setpts=PTS-STARTPTS[out]`;
  } else {
    const m = STILL_MOVES[(shot.scene + shot.part) % STILL_MOVES.length];
    const zb = shot.punch ? 1.14 : 1;
    const z = `${r3(m.z0 * zb)}+(${r3((m.z1 - m.z0) * zb)})*${p}`;
    const x = `(iw-iw/zoom)*(${m.x0}+(${r3(m.x1 - m.x0)})*${p})`;
    const y = `(ih-ih/zoom)*(${m.y0}+(${r3(m.y1 - m.y0)})*${p})`;
    args.push('-i', stills.get(s.index));
    chain = `[0:v]zoompan=z='${z}':x='${x}':y='${y}':d=${n}:s=${W}x${H}:fps=${FPS},setsar=1,${DHITI_GRADE},${TO_YUV},trim=end_frame=${n},setpts=PTS-STARTPTS[out]`;
  }
  args.push('-filter_complex', chain, '-map', '[out]', '-frames:v', String(n), ...INTERMEDIATE, out);
  await runFfmpeg(args, { label: `base shot ${shot.scene + 1}.${shot.part + 1}` });
  return out;
}

/** Clip in-points: shots of one scene continue through the clip (the punch-in comes from a later moment). */
function assignInPoints(segs, clipInfo) {
  const cursor = new Map();
  for (const seg of segs) {
    if (seg.kind !== 'shot' || !seg.shot.src.clip) continue;
    const s = seg.shot.src;
    const dur = clipInfo.get(s.clip)?.duration || 0;
    const len = seg.end - seg.start;
    const key = s.clip;
    let start = seg.shot.part === 0 && s.clipStart != null ? s.clipStart : cursor.get(key) ?? s.clipStart ?? 0;
    if (seg.shot.punch) start += 0.25; // skip a beat so the punch-in reads as a cut, not a jump
    seg.loop = false;
    if (dur > 0 && start + len > dur) {
      if (dur >= len + 0.1) start = Math.max(0, dur - len - 0.06);
      else { start = 0; seg.loop = true; }
    }
    seg.in = start;
    cursor.set(key, start + (seg.shot.end - seg.shot.start));
  }
}

// ---------------------------------------------------------------------------------------------
// Thumbnail still, logo build layers
// ---------------------------------------------------------------------------------------------

/** Sharpest frame of a clip window, cropped, graded, as a JPEG data URI. */
async function thumbnailStill(scene, at, clipInfo, dir) {
  const f = parseFocus(scene.focus);
  const fx = typeof f === 'object' ? f.x : 0.5;
  const fy = typeof f === 'object' ? f.y : 0.5;
  const out = path.join(dir, 'thumb.jpg');
  const vf = (w, h) => `scale=${Math.round(w * scene.zoom)}:${Math.round(h * scene.zoom)}:force_original_aspect_ratio=increase:flags=lanczos,crop=${w}:${h}:(iw-${w})*${fx}:(ih-${h})*${fy}`;
  if (scene.clip) {
    const dur = clipInfo.get(scene.clip)?.duration || 0;
    let t = at;
    if (t == null) {
      // Pick the sharpest of a few candidates in the part of the clip the hook uses.
      const a = scene.clipStart ?? 0;
      const b = Math.max(a + 0.2, Math.min(dur - 0.1, a + 3.5));
      let best = { score: -1, t: a + 0.5 };
      for (let i = 0; i < 6; i++) {
        const ti = a + ((b - a) * (i + 0.5)) / 6;
        const png = path.join(dir, `tc-${i}.png`);
        await runFfmpeg(['-y', '-loglevel', 'error', '-ss', String(r3(ti)), '-i', scene.clip, '-frames:v', '1', '-vf', vf(270, 480), png], { label: 'thumb candidate', allowFail: true });
        if (!existsSync(png)) continue;
        const g = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
        const score = busyness(g, { x: 0, y: 200, w: W, h: 1300 }).lap;
        if (score > best.score) best = { score, t: ti };
      }
      t = best.t;
    }
    await runFfmpeg(['-y', '-loglevel', 'error', '-ss', String(r3(Math.min(t, Math.max(0, dur - 0.1)))), '-i', scene.clip, '-frames:v', '1',
      '-vf', `setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709,${vf(W, H)},setsar=1,${DHITI_GRADE.replace(',noise=alls=3:allf=t', '')}`, '-q:v', '2', out], { label: 'thumbnail still' });
  } else if (scene.photo) {
    const tmp = path.join(dir, 'thumb-src.jpg');
    await (await loadPhoto(scene.photo, { width: W, height: H, focus: scene.focus })).jpeg({ quality: 94 }).toFile(tmp);
    await runFfmpeg(['-y', '-loglevel', 'error', '-i', tmp, '-frames:v', '1', '-vf', DHITI_GRADE.replace(',noise=alls=3:allf=t', ''), '-q:v', '2', out], { label: 'thumbnail still' });
  } else return null;
  const buf = await sharp(out).jpeg({ quality: 88, mozjpeg: true }).toBuffer();
  return `data:image/jpeg;base64,${buf.toString('base64')}`;
}

/** Splits the reverse logo (white letters + red leaf) into two layers for the end-card build. */
async function logoLayers(reverseUri) {
  const m = /^data:image\/png;base64,(.*)$/s.exec(reverseUri || '');
  if (!m) return { letters: reverseUri, leaf: '', origin: '25% 55%' };
  const { data, info } = await sharp(Buffer.from(m[1], 'base64')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const letters = Buffer.from(data);
  const leaf = Buffer.from(data);
  let x0 = info.width, y0 = info.height, x1 = 0, y1 = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const red = data[i] > data[i + 1] + 70 && data[i] > data[i + 2] + 70;
    if (red) {
      letters[i + 3] = 0;
      if (data[i + 3] > 40) {
        const x = p % info.width, y = Math.floor(p / info.width);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    } else leaf[i + 3] = 0;
  }
  const png = async (buf) => `data:image/png;base64,${(await sharp(buf, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer()).toString('base64')}`;
  const origin = x1 > x0 ? `${((x0 / info.width) * 100).toFixed(1)}% ${((y1 / info.height) * 100).toFixed(1)}%` : '25% 55%';
  return { letters: await png(letters), leaf: await png(leaf), origin };
}

// ---------------------------------------------------------------------------------------------
// Captions
// ---------------------------------------------------------------------------------------------

/** Every caption chunk (the SRT keeps them all); captionVisibility() decides which are burned in. */
function buildCaptions(body, plan, { speech = null } = {}) {
  let ws = explicitWords(body?.caption_words);
  if (!ws) {
    ws = scriptWords(body);
    if (speech) alignWordTimes(ws, speech, { lead: VO_LEAD });
    else estimateWordTimes(ws, plan);
  }
  return chunkCaptions(ws);
}

const srtTime = (s) => {
  const ms = Math.max(0, Math.round(s * 1000));
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
const toSrt = (chunks) => chunks.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.until)}\n${c.words.map((w) => w.text).join(' ')}\n`).join('\n');

// ---------------------------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------------------------

/**
 * renderVideo(body, {brand, workDir, keepWork}) ->
 *   { mp4, poster (JPEG 1080x1920, the designed thumbnail), posterMime, duration, width, height, fps, transition,
 *     timeline (per scene + outro), beats, srt, voiceover_duration, render_seconds }
 * body (all new fields optional; older specs render in the new style unchanged):
 *   scenes: [{ duration, on_screen_text, eyebrow?, vo_line?, clip|photo, clip_start?, focus?, zoom?, subject?, logo?,
 *              interlude?: { type: 'kinetic'|'counter'|'card'|'highlight'|'wipe', duration? (0.8-2 s), text?, label?,
 *                            value?, unit? (counter), title?, rows?: [{label, status}] (card), example? (card),
 *                            theme?: 'dark'|'light' } }],
 *   thumbnail?: { text?, eyebrow?, scene?, at? } | false,   caption_words?: [{word, start, end}],
 *   captions?: 'auto' (default: burned in only with a voiceover, and only for scenes whose speech is mostly not on
 *              screen already) | true ('always') | false (none; the SRT still has every spoken line),
 *   logo?: 'left'|'right' (one corner for the whole reel; per-scene logo is ignored),
 *   counter interlude count?: true (digits count up; only for a measured quantity, never deadlines or days),
 *   outro_text?, outro_url? (default: the article URL from the caption), outro_vo_line?, voiceover_path?,
 *   music_path?, sfx?: false, auto_interludes?: false
 */
export async function renderVideo(body, { brand, workDir, keepWork = false } = {}) {
  const started = Date.now();
  let voFile = null;
  let voDuration = null;
  if (body?.voiceover_path) {
    if (!fileOk(body.voiceover_path)) throw new Error(`renderVideo: voiceover not found: ${body.voiceover_path}`);
    voFile = path.resolve(String(body.voiceover_path).trim());
    const vi = await probeMedia(voFile);
    if (!vi.hasAudio || !(vi.duration > 0)) throw new Error(`renderVideo: ${voFile} has no readable audio`);
    voDuration = vi.duration;
  }
  let musicFile = null;
  if (body?.music_path) {
    if (fileOk(body.music_path)) musicFile = path.resolve(String(body.music_path).trim());
    else log.warn(`renderVideo: music not found, rendering without: ${body.music_path}`);
  }
  const scenes = planScenes(body, voDuration);
  const plan = planBeats(scenes, body);
  const total = plan.total;
  const nFrames = frames(total);
  const resolved = await resolveBrand(brand);
  const base = workDir ? path.resolve(workDir) : os.tmpdir();
  await fs.mkdir(base, { recursive: true });
  const dir = await fs.mkdtemp(path.join(base, 'reel-'));
  try {
    const clipInfo = new Map();
    for (const s of scenes) if (s.clip && !clipInfo.has(s.clip)) clipInfo.set(s.clip, await probeMedia(s.clip));

    // Faces (declared subject boxes) and the one wordmark corner of the reel.
    const faces = [];
    for (const s of scenes) {
      const g = s.subject ? await sceneGeometry(s, clipInfo) : null;
      if (s.subject && !g?.crop) throw new Error(`renderVideo: scene ${s.index + 1} has "subject" but no explicit focus ({x,y}); the crop must be known to check it`);
      faces[s.index] = g ? subjectInOutput(s.subject, g.crop, g.iw, g.ih) : null;
    }
    const logoCorner = await pickLogoCorner(body, scenes, faces, dir);
    for (const bt of plan.beats) if (bt.droppedRows) log.warn(`renderVideo: scene ${bt.scene + 1} card shows its first 4 rows (${bt.droppedRows} dropped; at most 4 stay readable on a phone)`);

    // Stills for photo shots (2x for a smooth push-in).
    const stills = new Map();
    for (const s of scenes) if (!s.clip && s.photo) stills.set(s.index, await prepareStill(s.photo, path.join(dir, `still-${s.index}.jpg`), s.focus));
    const fallback = scenes.filter((s) => !s.clip && !s.photo);
    if (fallback.length) log.warn(`renderVideo: ${fallback.length} scene(s) have no clip or photo; they show the brand background`);

    // Captions (aligned to the recording when there is one).
    const speech = voFile ? (await speechSegments(voFile, voDuration)) : null;
    const captions = buildCaptions(body, plan, { speech });
    const captionScenes = captionVisibility(captions, body, { voice: Boolean(voFile) });

    // Motion page.
    const thumbBeat = plan.beats.find((b) => b.kind === 'thumb');
    const thumbScene = thumbBeat ? scenes[thumbBeat.scene] : null;
    const thumbStill = thumbScene ? await thumbnailStill(thumbScene, thumbBeat.at, clipInfo, dir) : null;
    const logo = await logoLayers(resolved.logo.reverse);
    const page = buildMotionPage(plan, captions, body, {
      brand: resolved, thumbStill, logoLetters: logo.letters, logoLeaf: logo.leaf, leafOrigin: logo.origin,
      logoCorner, faces, hasThumb: Boolean(thumbBeat), outroUrl: outroUrl(body),
    });
    if (keepWork) await fs.writeFile(path.join(dir, 'motion.html'), page.html);

    // Footage base: segments in parallel, joined losslessly.
    const segs = baseSegments(plan).map((sg) => ({ ...sg, shot: sg.shot ? { ...sg.shot, src: sg.shot.src.clip || sg.shot.src.photo ? sg.shot.src : null } : null }))
      .map((sg) => (sg.kind === 'shot' && !sg.shot.src ? { kind: 'black', start: sg.start, end: sg.end } : sg));
    assignInPoints(segs, clipInfo);
    const t0 = Date.now();
    const parts = await pool(segs, Math.max(1, Math.min(3, os.cpus().length - 1)), (sg, k) => encodeSegment(sg, k, { dir, clipInfo, stills }));
    const list = path.join(dir, 'base.txt');
    await fs.writeFile(list, parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n') + '\n');
    const baseFile = path.join(dir, 'base.mp4');
    await runFfmpeg(['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', baseFile], { label: 'base join' });
    const tBase = (Date.now() - t0) / 1000;

    // Audio.
    if (keepWork) await fs.writeFile(path.join(dir, 'sfx.json'), JSON.stringify(page.sfx));
    const audio = await mixAudio(total, dir, { events: page.sfx, voice: voFile, voiceLead: VO_LEAD, music: musicFile, sfx: body?.sfx !== false });

    // Composite: motion frames stream into the final encode.
    const outFile = path.join(dir, 'reel.mp4');
    const args = ['-y', '-loglevel', 'error', '-i', baseFile, '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', 'pipe:0'];
    if (audio) args.push('-i', audio);
    else args.push('-f', 'lavfi', '-t', String(r3(total)), '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
    args.push('-filter_complex',
      `[0:v]setpts=PTS-STARTPTS,format=yuv444p[b];[1:v]setpts=PTS-STARTPTS,scale=in_range=full:out_color_matrix=bt709:out_range=tv,format=yuva444p[o];[b][o]overlay=0:0:format=yuv444:eof_action=repeat,format=yuv420p[v]`,
      '-map', '[v]', '-map', '2:a', '-frames:v', String(nFrames), ...FINAL, '-t', String(r3(total)), outFile);
    const t1 = Date.now();
    const enc = spawnFfmpegPipe(args, { label: 'final encode' });
    let cap;
    try {
      cap = await captureFrames(page.html, nFrames, (buf) => enc.write(buf));
    } catch (err) {
      enc.kill();
      throw err;
    }
    await enc.end();
    const tMotion = (Date.now() - t1) / 1000;

    const info = await probeMedia(outFile);
    if (info.width !== W || info.height !== H) throw new Error(`renderVideo: unexpected output size ${info.width}x${info.height}`);
    if (Math.abs(info.duration - total) > 0.25) throw new Error(`renderVideo: output is ${info.duration.toFixed(2)}s, expected ${total.toFixed(2)}s (composite stopped early)`);

    // Timeline (output seconds) for review sheets and the item meta.
    const timeline = plan.sceneSpans.map((sp) => {
      const s = scenes[sp.scene];
      return { scene: sp.scene + 1, start: r3(sp.start), duration: r3(sp.end - sp.start), text: plainText(s.text), source: s.clip ? 'clip' : s.photo ? 'photo' : 'fallback', logo: logoCorner };
    });
    const outro = plan.beats.find((b) => b.kind === 'outro');
    timeline.push({ scene: 'outro', start: r3(outro.start), duration: r3(outro.end - outro.start) });
    const beats = plan.beats.map((b) => ({ kind: b.kind, ...(b.type ? { type: b.type } : {}), scene: typeof b.scene === 'number' ? b.scene + 1 : undefined, start: r3(b.start), end: r3(b.end) }));

    // Poster: the designed thumbnail (the frame the platforms show as the cover).
    const posterPng = path.join(dir, 'poster.png');
    const posterAt = thumbBeat ? THUMB / 2 : Math.min(1.2, timeline[0].duration - 0.3);
    await runFfmpeg(['-y', '-loglevel', 'error', '-ss', String(r3(posterAt)), '-i', outFile, '-frames:v', '1', '-update', '1', posterPng], { label: 'poster' });
    const poster = await sharp(posterPng).jpeg({ quality: 88, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer();
    const mp4 = await fs.readFile(outFile);
    const secs = (Date.now() - started) / 1000;
    log(`renderVideo: ${scenes.length} scenes, ${plan.shots.length} shots, ${plan.beats.filter((b) => b.kind === 'interlude' || b.kind === 'wipe').length} interludes, ${info.duration.toFixed(2)}s, ${(mp4.length / 1e6).toFixed(1)} MB${voFile ? `, voiceover ${voDuration.toFixed(2)}s` : ''}; base ${tBase.toFixed(0)}s, motion+encode ${tMotion.toFixed(0)}s (${cap.unique}/${cap.total} frames drawn), total ${secs.toFixed(0)}s`);
    return {
      mp4, poster, posterMime: 'image/jpeg', duration: r3(info.duration), width: W, height: H, fps: FPS, transition: 'v5-cuts',
      timeline, beats, srt: toSrt(captions), captions: captions.length, captions_shown: captions.filter((c) => c.show).length, caption_scenes: captionScenes, logo: logoCorner, voiceover_duration: voDuration ? r3(voDuration) : null,
      render_seconds: r3(secs), work_dir: keepWork ? dir : undefined,
    };
  } finally {
    if (!keepWork) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
