// Film-style reel renderer ("style": "film" in a video spec): a launch-film look built from kinetic type, clean UI
// cards on the warm Dhiti gradient, glass cards over one to three short footage moments, a logo reveal and a dark end
// card, with an original procedural music bed and UI SFX (film-audio.js). Same output contract as renderVideo:
// 1080x1920, 30 fps, H.264 High yuv420p CRF 23 preset medium, +faststart, AAC 128k.
//
//   renderFilm(body, {brand, workDir, keepWork}) -> { mp4, poster, posterMime, duration, width, height, fps,
//     transition, timeline, beats, srt, voiceover_duration, audio, font, render_seconds }
//
// Pipeline: planFilm (durations; re-timed to the owner's voiceover by vo_line words) -> buildFilm (one HTML page,
// every scene a layer, keyframe tracks) -> footage frames extracted with ffmpeg (served to the page) -> Chromium
// seeks each frame deterministically (identical frames captured once, several pages in parallel) -> PNG frames
// stream into one final ffmpeg encode with the mixed audio.
// Fonts: SF Pro Display (licensed; never committed). Looked up in FILM_FONT_DIR, templates/fonts/private/ (gitignored)
// and marketing/dashboard/public/fonts/ (gitignored); without them the film falls back to the bundled Inter and says so.
import fs from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { config } from '../config.js';
import { log } from '../log.js';
import { resolveBrand, getBrowser, parseFocus } from './browser.js';
import { runFfmpeg, probeMedia, spawnFfmpegPipe } from './ffmpeg.js';
import { planFilm, buildFilm, sceneText, FILM_FPS as FPS, FILM_W as W, FILM_H as H } from './film-scenes.js';
import { composeFilmAudio, mixFilmAudio } from './film-audio.js';
import { outroUrl } from './video.js';

const r3 = (n) => Math.round(n * 1000) / 1000;
const FINAL = [
  '-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
  '-r', String(FPS), '-g', String(FPS * 2), '-keyint_min', String(FPS),
  '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
  '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
  '-movflags', '+faststart', '-metadata', 'title=Dhiti Services', '-metadata', 'comment=www.dhitiservices.com',
];
// A light, airy grade for footage under glass (warm, slightly lifted, a touch of contrast).
const FILM_GRADE = "eq=saturation=0.96:contrast=1.03:brightness=0.01,colorbalance=rs=0.02:bs=-0.025:rm=0.02:bm=-0.02:rh=0.015:bh=-0.02";

const FONT_FILES = { 400: 'SF-Pro-Display-Regular.otf', 500: 'SF-Pro-Display-Medium.otf', 600: 'SF-Pro-Display-Bold.otf', 700: 'SF-Pro-Display-Bold.otf' };

/** The SF Pro Display directory, or null (licensed fonts live only in gitignored folders). */
export function filmFontDir() {
  const dirs = [process.env.FILM_FONT_DIR, path.join(config.templatesDir, 'fonts', 'private'), path.join(config.engineRoot, '..', 'dashboard', 'public', 'fonts')].filter(Boolean);
  return dirs.find((d) => existsSync(path.join(d, FONT_FILES[400])) && existsSync(path.join(d, FONT_FILES[500]))) || null;
}

function fontCss() {
  const dir = filmFontDir();
  if (dir) {
    const faces = Object.entries(FONT_FILES).map(([w, f]) => {
      const p = path.join(dir, f);
      if (!existsSync(p)) return '';
      return `@font-face{font-family:'DhitiSF';src:url(data:font/otf;base64,${readFileSync(p).toString('base64')}) format('opentype');font-weight:${w};font-style:normal;font-display:block;}`;
    }).join('');
    return { css: `<style>${faces}</style>`, family: "'DhitiSF', 'SF Pro Display', system-ui, sans-serif", font: 'SF Pro Display', dir };
  }
  log.warn('film: SF Pro Display not found (set FILM_FONT_DIR or copy the .otf files to templates/fonts/private/); using Inter');
  const inter = path.join(config.templatesDir, 'fonts', 'InterVariable.woff2');
  const face = existsSync(inter) ? `@font-face{font-family:'DhitiInter';src:url(data:font/woff2;base64,${readFileSync(inter).toString('base64')}) format('woff2');font-weight:100 900;}` : '';
  return { css: `<style>${face}</style>`, family: "'DhitiInter', system-ui, sans-serif", font: 'Inter (fallback)', dir: null };
}

/** Splits the colour logo into letters (ink and white) and the red leaf, with the leaf's transform origin. */
async function logoParts(colorUri) {
  const m = /^data:image\/png;base64,(.*)$/s.exec(colorUri || '');
  if (!m) throw new Error('film: brand logo missing');
  const src = sharp(Buffer.from(m[1], 'base64')).ensureAlpha();
  const { data, info } = await src.raw().toBuffer({ resolveWithObject: true });
  const letters = Buffer.from(data), white = Buffer.from(data), leaf = Buffer.from(data), rev = Buffer.from(data);
  let x0 = info.width, y0 = info.height, x1 = 0, y1 = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const red = data[i] > data[i + 1] + 70 && data[i] > data[i + 2] + 70;
    if (red) {
      letters[i + 3] = 0; white[i + 3] = 0;
      if (data[i + 3] > 40) { const x = p % info.width, y = Math.floor(p / info.width); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    } else {
      leaf[i + 3] = 0;
      white[i] = white[i + 1] = white[i + 2] = 255;
      rev[i] = rev[i + 1] = rev[i + 2] = 255;
    }
  }
  const png = async (buf) => `data:image/png;base64,${(await sharp(buf, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer()).toString('base64')}`;
  const leafOrigin = x1 > x0 ? `${(((x0 + x1) / 2 / info.width) * 100).toFixed(1)}% ${(((y0 + y1) / 2 / info.height) * 100).toFixed(1)}%` : '20% 60%';
  return { letters: await png(letters), lettersWhite: await png(white), leaf: await png(leaf), reverse: await png(rev), color: colorUri, leafOrigin, w: info.width, h: info.height };
}

/** A tileable grain texture (deterministic noise), as a PNG data URI. */
async function grainTile() {
  const n = 256;
  const px = Buffer.alloc(n * n);
  let a = 0x9e3779b9;
  for (let i = 0; i < px.length; i++) {
    a ^= a << 13; a ^= a >>> 17; a ^= a << 5;
    px[i] = 128 + (((a >>> 0) % 97) - 48);
  }
  const buf = await sharp(px, { raw: { width: n, height: n, channels: 1 } }).png().toBuffer();
  return `data:image/png;base64,${buf.toString('base64')}`;
}

/** Extracts the frames a footage moment needs (cover crop at focus/zoom, light grade) as JPEGs. Returns n. */
async function extractFootage(scene, foot, dir) {
  const out = path.join(dir, `foot-${foot.id}`);
  await fs.mkdir(out, { recursive: true });
  const info = await probeMedia(scene.clip);
  const f = parseFocus(scene.focus);
  const fx = typeof f === 'object' ? f.x : 0.5;
  const fy = typeof f === 'object' ? f.y : 0.5;
  const z = Math.min(3, Math.max(1, Number(scene.zoom) || 1));
  const need = Math.ceil(foot.dur * FPS) + 2;
  let start = Math.max(0, Number(scene.clip_start) || 0);
  const loop = info.duration > 0 && start + need / FPS > info.duration - 0.05;
  if (loop && info.duration > need / FPS + 0.1) start = Math.max(0, info.duration - need / FPS - 0.1);
  const args = ['-y', '-loglevel', 'error'];
  if (loop && info.duration <= need / FPS + 0.1) {
    args.push('-stream_loop', '-1');
    log.warn(`film: clip ${path.basename(scene.clip)} is shorter than its moment (${info.duration.toFixed(2)}s < ${(need / FPS).toFixed(2)}s); it loops`);
  }
  args.push('-ss', String(r3(start)), '-i', scene.clip,
    '-vf', `setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709,fps=${FPS},scale=${Math.round(W * z)}:${Math.round(H * z)}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H}:(iw-${W})*${fx}:(ih-${H})*${fy},${FILM_GRADE},format=yuvj420p`,
    '-frames:v', String(need), '-q:v', '3', path.join(out, '%04d.jpg'));
  await runFfmpeg(args, { label: `film footage ${path.basename(scene.clip)}` });
  const files = (await fs.readdir(out)).filter((x) => x.endsWith('.jpg'));
  if (!files.length) throw new Error(`film: no frames extracted from ${scene.clip}`);
  return { dir: out, n: files.length };
}

async function openFilmPage(html, dir) {
  const browser = await getBrowser();
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, colorScheme: 'light' });
  await context.route('http://film.local/**', async (route) => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/+/, '');
    if (rel === 'film.html') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
    const file = path.join(dir, rel);
    if (!file.startsWith(dir) || !existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, contentType: 'image/jpeg', body: await fs.readFile(file) });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(120_000);
  await page.goto('http://film.local/film.html', { waitUntil: 'load', timeout: 120_000 });
  await page.evaluate(() => document.fonts.ready);
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family} ${f.weight}`));
  const fit = await page.evaluate(() => window.__fit());
  await page.evaluate(() => window.__place());
  const layout = await page.evaluate(() => window.__layoutReport());
  const built = await page.evaluate(() => window.__build());
  const cdp = await context.newCDPSession(page);
  return { context, page, cdp, fit, layout, built, fonts };
}

/** Captures every frame (identical frames once) and hands PNG buffers, in order, to write(). */
async function captureFilm(html, dir, nFrames, write, { workers = Math.max(1, Math.min(4, os.cpus().length - 1)) } = {}) {
  const pages = [];
  try {
    pages.push(await openFilmPage(html, dir));
    const first = pages[0];
    if (first.built.missing) log.warn(`film: ${first.built.missing} animated element(s) not found in the page`);
    const keys = await first.page.evaluate(({ n, fps }) => { const out = []; for (let f = 0; f < n; f++) out.push(window.__key(f / fps)); return out; }, { n: nFrames, fps: FPS });
    const uniq = [];
    for (let f = 0; f < nFrames; f++) if (f === 0 || keys[f] !== keys[f - 1]) uniq.push(f);
    for (let i = 1; i < workers; i++) pages.push(await openFilmPage(html, dir));
    const results = new Map();
    const waiters = new Map();
    let next = 0, written = -1, failed = null, gate = null;
    const AHEAD = 40;
    const worker = async (p) => {
      while (!failed) {
        const k = next++;
        if (k >= uniq.length) return;
        const f = uniq[k];
        while (f - written > AHEAD && !failed) await new Promise((r) => { gate = gate || []; gate.push(r); });
        await p.page.evaluate((t) => window.__seek(t), f / FPS);
        const shot = await p.cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 94, optimizeForSpeed: true, captureBeyondViewport: false });
        results.set(f, Buffer.from(shot.data, 'base64'));
        waiters.get(f)?.();
      }
    };
    const runners = pages.map((p) => worker(p).catch((e) => { failed = failed || e; for (const w of waiters.values()) w(); if (gate) { const g = gate; gate = null; g.forEach((r) => r()); } }));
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
    return { unique: uniq.length, total: nFrames, fit: first.fit, layout: first.layout, fonts: first.fonts };
  } finally {
    await Promise.all(pages.map((p) => p.context.close().catch(() => {})));
  }
}

/** Simple SRT: each scene's vo_line spread over its span (the voice starts at 0.35 s). */
function filmSrt(plan, body) {
  const t = (s) => { const ms = Math.max(0, Math.round(s * 1000)); const p = (n, w = 2) => String(n).padStart(w, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
  const rows = [...plan.scenes.map((s) => ({ a: Math.max(0.35, s.a), b: s.b, text: s.vo_line })), { a: plan.end.a, b: plan.end.b, text: body?.outro_vo_line }].filter((r) => String(r.text || '').trim());
  return rows.map((r, i) => `${i + 1}\n${t(r.a)} --> ${t(r.b - 0.05)}\n${String(r.text).trim()}\n`).join('\n');
}

/** Spec checks that keep the film on brand (warnings, never silent). */
export function filmWarnings(body) {
  const out = [];
  const scenes = Array.isArray(body?.scenes) ? body.scenes : [];
  const foot = scenes.filter((s) => s?.type === 'glass');
  if (foot.length > 3) out.push(`${foot.length} footage moments; the film style uses 1 to 3`);
  for (const s of foot) if (Number(s.duration) > 4) out.push(`a footage moment lasts ${s.duration}s; keep each to 4 s or less`);
  const joined = [...scenes.map((s) => s?.vo_line).filter(Boolean), body?.outro_vo_line].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  const script = String(body?.voiceover_script || '').replace(/\s+/g, ' ').trim();
  if (script && joined && script !== joined) out.push('voiceover_script is not exactly the vo_lines + outro_vo_line joined in order');
  return out;
}

/** Page + footage frames for a planned film. Returns {built, html, font}. */
async function prepareFilm(body, plan, brand, dir) {
  const resolved = await resolveBrand(brand);
  const logo = await logoParts(resolved.logo.color);
  const font = fontCss();
  const assets = {
    css: readFileSync(path.join(config.templatesDir, 'film', 'film.css'), 'utf8'),
    runtime: readFileSync(path.join(config.templatesDir, 'film', 'film-runtime.js'), 'utf8'),
    fontCss: font.css, fontFamily: font.family, logo, grain: await grainTile(),
    url: outroUrl(body), outroText: body?.outro_text || 'Read the full guide',
  };
  const built = buildFilm(plan, body, assets);
  for (const f of built.footage) {
    const scene = plan.scenes[f.scene];
    if (!scene.clip || !existsSync(path.resolve(String(scene.clip)))) throw new Error(`renderFilm: scene ${f.scene + 1} (glass) needs a local clip; got ${scene.clip ?? 'none'}`);
    const x = await extractFootage({ ...scene, clip: path.resolve(String(scene.clip)) }, f, dir);
    built.data.foot.push({ id: f.id, a: f.a, n: x.n, base: `http://film.local/foot-${f.id}/`, ext: '.jpg' });
  }
  const html = built.page.replace('__DATA__', JSON.stringify(built.data).replace(/</g, '\\u003c'));
  return { built, html, font };
}

/** Review aid: renders single frames at the given times (s) to PNG files in outDir. Returns the file paths. */
export async function renderFilmStills(body, times, { brand, outDir, workDir } = {}) {
  const plan = planFilm(body, null);
  await fs.mkdir(outDir, { recursive: true });
  const dir = await fs.mkdtemp(path.join(workDir || os.tmpdir(), 'film-stills-'));
  try {
    const { html } = await prepareFilm(body, plan, brand, dir);
    const p = await openFilmPage(html, dir);
    const files = [];
    try {
      for (const t of times) {
        await p.page.evaluate((x) => window.__seek(x), t);
        const shot = await p.cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        const f = path.join(outDir, `still-${t.toFixed(2).padStart(5, '0')}.png`);
        await fs.writeFile(f, Buffer.from(shot.data, 'base64'));
        files.push(f);
      }
    } finally {
      await p.context.close().catch(() => {});
    }
    return { files, total: plan.total, fit: p.fit, layout: p.layout };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function renderFilm(body, { brand, workDir, keepWork = false } = {}) {
  const started = Date.now();
  let voFile = null, voDuration = null;
  if (body?.voiceover_path) {
    voFile = path.resolve(String(body.voiceover_path).trim());
    if (!existsSync(voFile)) throw new Error(`renderFilm: voiceover not found: ${voFile}`);
    const vi = await probeMedia(voFile);
    if (!vi.hasAudio || !(vi.duration > 0)) throw new Error(`renderFilm: ${voFile} has no readable audio`);
    voDuration = vi.duration;
  }
  for (const w of filmWarnings(body)) log.warn(`film: ${w}`);
  const plan = planFilm(body, voDuration);
  const total = plan.total;
  const nFrames = Math.round(total * FPS);
  const base = workDir ? path.resolve(workDir) : os.tmpdir();
  await fs.mkdir(base, { recursive: true });
  const dir = await fs.mkdtemp(path.join(base, 'film-'));
  try {
    const { built, html, font } = await prepareFilm(body, plan, brand, dir);
    if (keepWork) await fs.writeFile(path.join(dir, 'film.html'), html);

    // audio
    const music = body?.music !== false;
    const stems = await composeFilmAudio({ total, cues: built.cues, events: body?.sfx === false ? [] : built.sfx, bpm: Number(body?.music?.bpm) || 104, key: body?.music?.key || 'D', dir, music });
    const audio = await mixFilmAudio({ music: stems.music || null, sfx: stems.sfx, voice: voFile, total, dir, target: -16 });

    // frames -> final encode
    const outFile = path.join(dir, 'reel.mp4');
    const args = ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', 'pipe:0'];
    if (audio) args.push('-i', audio.file);
    else args.push('-f', 'lavfi', '-t', String(r3(total)), '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
    args.push('-filter_complex', '[0:v]setpts=PTS-STARTPTS,scale=in_color_matrix=bt601:in_range=full:out_color_matrix=bt709:out_range=tv,format=yuv420p[v]', '-map', '[v]', '-map', '1:a', '-frames:v', String(nFrames), ...FINAL, '-t', String(r3(total)), outFile);
    const t1 = Date.now();
    const enc = spawnFfmpegPipe(args, { label: 'film encode' });
    let cap;
    try {
      cap = await captureFilm(html, dir, nFrames, (buf) => enc.write(buf));
    } catch (err) {
      enc.kill?.();
      throw err;
    }
    await enc.end();
    const tCap = (Date.now() - t1) / 1000;
    if (cap.fit.length) log(`film: text set smaller to fit: ${cap.fit.map((x) => `${x.id} ${x.from}->${x.to}px`).join(', ')}`);
    if (cap.layout.length) log.warn(`film: text outside the safe area: ${JSON.stringify(cap.layout)}`);
    const info = await probeMedia(outFile);
    if (info.width !== W || info.height !== H) throw new Error(`renderFilm: unexpected output size ${info.width}x${info.height}`);
    if (Math.abs(info.duration - total) > 0.25) throw new Error(`renderFilm: output is ${info.duration.toFixed(2)}s, expected ${total.toFixed(2)}s`);

    const timeline = plan.scenes.map((s) => ({ scene: s.index + 1, type: s.type, start: r3(s.a), duration: r3(s.dur), text: sceneText(s), source: s.type === 'glass' ? 'clip' : 'motion' }));
    timeline.push({ scene: 'outro', start: r3(plan.end.a), duration: r3(plan.end.dur) });
    const beats = [...plan.scenes, plan.end].map((s) => ({ kind: s.type, scene: s.index + 1, start: r3(s.a), end: r3(s.b) }));
    const posterPng = path.join(dir, 'poster.png');
    await runFfmpeg(['-y', '-loglevel', 'error', '-ss', '0.1', '-i', outFile, '-frames:v', '1', '-update', '1', posterPng], { label: 'poster' });
    const poster = await sharp(posterPng).jpeg({ quality: 88, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer();
    const mp4 = await fs.readFile(outFile);
    const secs = (Date.now() - started) / 1000;
    log(`renderFilm: ${plan.scenes.length} scenes + end card, ${info.duration.toFixed(2)}s, ${(mp4.length / 1e6).toFixed(1)} MB, ${cap.unique}/${cap.total} frames drawn in ${tCap.toFixed(0)}s, audio ${audio?.stats?.lufs} LUFS${voFile ? `, voiceover ${voDuration.toFixed(2)}s` : ''}, font ${font.font}; total ${secs.toFixed(0)}s`);
    return {
      mp4, poster, posterMime: 'image/jpeg', duration: r3(info.duration), width: W, height: H, fps: FPS, transition: 'film',
      timeline, beats, srt: filmSrt(plan, body), voiceover_duration: voDuration ? r3(voDuration) : null,
      audio: audio?.stats ?? null, font: font.font, layout_warnings: cap.layout, render_seconds: r3(secs), work_dir: keepWork ? dir : undefined,
    };
  } finally {
    if (!keepWork) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
