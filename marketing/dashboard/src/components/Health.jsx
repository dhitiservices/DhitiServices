import { useState } from "react";
import { m } from "framer-motion";
import { ArrowRight, HardDrive, ChevronDown, RotateCw } from "lucide-react";
import { Link } from "../lib/router.jsx";
import { Card, Skeleton, Button, cx } from "./ui.jsx";
import { AnimatedNumber } from "./Figures.jsx";
import { easeDecel, dur } from "../lib/motion.js";
import { storageState, mb, WARN_PCT, ALERT_PCT } from "../lib/learning.js";
import { weekRange } from "../lib/format.js";

/** Every number says where it came from: Measured, Estimate, Not connected, Not measured (D9). */
export function KindLabel({ kind = "Measured", className, children }) {
  const k = kind === "measured" ? "Measured" : kind === "estimate" ? "Estimate" : kind;
  return (
    <span className={cx("inline-flex h-5 shrink-0 items-center rounded-full bg-fill px-2 text-caption font-semibold text-ink-mute", className)}>
      {children || k}
    </span>
  );
}

const BAR = { calm: "bg-ok", warn: "bg-warn", alert: "bg-danger" };
const hhmm = (d) => new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });

/**
 * UI-SPEC D.9 (v7 look, Today and Settings): "412 MB used" as the headline figure (it settles in), "About 612 MB left
 * of 1,024 MB" (1 MB = 1,048,576 bytes everywhere), a meter in three zones whose fill slides in once (translate, not
 * width), ticks labelled Warning and Almost full, a measured time and what to do. If the call fails it says so (never
 * a zero bar). `live` is the Automatic clean-up switch (D4); the copy follows it. `compact` hides the breakdown.
 */
export function StorageMeter({ loading, usage, failed, live, onRetry, compact }) {
  const [open, setOpen] = useState(false);
  if (loading) return <Card className="p-5 lg:p-6"><Skeleton className="h-11 w-44" /><Skeleton className="mt-2 h-4 w-56" /><Skeleton className="mt-6 h-2" /><Skeleton className="mt-6 h-4 w-48" /></Card>;
  const s = storageState(usage, live);
  if (!s) {
    return (
      <Card className="flex items-start gap-3 p-5 lg:p-6" data-testid="storage-meter" data-level="unknown">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-fill text-ink-soft"><HardDrive className="h-5 w-5" strokeWidth={1.75} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <div className="text-headline font-semibold text-ink">Couldn't check storage</div>
          <p className="mt-0.5 text-footnote text-ink-mute">{failed ? "Studio tries again in 30 seconds. Your work is safe." : "Checking…"}</p>
          {failed && onRetry && <Button size="sm" variant="secondary" icon={RotateCw} className="mt-3" onClick={onRetry}>Try again</Button>}
        </div>
      </Card>
    );
  }
  const width = Math.min(100, Math.max(s.pct, s.used > 0 ? 1.5 : 0));
  return (
    <Card className="p-5 lg:p-6" data-testid="storage-meter" data-level={s.level}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-ink">
            {/* "412 MB used": the figure settles in; the unit is words (a space inside the figure would collapse). */}
            <AnimatedNumber value={Math.round(s.used / 1048576)} className="num text-num-xl" />{" "}
            <span className="ml-0.5 text-title-3 font-medium text-ink-mute">MB used</span>
          </div>
          <div className="tnum mt-1 text-callout text-ink-mute">{String(s.leftWords).replace(/ MB/g, "\u00a0MB")}</div>
        </div>
        <KindLabel className="mt-1">{s.measuredAt ? `Measured ${hhmm(s.measuredAt)}` : "Measured"}</KindLabel>
      </div>
      <div
        className="relative mt-6 h-2 overflow-hidden rounded-full bg-fill"
        role="meter"
        aria-label="Storage used"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(s.pct)}
        aria-valuetext={`${s.usedWords}. ${s.leftWords}.`}
      >
        {/* The fill slides in from the left once (translate, not width): its rounded end keeps its shape. */}
        <m.div
          className={cx("absolute inset-0 rounded-full", BAR[s.level])}
          initial={{ x: "-100%" }}
          animate={{ x: `${width - 100}%` }}
          transition={{ duration: dur.settle, ease: easeDecel, delay: 0.36 }}
        />
        {[WARN_PCT, ALERT_PCT].map((t) => <span key={t} className="absolute top-0 h-full w-[2px] -translate-x-1/2 bg-surface" style={{ left: `${t}%` }} aria-hidden />)}
      </div>
      <div className="relative mt-2 h-4 text-caption text-ink-mute" aria-hidden>
        <span className="absolute -translate-x-full whitespace-nowrap pr-1" style={{ left: `${WARN_PCT}%` }}>Warning</span>
        <span className="absolute right-0 whitespace-nowrap">Almost full</span>
      </div>
      <p className={cx("mt-4 text-callout", s.level === "calm" ? "text-ink-soft" : "text-ink")} data-testid="storage-reason">{s.todo}</p>
      {s.level !== "calm" && (
        <Link to="/published?files=1" className="hit mt-2 inline-flex items-center gap-1 text-callout font-semibold text-ink hover:underline">
          Free up space <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      )}
      {!compact && s.parts.length > 0 && (
        <div className="mt-3">
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="hit -ml-1 inline-flex items-center gap-1 rounded-tag px-1 py-1 text-footnote font-semibold text-ink-soft hover:text-ink">
            <ChevronDown className={cx("h-4 w-4 transition-transform", open && "rotate-180")} aria-hidden /> What uses the space
          </button>
          {open && (
            <ul className="mt-2 space-y-2" data-testid="storage-breakdown">
              {s.parts.map((p) => (
                <li key={p.key} className="flex items-center gap-3 text-footnote">
                  <span className="w-40 shrink-0 text-ink-soft">{p.label}</span>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-fill"><span className="block h-full rounded-full bg-ink/40" style={{ width: `${Math.max(2, (p.bytes / s.used) * 100)}%` }} /></span>
                  <span className="tnum w-16 shrink-0 text-right text-ink-mute">{mb(p.bytes)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}

export const weekWords = (cards) => (cards?.[0]?.week_start ? weekRange(cards[0].week_start) : null);
