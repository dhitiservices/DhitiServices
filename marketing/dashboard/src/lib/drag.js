// v7: a one-axis pointer drag (sheet grabber, carousel swipe) without framer-motion's drag feature, which lives in the
// heavier `domMax` bundle. The element follows the pointer with a transform only; on release onEnd gets the raw offset
// and the velocity (px/s) and the element springs back unless the caller closes or moves on.
const BACK = "transform 320ms cubic-bezier(.32, .72, 0, 1)";

/**
 * Call from onPointerDown. el: the element that moves. follow(d): how far it moves for a pointer offset d (for example
 * `(d) => Math.max(0, d)` for a sheet that only goes down). onEnd({ offset, velocity }) returns true to keep the
 * element where it is (it is leaving), otherwise it springs back.
 */
export function startDrag(e, el, { axis = "y", follow = (d) => d, onEnd }) {
  if (!el || (e.pointerType === "mouse" && e.button !== 0)) return;
  const target = e.currentTarget;
  const pos = (ev) => (axis === "y" ? ev.clientY : ev.clientX);
  const start = pos(e);
  let prev = start, prevT = performance.now(), velocity = 0, moved = false;
  try { target.setPointerCapture?.(e.pointerId); } catch { /* already released */ }
  el.style.transition = "none";
  const move = (ev) => {
    const p = pos(ev), t = performance.now();
    if (t > prevT) velocity = ((p - prev) / (t - prevT)) * 1000;
    prev = p; prevT = t;
    const d = follow(p - start);
    if (!moved && Math.abs(p - start) < 3) return;
    moved = true;
    el.style.willChange = "transform";
    el.style.transform = axis === "y" ? `translate3d(0, ${d}px, 0)` : `translate3d(${d}px, 0, 0)`;
  };
  const end = (ev) => {
    target.removeEventListener("pointermove", move);
    target.removeEventListener("pointerup", end);
    target.removeEventListener("pointercancel", end);
    el.style.willChange = "";
    const offset = ev.type === "pointercancel" ? 0 : pos(ev) - start;
    if (performance.now() - prevT > 80) velocity = 0;
    const keep = moved && onEnd?.({ offset, velocity });
    if (!keep) { el.style.transition = BACK; el.style.transform = ""; }
  };
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", end);
  target.addEventListener("pointercancel", end);
}
