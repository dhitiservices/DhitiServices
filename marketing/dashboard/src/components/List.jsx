// v6 Apple redesign (UI-SPEC V6.3): inset grouped lists, like iOS Settings and macOS System Settings.
//
//   <List header="Account" footer="Plain words under the group.">
//     <ListRow icon={Settings2} tile="gray" title="Settings" detail="3" to="/settings" />
//     <ListRow title="Pause posting" accessory={<Switch … />} />
//   </List>
//
// A row is a link (`to`), a button (`onClick`) or static (neither). Separators are inset to the text, as on iOS.
// Rows are at least 44 px high on every screen (52 px with a subtitle).
import { ChevronRight } from "lucide-react";
import { Link } from "../lib/router.jsx";
import { cx } from "./ui.jsx";

/** iOS Settings icon colours (white glyph on a solid rounded square). Non-text, so contrast is a 3:1 matter only. */
export const TILE = {
  red: "bg-[#D10700]",
  orange: "bg-[#E35D00]",
  yellow: "bg-[#C98A00]",
  green: "bg-[#1F9D45]",
  teal: "bg-[#138A9E]",
  blue: "bg-[#0A72E0]",
  indigo: "bg-[#4F46C8]",
  purple: "bg-[#8E44C6]",
  pink: "bg-[#D6336C]",
  gray: "bg-[#7C7C82]",
};

/** The coloured square behind a line icon (lucide, 1.75 stroke). size: 28 (lists) | 24 (sidebar) | 32 (big rows). */
export function IconTile({ icon: Icon, tile = "gray", size = 28, className }) {
  const glyph = Math.round(size * 0.62);
  return (
    <span
      className={cx("inline-flex shrink-0 items-center justify-center text-white", TILE[tile] || TILE.gray, className)}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.24) }}
      aria-hidden
    >
      {Icon && <Icon style={{ width: glyph, height: glyph }} strokeWidth={2} />}
    </span>
  );
}

/** A titled group of rows. `header` sits above in small grey text; `footer` explains the group underneath. */
export function List({ header, footer, children, className, inset = true, id, ...rest }) {
  return (
    <section className={cx("mb-8 last:mb-0", className)} id={id} {...rest}>
      {header && <h2 className="mb-1.5 px-4 text-footnote font-semibold text-ink-mute">{header}</h2>}
      <div className={cx("list-cells overflow-hidden bg-surface", inset && "rounded-2xl", "[&>*+*_.row-sep]:block")}>{children}</div>
      {footer && <p className="mt-1.5 px-4 text-footnote text-ink-mute">{footer}</p>}
    </section>
  );
}

/**
 * One row. icon + tile: a coloured icon square; or `leading` for anything else (avatar, thumbnail).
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
      {(icon || leading) && <span className="flex shrink-0 py-2 pl-4">{leading || <IconTile icon={icon} tile={tile} />}</span>}
      <span className={cx("relative flex min-h-[44px] min-w-0 flex-1 items-center gap-3 py-2.5 pr-4", icon || leading ? "pl-3" : "pl-4", subtitle && "min-h-[52px]")}>
        {/* separator inset to the text; hidden on the first row by the List selector */}
        <span className="row-sep pointer-events-none absolute inset-x-0 top-0 hidden h-px bg-[var(--hairline)] [transform:scaleY(0.5)] [transform-origin:top]" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className={cx("block text-body", destructive ? "text-danger" : "text-ink", disabled && "opacity-50")}>{title}</span>
          {subtitle && <span className="mt-0.5 block text-footnote text-ink-mute">{subtitle}</span>}
        </span>
        {detail != null && detail !== "" && <span className="tnum shrink-0 text-body text-ink-mute">{detail}</span>}
        {accessory}
        {showChevron && <ChevronRight className="-mr-1 h-[18px] w-[18px] shrink-0 text-ink-icon" strokeWidth={2.25} aria-hidden />}
      </span>
    </>
  );
  const cls = cx("flex w-full items-stretch text-left", nav && !disabled && "transition-colors duration-100 hover:bg-fill active:bg-fill-strong", className);
  if (to && !disabled) return <Link to={to} className={cls} data-testid={testid} {...rest}>{body}</Link>;
  if (onClick) return <button type="button" onClick={onClick} disabled={disabled} className={cls} data-testid={testid} {...rest}>{body}</button>;
  return <div className={cls} data-testid={testid} {...rest}>{body}</div>;
}
