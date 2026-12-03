// Inset grouped lists (UI-SPEC V6.3, DESIGN-V7 3.6): one rounded card of rows with hairline separators.
//
//   <List header="Account" footer="Plain words under the group.">
//     <ListRow icon={Settings2} tile="gray" title="Settings" detail="3" to="/settings" />
//     <ListRow title="Pause posting" accessory={<Switch … />} />
//   </List>
//
// A row is a link (`to`), a button (`onClick`) or static (neither). Separators are inset to the text, as on iOS.
// Rows are at least 52 px high on phones (64 with a subtitle) and 48 on desktop (56).
import { ChevronRight } from "lucide-react";
import { Link } from "../lib/router.jsx";
import { cx } from "./ui.jsx";

/**
 * v7 soft tiles (DESIGN-V7 3.6): no more rainbow squares. A warm `fill` tile with an ink-soft glyph; the `tile` name
 * only tints the glyph a little where colour carries meaning (red stays for destructive rows). Kept as a map so the
 * v6 `tile` prop keeps working everywhere.
 */
export const TILE = {
  red: "text-ink-soft",
  orange: "text-ink-soft",
  yellow: "text-ink-soft",
  green: "text-ink-soft",
  ok: "text-ok",
  teal: "text-ink-soft",
  blue: "text-ink-soft",
  indigo: "text-ink-soft",
  purple: "text-ink-soft",
  pink: "text-ink-soft",
  gray: "text-ink-soft",
};

/** The soft square behind a line icon (lucide, 1.75 stroke). size: 32 (lists) | 28 (desktop index) | 24 (small). */
export function IconTile({ icon: Icon, tile = "gray", size = 32, className }) {
  const glyph = Math.round(size * 0.56);
  return (
    <span
      className={cx("inline-flex shrink-0 items-center justify-center bg-fill", TILE[tile] || TILE.gray, className)}
      style={{ width: size, height: size, borderRadius: Math.max(8, Math.round(size * 0.3)) }}
      aria-hidden
    >
      {Icon && <Icon style={{ width: glyph, height: glyph }} strokeWidth={1.75} />}
    </span>
  );
}

/** A titled group of rows. `header` sits above in small grey text; `footer` explains the group underneath. */
export function List({ header, footer, children, className, inset = true, id, ...rest }) {
  return (
    <section className={cx("mb-8 last:mb-0", className)} id={id} {...rest}>
      {header && <h2 className="mb-2 px-4 text-footnote font-semibold text-ink-mute">{header}</h2>}
      <div className={cx("list-cells overflow-hidden bg-surface shadow-card", inset && "rounded-card", "[&>*+*_.row-sep]:block")}>{children}</div>
      {footer && <p className="mt-2 px-4 text-footnote text-ink-mute">{footer}</p>}
    </section>
  );
}

/**
 * One row. icon + tile: a soft icon tile; or `leading` for anything else (avatar, agent, thumbnail).
 * detail: grey value on the right. accessory: a control on the right (Switch, Stepper, Chip); when the row navigates
 * and has no accessory, a chevron shows. destructive: red title, for a row that deletes.
 */
export function ListRow({
  icon, tile, leading, title, subtitle, detail, accessory, to, onClick, chevron, destructive, disabled, className, testid, ...rest
}) {
  const nav = !!(to || onClick);
  const showChevron = chevron ?? (nav && !accessory);
  const body = (
    <>
      {(icon || leading) && <span className="flex shrink-0 items-center py-2.5 pl-4">{leading || <IconTile icon={icon} tile={tile} />}</span>}
      <span className={cx("relative flex min-h-[52px] min-w-0 flex-1 items-center gap-3 py-3 pr-4 lg:min-h-[48px] lg:py-2.5", icon || leading ? "pl-3" : "pl-4", subtitle && "min-h-[64px] lg:min-h-[56px]")}>
        {/* separator inset to the text; hidden on the first row by the List selector */}
        <span className="row-sep pointer-events-none absolute inset-x-0 top-0 hidden h-px bg-[var(--hairline)] [transform:scaleY(0.5)] [transform-origin:top]" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className={cx("block text-body lg:font-medium", destructive ? "text-danger" : "text-ink", disabled && "opacity-50")}>{title}</span>
          {subtitle && <span className="mt-0.5 block text-footnote text-ink-mute">{subtitle}</span>}
        </span>
        {detail != null && detail !== "" && <span className="tnum shrink-0 text-callout text-ink-mute">{detail}</span>}
        {accessory}
        {showChevron && <ChevronRight className="-mr-1 h-4 w-4 shrink-0 text-ink-icon" strokeWidth={2.25} aria-hidden />}
      </span>
    </>
  );
  const cls = cx("flex w-full items-stretch text-left", nav && !disabled && "transition-colors duration-100 hover:bg-[var(--hover)] active:bg-fill", className);
  if (to && !disabled) return <Link to={to} className={cls} data-testid={testid} {...rest}>{body}</Link>;
  if (onClick) return <button type="button" onClick={onClick} disabled={disabled} className={cls} data-testid={testid} {...rest}>{body}</button>;
  return <div className={cls} data-testid={testid} {...rest}>{body}</div>;
}
