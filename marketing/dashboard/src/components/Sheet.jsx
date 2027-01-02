import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, m as motion } from "framer-motion";
import { X, Trash2 } from "lucide-react";
import { softSpring, dur, easeDecel, easeAccel } from "../lib/motion.js";
import { startDrag } from "../lib/drag.js";
import { cx, IconButton, Button } from "./ui.jsx";

function useIsMobile() {
  const q = "(max-width: 767px)";
  const [m, setM] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return m;
}
export { useIsMobile };

const SCRIM_BLUR = { backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)" };

let openCount = 0;
function useScrollLock(open) {
  useEffect(() => {
    if (!open) return;
    openCount++;
    document.documentElement.style.overflow = "hidden";
    return () => {
      openCount--;
      if (!openCount) document.documentElement.style.overflow = "";
    };
  }, [open]);
}

/**
 * Modal surface: a centred dialog on desktop, a bottom sheet (drag down to dismiss) on phones.
 * Esc closes; focus moves into the sheet and returns to the trigger afterwards.
 */
export function Sheet({ open, onClose, title, description, children, footer, width = 520, side = "auto", className, tone, icon: TitleIcon, grouped }) {
  const mobile = useIsMobile();
  const asSheet = side === "bottom" || (side === "auto" && mobile);
  const panel = useRef(null);
  const dragBox = useRef(null);
  // Drag the grabber (or the title) down to close, as on iOS: 110 px or a quick flick.
  const grab = (e) => startDrag(e, dragBox.current, { follow: (d) => (d > 0 ? d : d * 0.08), onEnd: ({ offset, velocity }) => { if (offset > 110 || velocity > 600) { closeRef.current?.(); return true; } return false; } });
  useScrollLock(open);
  // Callers pass inline arrows, so onClose changes on every parent render (every data poll). Keep the latest one in a
  // ref and run the focus effect only when `open` changes; otherwise each poll would blur the field being typed in.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement;
    const onKey = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); closeRef.current?.(); }
      if (e.key === "Tab" && panel.current) {
        const f = panel.current.querySelectorAll('a[href],button:not([disabled]),textarea,input,select,[tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener("keydown", onKey, true);
    const t = setTimeout(() => {
      const target = panel.current?.querySelector("[data-autofocus]") || panel.current?.querySelector("textarea,input");
      (target || panel.current)?.focus({ preventScroll: true });
    }, 60);
    const el = panel.current;
    return () => {
      window.removeEventListener("keydown", onKey, true);
      clearTimeout(t);
      // Release focus right away so shortcuts work during the exit animation.
      if (el?.contains(document.activeElement)) document.activeElement.blur();
      if (prev && prev !== document.body) prev.focus?.({ preventScroll: true });
    };
  }, [open]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[70]" initial="closed" animate="open" exit="closed">
          {/* Scrim: blurred on desktop only (DESIGN-V7 2.6, blur-scrim); a phone gets a plain dim. Inline, so the
              blur costs no CSS and is never on a phone (at most two blur layers there: top bar and tab bar). */}
          <motion.div
            className="absolute inset-0 bg-[var(--scrim)]"
            style={mobile ? undefined : SCRIM_BLUR}
            variants={{ open: { opacity: 1 }, closed: { opacity: 0 } }}
            transition={{ duration: 0.22 }}
            onClick={onClose}
          />
          <div className={cx("pointer-events-none absolute inset-0 flex", asSheet ? "items-end" : "items-center justify-center p-6")}>
            <div ref={dragBox} className={cx("flex w-full", !asSheet && "justify-center")}>
              <motion.div
                ref={panel}
                tabIndex={-1}
                role="dialog"
                aria-modal="true"
                aria-label={typeof title === "string" ? title : undefined}
                variants={asSheet
                  ? { open: { y: 0, transition: softSpring }, closed: { y: "100%", transition: { duration: dur.standard, ease: easeAccel } } }
                  : { open: { opacity: 1, scale: 1, transition: { duration: dur.standard, ease: easeDecel } }, closed: { opacity: 0, scale: 0.96, transition: { duration: 0.16, ease: easeAccel } } }}
                className={cx(
                  "popover pointer-events-auto flex w-full flex-col overflow-hidden outline-none",
                  asSheet ? "max-h-[92dvh]" : "max-h-[calc(100dvh-48px)]",
                  asSheet ? "rounded-b-none rounded-t-sheet" : "rounded-sheet",
                  grouped && "sheet-grouped",
                  tone === "danger" && "border-t-[3px] border-danger",
                  className,
                )}
                style={asSheet ? undefined : { maxWidth: width }}
              >
                {asSheet && (
                  <div className="flex cursor-grab touch-none justify-center pb-1 pt-2.5 active:cursor-grabbing" onPointerDown={grab}>
                    <div className="h-[5px] w-9 rounded-full bg-fill-strong" />
                  </div>
                )}
                {(title || description) && (
                  <div className={cx("flex items-start gap-3", asSheet ? "touch-none px-5 pb-3 pt-1" : "px-6 pb-4 pt-6")} onPointerDown={asSheet ? grab : undefined}>
                    <div className="min-w-0 flex-1">
                      {title && (
                        <h2 className="flex items-start gap-2 text-title-2 font-semibold text-ink md:text-title-1">
                          {TitleIcon && <TitleIcon className={cx("mt-1 h-5 w-5 shrink-0", tone === "danger" ? "text-danger" : "text-ink-mute")} aria-hidden />}
                          <span className="min-w-0">{title}</span>
                        </h2>
                      )}
                      {description && <p className="mt-1.5 text-callout text-ink-mute">{description}</p>}
                    </div>
                    {!asSheet && <IconButton icon={X} label="Close" size="sm" onClick={onClose} className="-mr-2 -mt-1" />}
                  </div>
                )}
                <div className={cx("min-h-0 flex-1 overflow-y-auto overscroll-contain pb-5", asSheet ? "px-5" : "px-6")}>{children}</div>
                {footer && (
                  <div className={cx("hairline-t flex items-center justify-end gap-2 px-4 pt-3", asSheet ? "pb-[calc(12px+var(--safe-bottom))] [&>button]:h-[52px] [&>button]:flex-1 [&>button]:text-headline" : "pb-4 sm:px-6")}>
                    {footer}
                  </div>
                )}
                {!footer && asSheet && <div className="h-[var(--safe-bottom)] shrink-0" />}
              </motion.div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/**
 * Small confirm dialog: Cancel (secondary) and the action (primary, the one red on the sheet). tone="danger" (optional)
 * makes it the final step of a destructive flow (3.1, 3.7): the 3 px danger edge and a flat destructive button with an
 * icon (`confirmIcon`, a trash can by default), never the red gradient.
 */
export function Confirm({ open, onClose, onConfirm, title, description, confirmLabel = "Confirm", children, tone, confirmIcon }) {
  const [busy, setBusy] = useState(false);
  const danger = tone === "danger";
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      tone={tone}
      width={440}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button
            variant={danger ? "destructive" : "primary"}
            icon={danger ? confirmIcon || Trash2 : undefined}
            data-autofocus
            onKeyDown={(e) => { if (e.repeat) e.preventDefault(); }} // a key held down since before this opened is not a yes
            disabled={busy}
            loading={busy}
            onClick={async () => { setBusy(true); try { await onConfirm(); onClose(); } finally { setBusy(false); } }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Sheet>
  );
}
