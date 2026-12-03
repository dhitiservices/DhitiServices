// Floating shapes (DESIGN-V7 2.7): soft CSS orbs (coral, blush, cream, warm stone; never red). variant "auth" drifts
// slowly (18 / 22 / 26 s, transform only), holds still while a field has focus (the glass card over them then never
// re-blurs) or when off screen, and is not drawn at all for reduced motion; phones get two orbs. "still" never moves.
// No logo token: the card already carries the mark (critique v7 #26).
import { useEffect, useRef } from "react";
import { cx } from "./ui.jsx";

const ORBS = [
  { c: "#FF8A7C", cls: "right-[-60px] top-[-50px] h-[220px] w-[220px] lg:right-[8%] lg:top-[6%]", d: "drift-a" },
  { c: "#FFC2B8", cls: "bottom-[-30px] left-[-40px] h-[160px] w-[160px] lg:bottom-[10%] lg:left-[9%]", d: "drift-b" },
  { c: "#D8CBC1", cls: "hidden lg:block lg:left-[calc(50%+262px)] lg:top-[calc(50%+150px)] h-14 w-14", d: "drift-c" },
  { c: "#F5EAE2", cls: "hidden lg:block lg:left-[14%] lg:top-[16%] h-[96px] w-[96px]", d: "drift-c" },
];

export function AmbientShapes({ variant = "auth", className }) {
  const ref = useRef(null);
  const moving = variant === "auth";
  useEffect(() => {
    const el = ref.current;
    if (!moving || !el || !("IntersectionObserver" in window)) return undefined;
    let seen = true;
    const sync = () => {
      const a = document.activeElement;
      el.classList.toggle("shapes-paused", !seen || !!a?.matches?.("input, textarea"));
    };
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; sync(); });
    io.observe(el);
    document.addEventListener("focusin", sync);
    document.addEventListener("focusout", sync);
    sync();
    return () => { io.disconnect(); document.removeEventListener("focusin", sync); document.removeEventListener("focusout", sync); };
  }, [moving]);
  return (
    <div ref={ref} className={cx("pointer-events-none absolute inset-0 overflow-hidden", moving && "motion-shapes", className)} aria-hidden>
      {ORBS.map((o, i) => <span key={i} className={cx("orb", o.cls, moving && o.d)} style={{ "--orb": o.c }} />)}
    </div>
  );
}
