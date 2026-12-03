// Floating shapes (DESIGN-V7 2.7): soft CSS orbs (coral, blush, cream, warm stone; never red) and one glass squircle
// holding the Dhiti mark. variant "auth" drifts slowly (18 / 22 / 26 s, transform only), pauses when off screen and
// is not drawn at all for reduced motion; phones get two orbs and no squircle. "still" is the same, without motion.
import { useEffect, useRef } from "react";
import { cx } from "./ui.jsx";

const ORBS = [
  { c: "#FF8A7C", cls: "right-[-60px] top-[-50px] h-[220px] w-[220px] lg:right-[8%] lg:top-[6%]", d: "drift-a" },
  { c: "#FFC2B8", cls: "bottom-[-30px] left-[-40px] h-[160px] w-[160px] lg:bottom-[10%] lg:left-[9%]", d: "drift-b" },
  { c: "#D8CBC1", cls: "hidden lg:block lg:left-[calc(50%+190px)] lg:top-[calc(50%+170px)] h-14 w-14", d: "drift-c" },
  { c: "#F5EAE2", cls: "hidden lg:block lg:left-[14%] lg:top-[16%] h-[96px] w-[96px]", d: "drift-c" },
];

export function AmbientShapes({ variant = "auth", className }) {
  const ref = useRef(null);
  const moving = variant === "auth";
  useEffect(() => {
    const el = ref.current;
    if (!moving || !el || !("IntersectionObserver" in window)) return undefined;
    const io = new IntersectionObserver(([e]) => el.classList.toggle("shapes-paused", !e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [moving]);
  return (
    <div ref={ref} className={cx("pointer-events-none absolute inset-0 overflow-hidden", moving && "motion-shapes", className)} aria-hidden>
      {ORBS.map((o, i) => <span key={i} className={cx("orb", o.cls, moving && o.d)} style={{ "--orb": o.c }} />)}
      <span className={cx("glass-token absolute hidden h-16 w-16 items-center justify-center lg:flex lg:left-[calc(50%-300px)] lg:top-[calc(50%-220px)]", moving && "drift-b")}>
        <img src="/brand/dhiti-mark.webp" alt="" className="h-9 w-9 rounded-[10px] object-cover" draggable={false} />
      </span>
    </div>
  );
}
