// ffmpeg helpers shared by the reel renderer (no shell; bundled ffmpeg-static unless FFMPEG_PATH is set).
import { spawn } from 'node:child_process';
import ffmpegStatic from 'ffmpeg-static';

export const FFMPEG_PATH = process.env.FFMPEG_PATH || ffmpegStatic;

// ---------------------------------------------------------------------------------------------
// ffmpeg helpers
// ---------------------------------------------------------------------------------------------

/** Runs ffmpeg with args (no shell). Resolves {stderr}; rejects with the stderr tail on failure. */
export function runFfmpeg(args, { label = 'ffmpeg', timeoutMs = 10 * 60_000, allowFail = false } = {}) {
  if (!FFMPEG_PATH) return Promise.reject(new Error('ffmpeg binary not found (ffmpeg-static missing and FFMPEG_PATH unset)'));
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG_PATH, ['-hide_banner', '-nostdin', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => {
      err += d;
      if (err.length > 64_000) err = err.slice(-32_000);
    });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`${label}: could not start ffmpeg: ${e.message}`));
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0 || allowFail) resolve({ code, stderr: err });
      else reject(new Error(`${label} failed (${signal || `exit ${code}`}): ${err.trim().split('\n').slice(-12).join('\n')}`));
    });
  });
}

/** Minimal probe from `ffmpeg -i` output: {duration, width, height, fps, codec, pixFmt}. */
export async function probeMedia(file) {
  const { stderr } = await runFfmpeg(['-i', file], { label: 'probe', allowFail: true, timeoutMs: 60_000 });
  const d = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  const v = /Stream #\S+.*?Video:\s*(\w+)[^,]*,\s*([\w]+)(?:\([^)]*\))?[^,]*,\s*(\d{2,5})x(\d{2,5})/.exec(stderr);
  const f = /,\s*([\d.]+)\s*fps/.exec(stderr);
  return {
    duration: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0,
    codec: v?.[1] || '',
    pixFmt: v?.[2] || '',
    width: v ? +v[3] : 0,
    height: v ? +v[4] : 0,
    fps: f ? +f[1] : 0,
    hasAudio: /Stream #\S+.*?Audio:/.test(stderr),
  };
}

/**
 * Starts ffmpeg with a writable stdin (for piped frames). Returns {write(buf), end(): Promise<{stderr}>}.
 * write() resolves when the pipe can take more (back-pressure).
 */
export function spawnFfmpegPipe(args, { label = 'ffmpeg', timeoutMs = 20 * 60_000 } = {}) {
  if (!FFMPEG_PATH) throw new Error('ffmpeg binary not found (ffmpeg-static missing and FFMPEG_PATH unset)');
  const child = spawn(FFMPEG_PATH, ['-hide_banner', '-nostdin', ...args.filter((a) => a !== '-nostdin')], { stdio: ['pipe', 'ignore', 'pipe'] });
  let err = '';
  let exited = null;
  child.stderr.on('data', (d) => {
    err += d;
    if (err.length > 64_000) err = err.slice(-32_000);
  });
  const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
  const done = new Promise((resolve, reject) => {
    child.on('error', (e) => reject(new Error(`${label}: could not start ffmpeg: ${e.message}`)));
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      exited = code ?? signal;
      if (code === 0) resolve({ stderr: err });
      else reject(new Error(`${label} failed (${signal || `exit ${code}`}): ${err.trim().split('\n').slice(-12).join('\n')}`));
    });
  });
  child.stdin.on('error', () => {}); // EPIPE surfaces through `done`
  return {
    write(buf) {
      if (exited !== null) return Promise.reject(new Error(`${label}: ffmpeg exited early: ${err.trim().split('\n').slice(-6).join('\n')}`));
      return child.stdin.write(buf) ? Promise.resolve() : new Promise((r) => child.stdin.once('drain', r));
    },
    end() {
      child.stdin.end();
      return done;
    },
    kill() { child.kill('SIGKILL'); done.catch(() => {}); },
  };
}
