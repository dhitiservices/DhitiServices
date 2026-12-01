import { useEffect, useState } from "react";
import { Download, Trash2, HardDrive, Archive, FileImage, FileVideo, FileText, File as FileIcon, RotateCw, ChevronLeft } from "lucide-react";
import { useData } from "../lib/store.jsx";
import { Sheet } from "./Sheet.jsx";
import { Button, Skeleton, cx } from "./ui.jsx";
import { canRemoveMedia, mb, postedAt, removedLine, shortPath } from "../lib/learning.js";
import { formatDate } from "../lib/format.js";
import { TYPE_META } from "../lib/model.js";

const iconFor = (p) => (/\.(mp4|mov|webm|m4v)$/i.test(p) ? FileVideo : /\.(png|jpe?g|webp|gif|svg)$/i.test(p) ? FileImage : /\.(pdf|txt)$/i.test(p) ? FileText : FileIcon);
const fileName = (p) => shortPath(p).split("/").pop();
const versionOf = (p) => Number((shortPath(p).match(/^v(\d+)\//) || [])[1]) || null;
/** A plain name for a stored file: "cover.webp", "cover.webp · older version", "clip-2.mp4 · source clip". */
function plainName(p, newest) {
  const sp = shortPath(p);
  const name = fileName(p);
  if (/^src\//.test(sp)) return `${name} · source clip`;
  const v = versionOf(p);
  return v && newest && v < newest ? `${name} · older version` : name;
}
const day = (v) => formatDate(v, { day: "numeric", month: "short", year: "numeric" });

/** Starts a browser download from a signed link (it carries the file name; same-tab, no new window). */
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
 * Download first, then remove: step "files" lists every stored file with its size and a download link; step
 * "confirm" names the files and the total MB once more before anything is deleted (and still offers the download when
 * the owner has not taken a copy). The delete sends exactly the list the owner saw (the server refuses if it changed).
 * `startAt`: "files" (the Download button) or "confirm" (the Remove media button).
 */
export function RemoveMediaSheet({ open, onClose, item, startAt = "files" }) {
  const d = useData();
  const [state, setState] = useState({ status: "idle", files: [], error: null });
  const [step, setStep] = useState("files");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [downloaded, setDownloaded] = useState(false);

  const load = async () => {
    setState({ status: "loading", files: [], error: null });
    try {
      const files = await d.actions.mediaList(item);
      setState({ status: "ready", files: Array.isArray(files) ? files : [], error: null });
    } catch (e) {
      setState({ status: "error", files: [], error: e?.message || "Couldn't load the files." });
    }
  };
  useEffect(() => {
    if (!open) return;
    setStep(startAt === "confirm" ? "confirm" : "files");
    setError(null);
    setDownloaded(false);
    load();
  }, [open, item?.id, startAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const files = state.files;
  const newest = Math.max(0, ...files.map((f) => versionOf(f.path) || 0));
  const total = files.reduce((a, f) => a + (Number(f.bytes) || 0), 0);
  const label = TYPE_META[item?.type]?.label?.toLowerCase() || "post";
  const live = item?.type === "blog" ? "The blog stays live on the website." : "The post stays where you posted it.";

  const downloadAll = async () => {
    for (const f of files) {
      if (!f.signed_download_url) continue;
      startDownload(f.signed_download_url, fileName(f.path));
      await new Promise((r) => setTimeout(r, 450));
    }
    setDownloaded(true);
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await d.actions.removeMedia(item, files.map((f) => f.path));
      onClose();
    } catch (e) {
      setError(e?.message || "Couldn't remove the files. Try again.");
      if (/changed/i.test(e?.message || "")) { setStep("files"); load(); }
    } finally {
      setBusy(false);
    }
  };

  const footer = step === "files" ? (
    <>
      <Button variant="ghost" onClick={onClose}>Close</Button>
      <Button variant="danger" icon={Trash2} disabled={state.status !== "ready" || !files.length} onClick={() => { setError(null); setStep("confirm"); }} data-testid="media-remove-next">
        Remove media
      </Button>
    </>
  ) : (
    <>
      {/* Focus starts on the safe choice: Enter never deletes by accident. */}
      <Button variant="ghost" icon={ChevronLeft} onClick={() => setStep("files")} disabled={busy} data-autofocus>Back</Button>
      <button
        type="button"
        disabled={busy || state.status !== "ready" || !files.length}
        onClick={remove}
        data-testid="media-remove-confirm"
        className="inline-flex h-9 items-center gap-2 rounded-xl bg-brand-deep px-4 text-callout font-semibold text-white transition-opacity hover:bg-[#A80500] disabled:opacity-60"
      >
        <Trash2 className="h-4 w-4" />{busy ? "Removing…" : state.status === "ready" && files.length ? `Remove ${mb(total)}` : "Remove"}
      </button>
    </>
  );

  return (
    <Sheet
      open={open}
      onClose={busy ? () => {} : onClose}
      width={520}
      title={step === "files" ? "Download, then free up space" : state.status === "ready" && files.length ? `Remove ${files.length} ${files.length === 1 ? "file" : "files"}?` : "Remove media?"}
      description={step === "files"
        ? `This ${label} went out on ${day(postedAt(item, d.socialPosts))}. Its files still take up space. Download a copy first if you want one.`
        : state.status === "ready" && files.length
          ? `This deletes ${mb(total)} from storage. You can't undo it. ${live} The text, caption and link stay here.`
          : `${live} The text, caption and link stay here.`}
      footer={footer}
    >
      <div data-testid="media-sheet" data-step={step}>
        {state.status === "loading" && <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-11" />)}</div>}
        {state.status === "error" && (
          <div className="rounded-xl bg-brand/[0.07] p-4 text-callout text-ink-soft" role="alert">
            <div className="font-semibold text-ink">Couldn't load the files</div>
            <p className="mt-0.5">{state.error}</p>
            <Button size="sm" className="mt-3" icon={RotateCw} onClick={load}>Try again</Button>
          </div>
        )}
        {state.status === "ready" && !files.length && (
          <p className="rounded-xl bg-ink/[0.04] p-4 text-callout text-ink-soft">No files are stored for this {label}. Nothing to remove.</p>
        )}
        {state.status === "ready" && files.length > 0 && (
          <>
            {step === "files" && (
              <div className="mb-3 flex items-center justify-between gap-3">
                <span className="tnum text-callout text-ink-mute">{files.length} {files.length === 1 ? "file" : "files"} · {mb(total)}</span>
                <Button size="sm" variant={downloaded ? "secondary" : "dark"} icon={Download} onClick={downloadAll} data-testid="media-download-all">
                  {downloaded ? "Download again" : "Download all"}
                </Button>
              </div>
            )}
            {step === "files" && files.length > 1 && <p className="-mt-1 mb-3 text-[12px] text-ink-mute">Your browser may ask to allow several downloads.</p>}
            <ul className="overflow-hidden rounded-2xl bg-surface shadow-[0_0_0_1px_var(--hairline)]" aria-label="Stored files">
              {files.map((f, i) => {
                const I = iconFor(f.path);
                return (
                  <li key={f.path} className={cx("flex items-center gap-3 px-3.5 py-2.5", i > 0 && "hairline-t")}>
                    <I className="h-4 w-4 shrink-0 text-ink-mute" aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-callout font-medium text-ink" title={plainName(f.path, newest)}>{plainName(f.path, newest)}</span>
                    <span className="tnum shrink-0 text-[12px] text-ink-mute">{mb(f.bytes)}</span>
                    {step === "files" && f.signed_download_url && (
                      <a href={f.signed_download_url} download={fileName(f.path)} rel="noopener" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-soft transition-colors hover:bg-ink/[0.06] hover:text-ink" aria-label={`Download ${fileName(f.path)}`} title="Download">
                        <Download className="h-4 w-4" />
                      </a>
                    )}
                  </li>
                );
              })}
            </ul>
            {step === "confirm" && (
              <div className="tnum mt-3 flex items-center justify-between rounded-xl bg-ink/[0.04] px-3.5 py-2.5 text-callout">
                <span className="font-semibold text-ink">Total</span>
                <span className="font-semibold text-ink">{mb(total)}</span>
              </div>
            )}
            {step === "confirm" && !downloaded && (
              <div className="mt-3 flex flex-col gap-2.5 rounded-xl bg-warn/[0.08] px-3.5 py-3 shadow-[inset_0_0_0_1px_rgb(var(--warn)/0.18)] sm:flex-row sm:items-center" data-testid="media-no-copy">
                <p className="min-w-0 flex-1 text-[12.5px] leading-[17px] text-ink-soft">You haven't downloaded a copy yet. Once removed, these files are gone for good.</p>
                <Button size="sm" variant="secondary" icon={Download} onClick={downloadAll} className="shrink-0" data-testid="media-download-confirm">Download first</Button>
              </div>
            )}
          </>
        )}
        {error && <p className="mt-3 rounded-xl bg-brand/[0.07] px-3.5 py-2.5 text-callout text-brand-ink" role="alert">{error}</p>}
      </div>
    </Sheet>
  );
}

/** In the viewer, under a live blog or a posted picture or reel: the way to free up its storage, or its removed state. */
export function MediaCard({ item, onOpen, className = "mt-8" }) {
  const { socialPosts } = useData();
  if (item.media_removed_at) {
    return (
      <div className={cx("mx-auto flex max-w-[720px] items-start gap-3 rounded-2xl bg-ink/[0.04] p-4", className)} data-testid="media-removed">
        <Archive className="mt-0.5 h-5 w-5 shrink-0 text-ink-mute" />
        <div className="min-w-0">
          <div className="text-callout font-semibold text-ink">{removedLine(item, socialPosts)}</div>
          <p className="mt-0.5 text-[12.5px] text-ink-mute">The files were deleted on {day(item.media_removed_at)} to save space. The text, caption and link stay.</p>
        </div>
      </div>
    );
  }
  if (!canRemoveMedia(item, socialPosts)) return null;
  return (
    <div className={cx("card mx-auto flex max-w-[720px] flex-col gap-3.5 p-4 sm:flex-row sm:items-center", className)} data-testid="media-card">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-ink/[0.05] text-ink-soft"><HardDrive className="h-[18px] w-[18px]" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-callout font-semibold text-ink">Free up space</div>
          <p className="mt-0.5 text-[12.5px] leading-[17px] text-ink-mute">It went out on {day(postedAt(item, socialPosts))}, so its files are no longer needed here. Download a copy first, then remove them.</p>
        </div>
      </div>
      <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex">
        <Button variant="dark" icon={Download} onClick={() => onOpen("files")} data-testid="media-open">Download</Button>
        <Button variant="danger" icon={Trash2} onClick={() => onOpen("confirm")} data-testid="media-remove-open">Remove media</Button>
      </div>
    </div>
  );
}

/** Stage for a picture or reel whose files were removed. */
export function MediaRemovedStage({ item }) {
  const { socialPosts } = useData();
  const Icon = TYPE_META[item.type]?.icon || Archive;
  return (
    <div className="mx-auto flex max-w-[520px] flex-col items-center rounded-[22px] bg-ink/[0.035] px-6 py-14 text-center shadow-[inset_0_0_0_1px_var(--hairline)]">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-ink/[0.06] text-ink-soft"><Icon className="h-6 w-6" strokeWidth={1.8} /></span>
      <div className="mt-4 text-headline font-semibold text-ink" data-testid="media-removed">{removedLine(item, socialPosts)}</div>
      <p className="mt-1 max-w-sm text-callout text-ink-mute">The files were deleted on {day(item.media_removed_at)} to save space. The caption and link are still here.</p>
    </div>
  );
}
