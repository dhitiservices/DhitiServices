// v7 (DESIGN-V7 5.1, 5.3): the shared "moving pill" without framer-motion's layout engine. The app loads the small
// `domAnimation` feature set, which has no layoutId, so the chosen-segment thumb, the active nav pill and similar
// markers glide here by hand: when one marker unmounts it records where it was (relative to its `data-glide` root), and
// the marker that mounts next with the same id in the same moment animates from there with a transform (FLIP:
// translate + scale, Web Animations API). Transform only, one short animation, nothing for reduced motion.
import { useLayoutEffect, useRef } from "react";

const last = new Map();
const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function box(el) {
  const r = el.getBoundingClientRect();
  const root = el.parentElement?.closest("[data-glide]");
  const b = root ? root.getBoundingClientRect() : { left: 0, top: 0 };
  return { x: r.left - b.left, y: r.top - b.top, w: r.width, h: r.height };
}

/**
 * <Glide id="nav-active" className="absolute inset-0 rounded-control bg-surface" /> inside the chosen item. Render it
 * only in the chosen item; give the common ancestor `data-glide` so scrolling between two changes does not matter.
 */
export function Glide({ id, className, style, duration = 340 }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !id) return undefined;
    const prev = last.get(id);
    last.delete(id);
    if (prev && Date.now() - prev.t < 250 && !reduced() && el.animate) {
      const now = box(el);
      if (now.w && now.h) {
        const dx = prev.x - now.x, dy = prev.y - now.y, sx = prev.w / now.w, sy = prev.h / now.h;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5 || Math.abs(sx - 1) > 0.01 || Math.abs(sy - 1) > 0.01) {
          el.animate(
            [{ transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transform: "none" }],
            { duration, easing: "cubic-bezier(.32, .72, 0, 1)" },
          );
        }
      }
    }
    return () => { if (el.isConnected) last.set(id, { ...box(el), t: Date.now() }); };
  }, [id, duration]);
  return <span ref={ref} aria-hidden className={className} style={{ transformOrigin: "0 0", ...style }} />;
}
