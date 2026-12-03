// Figures (DESIGN-V7 3.11 to 3.13): AnimatedNumber, StatTile, Sparkline and MiniBars. Hand-written, no dependency.
// Honest numbers: the DOM text is always the final formatted value (tests, screen readers and copy-paste read the
// truth from the first frame); the motion is purely visual and is off for reduced motion. No count-up from zero.
import { useEffect, useLayoutEffect, useRef } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { KindChip, cx } from "./ui.jsx";

const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Each character rises in once when first seen; when the value changes, only the changed digits roll (the outgoing
 * digit is drawn by ::before from data-prev, so it is never a text node: innerText reads "10", never "1110").
 */
export function AnimatedNumber({ value, format = (v) => (v == null ? "" : Number(v).toLocaleString("en-IN")), className }) {
  const text = format(value);
  const ref = useRef(null);
  const prev = useRef(text);
  const chars = [...text];

  useEffect(() => {
    const el = ref.current;
    if (!el || reduced() || !("IntersectionObserver" in window)) return undefined;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { el.classList.add("anum-in"); io.disconnect(); } });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    const old = prev.current;
    prev.current = text;
    if (!el || old === text || reduced()) return undefined;
    const cells = [...el.children];
    const o = [...old];
    const timers = [];
    cells.forEach((c, i) => {
      const before = o[o.length - cells.length + i];
      if (before !== undefined && before !== chars[i] && /\d/.test(chars[i])) {
        c.setAttribute("data-prev", before);
        timers.push(setTimeout(() => c.removeAttribute("data-prev"), 260));
      }
    });
    return () => timers.forEach(clearTimeout);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <span ref={ref} className={cx("anum", className)}>
      {chars.map((ch, i) => (
        // Keyed from the right so a digit keeps its cell when the number grows.
        <span key={chars.length - i} className="anum-d" style={{ "--i": i }}><span>{ch}</span></span>
      ))}
    </span>
  );
}

/** Sparkline: 2 px chart-1 line, soft area, last point dot. Gaps for missing days (never zero). aria-hidden. */
export function Sparkline({ values, width = 72, height = 24, className }) {
  const nums = values.filter((v) => v != null);
  if (nums.length < 2) return null;
  const lo = Math.min(...nums), hi = Math.max(...nums), span = hi - lo || 1;
  const x = (i) => (i / (values.length - 1)) * (width - 4) + 2;
  const y = (v) => height - 3 - ((v - lo) / span) * (height - 6);
  let d = "", pen = false, lastI = -1;
  values.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; lastI = i; });
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} className={cx("overflow-visible", className)} aria-hidden>
      <path d={d} fill="none" stroke="rgb(var(--chart-1))" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={x(lastI)} cy={y(values[lastI])} r="3" fill="rgb(var(--chart-1))" stroke="rgb(var(--surface))" strokeWidth="2" />
    </svg>
  );
}

/** Mini bars growing from the baseline once (scaleY). highlight: index of the bar drawn in chart-highlight. */
export function MiniBars({ values, height = 40, highlight = -1, wide, className }) {
  const max = Math.max(1, ...values.map((v) => v || 0));
  return (
    <span className={cx("flex items-end", wide ? "gap-[2px]" : "gap-[2px]", className)} style={{ height }} aria-hidden>
      {values.map((v, i) => (
        <span
          key={i}
          className={cx("minibar rounded-t-[2px]", wide ? "w-1.5" : "w-1", i === highlight ? "bg-chart-highlight" : "bg-chart-1/70")}
          style={{ height: `${Math.max(4, ((v || 0) / max) * 100)}%`, "--i": i }}
        />
      ))}
    </span>
  );
}

/**
 * A stat tile (3.12): label on top, the figure in Space Grotesk, then a delta line or the KindChip; optional
 * sparkline. value null with kind "unavailable": "Not connected" in words, no dash glyph.
 */
export function StatTile({ label, value, format, kind, delta, spark, onClick, className, testid, ...rest }) {
  const As = onClick ? "button" : "div";
  const missing = value == null;
  return (
    <As type={onClick ? "button" : undefined} onClick={onClick} className={cx("card flex min-w-0 flex-col p-4 text-left lg:p-5", onClick && "card-interactive", className)} data-testid={testid} {...rest}>
      <span className="text-footnote font-medium text-ink-mute">{label}</span>
      {missing
        ? <span className="mt-2 text-[15px] leading-[22px] text-ink-mute">Not connected</span>
        : <AnimatedNumber value={value} format={format} className="num mt-1.5 text-num-l text-ink" />}
      <span className="mt-auto flex items-end justify-between gap-2 pt-2.5">
        {delta ? (
          <span className={cx("tnum inline-flex items-center gap-1 text-footnote", delta.tone === "ok" ? "text-ok" : delta.tone === "danger" ? "text-danger" : "text-ink-mute")}>
            {delta.dir === "up" ? <ArrowUpRight className="h-3.5 w-3.5" aria-hidden /> : delta.dir === "down" ? <ArrowDownRight className="h-3.5 w-3.5" aria-hidden /> : null}
            {delta.text}
          </span>
        ) : kind ? <KindChip kind={kind} /> : <span />}
        {spark && <Sparkline values={spark} />}
      </span>
    </As>
  );
}
