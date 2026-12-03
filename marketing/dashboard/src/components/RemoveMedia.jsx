import { useEffect, useRef, useState } from "react";
import { Download, Trash2, HardDrive, Archive, FileImage, FileVideo, FileText, File as FileIcon, RotateCw, Check, Share } from "lucide-react";
import { useData } from "../lib/store.jsx";
import { useToast } from "./Toast.jsx";
import { Sheet } from "./Sheet.jsx";
import { Button, Skeleton, cx } from "./ui.jsx";
import { canRemoveMedia, mediaGone, busyPostOf, mb, postedAt, removedLine, shortPath } from "../lib/learning.js";
import { formatDate } from "../lib/format.js";
import { TYPE_META } from "../lib/model.js";

const iconFor = (p) => (/\.(mp4|mov|webm|m4v)$/i.test(p) ? FileVideo : /\.(png|jpe?g|webp|gif|svg)$/i.test(p) ? FileImage : /\.(pdf|txt)$/i.test(p) ? FileText : FileIcon);
const fileName = (p) => shortPath(p).split("/").pop();
const versionOf = (p) => Number((shortPath(p).match(/^v(\d+)\//) || [])[1]) || null;
const day = (v) => formatDate(v, { day: "numeric", month: "short" });
const LIST_MAX_AGE = 8 * 60 * 1000; // signed links last 10 minutes: refresh the list before a save after 8

/** A short, plain name: "Slide 1", "Carousel PDF", "Cover photo", "Reel video", with "older copy" / "clip" notes. */
export function plainName(p, newest) {
  const sp = shortPath(p);
  const name = fileName(p).replace(/\.[^.]+$/, "");
  let label;
  if (/^src\//.test(sp)) label = `Clip ${name.replace(/^\D+/, "") || ""}`.trim();
  else if (/^slide-(\d+)/.test(name)) label = `Slide ${name.match(/^slide-(\d+)/)[1]}`;
  else if (/carousel/.test(name) && /\.pdf$/i.test(p)) label = "Carousel PDF";
  else if (/cover/.test(name)) label = "Cover photo";
  else if (/poster/.test(name)) label = "Reel cover";
  else if (/reel|video/.test(name) || /\.(mp4|mov|webm)$/i.test(p)) label = "Reel video";
  else if (/square/.test(name)) label = "Graphic, square";
  else if (/landscape|wide/.test(name)) label = "Graphic, wide";
  else label = fileName(p);
  const v = versionOf(p);
  return v && newest && v < newest ? `${label} (older copy)` : label;
}

const canShareFiles = () => {
  try { return typeof navigator !== "undefined" && !!navigator.canShare && !!navigator.share && navigator.canShare({ files: [new File(["x"], "x.txt", { type: "text/plain" })] }); } catch { return false; }
};
const coarse = () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

/** Starts a browser download from a signed link (same tab, no new window). */
function startDownload(url, name) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * UI-SPEC E.9: one sheet, two steps. Step 1 "Save a copy first": a Save button per file (iPhone: share sheet, so
 * photos and videos can go to Photos), "3 of 5 saved". Step 2 "Delete": danger pattern D.10 (danger top border,
 * gate checkbox, Back has focus, the only filled red button in the app). The saved state is per item in the data
 * store, so it survives closing and reopening the sheet (fixes B12). The delete sends exactly the list the owner saw.
 */
export function SaveDeleteSheet({ open, onClose, item }) {
  const d = useData();
  const toast = useToast();
  const [state, setState] = useState({ status: "idle", files: [], error: null, at: 0 });
  const [step, setStep] = useState("save");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [agree, setAgree] = useState(false);
  const [prep, setPrep] = useState({}); // path -> "preparing" | File (ready to share)
  const share = useRef(false);
  const saved = d.savedCopies[item?.id]?.paths || new Set();
  const savedAt = d.savedCopies[item?.id]?.at || null;

  const load = async () => {
    setState((s) => ({ ...s, status: s.files.length ? "refreshing" : "loading", error: null }));
    try {
      const files = await d.actions.mediaList(item);
      const list = Array.isArray(files) ? files : [];
      setState({ status: "ready", files: list, error: null, at: Date.now() });
      return list;
    } catch (e) {
      setState({ status: "error", files: [], error: e?.message || "Couldn't load the files.", at: 0 });
      return null;
    }
  };
  useEffect(() => {
    if (!open || !item) return;
    share.current = canShareFiles() && coarse();
    setError(null);
    setAgree(false);
    setPrep({});
    load().then((list) => {
      const done = d.savedCopies[item.id]?.paths;
      setStep(list?.length && done && list.every((f) => done.has(f.path)) ? "delete" : "save");
    });
  }, [open, item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const files = state.files;
  const newest = Math.max(0, ...files.map((f) => versionOf(f.path) || 0));
  const total = files.reduce((a, f) => a + (Number(f.bytes) || 0), 0);
  const savedCount = files.filter((f) => saved.has(f.path)).length;
  const allSaved = files.length > 0 && savedCount === files.length;

  /** A fresh signed link for this file (the list is re-read when it is older than 8 minutes). */
  const freshUrl = async (f) => {
    if (Date.now() - state.at < LIST_MAX_AGE && f.signed_download_url) return f.signed_download_url;
    const list = await load();
    return list?.find((x) => x.path === f.path)?.signed_download_url || null;
  };

  const save = async (f) => {
    const name = fileName(f.path);
    const ready = prep[f.path];
    try {
      if (share.current) {
        // iPhone / iPad: fetch first, then share on the next tap (the share sheet needs a direct tap).
        if (ready instanceof File) {
          await navigator.share({ files: [ready] });
          d.actions.markSaved(item, f.path);
          setPrep((p) => ({ ...p, [f.path]: undefined }));
          return;
        }
        setPrep((p) => ({ ...p, [f.path]: "preparing" }));
        const url = await freshUrl(f);
        if (!url) throw new Error("The link to this file has ended. Try again.");
        const res = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer" });
        if (!res.ok) throw new Error(`The file did not download (${res.status}).`);
        const blob = await res.blob();
        setPrep((p) => ({ ...p, [f.path]: new File([blob], name, { type: blob.type || "application/octet-stream" }) }));
        return;
      }
      const url = await freshUrl(f);
      if (!url) throw new Error("The link to this file has ended. Try again.");
      startDownload(url, name);
      d.actions.markSaved(item, f.path);
    } catch (e) {
      setPrep((p) => ({ ...p, [f.path]: undefined }));
      if (e?.name === "AbortError") return; // the owner closed the share sheet: not saved
      toast({ tone: "danger", title: "Couldn't save the file", description: `${name}: ${e?.message || "try again"}` });
    }
  };

  const saveAll = async () => {
    for (const f of files) {
      if (saved.has(f.path)) continue;
      await save(f);
      await new Promise((r) => setTimeout(r, 450));
    }
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await d.actions.removeMedia(item, files.map((f) => f.path));
      onClose();
    } catch (e) {
      const m = e?.message || "Couldn't delete the files. Try again.";
      setError(m);
      if (/changed/i.test(m)) { setStep("save"); load(); }
      else toast({ tone: "danger", title: "Files not deleted", description: m });
    } finally {
      setBusy(false);
    }
  };

  const ready = state.status === "ready" || state.status === "refreshing";
  const label = TYPE_META[item?.type]?.label?.toLowerCase() || "post";
  const stays = item?.type === "blog" ? "The blog stays live on the website." : "The post stays where you posted it. The text, caption and link stay in Studio.";
  const desktopSaveAll = !share.current && !coarse() && window.innerWidth >= 1024;

  const footer = step === "save" ? (
    <>
      <Button variant="secondary" onClick={onClose}>Close</Button>
      <Button variant="primary" disabled={!ready || !files.length} onClick={() => { setError(null); setAgree(false); setStep("delete"); }} data-testid="media-next">Next</Button>
    </>
  ) : (
    <>
      {/* Focus starts on the safe choice: Enter never deletes by accident. */}
      <Button variant="secondary" onClick={() => setStep("save")} disabled={busy} data-autofocus>Back</Button>
      <Button
        variant="destructive"
        icon={Trash2}
        disabled={busy || !ready || !files.length || !agree}
        onClick={remove}
        loading={busy}
        data-testid="media-remove-confirm"
      >
        {busy ? "Deleting…" : `Delete ${mb(total)}`}
      </Button>
    </>
  );

  return (
    <Sheet
      open={open}
      onClose={busy ? () => {} : onClose}
      width={560}
      tone={step === "delete" ? "danger" : undefined}
      icon={step === "delete" ? Trash2 : undefined}
      title={step === "save" ? "Save a copy first" : ready && files.length ? `Delete ${files.length} ${files.length === 1 ? "file" : "files"} (${mb(total)}) for good?` : "Delete files for good?"}
      description={step === "save"
        ? "These files are on our storage. Save them to your phone or computer before you delete them."
        : stays}
      footer={footer}
    >
      <div data-testid="media-sheet" data-step={step}>
        {state.status === "loading" && <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}</div>}
        {state.status === "error" && (
          <div className="rounded-control bg-danger-tint p-4 text-callout text-ink-soft" role="alert">
            <div className="font-semibold text-ink">Couldn't load the files</div>
            <p className="mt-0.5">{state.error}</p>
            <Button size="sm" className="mt-3" icon={RotateCw} onClick={load}>Try again</Button>
          </div>
        )}
        {ready && !files.length && (
          <p className="rounded-control bg-fill p-4 text-callout text-ink-soft">No files are stored for this {label}. Nothing to delete.</p>
        )}
        {ready && files.length > 0 && (
          <>
            {step === "save" && (
              <div className="mb-3 flex items-center justify-between gap-3">
                <span className="tnum text-callout font-semibold text-ink" data-testid="media-saved-count">{savedCount} of {files.length} saved</span>
                {desktopSaveAll && !allSaved && <Button size="sm" variant="secondary" icon={Download} onClick={saveAll} data-testid="media-save-all">Save all</Button>}
              </div>
            )}
            {step === "save" && !desktopSaveAll && files.length > 1 && <p className="-mt-1 mb-3 text-footnote text-ink-mute">On iPhone, save each file.</p>}
            <ul className="overflow-hidden rounded-control bg-surface shadow-[0_0_0_1px_var(--hairline)] dark:bg-surface-raised" aria-label="Stored files">
              {files.map((f, i) => {
                const I = iconFor(f.path);
                const isSaved = saved.has(f.path);
                const p = prep[f.path];
                return (
                  <li key={f.path} className={cx("flex min-h-[56px] items-center gap-3 px-4 py-2", i > 0 && "hairline-t")} data-testid="media-file">
                    <I className="h-5 w-5 shrink-0 text-ink-mute" strokeWidth={1.75} aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-callout font-medium text-ink" title={shortPath(f.path)}>{plainName(f.path, newest)}</span>
                    <span className="tnum shrink-0 text-footnote text-ink-mute">{mb(f.bytes)}</span>
                    {step === "save" && (isSaved ? (
                      <span className="inline-flex h-8 w-[84px] shrink-0 items-center justify-center gap-1 text-footnote font-semibold text-ok" data-testid="media-file-saved"><Check className="h-4 w-4" /> Saved</span>
                    ) : (
                      <Button size="sm" variant="secondary" className="w-[84px] shrink-0" icon={p instanceof File ? Share : Download} loading={p === "preparing"} disabled={p === "preparing"} onClick={() => save(f)} aria-label={`Save ${plainName(f.path, newest)}`} data-testid="media-file-save">
                        {p instanceof File ? "Share" : "Save"}
                      </Button>
                    ))}
                  </li>
                );
              })}
              {step === "delete" && (
                <li className="hairline-t tnum flex min-h-[48px] items-center justify-between px-4 text-callout font-semibold text-ink">
                  <span>Total</span><span>{mb(total)}</span>
                </li>
              )}
            </ul>
            {step === "delete" && (
              <>
                {allSaved ? (
                  <p className="mt-3 flex items-center gap-2 text-callout font-medium text-ok" data-testid="media-saved-line"><Check className="h-4 w-4" /> You saved a copy at {savedAt ? new Date(savedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false }) : "—"}.</p>
                ) : (
                  <div className="mt-3 flex flex-col gap-2.5 rounded-control bg-warn-tint px-4 py-3 sm:flex-row sm:items-center" data-testid="media-no-copy">
                    <p className="min-w-0 flex-1 text-callout text-ink-soft">
                      {savedCount ? `You saved ${savedCount} of ${files.length} files. The other ${files.length - savedCount} will be gone for good.` : "You haven't saved a copy. These files will be gone for good."}
                    </p>
                    <Button size="sm" variant="secondary" onClick={() => setStep("save")} className="shrink-0" data-testid="media-save-rest">{savedCount ? "Save the rest" : "Save a copy"}</Button>
                  </div>
                )}
                <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-3 rounded-control px-1 text-callout font-medium text-ink">
                  <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="h-6 w-6 shrink-0 accent-[#161110] dark:accent-[#F6F1EC]" data-testid="media-agree" />
                  I understand these files can't be brought back
                </label>
              </>
            )}
          </>
        )}
        {error && <p className="mt-3 rounded-control bg-danger-tint px-4 py-3 text-callout text-danger" role="alert">{error}</p>}
      </div>
    </Sheet>
  );
}

/**
 * E.4.6: under a live blog or a posted picture or reel. "Free up space" with Save a copy / Delete files (container
 * query: side by side only from 560 px). Hidden while a LinkedIn post still uses the files (D5).
 */
export function FreeSpaceCard({ item, onOpen, className = "mt-10" }) {
  const d = useData();
  const [size, setSize] = useState(null);
  const allowed = canRemoveMedia(item, d.socialPosts);
  useEffect(() => {
    let alive = true;
    setSize(null);
    if (!allowed) return undefined;
    d.actions.mediaList(item).then((files) => { if (alive && Array.isArray(files)) setSize(files.reduce((a, f) => a + (Number(f.bytes) || 0), 0)); }).catch(() => {});
    return () => { alive = false; };
  }, [item.id, allowed]); // eslint-disable-line react-hooks/exhaustive-deps
  if (item.media_removed_at || !mediaGone(item, d.socialPosts)) return null;
  if (busyPostOf(item, d.socialPosts)) {
    return <p className={cx("mx-auto max-w-[680px] text-footnote text-ink-mute", className)} data-testid="media-busy">Files stay until the LinkedIn post is done.</p>;
  }
  const when = postedAt(item, d.socialPosts);
  return (
    <div className={cx("cq mx-auto max-w-[680px]", className)}>
      <div className="card cq-row p-4 lg:p-6" data-testid="media-card">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-fill text-ink-soft"><HardDrive className="h-5 w-5" strokeWidth={1.75} /></span>
          <div className="min-w-0 flex-1">
            <div className="text-headline font-semibold text-ink">Free up space</div>
            <p className="mt-0.5 text-callout text-ink-mute">{when ? `Posted ${day(when)}. ` : ""}Save a copy, then delete the files{size ? ` to free ${mb(size)}` : ""}.</p>
          </div>
        </div>
        <div className="cq-actions">
          <Button variant="secondary" icon={Download} onClick={() => onOpen()} data-testid="media-open">Save a copy</Button>
          <Button variant="danger" icon={Trash2} onClick={() => onOpen()} data-testid="media-remove-open">Delete files…</Button>
        </div>
      </div>
    </div>
  );
}

/** Stage for a picture or reel whose files were deleted. */
export function MediaRemovedStage({ item }) {
  const { socialPosts } = useData();
  const Icon = TYPE_META[item.type]?.icon || Archive;
  return (
    <div className="mx-auto flex max-w-[520px] flex-col items-center rounded-card bg-surface-sunken px-6 py-14 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-control bg-fill text-ink-mute"><Icon className="h-6 w-6" strokeWidth={1.75} /></span>
      <div className="mt-4 text-headline font-semibold text-ink" data-testid="media-removed">{removedLine(item, socialPosts)}</div>
      <p className="mt-1 max-w-sm text-callout text-ink-mute">The caption and link are still here.</p>
    </div>
  );
}
