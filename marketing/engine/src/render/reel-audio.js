// Reel sound: procedural SFX made with ffmpeg's own signal generators (filtered noise sweeps and short tones; no
// AI, no samples, no licence), the owner's voiceover at -14 LUFS, and an optional owner-licensed music bed ducked
// under the voice (about -28 LUFS under speech, louder in the gaps, so it swells at the hook and the end card).
import path from 'node:path';
import { runFfmpeg } from './ffmpeg.js';

const r3 = (n) => Math.round(n * 1000) / 1000;

// Each recipe is a lavfi graph that ends in [out]; `peak` is the target peak level (dBFS) of one hit.
// Levels are kept low on purpose (brief: subtle, about -30 LUFS overall).
const RECIPES = {
  whoosh: {
    peak: -21,
    graph: 'anoisesrc=d=0.62:c=pink:r=48000:a=0.8:seed=11,bandpass=f=650:width_type=q:w=0.8,afade=t=in:d=0.40:curve=qsin,afade=t=out:st=0.40:d=0.22:curve=exp[a];'
      + 'anoisesrc=d=0.62:c=white:r=48000:a=0.4:seed=12,bandpass=f=3000:width_type=q:w=1.1,afade=t=in:d=0.44:curve=exp,afade=t=out:st=0.44:d=0.18[b];'
      + '[a][b]amix=inputs=2:normalize=0,highpass=f=120[out]',
  },
  swish: {
    peak: -27,
    graph: 'anoisesrc=d=0.34:c=white:r=48000:a=0.5:seed=5,highpass=f=2400,lowpass=f=9000,afade=t=in:d=0.12:curve=exp,afade=t=out:st=0.12:d=0.22:curve=exp[out]',
  },
  pop: {
    peak: -25,
    graph: "aevalsrc='0.8*sin(2*PI*(520*t+2400*(1-exp(-t*30))/30))*exp(-t*38)':d=0.16:s=48000,highpass=f=200[out]",
  },
  tick: {
    peak: -27,
    graph: "aevalsrc='0.7*sin(2*PI*1900*t)*exp(-t*95)+0.3*sin(2*PI*3800*t)*exp(-t*140)':d=0.08:s=48000[out]",
  },
  impact: {
    peak: -19,
    graph: "aevalsrc='0.9*sin(2*PI*(48*t+60*(1-exp(-t*14))/14))*exp(-t*7)':d=0.75:s=48000[a];"
      + 'anoisesrc=d=0.75:c=brown:r=48000:a=0.6:seed=3,lowpass=f=700,afade=t=out:st=0.0:d=0.35:curve=exp[b];[a][b]amix=inputs=2:normalize=0[out]',
  },
  riser: {
    peak: -24,
    graph: "aevalsrc='0.35*sin(2*PI*(180*t+260*t*t))*pow(t/1.0,2)':d=1.0:s=48000[a];"
      + 'anoisesrc=d=1.0:c=white:r=48000:a=0.5:seed=9,highpass=f=1800,afade=t=in:d=0.95:curve=exp,afade=t=out:st=0.95:d=0.05[b];[a][b]amix=inputs=2:normalize=0[out]',
  },
};

/** Generates each SFX used by `events` into dir; returns Map(kind -> {file, gainDb}). */
async function makeSfx(kinds, dir) {
  const out = new Map();
  for (const kind of kinds) {
    const rec = RECIPES[kind];
    if (!rec) continue;
    const file = path.join(dir, `sfx-${kind}.wav`);
    await runFfmpeg(['-y', '-loglevel', 'error', '-filter_complex', rec.graph, '-map', '[out]', '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', file], { label: `sfx ${kind}` });
    const { stderr } = await runFfmpeg(['-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { label: `sfx ${kind} level`, allowFail: true });
    const m = /max_volume:\s*(-?[\d.]+) dB/.exec(stderr);
    const max = m ? Number(m[1]) : -6;
    out.set(kind, { file, gainDb: r3(rec.peak - max) });
  }
  return out;
}

/** Speech segments of a recording [{start, end}] from ffmpeg silencedetect. */
export async function speechSegments(file, duration) {
  const { stderr } = await runFfmpeg(['-i', file, '-af', 'silencedetect=noise=-36dB:d=0.16', '-f', 'null', '-'], { label: 'silencedetect', allowFail: true });
  const sil = [];
  let open = null;
  for (const line of stderr.split('\n')) {
    let m = /silence_start:\s*(-?[\d.]+)/.exec(line);
    if (m) open = Math.max(0, Number(m[1]));
    m = /silence_end:\s*([\d.]+)/.exec(line);
    if (m && open !== null) {
      sil.push({ start: open, end: Number(m[1]) });
      open = null;
    }
  }
  if (open !== null) sil.push({ start: open, end: duration });
  const speech = [];
  let t = 0;
  for (const s of sil) {
    if (s.start > t + 0.02) speech.push({ start: t, end: s.start });
    t = Math.max(t, s.end);
  }
  if (duration > t + 0.02) speech.push({ start: t, end: duration });
  return speech;
}

/**
 * Mixes the reel's audio into a 48 kHz stereo WAV of exactly `total` seconds.
 * opts: {events:[{kind,t}], voice?: file, voiceLead, music?: file, sfx: bool}. Returns the file, or null when the
 * reel has no sound at all (the encoder then adds a silent track).
 */
export async function mixAudio(total, dir, { events = [], voice = null, voiceLead = 0.35, music = null, sfx = true } = {}) {
  const evs = sfx ? events.filter((e) => RECIPES[e.kind] && e.t > -0.5 && e.t < total - 0.05) : [];
  if (!voice && !music && !evs.length) return null;
  const kinds = [...new Set(evs.map((e) => e.kind))];
  const lib = await makeSfx(kinds, dir);
  const args = ['-y', '-loglevel', 'error'];
  const chains = [];
  const bus = [];
  let idx = 0;
  // One input per hit (asplit into differently delayed branches can stall amix).
  evs.sort((a, b) => a.t - b.t).forEach((e, i) => {
    const sfxFile = lib.get(e.kind);
    args.push('-i', sfxFile.file);
    const skip = e.t < 0 ? r3(-e.t) : 0;
    const ms = Math.max(0, Math.round(e.t * 1000));
    chains.push(`[${idx}:a]aformat=sample_rates=48000:channel_layouts=mono,volume=${sfxFile.gainDb}dB,atrim=start=${skip},asetpts=PTS-STARTPTS,adelay=${ms}:all=1[e${i}]`);
    bus.push(`[e${i}]`);
    idx++;
  });
  const mixIn = [];
  if (bus.length) {
    chains.push(`${bus.join('')}amix=inputs=${bus.length}:normalize=0:duration=longest,pan=stereo|c0=c0|c1=c0,apad,atrim=0:${r3(total)}[sfx]`);
    mixIn.push('[sfx]');
  }
  let voiceIdx = null;
  if (voice) {
    args.push('-i', voice);
    voiceIdx = idx++;
    chains.push(`[${voiceIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,adelay=${Math.round(voiceLead * 1000)}:all=1,apad,atrim=0:${r3(total)}${music ? ',asplit=2[vo][vkey]' : '[vo]'}`);
    mixIn.unshift('[vo]');
  }
  if (music) {
    args.push('-stream_loop', '-1', '-i', music);
    const mi = idx++;
    chains.push(`[${mi}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${r3(total)},asetpts=PTS-STARTPTS,loudnorm=I=-20:TP=-3:LRA=9,aresample=48000,afade=t=in:d=0.4,afade=t=out:st=${r3(Math.max(0, total - 1.4))}:d=1.4[mus0]`);
    if (voice) chains.push('[mus0][vkey]sidechaincompress=threshold=0.025:ratio=10:attack=25:release=420:makeup=1[mus]');
    else chains.push('[mus0]volume=-4dB[mus]');
    mixIn.push('[mus]');
  }
  // (No [vkey] branch without music: an unused sink branch makes the ffmpeg CLI abort, "best_input >= 0".)
  const out = path.join(dir, 'mix.wav');
  chains.push(`${mixIn.join('')}${mixIn.length > 1 ? `amix=inputs=${mixIn.length}:normalize=0:duration=first,` : ''}alimiter=limit=0.89:level=disabled,aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=0:${r3(total)}[mix]`);
  args.push('-filter_complex', chains.join(';'), '-map', '[mix]', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', out);
  await runFfmpeg(args, { label: 'audio mix' });
  return out;
}
