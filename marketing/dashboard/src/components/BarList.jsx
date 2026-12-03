// Ranked rows with a soft bar behind each one (UI-SPEC "V6.12 Website: Live now + where visitors come from"): top
// countries, pages and channels. One series, so one colour (chart-1, at a low alpha behind the text; it slides
// in with transform only); the numbers are text in the ink colours, never the bar colour. The number is always printed.
import { cx } from "./ui.jsx";

const int = (v) => Math.round(v).toLocaleString("en-IN");

/**
 * rows: [{key, label, lead?, sub?, value}] largest first. total: the whole the shares are of (shown as "46%" when
 * `share`); the bars are scaled to the largest row so the top one fills the width. columns: two columns from 768 px.
 */
export function BarList({ rows, total, share = false, unit, className, testid, dense = false, columns = false, label }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ol className={cx(columns ? "grid gap-1 md:grid-cols-2 md:gap-x-3" : "space-y-1", className)} data-testid={testid} aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} className={cx("relative flex items-center gap-2.5 overflow-hidden rounded-control px-3", dense ? "min-h-[36px] py-1.5" : "min-h-[44px] py-2")} data-testid="bar-row">
          <span
            className="live-bar pointer-events-none absolute inset-y-0 left-0 w-full rounded-control bg-chart-1/[0.12] dark:bg-chart-1/[0.14]"
            style={{ transform: `translateX(${-(1 - Math.max(0.03, r.value / max)) * 100}%)` }}
            aria-hidden
          />
          {r.lead && <span className="relative shrink-0 text-[18px] leading-none" aria-hidden>{r.lead}</span>}
          <span className="relative min-w-0 flex-1">
            <span className="block truncate text-callout text-ink" title={typeof r.label === "string" ? r.label : undefined}>{r.label}</span>
            {r.sub && <span className="block truncate text-caption text-ink-mute">{r.sub}</span>}
          </span>
          <span className="tnum relative shrink-0 text-callout font-semibold text-ink">
            {int(r.value)}
            {unit && <span className="sr-only"> {unit}</span>}
          </span>
          {share && total > 0 && <span className="tnum relative w-10 shrink-0 text-right text-footnote text-ink-mute">{Math.round((r.value / total) * 100)}%</span>}
        </li>
      ))}
    </ol>
  );
}
