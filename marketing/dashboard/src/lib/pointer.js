// Cursor-led light (and, for the sign-in card only, a 1.5 deg tilt): DESIGN-V7 2.9. One pointermove listener per
// surface, rAF-throttled, writing CSS variables only (no React state). Desktop with a fine pointer only; nothing for
// reduced motion. At rest the card is `transform: none` so its text stays sharp; will-change only while hovered.
import { useEffect } from "react";

export function usePointerLight(ref, { tilt = 0 } = {}) {
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === "undefined") return undefined;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!fine || reduce) return undefined;
    // The variables go on the light itself (custom properties inherit: set on the card they would restyle its whole
    // subtree every frame), and the card's box is measured once per hover, not after each write.
    const light = el.querySelector(".pointer-light") || el;
    let raf = 0, x = 0, y = 0, rest = 0, box = null;
    const drop = () => { box = null; };
    const paint = () => {
      raf = 0;
      const r = box || (box = el.getBoundingClientRect());
      light.style.setProperty("--px", `${x - r.left}px`);
      light.style.setProperty("--py", `${y - r.top}px`);
      if (tilt) {
        const nx = (x - r.left) / r.width - 0.5, ny = (y - r.top) / r.height - 0.5;
        el.style.transform = `perspective(1200px) rotateX(${(-ny * tilt * 2).toFixed(2)}deg) rotateY(${(nx * tilt * 2).toFixed(2)}deg)`;
      }
    };
    const move = (e) => { x = e.clientX; y = e.clientY; if (!raf) raf = requestAnimationFrame(paint); };
    const enter = () => {
      clearTimeout(rest);
      box = null;
      window.addEventListener("scroll", drop, { passive: true });
      el.classList.add("lit");
      if (tilt) { el.style.transition = "transform 120ms linear"; el.style.willChange = "transform"; }
    };
    const leave = () => {
      el.classList.remove("lit");
      window.removeEventListener("scroll", drop);
      cancelAnimationFrame(raf); raf = 0;
      if (!tilt) return;
      el.style.transition = "transform 420ms cubic-bezier(.32, .72, 0, 1)";
      el.style.transform = "perspective(1200px) rotateX(0deg) rotateY(0deg)";
      rest = setTimeout(() => { el.style.transform = "none"; el.style.willChange = ""; el.style.transition = ""; }, 440);
    };
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointermove", move, { passive: true });
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointerenter", enter);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      window.removeEventListener("scroll", drop);
      cancelAnimationFrame(raf); clearTimeout(rest);
    };
  }, [ref, tilt]);
}
