import { TYPE_META, ITEM_STATUS, thumbOf, byType, graphicKind } from "../lib/model.js";
import { useData } from "../lib/store.jsx";
import { SignedImage } from "./Media.jsx";
import { Chip, cx } from "./ui.jsx";
import { formatDate } from "../lib/format.js";

const DOT = { brand: "bg-ink", ok: "bg-ok", warn: "bg-warn", danger: "bg-danger", info: "bg-info", active: "bg-ink-mute", neutral: "bg-ink-mute" };
export const statusDot = (status) => DOT[ITEM_STATUS[status]?.tone || "neutral"];

export function TypeIcon({ type, className = "h-7 w-7", iconClass = "h-3.5 w-3.5" }) {
  const Icon = TYPE_META[type]?.icon;
  return (
    <span className={cx("inline-flex shrink-0 items-center justify-center rounded-tag bg-fill text-ink-soft", className)}>
      {Icon && <Icon className={iconClass} strokeWidth={2} />}
    </span>
  );
}

/**
 * Thumbnail for any item type. A hairline sits on top, so a white tip graphic still has an edge on the cream canvas
 * (critique 1 #18).
 */
/** radius: a rounded-* class (default rounded-control); "rounded-none" for full-bleed media. */
export function ItemThumb({ item, className, radius = "rounded-control" }) {
  const { assets } = useData();
  const a = thumbOf(assets, item);
  const Icon = TYPE_META[item.type]?.icon;
  return (
    <div className={cx("relative shrink-0 overflow-hidden bg-fill", radius, className)}>
      {a ? <SignedImage path={a.storage_path} className="h-full w-full" /> : (
        <div className="absolute inset-0 flex items-center justify-center text-ink-faint">{Icon && <Icon className="h-4 w-4" />}</div>
      )}
      <span className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-hair-in" aria-hidden />
    </div>
  );
}

/** One chip per derived item (blog, carousel, graphics, reel) with a status dot. */
export function ContentChips({ items, onOpen, size = "md", compact = false }) {
  const sorted = [...items].sort(byType);
  if (!sorted.length) return <span className="text-caption text-ink-faint">Nothing made yet</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {sorted.map((i) => {
        const Icon = TYPE_META[i.type]?.icon;
        // Two graphics side by side must be told apart: "Number graphic", "Tip graphic".
        const label = i.type === "graphic" && i.body?.kind ? `${graphicKind(i.body.kind)} graphic` : TYPE_META[i.type]?.label;
        return (
          <button
            key={i.id}
            onClick={(e) => { e.stopPropagation(); onOpen?.(i); }}
            title={`${label}: ${ITEM_STATUS[i.status]?.label || i.status}`}
            aria-label={`${label}: ${ITEM_STATUS[i.status]?.label || i.status}`}
            className={cx(
              "inline-flex items-center gap-1.5 rounded-full bg-surface font-medium text-ink-soft shadow-hair transition-colors hover:bg-surface-sunken",
              size === "sm" ? "h-6 px-2 text-caption" : "h-7 px-2.5 text-footnote",
            )}
          >
            <span className={cx("h-1.5 w-1.5 rounded-full", statusDot(i.status))} />
            {Icon && <Icon className="h-3 w-3 text-ink-mute" strokeWidth={2.2} />}
            {!compact && label}
          </button>
        );
      })}
    </div>
  );
}

/** A topic's or piece's status, drawn one way everywhere (Today, Calendar, Research, Review): a calm grey chip whose 6 px
 *  dot carries the tone (an ink dot for "Ready for you", ok and warn dots for the others). Red is never used here. */
export function CalmStatus({ status, size = "sm", className }) {
  const m = ITEM_STATUS[status] || { label: status === "planned" || !status ? "Planned" : status, tone: "neutral" };
  return <Chip tone={m.tone} quiet dot size={size} className={className}>{m.label}</Chip>;
}

/** A neutral date tile: the short weekday over the day number. Only Calendar's today marker changes colour. */
export function DateTile({ date, className }) {
  return (
    <span className={cx("date-tile bg-fill", className)}>
      <span className="text-caption font-semibold text-ink-soft">{formatDate(date, { weekday: "short" })}</span>
      <span className="num -mt-0.5 text-num-m text-ink">{formatDate(date, { day: "numeric" })}</span>
    </span>
  );
}
