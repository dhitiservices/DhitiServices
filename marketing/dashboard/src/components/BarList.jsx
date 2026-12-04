// Ranked rows with a soft bar behind each one (UI-SPEC "V6.12 Website: Live now + where visitors come from"; DESIGN-V7
// 6.12): top countries, pages and channels. One series, so one colour (chart-1 at a low alpha behind the text). The
// bars slide in once, with transform only, the first time the list is seen (instant for reduced motion); the numbers
// are text in the ink colours, never the bar colour. The number is always printed.
import { useEffect, useRef, useState } from "react";
import { cx } from "./ui.jsx";

const int = (v) => Math.round(v).toLocaleString("en-IN");

/** True once the element has been on screen (IntersectionObserver, once). True at once where IO is missing, and before
 *  printing; a fallback timer sets it too, so a bar is never left empty in a capture or a slow webview. */
export function useSeen() {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setSeen(true); return undefined; }
    const show = () => { setSeen(true); stop(); };
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) show(); }, { rootMargin: "0px 0px -8% 0px" });
    const t = setTimeout(show, 1200);
    const stop = () => { io.disconnect(); clearTimeout(t); window.removeEventListener("beforeprint", show); };
    io.observe(el);
    window.addEventListener("beforeprint", show);
    return stop;
  }, []);
  return [ref, seen];
}

/**
 * rows: [{key, label, lead?, sub?, value}] largest first. total: the whole the shares are of (shown as "46%" when
 * `share`); the bars are scaled to the largest row so the top one fills the width. columns: two columns from 768 px.
 */
export function BarList({ rows, total, share = false, unit, className, testid, dense = false, columns = false, label }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const [ref, seen] = useSeen();
  return (
    <ol ref={ref} className={cx(columns ? "grid gap-1 md:grid-cols-2 md:gap-x-4" : "space-y-1", className)} data-testid={testid} aria-label={label}>
      {rows.map((r, i) => (
        <li key={r.key} className={cx("relative flex items-center gap-2.5 overflow-hidden rounded-tag px-2.5", dense ? "min-h-[36px] py-1.5" : "min-h-[44px] py-2")} data-testid="bar-row">
          <span
            className="live-bar pointer-events-none absolute inset-y-0 left-0 w-full rounded-tag bg-chart-1/[0.09] dark:bg-chart-1/[0.13]"
            style={{ transform: `translateX(${seen ? -(1 - Math.max(0.03, r.value / max)) * 100 : -100}%)`, transitionDelay: seen ? `${Math.min(i, 8) * 30}ms` : undefined }}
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
          {share && total > 0 && <span className="tnum relative w-9 shrink-0 text-right text-footnote text-ink-mute">{Math.round((r.value / total) * 100)}%</span>}
        </li>
      ))}
    </ol>
  );
}
