import { useEffect, useRef, useState } from "react";
import { AnimatePresence, m as motion } from "framer-motion";
import { spring } from "../lib/motion.js";
import { cx, Kbd } from "./ui.jsx";

/** Lightweight dropdown menu. items: [{label, icon, onClick, danger, kbd, disabled} | "divider"] */
export function Menu({ trigger, items, align = "right", side = "bottom", className }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const menuRef = useRef(null);
  useEffect(() => {
    if (!open) return;
    const items = () => [...(menuRef.current?.querySelectorAll('[role="menuitem"]:not([disabled])') || [])];
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const key = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        ref.current?.querySelector("[aria-haspopup]")?.focus();
        return;
      }
      // Arrow keys / Home / End move between items (WAI-ARIA menu pattern); Tab closes.
      const list = items();
      const i = list.indexOf(document.activeElement);
      const go = (n) => { e.preventDefault(); e.stopPropagation(); list[(n + list.length) % list.length]?.focus(); };
      if (e.key === "ArrowDown") go(i + 1);
      else if (e.key === "ArrowUp") go(i - 1);
      else if (e.key === "Home") go(0);
      else if (e.key === "End") go(list.length - 1);
      else if (e.key === "Tab") setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    window.addEventListener("keydown", key, true);
    // Move focus into the menu so the keyboard works at once.
    const t = requestAnimationFrame(() => items()[0]?.focus({ preventScroll: true }));
    return () => { cancelAnimationFrame(t); document.removeEventListener("pointerdown", close); window.removeEventListener("keydown", key, true); };
  }, [open]);

  return (
    <div ref={ref} className={cx("relative", className)}>
      {trigger({ open, toggle: () => setOpen((v) => !v), triggerProps: { "aria-haspopup": "menu", "aria-expanded": open } })}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.1 } }}
            transition={spring}
            style={{ transformOrigin: `${side === "top" ? "bottom" : "top"} ${align === "right" ? "right" : "left"}` }}
            className={cx("raised absolute z-50 min-w-[240px] rounded-control p-1.5", side === "top" ? "bottom-[calc(100%+8px)]" : "top-[calc(100%+6px)]", align === "right" ? "right-0" : "left-0")}
            role="menu"
            ref={menuRef}
          >
            {items.filter(Boolean).map((it, i) =>
              it === "divider" ? (
                <div key={i} className="mx-2 my-1 h-px bg-fill-strong" />
              ) : (
                <button
                  key={it.label}
                  role="menuitem"
                  tabIndex={-1}
                  disabled={it.disabled}
                  onClick={() => { setOpen(false); it.onClick(); }}
                  className={cx(
                    "flex h-11 w-full items-center gap-3 rounded-control px-3 text-left text-callout font-medium outline-none transition-colors disabled:opacity-40 lg:h-9 lg:text-footnote",
                    it.danger ? "text-danger hover:bg-danger-tint focus-visible:bg-danger-tint" : "text-ink hover:bg-fill focus-visible:bg-fill-strong",
                  )}
                >
                  {it.icon && <it.icon className={cx("h-[18px] w-[18px] lg:h-4 lg:w-4", it.danger ? "" : "text-ink-mute")} strokeWidth={1.75} />}
                  <span className="flex-1">{it.label}</span>
                  {it.kbd && <span className="hidden [@media(hover:hover)_and_(pointer:fine)]:inline">{/* key hints only with a mouse */}<Kbd>{it.kbd}</Kbd></span>}
                </button>
              ),
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
