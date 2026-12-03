import { useState } from "react";
import { ArrowRight, HardDrive, BarChart3, ChevronDown, RotateCw } from "lucide-react";
import { Link } from "../lib/router.jsx";
import { Card, Skeleton, EmptyState, Button, cx } from "./ui.jsx";
import { storageState, scorecardRows, mb, WARN_PCT, ALERT_PCT } from "../lib/learning.js";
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
 * UI-SPEC D.9: "412 MB used", "About 612 MB left of 1,024 MB" (1 MB = 1,048,576 bytes everywhere), ticks labelled
 * Warning and Almost full, a measured time, and what uses the space. If the call fails it says so (never a zero bar).
 * `live` is the Automatic clean-up switch (D4); the copy follows it.
 */
export function StorageMeter({ loading, usage, failed, live, onRetry, compact }) {
  const [open, setOpen] = useState(false);
  if (loading) return <Card className="p-4 lg:p-6"><Skeleton className="h-8 w-40" /><Skeleton className="mt-3 h-4 w-56" /><Skeleton className="mt-5 h-2" /></Card>;
  const s = storageState(usage, live);
  if (!s) {
    return (
      <Card className="flex items-start gap-3 p-4 lg:p-6" data-testid="storage-meter" data-level="unknown">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-fill text-ink-soft"><HardDrive className="h-5 w-5" strokeWidth={1.75} /></span>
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
    <Card className="p-4 lg:p-6" data-testid="storage-meter" data-level={s.level}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="tnum text-number-l font-bold text-ink">{s.usedWords}</div>
          <div className="tnum mt-1 text-callout text-ink-mute">{s.leftWords}</div>
        </div>
        <KindLabel>{s.measuredAt ? `Measured ${hhmm(s.measuredAt)}` : "Measured"}</KindLabel>
      </div>
      <div
        className="relative mt-5 h-2 overflow-hidden rounded-full bg-fill"
        role="meter"
        aria-label="Storage used"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(s.pct)}
        aria-valuetext={`${s.usedWords}. ${s.leftWords}.`}
      >
        <div className={cx("h-full rounded-full", BAR[s.level])} style={{ width: `${width}%` }} />
        {[WARN_PCT, ALERT_PCT].map((t) => <span key={t} className="absolute top-0 h-full w-[2px] -translate-x-1/2 bg-surface" style={{ left: `${t}%` }} aria-hidden />)}
      </div>
      <div className="relative mt-1.5 h-4 text-caption text-ink-mute" aria-hidden>
        <span className="absolute -translate-x-full whitespace-nowrap pr-1" style={{ left: `${WARN_PCT}%` }}>Warning</span>
        <span className="absolute right-0 whitespace-nowrap">Almost full</span>
      </div>
      <p className={cx("mt-3 text-callout", s.level === "calm" ? "text-ink-soft" : "text-ink")} data-testid="storage-reason">{s.todo}</p>
      {s.level !== "calm" && (
        <Link to="/published?files=1" className="hit mt-2 inline-flex items-center gap-1 text-callout font-semibold text-ink hover:underline">
          Free up space <ArrowRight className="h-4 w-4" />
        </Link>
      )}
      {!compact && s.parts.length > 0 && (
        <div className="mt-3">
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="hit -ml-1 inline-flex items-center gap-1 rounded-tag px-1 py-1 text-footnote font-semibold text-ink-soft hover:text-ink">
            <ChevronDown className={cx("h-4 w-4 transition-transform", open && "rotate-180")} /> What uses the space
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

/** Last week in words and in the tone of the change: "Better than last week (0.9)" (critique 2 #12). */
function Change({ r }) {
  const t = r.trend;
  if (!t) return <span className="text-footnote text-ink-mute">{r.change}</span>;
  const words = t.dir === "same" ? "Same as last week" : t.good ? "Better than last week" : "Worse than last week";
  return (
    <span className={cx("text-footnote", t.good === true ? "font-medium text-ok" : t.good === false ? "font-medium text-warn" : "text-ink-mute")} data-testid="score-change">
      {words} <span className="tnum font-normal text-ink-mute">({t.prev})</span>
    </span>
  );
}

function Tile({ r, open, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="card flex min-h-[120px] flex-col items-start p-4 text-left card-interactive"
      data-testid="score-tile"
      data-kind={r.kind}
    >
      <span className="line-clamp-2 min-h-[36px] text-footnote font-semibold text-ink-mute">{r.label}</span>
      <span className={cx("tnum mt-1.5", r.value !== null ? "text-title-1 font-bold text-ink lg:text-number-l" : "text-title-1 font-bold text-ink-mute")}>{r.value ?? "—"}{r.value !== null && r.suffix && <span className="text-footnote font-medium text-ink-mute">{r.suffix}</span>}</span>
      <span className="mt-1"><Change r={r} /></span>
      {/* Every number is measured unless it says otherwise: the label shows only for the exceptions. */}
      {/* A missing number already says why in words ("Not connected yet"), so no second label for it (critique v7 #24). */}
      {r.kind !== "Measured" && r.value !== null && <span className="mt-auto pt-2"><KindLabel kind={r.kind} /></span>}
      {open && r.note && <span className="mt-2 text-footnote text-ink-soft">{r.note}</span>}
    </button>
  );
}

/**
 * UI-SPEC E.2: the week's tiles (2 columns phone, 3 desktop), then the 30-day numbers in their own row, "Last 30
 * days". Tiles are measured unless a label says Estimate, Not connected or Not measured. Tap: the note.
 */
export function Scorecard({ loading, cards, failed }) {
  const [open, setOpen] = useState(null);
  if (failed) return <Card><EmptyState icon={BarChart3} title="Couldn't load the numbers">Studio tries again in 30 seconds.</EmptyState></Card>;
  if (loading || cards === null) return <div className="grid grid-cols-2 gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[120px] rounded-control" />)}</div>;
  const rows = scorecardRows(cards);
  if (!rows.length) return <Card><EmptyState icon={BarChart3} title="No weekly numbers yet">They arrive every Monday, with the new blogs.</EmptyState></Card>;
  const week = rows.filter((r) => !r.window);
  const month = rows.filter((r) => r.window);
  const tile = (r) => <Tile key={r.key} r={r} open={open === r.key} onToggle={() => setOpen(open === r.key ? null : r.key)} />;
  return (
    <div data-testid="scorecard">
      <p className="mb-3 text-footnote text-ink-mute">Measured from Studio's own records, unless a number says otherwise.</p>
      <div className="grid grid-cols-2 gap-3">{week.map(tile)}</div>
      {month.length > 0 && (
        <>
          <h3 className="mb-3 mt-6 text-title-3 font-semibold text-ink">Last 30 days</h3>
          <div className="grid grid-cols-2 gap-3">{month.map(tile)}</div>
        </>
      )}
    </div>
  );
}

export const weekWords = (cards) => (cards?.[0]?.week_start ? weekRange(cards[0].week_start) : null);
