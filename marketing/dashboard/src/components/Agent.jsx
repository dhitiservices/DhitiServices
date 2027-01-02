// AI helper identity (DESIGN-V7 3.14): a glossy squircle per helper in its own hue, a status dot, and the small
// overlapping presence stack used by the sidebar and the More sheet. Pure CSS, no images. Colour is never the only cue:
// every place that shows a dot also says the status in words.
import { AGENTS } from "../lib/agents-registry.js";
import { cx } from "./ui.jsx";

/** agent: a registry entry. size: 20 | 28 | 40 | 48 | 56 | 64. status: a key of AGENT_STATUS or "live". ring: the
 *  colour of the status dot ring (the surface it sits on). */
export function AgentAvatar({ agent, size = 40, status, className, ring = "rgb(var(--surface))" }) {
  if (!agent) return null;
  const Icon = agent.icon;
  const { from = "#9A928C", to = "#6A6460", glyph = "#FFFFFF" } = agent.hue || {};
  const big = size >= 40;
  return (
    <span className={cx("relative inline-flex shrink-0", className)} style={{ width: size, height: size }} aria-hidden>
      <span
        className="agent-face flex h-full w-full items-center justify-center"
        style={{
          borderRadius: size * 0.3,
          background: `radial-gradient(circle at 30% 18%, rgb(255 255 255 / .5), transparent 55%), linear-gradient(145deg, ${from}, ${to})`,
          boxShadow: `inset 0 0 0 1px rgb(255 255 255 / .2), inset 0 -2px 4px rgb(0 0 0 / .12)${big ? `, 0 1px 2px ${to}40, 0 8px 18px -8px ${to}80` : ""}`,
        }}
      >
        {Icon && <Icon style={{ width: size * 0.5, height: size * 0.5, color: glyph }} strokeWidth={size <= 28 ? 2 : 1.75} />}
      </span>
      {status && <StatusDot status={status} size={size >= 64 ? 10 : Math.max(8, Math.round(size * 0.28))} ring={ring} className="absolute -bottom-0.5 -right-0.5" />}
    </span>
  );
}

const DOT = {
  working: "bg-ok", live: "bg-ok", waiting: "bg-ink", setup: "bg-warn", attention: "bg-danger", stopped: "bg-warn",
  paused: "bg-transparent shadow-[inset_0_0_0_1.5px_rgb(var(--ink-icon))]", planned: "bg-transparent shadow-[inset_0_0_0_1.5px_rgb(var(--info))]",
};

/** A status dot: working and live pulse softly (off for reduced motion), needs attention blinks, the rest are still. */
export function StatusDot({ status, size = 8, ring, className }) {
  const live = status === "working" || status === "live";
  return (
    <span
      className={cx("inline-flex shrink-0 rounded-full", className)}
      style={{ width: size, height: size, boxShadow: ring ? `0 0 0 2px ${ring}` : undefined }}
      aria-hidden
    >
      <span className="relative inline-flex h-full w-full">
        {live && <span className="live-ping absolute inset-0 rounded-full bg-ok" />}
        <span className={cx("relative h-full w-full rounded-full", DOT[status] || "bg-ink-icon", status === "attention" && "pulse-dot")} />
      </span>
    </span>
  );
}

/** Up to `max` 20 px avatars overlapping, then "+N". aria-hidden: the link around it carries the name. */
export function PresenceStack({ max = 5, size = 20, ring = "rgb(var(--surface))", agents = AGENTS, className }) {
  const shown = agents.slice(0, max);
  const more = agents.length - shown.length;
  return (
    <span className={cx("flex items-center", className)} aria-hidden>
      {shown.map((a, i) => (
        <span key={a.key} className="relative rounded-[7px]" style={{ marginLeft: i ? -6 : 0, boxShadow: `0 0 0 2px ${ring}`, borderRadius: size * 0.3 + 2, zIndex: max - i }}>
          <AgentAvatar agent={a} size={size} />
        </span>
      ))}
      {more > 0 && (
        <span
          className="tnum relative ml-[-6px] inline-flex items-center justify-center rounded-full bg-fill-strong pl-[9px] pr-1.5 text-caption font-bold text-ink-soft"
          style={{ minWidth: size + 4, height: size, boxShadow: `0 0 0 2px ${ring}` }}
        >
          +{more}
        </span>
      )}
    </span>
  );
}
