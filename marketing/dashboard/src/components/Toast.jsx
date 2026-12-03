import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { AnimatePresence, m as motion } from "framer-motion";
import { CheckCircle2, AlertTriangle, Info, XCircle, MinusCircle, X } from "lucide-react";
import { gentleSpring } from "../lib/motion.js";

const cx = (...a) => a.filter(Boolean).join(" ");

const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

// DESIGN-V7 3.8: an inverted card (warm ink in light, cream in dark), icon in the tone colour, one line title,
// optional description and action. Live region semantics unchanged.
const TONE = {
  ok: { icon: CheckCircle2, cls: "text-ok" },
  warn: { icon: AlertTriangle, cls: "text-warn" },
  danger: { icon: XCircle, cls: "text-danger" },
  info: { icon: Info, cls: "text-info" },
  neutral: { icon: MinusCircle, cls: "text-ink-mute" },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());

  const dismiss = useCallback((id) => {
    clearTimeout(timers.current.get(id)?.handle);
    timers.current.delete(id);
    setToasts((t) => { const next = t.filter((x) => x.id !== id); live.current = next; return next; });
  }, []);

  const start = useCallback((id, ms) => {
    timers.current.set(id, { handle: setTimeout(() => dismiss(id), ms), started: Date.now(), remaining: ms });
  }, [dismiss]);
  // WCAG 2.2.1: the timer (and the Undo it carries) pauses while the pointer or keyboard focus is on the toast.
  const pause = useCallback((id) => {
    const t = timers.current.get(id);
    if (!t || t.paused) return;
    clearTimeout(t.handle);
    timers.current.set(id, { ...t, paused: true, remaining: Math.max(1200, t.remaining - (Date.now() - t.started)) });
  }, []);
  const resume = useCallback((id) => {
    const t = timers.current.get(id);
    if (t?.paused) start(id, t.remaining);
  }, [start]);

  /**
   * Toasts of the same kind merge into one ("2 graphics approved", one Undo that undoes both: critique 1 #10). Pass
   * `group` (a key), `groupTitle(n)` and optionally `groupDescription(n)`. A phone shows one toast at a time; a desktop at most two (UI-SPEC D.8).
   */
  const live = useRef([]);
  const toast = useCallback((opts) => {
    const phone = typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches;
    const same = opts?.group ? live.current.find((x) => x.group === opts.group) : null;
    const id = same ? same.id : Math.random().toString(36).slice(2);
    let t = { id, tone: "neutral", duration: opts?.action ? 6000 : 4000, ...opts, count: 1 };
    if (same) {
      const count = (same.count || 1) + 1;
      const prevAction = same.action;
      const nextAction = opts.action;
      t = {
        ...t,
        count,
        title: opts.groupTitle ? opts.groupTitle(count) : opts.title,
        description: opts.groupDescription ? opts.groupDescription(count) : opts.description,
        action: prevAction && nextAction ? { label: nextAction.label, onClick: () => { prevAction.onClick(); nextAction.onClick(); } } : nextAction || prevAction,
      };
      clearTimeout(timers.current.get(id)?.handle);
    }
    setToasts((list) => {
      const rest = list.filter((x) => x.id !== id);
      const next = [...rest.slice(phone ? rest.length : -1), t];
      live.current = next;
      return next;
    });
    // Errors stay until closed.
    if (t.tone !== "danger") start(id, t.duration);
    return id;
  }, [start]);

  const value = useMemo(() => toast, [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        data-testid="toasts"
        className="toast-stack pointer-events-none fixed inset-x-0 z-[80] flex flex-col-reverse items-center gap-2 px-4 lg:inset-x-auto lg:right-6 lg:items-end lg:px-0"
      >
        <AnimatePresence initial={false}>
          {toasts.map((t) => {
            const { icon: Icon, cls } = TONE[t.tone] || TONE.neutral;
            return (
              <motion.div
                key={t.id}
                initial={{ opacity: 0, y: 16, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.16 } }}
                transition={gentleSpring}
                className="toast-invert pointer-events-auto flex w-full min-w-[280px] max-w-[420px] items-start gap-3 rounded-card px-4 py-3 shadow-md lg:w-[420px]"
                role={t.tone === "danger" ? "alert" : "status"}
                onPointerEnter={() => pause(t.id)}
                onPointerLeave={() => resume(t.id)}
                onFocus={() => pause(t.id)}
                onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) resume(t.id); }}
              >
                <Icon className={`mt-px h-5 w-5 shrink-0 ${cls}`} strokeWidth={1.75} />
                <div className="min-w-0 flex-1">
                  {/* Phone: one short block (title · description, two lines at most), so it never covers the piece. */}
                  <div className="text-callout font-semibold max-lg:line-clamp-2">
                    {t.title}
                    {/* Two sentences, not "title · description" (critique 2 #11): "2 graphics approved. Find them in To post." */}
                    {t.description && t.tone !== "danger" && <span className="font-normal text-ink-mute lg:hidden">{/[.!?]$/.test(String(t.title)) ? " " : ". "}{t.description}</span>}
                  </div>
                  {t.description && <div className={cx("mt-0.5 line-clamp-3 text-footnote text-ink-mute", t.tone !== "danger" && "max-lg:hidden")}>{t.description}</div>}
                </div>
                {t.action && (
                  <button
                    onClick={() => { dismiss(t.id); t.action.onClick(); }}
                    className="hit -my-1 shrink-0 rounded-tag bg-[rgb(var(--toast-ink)/0.12)] px-3 py-1.5 text-footnote font-semibold transition-colors hover:bg-[rgb(var(--toast-ink)/0.2)]"
                  >
                    {t.action.label}
                  </button>
                )}
                <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="hit -my-0.5 -mr-1 shrink-0 rounded-tag p-1 text-ink-mute transition-colors hover:text-[rgb(var(--toast-ink))]">
                  <X className="h-4 w-4" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
