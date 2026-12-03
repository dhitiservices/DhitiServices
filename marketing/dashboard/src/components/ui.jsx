import { forwardRef, useId, useState } from "react";
import { motion } from "framer-motion";
import { Check, Copy, Minus, Plus } from "lucide-react";
import { spring, snappy } from "../lib/motion.js";
import { copyText } from "../lib/media.js";

export const cx = (...a) => a.filter(Boolean).join(" ");

/* ---------------------------------------------------------------- Button (UI-SPEC D.1) */
// Ink acts, red warns: primary is ink (warm white in dark). A filled red button exists only as `destructive`, the
// final button of a delete step. `danger` is the quiet outline that opens a delete flow.
const VARIANTS = {
  primary: "bg-accent text-on-accent hover:brightness-110 active:brightness-95 disabled:opacity-40",
  secondary: "bg-fill text-ink hover:bg-fill-strong disabled:opacity-40",
  plain: "text-tint hover:bg-fill disabled:opacity-40",
  danger: "bg-surface text-danger shadow-[0_0_0_1px_rgb(var(--danger)/0.4)] hover:bg-danger-tint disabled:opacity-40",
  destructive: "bg-danger-fill text-white hover:opacity-90 disabled:opacity-40",
  inverse: "bg-white text-[#161110] hover:bg-white/90 disabled:opacity-40",
};
// Old names still used here and there map to the new set.
VARIANTS.dark = VARIANTS.primary;
VARIANTS.ghost = VARIANTS.plain;
VARIANTS.tinted = VARIANTS.secondary;
// Phones (< 1024 px): md and sm render 44 px high (UI-SPEC D.1, iOS minimum target); desktop keeps 40 and 32.
const SIZES = {
  sm: "h-11 px-4 text-callout gap-1.5 rounded-xl lg:h-8 lg:px-3 lg:text-footnote lg:rounded-[10px]",
  md: "h-11 px-4 text-callout gap-2 rounded-xl lg:h-10",
  lg: "h-[50px] px-5 text-headline gap-2 rounded-[14px]",
};
const ICON = { sm: "h-[18px] w-[18px] lg:h-4 lg:w-4", md: "h-[18px] w-[18px]", lg: "h-5 w-5" };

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
        "hit relative inline-flex select-none items-center justify-center whitespace-nowrap font-semibold transition-[background-color,box-shadow,color,opacity] duration-150 disabled:cursor-not-allowed",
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
        "hit inline-flex shrink-0 items-center justify-center rounded-xl text-ink-soft transition-colors hover:bg-fill hover:text-ink disabled:opacity-40",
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
        "inline-flex h-5 min-w-[20px] items-center justify-center rounded-[6px] px-1 text-caption font-semibold leading-none tracking-normal",
        inverted ? "bg-on-accent/20 text-on-accent" : "bg-fill text-ink-soft",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

/* ---------------------------------------------------------------- Status chip (UI-SPEC D.4) */
// "brand" = needs you: neutral fill, ink text, a brand dot. The only red chip is "danger" (something went wrong).
const TONES = {
  brand: "bg-fill text-ink",
  ok: "bg-ok-tint text-ok",
  warn: "bg-warn-tint text-warn",
  danger: "bg-danger-tint text-danger",
  info: "bg-info-tint text-info",
  active: "bg-fill text-ink-soft",
  neutral: "bg-fill text-ink-soft",
};
const DOT = { brand: "bg-brand", ok: "bg-ok", warn: "bg-warn", danger: "bg-danger", info: "bg-info", active: "bg-ink-mute", neutral: "bg-ink-mute" };

export function Chip({ tone = "neutral", pulse, children, className, dot, size = "md", ...rest }) {
  const showDot = dot ?? (tone !== "neutral" || pulse);
  return (
    <span {...rest} className={cx(
      "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-semibold",
      size === "sm" ? "h-6 px-2.5 text-caption" : "h-6 px-2.5 text-footnote max-lg:h-[26px]",
      TONES[tone] || TONES.neutral, className,
    )}>
      {showDot && <span className={cx("h-1.5 w-1.5 shrink-0 rounded-full", DOT[tone] || DOT.neutral, pulse && "pulse-dot")} aria-hidden />}
      {children}
    </span>
  );
}

export function StatusChip({ map, status, size }) {
  const m = map[status] || { label: status || "Unknown", tone: "neutral" };
  return <Chip tone={m.tone} pulse={m.pulse} size={size}>{m.label}</Chip>;
}

/** The label every number carries (v6.5): MEASURED, ESTIMATE or UNAVAILABLE. kind: 'measured' | 'estimate' | other. */
export function KindChip({ kind, className }) {
  const k = kind === "measured" ? { tone: "info", label: "MEASURED" } : kind === "estimate" ? { tone: "warn", label: "ESTIMATE" } : { tone: "neutral", label: "UNAVAILABLE" };
  return <Chip size="sm" tone={k.tone} dot={false} className={className}>{k.label}</Chip>;
}

/** Count badge (UI-SPEC D.5): red only for the needs-you count; everything else neutral. */
export function CountBadge({ count, urgent, className, label }) {
  if (!count) return null;
  return (
    <span
      className={cx("tnum inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-caption font-bold", urgent ? "bg-badge text-white" : "badge-neutral text-ink-soft", className)}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {count}
    </span>
  );
}

/* ---------------------------------------------------------------- Skeleton */
export function Skeleton({ className, style }) {
  return <div className={cx("skeleton", className)} style={style} aria-hidden />;
}

/* ---------------------------------------------------------------- Empty state (UI-SPEC D.12) */
export function EmptyState({ icon: Icon, title, children, action, className }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={spring}
      className={cx("mx-auto flex max-w-[360px] flex-col items-center px-6 py-12 text-center", className)}
    >
      {Icon && (
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-[14px] bg-fill text-ink-icon">
          <Icon className="h-7 w-7" strokeWidth={1.5} />
        </div>
      )}
      <div className="text-title-3 font-bold text-ink">{title}</div>
      {children && <div className="mt-1.5 text-balance text-callout text-ink-mute">{children}</div>}
      {action && <div className="mt-5">{action}</div>}
    </motion.div>
  );
}

/* ---------------------------------------------------------------- Segmented control (UI-SPEC D.6) */
export function Segmented({ value, onChange, options, className, size = "md", layoutId, label }) {
  const id = useId();
  // A single-choice control: radiogroup semantics with roving focus (arrow keys move and select).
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
  // v6: the iOS segmented control. A grey track, a white (dark: #636366) thumb that springs between segments; the
  // label colour stays the same and the chosen one turns semibold. Phones keep 44 px segments (touch targets).
  return (
    <div className={cx("inline-flex rounded-[10px] bg-fill p-[2px]", className)} role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {options.map((o, i) => {
        const active = o.value === value;
        const nextActive = options[i + 1]?.value === value;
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
              "relative flex flex-auto items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] transition-colors",
              small ? "hit h-8 px-2.5 text-footnote" : "h-11 px-3.5 text-callout lg:h-8 lg:text-footnote",
              active ? "font-semibold text-ink" : "text-ink-soft hover:text-ink",
            )}
          >
            {/* hairline divider between two unselected segments, as on iOS */}
            {i < options.length - 1 && !active && !nextActive && <span className="absolute right-0 top-1/2 h-4 w-px -translate-y-1/2 bg-ink-icon/30" aria-hidden />}
            {active && (
              <motion.span
                layoutId={layoutId || `seg-${id}`}
                transition={spring}
                className="absolute inset-0 rounded-[8px] bg-seg-thumb shadow-[0_3px_8px_rgb(0_0_0/0.12),0_3px_1px_rgb(0_0_0/0.04),0_0_0_0.5px_rgb(0_0_0/0.04)]"
              />
            )}
            <span className="relative z-[1] flex items-center gap-1.5">
              {o.icon && <o.icon className="h-4 w-4" strokeWidth={2} />}
              {o.label}
              {o.count != null && o.count > 0 && <span className="tnum font-normal">{o.count}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------- Card + section */
export function Card({ className, children, as: As = "div", ...rest }) {
  return <As className={cx("card", className)} {...rest}>{children}</As>;
}

export function SectionTitle({ children, action, className }) {
  return (
    <div className={cx("mb-3 flex items-end justify-between gap-3", className)}>
      <h2 className="text-title-2 font-bold text-ink">{children}</h2>
      {action}
    </div>
  );
}

/* ---------------------------------------------------------------- Form */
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
      {hint && <div className="mt-1.5 text-footnote leading-[17px] text-ink-mute">{hint}</div>}
    </Tag>
  );
}

export function Counter({ value, max }) {
  const n = value?.length || 0;
  const over = n > max;
  const near = !over && n > max * 0.9;
  return (
    <span className={cx("tnum text-caption font-semibold transition-colors", over ? "text-danger" : near ? "text-warn" : "text-ink-faint")}>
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
      className={cx("hit relative h-[31px] w-[51px] shrink-0 rounded-full p-[2px] transition-colors duration-150", checked ? "bg-switch-on" : "bg-fill-strong")}
    >
      <motion.span
        layout
        transition={spring}
        className={cx("block h-[27px] w-[27px] rounded-full bg-white shadow-[0_2px_4px_rgb(0_0_0/0.2),0_0_0_0.5px_rgb(0_0_0/0.04)]", checked && "ml-auto")}
      />
    </button>
  );
}

export function Stepper({ value, onChange, min = 0, max = 10, label = "" }) {
  return (
    <div className="inline-flex h-11 items-center rounded-xl bg-fill lg:h-9">
      <button className="flex h-full w-11 items-center justify-center rounded-l-xl lg:w-9 text-ink-mute transition-colors hover:bg-ink/[0.04] hover:text-ink disabled:opacity-30" disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} aria-label={`Decrease ${label}`.trim()}><Minus className="h-3.5 w-3.5" strokeWidth={2.4} /></button>
      <motion.span key={value} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="tnum w-8 text-center text-body font-semibold">{value}</motion.span>
      <button className="flex h-full w-11 items-center justify-center rounded-r-xl lg:w-9 text-ink-mute transition-colors hover:bg-ink/[0.04] hover:text-ink disabled:opacity-30" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} aria-label={`Increase ${label}`.trim()}><Plus className="h-3.5 w-3.5" strokeWidth={2.4} /></button>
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

export function AppMark({ size = 32, className }) {
  return (
    <span className={cx("relative inline-flex shrink-0 overflow-hidden bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.06),0_1px_2px_rgb(0_0_0/0.08)]", className)} style={{ width: size, height: size, borderRadius: size * 0.26 }}>
      <img src="/brand/dhiti-mark.webp" alt="" className="h-full w-full scale-[1.12] object-cover" draggable={false} />
    </span>
  );
}
