import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Inbox, CalendarDays, Telescope, Send, Globe2, FolderOpen, Settings2, Search, MoreHorizontal,
  Sun, Moon, Monitor, LogOut, Lightbulb, ChevronRight,
} from "lucide-react";
import { Link, navigate, useLocation } from "../lib/router.jsx";
import { useData } from "../lib/store.jsx";
import { spring } from "../lib/motion.js";
import { relative } from "../lib/format.js";
import { MOD } from "../lib/hotkeys.js";
import { cx, Kbd, Avatar, Logo, Segmented, CountBadge } from "./ui.jsx";
import { Sheet } from "./Sheet.jsx";

// UI-SPEC E.0: the four places that can need the owner, a gap, then five. Badges: Review = needs-you pieces (red);
// Guides & lessons and To post are neutral counts. The phone tab bar is the first group plus More (critique 2 #4:
// the page that needs the owner gets a tab; To post, which is optional by-hand posting, lives in More).
export const NAV = [
  { to: "/", label: "Today", icon: Sun, group: 0 },
  { to: "/review", label: "Review", icon: Inbox, group: 0, badge: "reviewCount", urgent: true },
  { to: "/calendar", label: "Calendar", icon: CalendarDays, group: 0 },
  { to: "/lessons", label: "Guides & lessons", short: "Guides", icon: Lightbulb, group: 0, badge: "guidesCount" },
  { to: "/ready", label: "To post", icon: Send, group: 1, badge: "readyCount" },
  { to: "/published", label: "Live", icon: Globe2, group: 1 },
  { to: "/research", label: "Research", icon: Telescope, group: 1 },
  { to: "/library", label: "Library", icon: FolderOpen, group: 1 },
  { to: "/settings", label: "Settings", icon: Settings2, group: 1 },
];

export const isActive = (to, pathname) => (to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`));

/* ------------------------------------------------------------------ theme (one shared store) */
const themeListeners = new Set();
let themeValue = (() => { try { return localStorage.getItem("dhiti.theme") || "system"; } catch { return "system"; } })();
const darkMq = typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
function applyTheme() {
  const dark = themeValue === "dark" || (themeValue === "system" && darkMq?.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", dark ? "#100C0C" : "#FAF7F2"));
}
darkMq?.addEventListener("change", applyTheme);
function setThemeValue(t) {
  themeValue = t;
  try { localStorage.setItem("dhiti.theme", t); } catch { /* private mode */ }
  applyTheme();
  themeListeners.forEach((l) => l());
}
export function useTheme() {
  const t = useSyncExternalStore((cb) => { themeListeners.add(cb); return () => themeListeners.delete(cb); }, () => themeValue, () => "system");
  return [t, setThemeValue];
}

const THEME_OPTIONS = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Auto", icon: Monitor },
];

/** "just now" | "4 min ago" | "2 h ago" | "3 d ago": short enough for the sidebar footer. */
function ago(d) {
  const m = Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
}

function SyncBadge() {
  const { live, lastSync } = useData();
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  return (
    <span className="flex items-center gap-1.5 text-footnote font-medium text-ink-mute" title={live ? "Updates show up by themselves" : "Checking for updates every 30 seconds"}>
      <span className={cx("h-1.5 w-1.5 rounded-full", live ? "bg-ok" : "bg-ink-mute")} aria-hidden />
      {live ? "Up to date" : lastSync ? `Updated ${relative(lastSync)}` : "Updating"}
    </span>
  );
}

/** UI-SPEC E.17: offline / stale data banner under the top bar (replaces the sidebar Offline pill). */
export function OfflineBanner() {
  const { status, syncError, lastSync } = useData();
  if (status !== "error" && !syncError) return null;
  if (status === "error" && !lastSync) return null;
  const at = lastSync ? new Date(lastSync).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false }) : null;
  return (
    <div className="flex min-h-[36px] items-center justify-center gap-2 bg-warn-tint px-4 text-center text-footnote font-medium text-warn" role="status" data-testid="sync-offline">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warn" aria-hidden />
      {at ? `You're offline. Showing what was loaded at ${at}.` : "You're offline."}
    </div>
  );
}

/* ------------------------------------------------------------------ sidebar (desktop, UI-SPEC D.15) */
export function Sidebar({ onSearch, onSignOut, demo }) {
  const { pathname } = useLocation();
  const data = useData();
  const [theme, setTheme] = useTheme();
  const ready = data.status === "ready";

  return (
    <aside className="hairline-r sticky top-0 z-30 hidden h-dvh w-[240px] shrink-0 flex-col bg-canvas lg:flex">
      <div className="flex h-14 items-center gap-2.5 px-5">
        <Logo className="h-[22px]" />
        <span className="mt-[3px] text-footnote font-semibold text-ink-mute">Studio</span>
      </div>

      <div className="px-3">
        <button
          onClick={onSearch}
          className="flex h-9 w-full items-center gap-2 rounded-xl bg-fill px-3 text-footnote text-ink-mute transition-colors hover:bg-fill-strong"
        >
          <Search className="h-4 w-4" strokeWidth={2} />
          <span className="flex-1 text-left">Search</span>
          <Kbd>{MOD === "⌘" ? "⌘K" : "Ctrl K"}</Kbd>
        </button>
      </div>

      <nav className="mt-4 flex-1 overflow-y-auto px-3 pb-4" aria-label="Studio">
        {[0, 1].map((g) => (
          <div key={g} className={g ? "mt-4" : ""}>
            {NAV.filter((n) => n.group === g).map((n) => {
              const active = isActive(n.to, pathname);
              const count = ready && n.badge ? data[n.badge] : 0;
              return (
                <Link
                  key={n.to}
                  to={n.to}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    "group relative flex h-9 items-center gap-3 rounded-[10px] px-3 text-callout font-medium transition-colors",
                    active ? "text-ink" : "text-ink-soft hover:text-ink",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="nav-active"
                      transition={spring}
                      className="absolute inset-0 rounded-[10px] bg-surface shadow-[0_0_0_1px_var(--hairline),0_1px_2px_rgb(var(--shadow)/0.06)] dark:bg-surface-raised"
                    />
                  )}
                  {!active && <span className="absolute inset-0 rounded-[10px] transition-colors group-hover:bg-fill" />}
                  <n.icon className={cx("relative h-5 w-5", active ? "text-ink" : "text-ink-mute group-hover:text-ink-soft")} strokeWidth={1.75} />
                  <span className="relative flex-1">{n.label}</span>
                  <CountBadge count={count} urgent={n.urgent} className="relative" label={count ? `${count} waiting` : undefined} />
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="hairline-t space-y-3 px-4 py-4">
        <div className="flex items-center justify-between gap-2">
          <SyncBadge />
          <Segmented size="sm" value={theme} onChange={setTheme} layoutId="theme-seg" label="Theme" options={THEME_OPTIONS.map((o) => ({ value: o.value, icon: o.icon, label: "", ariaLabel: `${o.label} theme` }))} />
        </div>
        <div className="flex items-center gap-2.5">
          <Avatar email={data.user?.email} size={30} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-footnote font-semibold text-ink">{data.user?.email?.split("@")[0] || "Owner"}</div>
            <div className="truncate text-caption text-ink-mute">{demo ? "Sample data" : data.user?.email}</div>
          </div>
          <button onClick={onSignOut} title={demo ? "Sign out of demo" : "Sign out"} aria-label="Sign out" className="hit rounded-lg p-2 text-ink-mute transition-colors hover:bg-fill hover:text-ink">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ phone chrome (UI-SPEC D.14) */
const TABS = ["/", "/review", "/calendar", "/lessons"];

/** The large title sits in the page; once it scrolls under the bar, the bar turns opaque and shows it. */
export function MobileHeader({ title, onSearch }) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 40);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header
      className={cx(
        "sticky top-0 z-30 flex h-[calc(44px+env(safe-area-inset-top))] items-center gap-2 px-2 pt-[env(safe-area-inset-top)] transition-[background-color,box-shadow] duration-150 lg:hidden",
        scrolled ? "glass glass-strong shadow-[0_1px_0_var(--hairline)]" : "bg-canvas",
      )}
    >
      <span className="w-11 shrink-0" aria-hidden />
      <span className={cx("flex-1 truncate text-center text-headline font-semibold transition-opacity duration-150", scrolled ? "opacity-100" : "opacity-0")} aria-hidden={!scrolled}>
        {title}
      </span>
      <button onClick={onSearch} aria-label="Search" className="flex h-11 w-11 items-center justify-center rounded-full text-ink active:bg-fill">
        <Search className="h-[22px] w-[22px]" strokeWidth={1.75} />
      </button>
    </header>
  );
}

function Item({ active, icon: Icon, label, count, urgent, onClick, to, badgeLabel }) {
  const inner = (
    <>
      <span className="relative">
        <Icon className={cx("h-6 w-6", active ? "text-ink" : "text-ink-mute")} strokeWidth={active ? 2 : 1.75} />
        {count > 0 && (
          // Opaque, above and to the right of the glyph (never over it): the neutral fill is layered on the canvas
          // colour so the icon can't show through (critique 1 #24).
          <span className={cx("tnum absolute -top-2.5 left-[calc(100%-7px)] min-w-[20px] rounded-full px-1 text-center text-caption font-bold leading-5 ring-2 ring-[rgb(var(--glass))]", urgent ? "bg-badge text-white" : "badge-neutral text-ink-soft")} aria-hidden>
            {count}
          </span>
        )}
      </span>
      <span className={cx("mt-0.5 text-caption font-semibold", active ? "text-ink" : "text-ink-mute")}>{label}</span>
      {badgeLabel && <span className="sr-only">{badgeLabel}</span>}
    </>
  );
  const cls = "flex h-[49px] flex-1 flex-col items-center justify-center active:opacity-70";
  return to ? <Link to={to} className={cls} aria-current={active ? "page" : undefined}>{inner}</Link> : <button onClick={onClick} className={cls} aria-expanded={active || undefined}>{inner}</button>;
}

export function TabBar({ onSignOut, demo }) {
  const { pathname } = useLocation();
  const data = useData();
  const [more, setMore] = useState(false);
  const ready = data.status === "ready";
  const tabs = NAV.filter((n) => TABS.includes(n.to));
  const inMore = !tabs.some((t) => isActive(t.to, pathname));
  const waiting = ready ? data.readyCount : 0;

  return (
    <>
      <nav className="glass glass-strong fixed inset-x-0 bottom-0 z-40 flex pb-[var(--safe-bottom)] shadow-[0_-1px_0_var(--hairline)] lg:hidden" aria-label="Studio">
        {tabs.map((t) => {
          const count = ready && t.badge ? data[t.badge] : 0;
          return <Item key={t.to} to={t.to} icon={t.icon} label={t.short || t.label} active={isActive(t.to, pathname)} count={count} urgent={t.urgent} badgeLabel={count ? `, ${count} waiting` : null} />;
        })}
        <Item icon={MoreHorizontal} label="More" active={inMore} onClick={() => setMore(true)} count={waiting} badgeLabel={waiting ? `, To post: ${waiting} waiting` : null} />
      </nav>
      <Sheet open={more} onClose={() => setMore(false)} side="bottom" title="More">
        <div className="overflow-hidden rounded-2xl bg-surface shadow-[0_0_0_1px_var(--hairline)] dark:bg-surface-raised">
          {NAV.filter((n) => !TABS.includes(n.to)).map((n, i) => {
            const count = ready && n.badge ? data[n.badge] : 0;
            return (
              <button
                key={n.to}
                onClick={() => { setMore(false); navigate(n.to); }}
                className="flex min-h-[56px] w-full items-center gap-3 pl-4 text-left text-headline font-medium active:bg-fill"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-fill"><n.icon className="h-5 w-5 text-ink-soft" strokeWidth={1.75} /></span>
                <span className={cx("flex min-h-[56px] flex-1 items-center gap-2 pr-4", i > 0 && "hairline-t")}>
                  <span className="flex-1">{n.label}{count > 0 && <span className="text-ink-mute"> · {count} waiting</span>}</span>
                  <ChevronRight className="h-5 w-5 text-ink-icon" aria-hidden />
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-4 flex items-center gap-3 rounded-2xl bg-surface p-3 shadow-[0_0_0_1px_var(--hairline)] dark:bg-surface-raised">
          <Avatar email={data.user?.email} size={36} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-callout font-semibold">{demo ? "Sample data" : data.user?.email}</div>
            <SyncBadge />
          </div>
          <button onClick={onSignOut} className="h-11 rounded-xl bg-fill px-4 text-callout font-semibold text-ink">Sign out</button>
        </div>
      </Sheet>
    </>
  );
}

/* ------------------------------------------------------------------ page header */
export function PageHeader({ title, subtitle, eyebrow, actions, className }) {
  return (
    <div className={cx("mb-8 flex flex-col gap-4 lg:mb-10 lg:flex-row lg:items-end lg:justify-between", className)}>
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-footnote font-medium text-ink-mute">{eyebrow}</div>}
        <h1 className="text-title-l font-bold text-ink">{title}</h1>
        {subtitle && <p className="mt-2 max-w-2xl text-body text-ink-mute">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
