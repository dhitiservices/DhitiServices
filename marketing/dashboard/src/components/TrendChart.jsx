// A small daily line chart (UI-SPEC "V6.5 Website page", dataviz rules): one series, so no legend (the title names
// it); a 2 px line in the info blue; recessive grid; a gap where a day has no number (never drawn as zero); a
// crosshair and a tooltip on hover or touch; the numbers as a table for screen readers. No chart library.
import { useId, useMemo, useRef, useState } from "react";
import { cx } from "./ui.jsx";
import { shortDay } from "../lib/site.js";

const W = 320;
const PAD = { t: 8, b: 8 };

/**
 * points: [{day:'YYYY-MM-DD', value:number|null}] oldest first. fmt(value) -> text. Counts run from 0 to a rounded
 * maximum. With `max` (scores out of 100) and no `min`, the bottom is the lowest value rounded down to 10, so a small
 * change still shows; both ends are labelled. compact: a shorter plot for a row of three.
 */
export function TrendChart({ title, points, fmt = (v) => String(v), min, max, empty, testid, footnote, compact }) {
  const H = compact ? 64 : 112;
  const id = useId();
  const box = useRef(null);
  const [hover, setHover] = useState(null);
  const values = points.map((p) => p.value).filter((v) => v != null);
  const has = values.length > 0;

  const scale = useMemo(() => {
    const lo = min ?? (max != null && values.length ? Math.max(0, Math.floor((Math.min(...values) - 5) / 10) * 10) : 0);
    let hi = max ?? Math.max(1, ...values);
    if (max == null) {
      const step = 10 ** Math.floor(Math.log10(hi));
      hi = Math.ceil(hi / step) * step;
    }
    return { lo, hi };
  }, [min, max, values.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  const x = (i) => (points.length <= 1 ? W / 2 : (i / (points.length - 1)) * W);
  const y = (v) => PAD.t + (1 - (v - scale.lo) / (scale.hi - scale.lo || 1)) * (H - PAD.t - PAD.b);

  // Path with gaps: a day without a number starts a new segment.
  const d = useMemo(() => {
    let s = "";
    let pen = false;
    points.forEach((p, i) => {
      if (p.value == null) { pen = false; return; }
      s += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`;
      pen = true;
    });
    return s;
  }, [points, scale, H]); // eslint-disable-line react-hooks/exhaustive-deps
  // A single day between gaps has no line: give it a dot so it is not lost.
  const lone = points.map((p, i) => ({ p, i })).filter(({ p, i }) => p.value != null && points[i - 1]?.value == null && points[i + 1]?.value == null);
  const last = [...points].reverse().find((p) => p.value != null);

  const onMove = (e) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || !points.length) return;
    const fx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    let i = Math.round(fx * (points.length - 1));
    // Snap to the nearest day that has a number.
    if (points[i]?.value == null) {
      let best = null;
      points.forEach((p, j) => { if (p.value != null && (best == null || Math.abs(j - i) < Math.abs(best - i))) best = j; });
      if (best == null) return;
      i = best;
    }
    setHover(i);
  };

  const hp = hover != null ? points[hover] : null;
  return (
    <figure className="card min-w-0 p-4" data-testid={testid} aria-labelledby={`${id}-t`}>
      <figcaption className="flex items-baseline justify-between gap-3">
        <span id={`${id}-t`} className="text-callout font-semibold text-ink">{title}</span>
        {has && last && <span className="tnum shrink-0 text-footnote text-ink-mute">Latest {fmt(last.value)}</span>}
      </figcaption>
      {!has ? (
        <p className={cx("mt-3 flex items-center justify-center rounded-xl bg-fill px-4 text-center text-footnote text-ink-mute", compact ? "min-h-[64px]" : "min-h-[112px]")}>{empty || "No data yet."}</p>
      ) : (
        <>
          <div
            ref={box}
            className="relative mt-3 touch-pan-y select-none"
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setHover(null)}
            aria-hidden
          >
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block w-full overflow-visible" style={{ height: H }}>
              {[0, 0.5, 1].map((f) => (
                <line key={f} x1="0" x2={W} y1={PAD.t + f * (H - PAD.t - PAD.b)} y2={PAD.t + f * (H - PAD.t - PAD.b)} stroke="var(--hairline)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
              ))}
              <path d={d} fill="none" stroke="rgb(var(--info))" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              {hp && <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} stroke="rgb(var(--ink-icon))" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
            </svg>
            {/* Dots in HTML so they stay round on a stretched SVG. */}
            {lone.map(({ p, i }) => <span key={p.day} className="absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-info" style={{ left: `${(x(i) / W) * 100}%`, top: y(p.value) }} />)}
            {hp && (
              <>
                <span className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-info ring-2 ring-[rgb(var(--surface))]" style={{ left: `${(x(hover) / W) * 100}%`, top: y(hp.value) }} />
                <span
                  className="tnum pointer-events-none absolute -top-1 z-10 whitespace-nowrap rounded-lg bg-surface-3 px-2 py-1 text-footnote text-ink shadow-pop"
                  style={{ left: `${(x(hover) / W) * 100}%`, transform: `translate(${hover / Math.max(1, points.length - 1) > 0.6 ? "-100%" : hover / Math.max(1, points.length - 1) < 0.4 ? "0" : "-50%"}, -100%)` }}
                >
                  <span className="font-semibold">{fmt(hp.value)}</span> <span className="text-ink-mute">{shortDay(hp.day)}</span>
                </span>
              </>
            )}
            <span className="tnum pointer-events-none absolute left-0 -translate-y-1/2 bg-surface pr-1 text-caption text-ink-mute" style={{ top: PAD.t }}>{fmt(scale.hi)}</span>
            <span className="tnum pointer-events-none absolute left-0 -translate-y-1/2 bg-surface pr-1 text-caption text-ink-mute" style={{ top: H - PAD.b }}>{fmt(scale.lo)}</span>
          </div>
          <div className="tnum mt-2.5 flex justify-between text-caption text-ink-mute" aria-hidden>
            <span>{shortDay(points[0]?.day)}</span>
            <span>{shortDay(points[points.length - 1]?.day)}</span>
          </div>
          <table className="sr-only">
            <caption>{title}, by day</caption>
            <thead><tr><th scope="col">Day</th><th scope="col">Value</th></tr></thead>
            <tbody>{points.filter((p) => p.value != null).map((p) => <tr key={p.day}><td>{shortDay(p.day)}</td><td>{fmt(p.value)}</td></tr>)}</tbody>
          </table>
        </>
      )}
      {footnote && <p className={cx("mt-2 text-caption text-ink-mute")}>{footnote}</p>}
    </figure>
  );
}
