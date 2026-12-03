import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { m as motion, AnimatePresence } from "framer-motion";
import { Download, Mic, Clock3, FileAudio, AlertTriangle, VolumeX, X, Library, Maximize2, ChevronDown } from "lucide-react";
import { useData } from "../../lib/store.jsx";
import { assetsFor, captionOf, voiceoverChip, voiceoverState } from "../../lib/model.js";
import { downloadPath, downloadName } from "../../lib/media.js";
import { relative, seconds, bytes } from "../../lib/format.js";
import { SignedVideo } from "../Media.jsx";
import { WavePlayer } from "../Wave.jsx";
import { Sheet } from "../Sheet.jsx";
import { checkFile, mediaDuration, AUDIO_ACCEPT_ATTR } from "../../lib/files.js";
import { Button, IconButton, CopyButton, EmptyState, Chip, cx } from "../ui.jsx";
import { MetaSection, MetaRow, CaptionBox, Hashtags, useAutoPost, AutoPostNote } from "./Meta.jsx";

export function videoAssets(assets, item) {
  const list = assetsFor(assets, item.id);
  return { video: list.find((a) => a.kind === "video"), poster: list.find((a) => a.kind === "video_poster") };
}

/** Header "Add voice" button and the U key ask the studio to open its picker (or show what is staged). */
export const VO_UPLOAD_EVENT = "dhiti:voiceover-upload";
export const requestVoiceoverUpload = () => window.dispatchEvent(new CustomEvent(VO_UPLOAD_EVENT));
/** The action bar's "Send voice" uploads the staged recording (the one primary button: critique 1 #1). */
export const VO_SEND_EVENT = "dhiti:voiceover-send";
export const requestVoiceoverSend = () => window.dispatchEvent(new CustomEvent(VO_SEND_EVENT));
/** Fired after the recording is in and the reel is queued, so the viewer can move on to the next piece (E.4.4). */
export const VO_SENT_EVENT = "dhiti:voiceover-sent";

/** What the voice step holds for each reel: { staged: a file is chosen, busy: sending }. Shared with the action bar. */
const stage = new Map();
const stageListeners = new Set();
function setStage(id, v) {
  const prev = stage.get(id) || {};
  if (prev.staged === v.staged && prev.busy === v.busy) return;
  if (!v.staged && !v.busy) stage.delete(id); else stage.set(id, v);
  stageListeners.forEach((l) => l());
}
const IDLE = { staged: false, busy: false };
export function useVoiceStage(id) {
  return useSyncExternalStore((cb) => { stageListeners.add(cb); return () => stageListeners.delete(cb); }, () => stage.get(id) || IDLE, () => IDLE);
}

export { voiceoverChip, voiceoverState };

export function VideoStage({ item }) {
  const { assets, jobs, paused } = useData();
  const { video, poster } = videoAssets(assets, item);
  // v6: with reels paused (settings.formats_paused) the voice step is hidden; the silent preview stays watchable.
  const reelsPaused = !!paused?.has("video");
  const awaiting = item.status === "awaiting_voiceover" && !reelsPaused;
  const vo = awaiting ? voiceoverState(item, jobs) : { state: "idle" };
  const scenesLen = (item.body?.scenes || []).reduce((a, x) => a + (Number(x.duration) || 0), 0);
  const player = video ? (
    <div className="relative mx-auto w-full max-w-[300px]">
      <SignedVideo path={video.storage_path} posterPath={poster?.storage_path} className="aspect-[9/16] max-h-[min(72vh,720px)] w-full rounded-card" aria-label="Reel" />
      {awaiting && (
        <span className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-[#161110]/60 px-2.5 py-1 text-caption font-semibold text-white" data-testid="silent-label">
          <VolumeX className="h-3.5 w-3.5" aria-hidden /> Silent preview
        </span>
      )}
      <AnimatePresence>
        {vo.state === "rendering" && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="vo-aurora absolute inset-0 flex flex-col items-center justify-center rounded-card text-center text-white">
            <Bars className="h-10" />
            <div className="mt-4 text-headline font-semibold">{vo.job.status === "running" ? "Adding your voice" : "Your voice is next"}</div>
            <div className="mt-1 px-8 text-footnote text-white/80">{vo.job.status === "running" ? "Timing each scene to your voice" : "Studio adds it by tomorrow"}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  ) : <EmptyState title="The reel isn't ready yet" />;

  if (!awaiting) return <div className="mx-auto flex w-full flex-col items-center">{player}</div>;
  // E.4.4: watch first, then record. Side by side when the column is wide enough (container query).
  return (
    <div className="cq">
      <div className="cq-split">
        <div className="cq-side">
          <div className="mb-3 text-footnote font-semibold text-ink-mute" data-testid="vo-step-1">Step 1 of 2 · Watch the reel</div>
          {player}
          {scenesLen > 0 && <p className="tnum mx-auto mt-3 max-w-[300px] text-callout text-ink-mute">{Math.round(scenesLen)} seconds. Your voice replaces the silence.</p>}
        </div>
        <div className="cq-main"><VoiceoverStudio item={item} vo={vo} /></div>
      </div>
    </div>
  );
}

function Bars({ className, count = 7 }) {
  return (
    <span className={cx("flex items-center gap-[5px]", className)} aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="vo-bar h-full w-[5px] rounded-full bg-white" style={{ animationDelay: `${(i % 4) * 0.12 + (i > 3 ? 0.06 : 0)}s`, opacity: 0.55 + (i % 3) * 0.15 }} />
      ))}
    </span>
  );
}

const WPS = 2.3; // natural spoken pace the session writes scripts for
const MIN_S = 15; // the render accepts 15 to 40 s (playbook revisions.md section 6)
const MAX_S = 40;
const words = (t) => (t ? String(t).trim().split(/\s+/).filter(Boolean).length : 0);

/**
 * Step 2 (E.4.4): read the script aloud (big, copyable, a full-screen reading view), then add the recording with
 * the action bar: "Add voice" picks the file, then the same button reads "Send voice" and uploads it. There is no
 * second primary button in the card. Creates the library_assets row and queues render_video; then the viewer moves on.
 */
function VoiceoverStudio({ item, vo }) {
  const { library, actions } = useData();
  const b = item.body || {};
  const scenes = (b.scenes || []).filter((s) => s.vo_line || s.on_screen_text);
  const script = (b.voiceover_script || scenes.map((s) => s.vo_line).filter(Boolean).join(" ")).trim();
  const count = words(script);
  const target = count / WPS;
  const takes = useMemo(() => {
    // Takes recorded for this reel first, then unassigned ones. A take recorded for another reel follows a
    // different script, so it is not offered (the database refuses that render too).
    const all = library.filter((l) => l.kind === "voiceover" && (!l.content_item_id || l.content_item_id === item.id));
    return [...all.filter((l) => l.content_item_id === item.id), ...all.filter((l) => l.content_item_id !== item.id)];
  }, [library, item.id]);

  const [file, setFile] = useState(null);
  const [mime, setMime] = useState(null);
  const [dur, setDur] = useState(null);
  const [progress, setProgress] = useState(null);
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState(null);
  const [picking, setPicking] = useState(false);
  const [all, setAll] = useState(false);
  const [big, setBig] = useState(false);
  const input = useRef(null);
  const uploadArea = useRef(null);
  const rendering = vo.state === "rendering";
  const busy = progress !== null;
  const reveal = (el, block = "nearest") => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block });
  };

  const pick = async (f) => {
    setErr(null);
    if (!f) return;
    const check = await checkFile(f, { only: ["audio"] });
    if (!check.ok) { setFile(null); return setErr(check.error); }
    const d = await mediaDuration(f);
    if (d && (d < MIN_S || d > MAX_S)) {
      setFile(null);
      return setErr(`This recording is ${Math.round(d)} seconds. Reels need ${MIN_S} to ${MAX_S} seconds. Record it a little ${d > MAX_S ? "faster" : "slower"}.`);
    }
    setFile(f); setMime(check.mime); setDur(d);
  };
  const sent = () => window.dispatchEvent(new CustomEvent(VO_SENT_EVENT, { detail: { id: item.id } }));
  const upload = async () => {
    if (!file || busy) return;
    setErr(null);
    setProgress(0);
    let ok = false;
    try {
      await actions.uploadVoiceover(item, file, { mime, onProgress: setProgress });
      setFile(null); setDur(null);
      ok = true;
    } catch (e) { setErr(e.message || "Upload failed"); }
    finally { setProgress(null); }
    if (ok) sent();
  };
  const applyTake = async (row) => {
    setErr(null);
    try { await actions.renderWithVoiceover(item, row); setPicking(false); sent(); }
    catch (e) { setErr(e.message); setPicking(false); }
  };
  // Tell the action bar whether a recording is waiting to be sent (its primary becomes "Send voice").
  useEffect(() => { setStage(item.id, { staged: !!file, busy }); }, [item.id, file, busy]);
  useEffect(() => () => setStage(item.id, IDLE), [item.id]);

  // Action bar "Add voice" / the U key: open the file picker (or bring a staged file into view). "Send voice" uploads.
  const stateRef = useRef({});
  stateRef.current = { file, busy, upload };
  useEffect(() => {
    const on = () => {
      const st = stateRef.current;
      if (st.file || st.busy) { reveal(uploadArea.current, "nearest"); return; }
      input.current?.click();
    };
    const send = () => { const st = stateRef.current; if (st.file && !st.busy) st.upload(); };
    window.addEventListener(VO_UPLOAD_EVENT, on);
    window.addEventListener(VO_SEND_EVENT, send);
    return () => { window.removeEventListener(VO_UPLOAD_EVENT, on); window.removeEventListener(VO_SEND_EVENT, send); };
  }, []);
  // A chosen file scrolls its card to the middle of the screen (after the swap animation), above the action bar.
  useEffect(() => { if (file || rendering) { const t = setTimeout(() => reveal(uploadArea.current, "nearest"), 320); return () => clearTimeout(t); } return undefined; }, [file, rendering]);

  // A recording dropped anywhere on the page lands here (and never makes the browser open the file instead).
  const pickRef = useRef(pick);
  pickRef.current = pick;
  useEffect(() => {
    const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes("Files");
    const over = (e) => { if (hasFiles(e)) { e.preventDefault(); setDrag(true); } };
    const leave = () => setDrag(false);
    const drop = (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDrag(false);
      if (progress === null) pickRef.current(e.dataTransfer.files?.[0]);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => { window.removeEventListener("dragover", over); window.removeEventListener("dragleave", leave); window.removeEventListener("drop", drop); };
  }, [progress]);

  const long = script.split(/\s+/).length > 70;

  return (
    <section aria-labelledby="vo-title" data-testid="vo-studio" className={cx(drag && "rounded-card shadow-[0_0_0_2px_rgb(var(--accent))]")}>
      <div className="mb-3 text-footnote font-semibold text-ink-mute" id="vo-title">Step 2 of 2 · Read it aloud and add your voice</div>
      <div className="card p-4 lg:p-6">
        <blockquote className={cx("relative whitespace-pre-wrap rounded-control bg-surface-sunken p-4 text-[20px] leading-[30px] text-ink lg:text-[21px] lg:leading-[32px]", !all && long && "max-h-[192px] overflow-hidden lg:max-h-[204px]")} data-testid="vo-script">
          {script || <span className="text-ink-mute">No script yet. It comes with the next update.</span>}
          {!all && long && <span className="absolute inset-x-0 bottom-0 h-12 rounded-b-control bg-gradient-to-t from-surface-sunken to-transparent" aria-hidden />}
        </blockquote>
        {long && <button type="button" onClick={() => setAll((v) => !v)} className="hit mt-2 text-footnote font-semibold text-ink hover:underline">{all ? "Show less" : "Show all"}</button>}
        <p className="tnum mt-3 text-callout text-ink-mute">{count} words · about {Math.round(target)} seconds at a normal pace.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <CopyButton text={script} label="Copy script" variant="secondary" size="md" />
          <Button variant="secondary" icon={Maximize2} onClick={() => setBig(true)} disabled={!script}>Big text</Button>
        </div>
        <p className="mt-3 text-footnote text-ink-mute" data-testid="vo-hint">Record in your usual app. Recordings between {MIN_S} and {MAX_S} seconds work.</p>
      </div>

      <div ref={uploadArea} className="mt-4 scroll-mb-40 scroll-mt-24 space-y-3">
        <input ref={input} type="file" accept={AUDIO_ACCEPT_ATTR} className="hidden" data-testid="vo-input" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
        <AnimatePresence mode="wait" initial={false}>
          {rendering ? (
            <motion.div key="rendering" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="card flex items-start gap-3 p-4" role="status" data-testid="vo-rendering">
              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-ink-mute pulse-dot" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="text-headline font-semibold">{vo.job.status === "running" ? "Adding your voice" : "Your voice is next"}</div>
                <p className="mt-0.5 text-callout text-ink-mute">Studio adds your voice by tomorrow, then the reel comes back here for your OK.</p>
              </div>
            </motion.div>
          ) : file ? (
            <motion.div key="file" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="card space-y-3 p-4" data-testid="vo-file">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-control bg-fill text-ink-soft"><FileAudio className="h-5 w-5" strokeWidth={1.75} /></span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-callout font-semibold">{file.name}</div>
                  <div className="tnum text-footnote text-ink-mute">{dur ? `${dur.toFixed(1)} seconds` : "Length unknown"} · {bytes(file.size)}</div>
                </div>
                {!busy && <IconButton icon={X} label="Remove recording" onClick={() => { setFile(null); setDur(null); }} />}
              </div>
              <WavePlayer file={file} label="your recording" bars={64} />
              {busy && (
                <div className="flex items-center gap-3">
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-fill" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Uploading your voice">
                    <motion.div className="h-full rounded-full bg-ink" initial={false} animate={{ width: `${Math.max(3, progress * 100)}%` }} transition={{ ease: "linear", duration: 0.2 }} />
                  </div>
                  <span className="tnum text-footnote font-semibold text-ink-soft">{Math.round(progress * 100)}%</span>
                </div>
              )}
              {!busy && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-footnote text-ink-mute" data-testid="vo-send-hint">Listen once, then tap Send voice.</p>
                  <Button variant="plain" size="sm" onClick={() => input.current?.click()}>Choose another</Button>
                </div>
              )}
            </motion.div>
          ) : (
            <motion.div key="pick" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-2">
              {vo.state === "failed" && (
                <div className="flex items-start gap-2.5 rounded-control bg-warn-tint px-4 py-3 text-callout text-ink-soft" role="alert">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
                  <div><span className="font-semibold text-ink">Adding your voice didn't work. </span>{vo.job.error || "Add the recording again."}</div>
                </div>
              )}
              <button type="button" onClick={() => input.current?.click()} className="hidden w-full items-center justify-center gap-2 rounded-control border-[1.5px] border-dashed border-ink/[0.16] py-5 text-callout font-semibold text-ink-soft transition-colors hover:border-ink/30 hover:text-ink lg:flex" data-testid="vo-dropzone">
                <Mic className="h-5 w-5" strokeWidth={1.75} /> Drop the recording here, or choose it
              </button>
              {takes.length > 0 && (
                <button type="button" onClick={() => setPicking(true)} className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-control text-callout font-semibold text-ink-soft transition-colors hover:bg-fill hover:text-ink">
                  <Library className="h-4 w-4" /> Or use a recording from your library ({takes.length})
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
        {err && (
          <div className="flex flex-col gap-2 rounded-control bg-warn-tint px-4 py-3 sm:flex-row sm:items-center" role="alert" data-testid="vo-error">
            <p className="flex min-w-0 flex-1 items-start gap-2 text-callout text-ink-soft"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />{err}</p>
            <Button size="sm" variant="secondary" onClick={() => input.current?.click()}>Choose another</Button>
          </div>
        )}
      </div>

      <Sheet open={picking} onClose={() => setPicking(false)} title="Pick a recording" description="The reel is timed to the recording you pick." width={560}>
        <div className="space-y-3">
          {takes.map((t) => (
            <div key={t.id} className="rounded-control bg-fill p-3">
              <div className="mb-2.5 flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-callout font-semibold">{t.title || "Untitled"}</div>
                  <div className="text-footnote text-ink-mute">{t.content_item_id === item.id ? "Recorded for this reel · " : ""}{relative(t.created_at)}</div>
                </div>
                <Button size="sm" variant="primary" onClick={() => applyTake(t)}>Use this one</Button>
              </div>
              <WavePlayer path={t.storage_path} label={t.title} />
            </div>
          ))}
        </div>
      </Sheet>

      {big && (
        <div className="fixed inset-0 z-[90] overflow-y-auto bg-canvas px-6 pb-16 pt-[calc(16px+env(safe-area-inset-top))]" role="dialog" aria-modal="true" aria-label="Script in big text" data-testid="vo-big">
          <div className="mx-auto max-w-[760px]">
            <div className="sticky top-0 flex justify-end bg-canvas py-2">
              <Button variant="primary" onClick={() => setBig(false)} autoFocus>Done</Button>
            </div>
            <p className="mt-4 whitespace-pre-wrap text-[28px] leading-[40px] text-ink">{script}</p>
          </div>
        </div>
      )}
    </section>
  );
}

export function VideoMeta({ item, baseName }) {
  const { assets, paused } = useData();
  const auto = useAutoPost(item);
  const { video, poster } = videoAssets(assets, item);
  const b = item.body || {};
  const total = useMemo(() => (b.scenes || []).reduce((s, x) => s + (Number(x.duration) || 0), 0), [b.scenes]);
  return (
    <>
      {item.status === "awaiting_voiceover" && !paused?.has("video") && <VoiceoverStatus item={item} />}
      {/* After the owner removed the media there is nothing to download. */}
      {!item.media_removed_at && (
        <MetaSection title="Files">
          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" variant="secondary" icon={Download} disabled={!video} onClick={() => downloadPath(video.storage_path, downloadName(baseName, video, "reel"))}>Reel video</Button>
            <Button size="sm" variant="secondary" icon={Download} disabled={!poster} onClick={() => downloadPath(poster.storage_path, downloadName(baseName, poster, "cover"))}>Cover</Button>
          </div>
        </MetaSection>
      )}
      {auto && <AutoPostNote item={item} post={auto} />}
      <MetaSection title="Caption">
        <CaptionBox text={b.caption} />
        <Hashtags tags={b.hashtags} />
        <CopyButton text={captionOf(item)} label="Copy caption" className="mt-3 w-full" />
      </MetaSection>
      {b.scenes?.length > 0 && (
        // Scenes once, collapsed (the script is in the Step 2 card): critique 1 #16.
        <MetaSection>
          <details className="group [&_summary::-webkit-details-marker]:hidden" data-testid="reel-scenes">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-1.5 text-footnote font-semibold text-ink-mute hover:text-ink">
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden />
            <span className="flex-1">Scenes · {b.scenes.length}</span>
            <span className="tnum text-caption font-medium" title={b.voiceover ? "Length of the reel, timed to your voice" : "Length of the reel now"}>Length {seconds(b.voiceover?.duration || total).replace(/s$/, " s")}</span>
          </summary>
          <ol className="mt-2 space-y-2">
            {b.scenes.map((s, i) => (
              <li key={i} className="flex gap-3 rounded-control p-2 -mx-2 transition-colors hover:bg-ink/[0.03]">
                <span className="tnum mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-tag bg-ink/[0.06] text-caption font-bold text-ink-mute">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-footnote font-semibold leading-[18px] text-ink">{s.on_screen_text}</div>
                  {s.vo_line && <div className="mt-0.5 text-caption italic leading-[17px] text-ink-mute">“{s.vo_line}”</div>}
                </div>
                <span className="tnum flex shrink-0 items-center gap-1 text-caption text-ink-faint"><Clock3 className="h-3 w-3" />{Number(s.duration).toFixed(1)}s</span>
              </li>
            ))}
          </ol>
          {b.voiceover && <Chip tone="ok" className="mt-3" size="sm">Timed to your voice · {seconds(b.voiceover.duration)}</Chip>}
          </details>
        </MetaSection>
      )}
      {video?.meta?.stock?.length > 0 && (
        <MetaSection title="Stock video">
          {video.meta.stock.map((s) => <MetaRow key={s.id} label="Video">{s.title}</MetaRow>)}
        </MetaSection>
      )}
    </>
  );
}

/** Only while the voice is being added or adding it failed; while it is missing, the Step 2 card says it already. */
function VoiceoverStatus({ item }) {
  const { jobs } = useData();
  const vo = voiceoverState(item, jobs);
  if (vo.state === "idle") return null;
  const text = vo.state === "rendering" ? (vo.job.status === "running" ? "Adding your voice now." : "Your voice is next in line.")
    : vo.state === "failed" ? "Adding your voice didn't work. Add it again."
      : "Waiting for your voice. Read the script and add it.";
  return (
    <MetaSection title="Your voice">
      <div className={cx("flex items-start gap-2.5 rounded-control px-3 py-2.5 text-footnote font-medium", vo.state === "failed" ? "bg-warn-tint text-warn" : "bg-fill text-ink-soft")}>
        <Mic className="mt-px h-4 w-4 shrink-0" /> {text}
      </div>
    </MetaSection>
  );
}
