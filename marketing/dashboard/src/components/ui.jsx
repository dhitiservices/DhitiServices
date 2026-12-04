import { forwardRef, useEffect, useId, useState } from "react";
import { m as motion } from "framer-motion";
import { Check, Copy, Minus, Plus } from "lucide-react";
import { spring, snappy } from "../lib/motion.js";
import { Glide } from "./Glide.jsx";
import { copyText } from "../lib/media.js";

export const cx = (...a) => a.filter(Boolean).join(" ");

/* ---------------------------------------------------------------- Button (DESIGN-V7 3.1) */
// One red per screen: `primary` is the Dhiti red gradient (Approve, Save, Review now). `secondary` is a white surface
// with a hairline, `plain` is ink (not red), `inverse` sits on the ink hero, `danger` opens a delete flow and
// `destructive` (flat, no glow) is the final delete step only. Hover fills are layers whose opacity changes.
const VARIANTS = {
  primary: "btn-primary disabled:opacity-40",
  secondary: "btn-secondary disabled:opacity-40",
  plain: "text-ink-soft hover:bg-fill hover:text-ink active:bg-fill-strong disabled:opacity-40",
  danger: "bg-surface text-danger shadow-[0_0_0_1px_rgb(var(--danger)/0.35)] hover:bg-danger-tint disabled:opacity-40",
  destructive: "btn-destructive bg-danger-fill text-white hover:opacity-90 disabled:opacity-40",
  inverse: "bg-white text-[#15161A] shadow-xs hover:bg-cream disabled:opacity-40",
};
// Old names still used here and there map to the new set.
VARIANTS.dark = VARIANTS.primary;
VARIANTS.ghost = VARIANTS.plain;
VARIANTS.tinted = VARIANTS.secondary;
// Phones (< 1024 px): md and sm render 44 px high (iOS minimum target); desktop keeps 40 and 32.
const SIZES = {
  sm: "h-11 px-3.5 text-footnote gap-1.5 rounded-control lg:h-8 lg:px-3",
  md: "h-11 px-4 text-callout gap-2 rounded-control lg:h-10",
  lg: "h-[52px] px-5 text-headline gap-2 rounded-control",
};
const ICON = { sm: "h-4 w-4", md: "h-[18px] w-[18px]", lg: "h-5 w-5" };

export const Button = forwardRef(function Button(
  { variant = "secondary", size = "md", icon: Icon, iconRight: IconRight, className, children, loading, kbd, ...rest },
  ref,
) {
  return (
    <motion.button
      ref={ref}
      whileTap={rest.disabled ? undefined : { scale: 0.97 }}
      transition={snappy}
      className={cx(
        "hit relative inline-flex select-none items-center justify-center whitespace-nowrap font-semibold transition-[background-color,color,opacity] duration-quick disabled:cursor-not-allowed",
        VARIANTS[variant] || VARIANTS.secondary, SIZES[size], className,
      )}
      {...rest}
    >
      {loading ? <Spinner className={ICON[size]} /> : Icon && <Icon className={ICON[size]} strokeWidth={size === "lg" ? 1.75 : 2} aria-hidden />}
      {children}
      {IconRight && <IconRight className="h-4 w-4 opacity-70" strokeWidth={2} aria-hidden />}
      {kbd && size !== "lg" && (variant === "primary" || variant === "secondary" || variant === "dark") && (
        <Kbd className="ml-1 hidden lg:inline-flex" inverted={variant === "primary" || variant === "dark"}>{kbd}</Kbd>
      )}
    </motion.button>
  );
});

export function IconButton({ icon: Icon, label, className, size = "md", active, ...rest }) {
  return (
    <motion.button
      whileTap={{ scale: 0.94 }}
      transition={snappy}
      aria-label={label}
      title={label}
      className={cx(
        "hit inline-flex shrink-0 items-center justify-center rounded-control text-ink-soft transition-colors duration-quick hover:bg-fill hover:text-ink active:bg-fill-strong disabled:opacity-40",
        size === "sm" ? "h-8 w-8" : size === "lg" ? "h-11 w-11" : "h-10 w-10",
        active && "bg-fill text-ink",
        className,
      )}
      {...rest}
    >
      <Icon className={size === "sm" ? "h-4 w-4" : "h-5 w-5"} strokeWidth={size === "sm" ? 2 : 1.75} />
    </motion.button>
  );
}

export function Spinner({ className = "h-4 w-4" }) {
  return (
    <svg className={cx("animate-spin", className)} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Kbd({ children, className, inverted }) {
  return (
    <kbd
      className={cx(
        "inline-flex h-5 min-w-[20px] items-center justify-center rounded-[6px] px-1 text-caption font-medium leading-none tracking-normal",
        inverted ? "bg-black/20 text-white" : "bg-fill text-ink-soft shadow-hair-b",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

/* ---------------------------------------------------------------- Status chip (DESIGN-V7 3.3) */
// Status chips are neutral with a small tone dot for "brand" (needs you: a red dot) and "info" (a blue dot), so red and
// blue stay accents; ok, warn and danger keep a calm tint because the tint itself carries the meaning (critique v7 #5, #7).
const TONES = {
  brand: "bg-fill text-ink-soft",
  ok: "bg-ok-tint text-ok",
  warn: "bg-warn-tint text-warn",
  danger: "bg-danger-tint text-danger",
  info: "bg-fill text-ink-soft",
  active: "bg-fill text-ink-soft",
  neutral: "bg-fill text-ink-soft",
};
// "Needs you" is an ink dot: red stays for the shell, the one primary action and real failures (DESIGN-V7 8.1).
const DOT = { brand: "bg-ink", ok: "bg-ok", warn: "bg-warn", danger: "bg-danger", info: "bg-info", active: "bg-ink-mute", neutral: "bg-ink-mute" };

// quiet: a neutral chip that keeps only the tone's 6 px dot (calm status lists); "active" there is the live green dot.
const QUIET_DOT = { ...DOT, active: "bg-ok" };

export function Chip({ tone = "neutral", pulse, children, className, dot, size = "md", quiet, ...rest }) {
  const showDot = dot ?? (tone !== "neutral" || pulse);
  return (
    <span {...rest} className={cx(
      "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-semibold",
      size === "sm" ? "h-6 px-2.5 text-caption" : "h-6 px-2.5 text-footnote max-lg:h-[26px]",
      quiet ? TONES.neutral : TONES[tone] || TONES.neutral, className,
    )}>
      {showDot && <span className={cx("h-1.5 w-1.5 shrink-0 rounded-full", (quiet ? QUIET_DOT : DOT)[tone] || DOT.neutral, pulse && "pulse-dot")} aria-hidden />}
      {children}
    </span>
  );
}

export function StatusChip({ map, status, size, quiet, className }) {
  const m = map[status] || { label: status || "Unknown", tone: "neutral" };
  return <Chip tone={m.tone} pulse={m.pulse} size={size} quiet={quiet} dot={quiet || undefined} className={className}>{m.label}</Chip>;
}

/** The label every number carries (v6.5): MEASURED, ESTIMATE or UNAVAILABLE. The uppercase is literal text (tests).
 *  MEASURED is the normal case, so it is the quietest (an outline); only ESTIMATE gets a tint. */
export function KindChip({ kind, className }) {
  const k = kind === "measured" ? { cls: "hairline text-ink-mute", label: "MEASURED" } : kind === "estimate" ? { cls: "bg-warn-tint text-warn", label: "ESTIMATE" } : { cls: "bg-fill text-ink-mute", label: "UNAVAILABLE" };
  return <span className={cx("inline-flex h-[22px] shrink-0 items-center whitespace-nowrap rounded-tag px-2 text-kind font-semibold", k.cls, className)}>{k.label}</span>;
}

/** Count badge (3.3): red only for the needs-you count; everything else neutral. */
export function CountBadge({ count, urgent, className, label }) {
  if (!count) return null;
  return (
    <span
      className={cx("tnum inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-caption font-bold tracking-normal", urgent ? "bg-badge text-white" : "badge-neutral text-ink-soft", className)}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {count}
    </span>
  );
}

/* ---------------------------------------------------------------- Skeleton (3.9) */
export function Skeleton({ className, style }) {
  return <div className={cx("skeleton", className)} style={style} aria-hidden />;
}

/* ---------------------------------------------------------------- Empty state (3.10) */
/**
 * A soft cream "token" with the glyph in deep red (the one red detail on an empty screen), a Jakarta title and plain
 * words. `shapes` (optional) adds two still orbs behind the token, for full-page empty and done states only.
 */
/** The 3.10 token: a 72 px hero-cream squircle with a 28 px glyph. tone "tint" (default: the empty screen's one red
 * detail) or "ink" where the screen allows no red (the Library drop zone at rest). */
export function Token({ icon: Icon, tone = "tint", className }) {
  return (
    <span className={cx("hero-cream relative flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-sheet !shadow-sm", className)} aria-hidden>
      <Icon className={cx("h-7 w-7", tone === "ink" ? "text-ink-soft" : "text-tint")} strokeWidth={1.5} aria-hidden />
    </span>
  );
}

export function EmptyState({ icon: Icon, title, children, action, className, shapes }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={spring}
      className={cx("relative mx-auto flex max-w-[400px] flex-col items-center px-6 py-12 text-center", className)}
    >
      {Icon && (
        <div className="relative mb-5">
          {shapes && (
            <span className="pointer-events-none absolute inset-0" aria-hidden>
              <span className="orb -left-14 -top-6 h-16 w-16" style={{ "--orb": "#FFC2B8" }} />
              <span className="orb -right-12 top-8 h-10 w-10" style={{ "--orb": "#D8CBC1" }} />
            </span>
          )}
          <Token icon={Icon} />
        </div>
      )}
      <div className="text-title-2 font-semibold text-ink">{title}</div>
      {children && <div className="mt-2 max-w-[44ch] text-pretty text-body text-ink-mute">{children}</div>}
      {action && <div className="mt-6">{action}</div>}
    </motion.div>
  );
}

/* ---------------------------------------------------------------- Segmented control and Tabs (3.4) */
/**
 * Single choice: radiogroup semantics with roving focus (arrow keys move and select). A warm track with a raised
 * thumb that glides between segments; the chosen label is also 600 ink (the thumb is never the only cue).
 * variant="tabs": same props and ARIA, no track, a 2 px ink underline (page-level views with 4+ options on desktop).
 */
export function Segmented({ value, onChange, options, className, size = "md", layoutId, label, variant }) {
  const id = useId();
  const onKeyDown = (e) => {
    const i = options.findIndex((o) => o.value === value);
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = options[(i + step + options.length) % options.length];
    onChange(next.value);
    requestAnimationFrame(() => e.currentTarget?.querySelector('[aria-checked="true"]')?.focus());
  };
  const small = size === "sm";
  const tabs = variant === "tabs";
  const glide = layoutId || `seg-${id}`;
  return (
    <div
      data-glide
      className={cx("relative inline-flex", tabs ? "gap-1 shadow-hair-b" : "rounded-control bg-surface-sunken p-[3px]", className)}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={o.label ? undefined : o.ariaLabel || o.title || String(o.value)}
            title={o.label ? undefined : o.ariaLabel || o.title}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cx(
              "relative flex flex-auto items-center justify-center gap-1.5 whitespace-nowrap transition-colors duration-quick",
              tabs
                ? "h-11 px-3 text-[15px] lg:h-10"
                : cx("rounded-[9px]", small ? "hit h-8 px-2.5 text-footnote" : "h-11 px-3 text-callout lg:h-[34px] lg:px-2.5"),
              active ? "font-semibold text-ink" : cx("font-medium hover:text-ink", tabs ? "text-ink-mute" : "text-ink-soft"),
            )}
          >
            {active && (
              <Glide
                id={glide}
                className={tabs
                  ? "absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-ink"
                  : "absolute inset-0 rounded-[9px] bg-seg-thumb shadow-seg"}
              />
            )}
            <span className="relative z-[1] flex items-center gap-1">
              {o.icon && <o.icon className="h-4 w-4" strokeWidth={2} />}
              {o.label}
              {o.count != null && o.count > 0 && <span className={cx("tnum font-medium", active ? "text-ink-soft" : "text-ink-mute")}>{o.count}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
export const Tabs = (props) => <Segmented {...props} variant="tabs" />;

/* ---------------------------------------------------------------- Card + section (3.2) */
// Depth means importance: plain < raised < hero. One hero per page; heroes are rounder.
const CARD = {
  plain: "card",
  raised: "card-raised",
  glass: "glass-card rounded-sheet lg:rounded-hero",
  hero: "hero-ink overflow-hidden rounded-sheet lg:rounded-hero",
  "hero-ink": "hero-ink overflow-hidden rounded-sheet lg:rounded-hero",
  "hero-cream": "hero-cream overflow-hidden rounded-sheet lg:rounded-hero",
};
export function Card({ className, children, as: As = "div", variant = "plain", interactive, ...rest }) {
  return <As className={cx(CARD[variant] || CARD.plain, interactive && "card-interactive", className)} {...rest}>{children}</As>;
}

/** True while the media query matches (re-renders on change). */
export function useMedia(q) {
  const [m, setM] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(q).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(q);
    if (!mq) return undefined;
    const on = () => setM(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [q]);
  return m;
}

/** A page section's heading (one heading system: title-2, 20/26 600 ink). A 13/18 List header only sits right above a
 *  List, never as a section's only heading. */
export function SectionTitle({ children, action, className, id }) {
  return (
    <div className={cx("mb-3 flex items-end justify-between gap-3", className)}>
      <h2 id={id} className="text-title-2 font-semibold text-ink">{children}</h2>
      {action}
    </div>
  );
}

/* ---------------------------------------------------------------- Form (3.5) */
/**
 * Labelled form row. Wraps a single control in <label> by default; pass as="div" for composite controls (token
 * inputs, button groups), which would otherwise turn a click on the label into a click on their first button.
 */
export function Field({ label, hint, counter, children, className, as = "label" }) {
  const id = useId();
  const Tag = as === "div" ? "div" : "label";
  return (
    <Tag className={cx("block", className)} {...(Tag === "div" ? { role: "group", "aria-labelledby": `${id}-l` } : {})}>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span id={`${id}-l`} className="text-footnote font-semibold text-ink-soft">{label}</span>
        {counter}
      </div>
      {children}
      {hint && <div className="mt-1.5 text-footnote text-ink-mute">{hint}</div>}
    </Tag>
  );
}

export function Counter({ value, max }) {
  const n = value?.length || 0;
  const over = n > max;
  const near = !over && n > max * 0.9;
  return (
    <span className={cx("tnum text-caption font-semibold transition-colors", over ? "text-danger" : near ? "text-warn" : "text-ink-mute")}>
      {n}/{max}
    </span>
  );
}

export function Switch({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      disabled={disabled}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cx("hit relative h-[31px] w-[51px] shrink-0 rounded-full p-[2px] transition-colors duration-quick disabled:opacity-40", checked ? "bg-switch-on" : "bg-fill-strong")}
    >
      <span
        className={cx(
          "block h-[27px] w-[27px] rounded-full bg-white shadow-[0_2px_4px_rgb(40_24_20/0.2),0_0_0_0.5px_rgb(0_0_0/0.04)] transition-transform duration-emphasis ease-spring motion-reduce:transition-none",
          checked && "translate-x-5",
        )}
      />
    </button>
  );
}

export function Stepper({ value, onChange, min = 0, max = 10, label = "" }) {
  return (
    <div className="inline-flex h-11 items-center rounded-control bg-fill lg:h-9">
      <button className="flex h-full w-11 items-center justify-center rounded-l-control text-ink-soft transition-colors hover:bg-fill hover:text-ink disabled:opacity-30 lg:w-9" disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} aria-label={`Decrease ${label}`.trim()}><Minus className="h-3.5 w-3.5" strokeWidth={2.4} /></button>
      <motion.span key={value} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="tnum w-8 text-center text-[15px] font-semibold leading-[22px]">{value}</motion.span>
      <button className="flex h-full w-11 items-center justify-center rounded-r-control text-ink-soft transition-colors hover:bg-fill hover:text-ink disabled:opacity-30 lg:w-9" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} aria-label={`Increase ${label}`.trim()}><Plus className="h-3.5 w-3.5" strokeWidth={2.4} /></button>
    </div>
  );
}

/* ---------------------------------------------------------------- Copy button */
export function CopyButton({ text, label = "Copy", copiedLabel = "Copied", variant = "secondary", size = "sm", className }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      icon={done ? Check : Copy}
      disabled={!text}
      onClick={async () => {
        if (await copyText(text)) {
          setDone(true);
          setTimeout(() => setDone(false), 1600);
        }
      }}
    >
      {done ? copiedLabel : label}
    </Button>
  );
}

/** People (3.15): warm ink circle with a cream initial (dark: inverted). */
export function Avatar({ email = "", size = 28 }) {
  const initial = (email[0] || "D").toUpperCase();
  return (
    <span
      className={cx("inline-flex shrink-0 items-center justify-center rounded-full bg-ink font-semibold text-canvas", size >= 34 ? "text-callout" : "text-footnote")}
      style={{ width: size, height: size }}
    >
      {initial}
    </span>
  );
}

export function Logo({ className = "h-6" }) {
  return (
    <>
      <img src="/brand/dhiti-logo.webp" alt="Dhiti" className={cx(className, "w-auto dark:hidden")} draggable={false} />
      <img src="/brand/dhiti-logo-dark.webp" alt="Dhiti" className={cx(className, "hidden w-auto dark:block")} draggable={false} />
    </>
  );
}

/** The Dhiti mark on a white squircle. `elevated` adds the md shadow (splash, sign-in). */
export function AppMark({ size = 32, className, elevated }) {
  return (
    <span
      className={cx("relative inline-flex shrink-0 overflow-hidden bg-white", elevated ? "shadow-mark-lg" : "shadow-mark", className)}
      style={{ width: size, height: size, borderRadius: size * 0.28 }}
    >
      <img src="/brand/dhiti-mark.webp" alt="" className="h-full w-full scale-[1.12] object-cover" draggable={false} />
    </span>
  );
}
