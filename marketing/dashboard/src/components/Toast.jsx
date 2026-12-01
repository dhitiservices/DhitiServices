import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, AlertTriangle, Info, XCircle, MinusCircle, X } from "lucide-react";
import { spring } from "../lib/motion.js";

const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

// UI-SPEC D.8: raised surface, icon in the tone colour, one line title, optional description and action.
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
    setToasts((t) => t.filter((x) => x.id !== id));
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

  const toast = useCallback((opts) => {
    const id = Math.random().toString(36).slice(2);
    const t = { id, tone: "neutral", duration: opts?.action ? 6000 : 4000, ...opts };
    setToasts((list) => [...list.slice(-1), t]);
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
        className="pointer-events-none fixed inset-x-0 z-[80] flex flex-col-reverse items-center gap-2 px-4 bottom-[calc(96px+var(--safe-bottom))] lg:inset-x-auto lg:bottom-6 lg:right-6 lg:items-end lg:px-0"
      >
        <AnimatePresence initial={false}>
          {toasts.map((t) => {
            const { icon: Icon, cls } = TONE[t.tone] || TONE.neutral;
            return (
              <motion.div
                key={t.id}
                layout
                initial={{ opacity: 0, y: 24, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.97, transition: { duration: 0.16 } }}
                transition={spring}
                className="raised pointer-events-auto flex w-full max-w-[420px] items-start gap-3 rounded-xl px-4 py-3 text-ink lg:w-[420px]"
                role={t.tone === "danger" ? "alert" : "status"}
                onPointerEnter={() => pause(t.id)}
                onPointerLeave={() => resume(t.id)}
                onFocus={() => pause(t.id)}
                onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) resume(t.id); }}
              >
                <Icon className={`mt-px h-5 w-5 shrink-0 ${cls}`} strokeWidth={1.75} />
                <div className="min-w-0 flex-1">
                  <div className="text-callout font-semibold">{t.title}</div>
                  {t.description && <div className="mt-0.5 line-clamp-3 text-footnote text-ink-mute">{t.description}</div>}
                </div>
                {t.action && (
                  <button
                    onClick={() => { dismiss(t.id); t.action.onClick(); }}
                    className="hit -my-1 shrink-0 rounded-lg bg-fill px-3 py-1.5 text-footnote font-semibold text-ink transition-colors hover:bg-fill-strong"
                  >
                    {t.action.label}
                  </button>
                )}
                <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="hit -my-0.5 -mr-1 shrink-0 rounded-md p-1 text-ink-mute transition-colors hover:text-ink">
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
