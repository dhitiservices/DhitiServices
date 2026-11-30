import { ArrowDownRight, ArrowUpRight, ArrowRight, CheckCircle2, AlertTriangle, AlertOctagon, HardDrive, BarChart3, Minus } from "lucide-react";
import { Link } from "../lib/router.jsx";
import { Card, Skeleton, EmptyState, cx } from "./ui.jsx";
import { storageState, scorecardRows, mb } from "../lib/learning.js";
import { formatDate, dateOnly } from "../lib/format.js";

/** "Measured" / "Estimate": every number in the studio says which it is. */
export function KindLabel({ kind, className }) {
  const est = kind === "estimate";
  return (
    <span
      className={cx("inline-flex h-[18px] shrink-0 items-center rounded-full px-1.5 text-[10.5px] font-semibold tracking-[0.01em]", est ? "bg-warn/[0.1] text-warn" : "bg-ink/[0.06] text-ink-mute", className)}
      title={est ? "An estimate, not a measured number" : "Measured from our own records"}
    >
      {est ? "Estimate" : "Measured"}
    </span>
  );
}

const LEVEL = {
  calm: { title: "Plenty of space", chip: "Fine", icon: CheckCircle2, bar: "bg-ok", text: "text-ok", tint: "bg-ok/[0.1]" },
  warn: { title: "Storage is filling up", chip: "Filling up", icon: AlertTriangle, bar: "bg-warn", text: "text-warn", tint: "bg-warn/[0.12]" },
  alert: { title: "Storage is almost full", chip: "Almost full", icon: AlertOctagon, bar: "bg-brand-deep", text: "text-brand-ink", tint: "bg-brand/[0.1]" },
};

/** Used / 1 GB from storage_usage(): calm under 70%, amber from 70%, red from 85%, with the reason and what to do. */
export function StorageMeter({ loading, usage, failed }) {
  if (loading) return <Card className="p-5"><Skeleton className="h-4 w-28" /><Skeleton className="mt-4 h-2.5" /><Skeleton className="mt-3 h-4 w-3/4" /></Card>;
  const s = storageState(usage);
  if (!s) {
    return (
      <Card className="flex items-start gap-3 p-5" data-testid="storage-meter" data-level="unknown">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-ink/[0.05] text-ink-soft"><HardDrive className="h-[18px] w-[18px]" /></span>
        <div className="min-w-0">
          <div className="text-callout font-semibold text-ink">Couldn't check storage</div>
          <p className="mt-0.5 text-[12.5px] leading-[17px] text-ink-mute">{failed ? "We try again in 30 seconds. Your work is safe." : "Checking…"}</p>
        </div>
      </Card>
    );
  }
  const L = LEVEL[s.level];
  const width = Math.min(100, Math.max(s.pct, s.used > 0 ? 1.5 : 0));
  return (
    <Card className={cx("p-5", s.level !== "calm" && "shadow-[0_0_0_1px_rgb(var(--warn)/0.25)]", s.level === "alert" && "shadow-[0_0_0_1px_rgb(var(--brand-deep)/0.35)]")} data-testid="storage-meter" data-level={s.level}>
      <div className="flex items-start gap-3">
        <span className={cx("flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]", L.tint, L.text)}><L.icon className="h-[18px] w-[18px]" strokeWidth={2.1} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-callout font-semibold text-ink">{L.title}</h3>
            <KindLabel kind="measured" />
          </div>
          <div className="tnum mt-0.5 text-[12.5px] text-ink-mute"><span className="font-semibold text-ink-soft">{mb(s.used)}</span> of 1 GB used · {s.pct.toLocaleString("en-IN", { maximumFractionDigits: 1 })}%</div>
        </div>
      </div>
      <div
        className="mt-4 h-2.5 overflow-hidden rounded-full bg-ink/[0.08]"
        role="meter"
        aria-label="Storage used"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(s.pct)}
        aria-valuetext={`${mb(s.used)} of 1 GB, ${s.pct}% used. ${L.chip}.`}
      >
        <div className={cx("h-full rounded-full transition-[width] duration-700 ease-apple", L.bar)} style={{ width: `${width}%` }} />
      </div>
      <div className="relative h-0" aria-hidden>
        {[70, 85].map((t) => <span key={t} className="absolute -top-[13px] h-[16px] w-[2px] -translate-x-1/2 rounded-full bg-surface shadow-[0_0_0_0.5px_var(--hairline-strong)]" style={{ left: `${t}%` }} />)}
      </div>
      <div className="relative mt-1 h-3 text-[10.5px] font-medium text-ink-faint" aria-hidden>
        <span className="absolute -translate-x-1/2" style={{ left: "70%" }}>70%</span>
        <span className="absolute -translate-x-1/2" style={{ left: "85%" }}>85%</span>
      </div>
      <p className="mt-2.5 text-[12.5px] leading-[17px] text-ink-soft" data-testid="storage-reason">{s.reason} {s.todo}</p>
      {s.level !== "calm" && (
        <Link to="/published" className={cx("mt-3 inline-flex items-center gap-1 text-callout font-semibold hover:underline", s.level === "alert" ? "text-brand-ink" : "text-ink")}>
          Free up space in Live <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      )}
    </Card>
  );
}

function Trend({ t }) {
  if (!t) return null;
  const Icon = t.dir === "up" ? ArrowUpRight : t.dir === "down" ? ArrowDownRight : Minus;
  const words = t.dir === "same" ? `Same as last week` : `${t.dir === "up" ? "Up" : "Down"} from ${t.prev} last week`;
  return (
    <span className={cx("inline-flex items-center gap-0.5 text-[11.5px] font-semibold", t.good === true ? "text-ok" : t.good === false ? "text-warn" : "text-ink-mute")} title={words}>
      <Icon className="h-3.5 w-3.5" strokeWidth={2.4} aria-hidden />
      <span className="sr-only">{words}</span>
      <span aria-hidden>{t.dir === "same" ? "same" : `from ${t.prev}`}</span>
    </span>
  );
}

/** The latest weekly scorecard, compact, with the change from the week before. */
export function Scorecard({ loading, cards, failed }) {
  if (failed) return <Card><EmptyState icon={BarChart3} title="Couldn't load the numbers" className="!py-10">We try again in 30 seconds.</EmptyState></Card>;
  if (loading || cards === null) return <Card className="grid gap-2 p-4 sm:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14" />)}</Card>;
  const rows = scorecardRows(cards);
  if (!rows.length) {
    return <Card><EmptyState icon={BarChart3} title="No weekly numbers yet" className="!py-10">They arrive after the next weekly run, every Monday.</EmptyState></Card>;
  }
  return (
    <Card className="overflow-hidden" data-testid="scorecard">
      <ul className="-mb-px grid sm:grid-cols-2">
        {rows.map((r) => (
          <li key={r.key} className="flex min-w-0 items-center gap-3 border-b border-[color:var(--hairline)] px-4 py-3 sm:odd:border-r">
            <div className="min-w-0 flex-1">
              <div className="text-[12.5px] font-medium leading-[17px] text-ink-soft">{r.short || r.label}</div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                {r.value !== null ? (
                  <span className="tnum text-[19px] font-bold leading-6 tracking-[-0.02em] text-ink">{r.value}</span>
                ) : (
                  <span className="text-callout font-semibold text-ink-mute">{r.why}</span>
                )}
                {r.value !== null && <Trend t={r.trend} />}
              </div>
            </div>
            {r.value !== null && <KindLabel kind={r.kind} />}
          </li>
        ))}
      </ul>
    </Card>
  );
}

export const weekWords = (cards) => (cards?.[0]?.week_start ? `Week of ${formatDate(dateOnly(cards[0].week_start), { day: "numeric", month: "short" })}` : null);
