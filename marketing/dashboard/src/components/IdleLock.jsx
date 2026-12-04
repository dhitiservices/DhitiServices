import { useEffect, useRef, useState } from "react";
import { AnimatePresence, m as motion } from "framer-motion";
import { Lock } from "lucide-react";
import { IDLE_MS, IDLE_WARN_MS, HIDDEN_MS, markActive, lastActive, markHidden, hiddenSince, clearHidden } from "../lib/session.js";
import { spring } from "../lib/motion.js";

const EVENTS = ["pointerdown", "pointermove", "keydown", "touchstart", "wheel", "scroll"];
const WRITE_EVERY = 5000; // activity is written to localStorage at most every 5 s (shared by every open tab)

/**
 * Idle lock. 30 minutes without pointer, key, touch or scroll input signs out, after a 60 s countdown that any
 * input (or "Stay signed in") cancels. A tab hidden for more than 12 hours signs out when it comes back. The clock
 * uses wall time, so a laptop that slept through the deadline signs out as soon as it wakes.
 */
export function IdleLock({ onExpire }) {
  const [left, setLeft] = useState(null); // seconds remaining while warning, else null
  const lastWrite = useRef(0);
  const done = useRef(false);
  const expire = useRef(onExpire);
  expire.current = onExpire;

  useEffect(() => {
    const now = Date.now();
    if (!lastActive()) markActive(now);
    clearHidden();

    const fire = (reason) => {
      if (done.current) return;
      done.current = true;
      setLeft(null);
      expire.current(reason);
    };
    const activity = () => {
      const t = Date.now();
      if (t - lastWrite.current < WRITE_EVERY) return;
      // Input after the deadline (for example the first keypress after waking the laptop) must not revive it.
      const a = lastActive();
      if (a && t - a >= IDLE_MS) return fire("idle");
      lastWrite.current = t;
      markActive(t);
      setLeft(null);
    };
    const tick = () => {
      if (done.current) return;
      const a = lastActive() ?? Date.now();
      const idle = Date.now() - a;
      if (idle >= IDLE_MS) return fire("idle");
      if (idle >= IDLE_MS - IDLE_WARN_MS) setLeft(Math.max(1, Math.ceil((IDLE_MS - idle) / 1000)));
      else setLeft((v) => (v === null ? v : null));
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") return markHidden();
      const h = hiddenSince();
      clearHidden();
      if (h && Date.now() - h > HIDDEN_MS) return fire("hidden");
      tick();
    };

    EVENTS.forEach((e) => window.addEventListener(e, activity, { passive: true, capture: true }));
    document.addEventListener("visibilitychange", visibility);
    const id = setInterval(tick, 1000);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, activity, { capture: true }));
      document.removeEventListener("visibilitychange", visibility);
      clearInterval(id);
    };
  }, []);

  const stay = () => { lastWrite.current = Date.now(); markActive(); setLeft(null); };

  const mmss = left !== null ? `0:${String(left).padStart(2, "0")}` : "";
  // UI-SPEC E.17: "Still there?" with Sign out and Stay signed in.
  return (
    <AnimatePresence>
      {left !== null && (
        <motion.div
          key="idle"
          role="alertdialog"
          aria-live="assertive"
          aria-label="Still there?"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12, transition: { duration: 0.16 } }}
          transition={spring}
          className="raised fixed inset-x-0 z-[90] mx-auto w-[calc(100%-32px)] max-w-[440px] rounded-control p-4 bottom-[calc(96px+var(--safe-bottom))] lg:bottom-6"
        >
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-ink-mute" strokeWidth={1.75} />
            <div className="min-w-0 flex-1">
              <div className="text-headline font-semibold text-ink">Still there?</div>
              <div className="mt-0.5 text-callout text-ink-mute">Studio signs out in <span className="tnum">{mmss}</span> to keep your work safe.</div>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button onClick={() => expire.current?.("manual")} className="h-11 rounded-control bg-fill text-callout font-semibold text-ink hover:bg-fill-strong">Sign out</button>
            <button onClick={stay} className="h-11 rounded-control bg-accent text-callout font-semibold text-on-accent" autoFocus>Stay signed in</button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
