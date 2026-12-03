import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  Inbox, CalendarDays, Telescope, Send, Globe2, FolderOpen, Settings2, Search, MoreHorizontal,
  Sun, Moon, Monitor, LogOut, Lightbulb, UsersRound, Bot, Gauge, Radar, Newspaper,
} from "lucide-react";
import { Link, navigate, useLocation } from "../lib/router.jsx";
import { useData } from "../lib/store.jsx";
import { relative } from "../lib/format.js";
import { MOD } from "../lib/hotkeys.js";
import { cx, Kbd, Avatar, Logo, Segmented, CountBadge } from "./ui.jsx";
import { Sheet } from "./Sheet.jsx";
import { List, ListRow } from "./List.jsx";
import { Glide } from "./Glide.jsx";
import { PresenceStack } from "./Agent.jsx";

// UI-SPEC E.0 + V6.4: four groups, like the sections of iOS Settings. Group 0 holds the places that can need the owner
// (the phone tab bar is group 0 plus More). Badges: Review = needs-you pieces (red); Guides & lessons and To post are
// neutral counts. `tile` is the coloured icon square (components/List.jsx TILE). Leads: UI-SPEC "V6.8 Leads page".
export const NAV = [
  { to: "/", label: "Today", icon: Sun, group: 0, tile: "orange" },
  // v6.6: every AI helper in one place (UI-SPEC "V6.6 AI Team"). In the sidebar right after Today; on a phone in More.
  { to: "/team", label: "AI Team", icon: Bot, group: 0, tile: "red" },
  { to: "/review", label: "Review", icon: Inbox, group: 0, badge: "reviewCount", urgent: true, tile: "blue" },
  { to: "/calendar", label: "Calendar", icon: CalendarDays, group: 0, tile: "pink" },
  { to: "/lessons", label: "Guides & lessons", short: "Guides", icon: Lightbulb, group: 0, badge: "guidesCount", tile: "yellow" },
  { to: "/ready", label: "To post", icon: Send, group: 1, badge: "readyCount", tile: "teal" },
  { to: "/published", label: "Live", icon: Globe2, group: 1, tile: "green" },
  { to: "/leads", label: "Leads", icon: UsersRound, group: 2, tile: "purple" },
  { to: "/research", label: "Research", icon: Telescope, group: 2, tile: "indigo" },
  // v6.5: the weekly website report and the issues the daily check found (UI-SPEC "V6.5 Website page").
  { to: "/website", label: "Website", icon: Gauge, group: 2, tile: "green" },
  // v6.10 / v6.11: Scout's market brief, opportunities and competitors; Strategist's weekly digest and monthly report
  // (UI-SPEC "V6.10 Market page", "V6.11 Reports page").
  { to: "/market", label: "Market", icon: Radar, group: 2, tile: "teal" },
  { to: "/reports", label: "Reports", icon: Newspaper, group: 2, tile: "yellow" },
  { to: "/library", label: "Library", icon: FolderOpen, group: 3, tile: "blue" },
  { to: "/settings", label: "Settings", icon: Settings2, group: 3, tile: "gray" },
];
const GROUPS = [0, 1, 2, 3];
/** v7: the four groups are labelled (visual only in the sidebar; list headers in the More sheet). */
const GROUP_LABEL = ["Daily", "Publishing", "Insights", "Workspace"];

export const isActive = (to, pathname) => (to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`));

/* ------------------------------------------------------------------ theme (one shared store) */
const themeListeners = new Set();
let themeValue = (() => { try { return localStorage.getItem("dhiti.theme") || "system"; } catch { return "system"; } })();
const darkMq = typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
function applyTheme() {
  const dark = themeValue === "dark" || (themeValue === "system" && darkMq?.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", dark ? "#131012" : "#F7F3EF"));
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

/** Which helper a Studio run belongs to (shared data only: the AI Team load stays lazy, UI-SPEC V6.6). */
const RUN_HELPER = { weekly: "blog-writer", jobs: "blog-writer", manual: "blog-writer", publish: "publisher" };
function useWorkingNow() {
  const { runs = [] } = useData();
  return new Set(runs.filter((r) => r.status === "running").map((r) => RUN_HELPER[r.kind] || r.kind)).size;
}

/* ------------------------------------------------------------------ sidebar (desktop, DESIGN-V7 4.1) */
// Translucent over the static ambient layer (no blur needed: nothing scrolls under it). Labelled groups, quiet line
// icons, and a white raised pill that glides to the active item: ink, not red.
export function Sidebar({ onSearch, onSignOut, demo }) {
  const { pathname } = useLocation();
  const data = useData();
  const [theme, setTheme] = useTheme();
  const ready = data.status === "ready";
  const working = useWorkingNow();
  // A short window can still scroll the nav: keep the current page's row in view (critique v7 #1).
  const navRef = useRef(null);
  useEffect(() => { navRef.current?.querySelector("[aria-current=page]")?.scrollIntoView({ block: "nearest" }); }, [pathname]);

  return (
    <aside className="hairline-r sticky top-0 z-30 hidden h-dvh w-[264px] shrink-0 flex-col bg-sidebar/55 dark:bg-sidebar/60 lg:flex">
      <div className="flex h-14 shrink-0 items-center gap-2.5 px-5">
        <Logo className="h-[22px]" />
        <span className="mt-[3px] text-caption font-semibold text-ink-mute">Studio</span>
      </div>

      <div className="px-3">
        <button
          onClick={onSearch}
          className="flex h-9 w-full items-center gap-2 rounded-control bg-surface px-2.5 text-callout text-ink-mute shadow-card transition-shadow duration-quick hover:shadow-[0_0_0_var(--hair-w)_var(--separator),var(--shadow-sm)] dark:bg-fill"
        >
          <Search className="h-4 w-4 text-ink-icon" strokeWidth={2} />
          <span className="flex-1 text-left">Search</span>
          <Kbd>{MOD === "⌘" ? "⌘K" : "Ctrl K"}</Kbd>
        </button>
      </div>

      <nav ref={navRef} className="nav-fade mt-1 min-h-0 flex-1 overflow-y-auto px-3 pb-4" aria-label="Studio" data-glide>
        {GROUPS.map((g) => (
          <div key={g}>
            <div className="mb-1 mt-3 px-2.5 text-caption font-semibold text-ink-mute" aria-hidden>{GROUP_LABEL[g]}</div>
            {NAV.filter((n) => n.group === g).map((n) => {
              const active = isActive(n.to, pathname);
              const count = ready && n.badge ? data[n.badge] : 0;
              const team = n.to === "/team";
              return (
                <Link
                  key={n.to}
                  to={n.to}
                  aria-current={active ? "page" : undefined}
                  data-testid={team ? "sidebar-team" : undefined}
                  title={team ? (working ? `${working} ${working === 1 ? "helper" : "helpers"} working now` : "See what each helper did") : undefined}
                  className={cx(
                    "group relative flex h-8 items-center gap-2.5 rounded-control px-2.5 text-callout transition-colors duration-quick",
                    active ? "font-semibold text-ink" : "font-medium text-ink-soft hover:text-ink",
                  )}
                >
                  {active
                    ? <Glide id="nav-active" className="absolute inset-0 rounded-control bg-surface shadow-sm dark:bg-surface-raised dark:shadow-card" />
                    : <span className="absolute inset-0 rounded-control transition-colors duration-quick group-hover:bg-fill" />}
                  <n.icon className={cx("relative h-[18px] w-[18px] shrink-0", active ? "text-ink" : "text-ink-mute")} strokeWidth={1.75} aria-hidden />
                  <span className="relative flex-1 truncate">{n.label}</span>
                  {count > 0 && <CountBadge count={count} urgent={n.urgent} className="relative" label={`${count} waiting`} />}
                  {/* v7: the helpers' presence sits in the AI Team row itself (no separate card: the nav never scrolls
                      at 1280x800). Visual only; the title and the More sheet say who is working in words. */}
                  {team && <PresenceStack max={3} size={18} className="relative" ring="rgb(var(--surface))" />}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="hairline-t space-y-2.5 px-4 py-3">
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
          <button onClick={onSignOut} title={demo ? "Sign out of demo" : "Sign out"} aria-label="Sign out" className="hit rounded-control p-2 text-ink-mute transition-colors hover:bg-fill hover:text-ink">
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ top bar and tab bar (DESIGN-V7 4.2, 4.3) */
const TABS = ["/", "/review", "/calendar", "/lessons"];

/*
 * Phone Today (DESIGN-V7 4.2): no empty bar at the top. The search button sits at the end of the date eyebrow row
 * (<TodaySearch/>, rendered by the page) until the greeting scrolls away; then the bar shows with its own button.
 * A tiny shared store says which one is out, so exactly one search button is ever rendered.
 */
const bar = { titled: false, onSearch: null, inline: 0, subs: new Set() };
const setBar = (patch) => { Object.assign(bar, patch); bar.subs.forEach((f) => f()); };
const subscribeBar = (f) => { bar.subs.add(f); return () => bar.subs.delete(f); };

/** The page's own search button on its title row (phone only; Today's eyebrow row, every PageHeader's title row). While
 *  one is mounted the bar holds no button until the title scrolls away. Same accessible name as the bar's. */
export function TodaySearch({ className }) {
  const titled = useSyncExternalStore(subscribeBar, () => bar.titled, () => false);
  useEffect(() => { setBar({ inline: bar.inline + 1 }); return () => setBar({ inline: bar.inline - 1 }); }, []);
  if (titled) return null;
  return (
    <button onClick={() => bar.onSearch?.()} aria-label="Search" className={cx("-mr-2.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink transition-colors active:bg-fill lg:hidden", className)}>
      <Search className="h-[22px] w-[22px]" strokeWidth={1.9} />
    </button>
  );
}

/** under: content has moved under the bar. titled: the page's large title has scrolled away under it. */
function useBarState() {
  const [state, setState] = useState({ under: false, titled: false });
  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      const bar = document.querySelector("[data-topbar]");
      const h = bar ? bar.getBoundingClientRect().height : 44;
      const t = document.querySelector("main h1");
      const under = window.scrollY > 2;
      // Measured, not hard-coded: the small title shows once the large title's bottom is behind the bar.
      const titled = t ? t.getBoundingClientRect().bottom < h : window.scrollY > 56;
      setState((s) => (s.under === under && s.titled === titled ? s : { under, titled }));
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(read); };
    read();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on, { passive: true });
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); cancelAnimationFrame(raf); };
  }, []);
  return state;
}

/**
 * The navigation bar. At the top it is see-through and the page shows its large title. As soon as content moves
 * under it, it turns into the blurred bar material with a hairline; once the large title has scrolled away the small
 * title fades in. On a desktop it is a toolbar over the content column that takes no space and no clicks (the sidebar
 * has search); `desktop={false}` hides it there (Review fills the window).
 */
export function TopBar({ title, onSearch, desktop = true }) {
  const { under, titled } = useBarState();
  const inline = useSyncExternalStore(subscribeBar, () => bar.inline > 0, () => false);
  useEffect(() => { setBar({ onSearch }); }, [onSearch]);
  useEffect(() => { setBar({ titled }); }, [titled]);
  // While the page shows its own search on the title row (Today, every PageHeader), the bar takes no taps until the
  // title has gone. Its room is given back by the page (-mt-11 on Today and on PageHeader), so nothing shifts.
  const quiet = inline && !titled;
  return (
    <header
      data-topbar
      className={cx(
        "sticky top-0 z-30 flex h-[calc(44px+env(safe-area-inset-top))] items-center gap-2 px-2 pt-[env(safe-area-inset-top)] transition-colors duration-200 motion-reduce:transition-none",
        "lg:pointer-events-none lg:-mb-14 lg:h-14 lg:px-6",
        !desktop && "lg:hidden",
        quiet && "pointer-events-none",
        under && !quiet ? "glass shadow-bar" : "bg-transparent",
      )}
    >
      <span className="w-11 shrink-0 lg:hidden" aria-hidden />
      <span className={cx("flex-1 truncate text-center text-headline font-semibold text-ink transition-[opacity,transform] duration-standard ease-spring motion-reduce:translate-y-0 motion-reduce:transition-none", titled ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0")} aria-hidden={!titled}>
        {title}
      </span>
      {quiet ? <span className="w-11 shrink-0 lg:hidden" aria-hidden /> : (
        <button onClick={onSearch} aria-label="Search" className="flex h-11 w-11 items-center justify-center rounded-full text-ink transition-colors active:bg-fill lg:hidden">
          <Search className="h-[22px] w-[22px]" strokeWidth={1.9} />
        </button>
      )}
    </header>
  );
}
/** Old name, kept for imports elsewhere. */
export const MobileHeader = TopBar;

function Item({ active, icon: Icon, label, count, urgent, onClick, to, badgeLabel }) {
  const inner = (
    <>
      {active && <Glide id="tab-active" className="absolute left-1/2 top-1/2 h-[52px] w-14 -translate-x-1/2 -translate-y-1/2 rounded-full bg-fill-strong" />}
      <span className="relative">
        <Icon className={cx("h-6 w-6 transition-colors", active ? "text-ink" : "text-ink-mute")} strokeWidth={active ? 2 : 1.75} />
        {count > 0 && (
          // Opaque, above and to the right of the glyph (never over it): the neutral fill is layered on the canvas
          // colour so the icon can't show through (critique 1 #24).
          <span className={cx("tnum absolute -top-2 left-[calc(100%-8px)] min-w-[20px] rounded-full px-1 text-center text-caption font-bold leading-5", urgent ? "bg-badge text-white" : "badge-neutral text-ink-soft")} aria-hidden>
            {count}
          </span>
        )}
      </span>
      <span className={cx("relative mt-0.5 text-caption font-semibold", active ? "text-ink" : "text-ink-mute")}>{label}</span>
      {badgeLabel && <span className="sr-only">{badgeLabel}</span>}
    </>
  );
  const cls = "relative flex h-full flex-1 flex-col items-center justify-center transition-opacity active:opacity-60";
  return to ? <Link to={to} className={cls} aria-current={active ? "page" : undefined}>{inner}</Link> : <button onClick={onClick} className={cls} aria-expanded={active || undefined}>{inner}</button>;
}

/** iPhone: a floating glass capsule that sits in the home-indicator area, like iOS 26. */
export function TabBar({ onSignOut, demo }) {
  const { pathname } = useLocation();
  const data = useData();
  const [more, setMore] = useState(false);
  const ready = data.status === "ready";
  const tabs = NAV.filter((n) => TABS.includes(n.to));
  const inMore = !tabs.some((t) => isActive(t.to, pathname));
  const waiting = ready ? data.readyCount : 0;
  const rest = NAV.filter((n) => !TABS.includes(n.to));
  const working = useWorkingNow();
  // The phone Review / Live viewer (/review/:id, /published/:id) covers the bar completely: drop its blur there so the
  // viewer's own toolbar stays one of at most 2 blur layers on a phone screen (8). Same look, no backdrop-filter.
  const covered = /^\/(review|published)\/[^/]+/.test(pathname);

  return (
    <>
      <nav
        className={cx(covered ? "glass-solid" : "glass glass-strong", "fixed inset-x-3 bottom-[max(8px,calc(var(--safe-bottom)-12px))] z-40 flex h-16 rounded-[32px] px-1.5 shadow-[0_0_0_1px_rgb(255_255_255/0.6),var(--shadow-lg)] dark:shadow-hair-lg lg:hidden")}
        aria-label="Studio"
        data-glide
      >
        {tabs.map((t) => {
          const count = ready && t.badge ? data[t.badge] : 0;
          return <Item key={t.to} to={t.to} icon={t.icon} label={t.short || t.label} active={isActive(t.to, pathname)} count={count} urgent={t.urgent} badgeLabel={count ? `, ${count} waiting` : null} />;
        })}
        <Item icon={MoreHorizontal} label="More" active={inMore} onClick={() => setMore(true)} count={waiting} badgeLabel={waiting ? `, To post: ${waiting} waiting` : null} />
      </nav>
      <Sheet open={more} onClose={() => setMore(false)} side="bottom" title="More" grouped>
        {/* Group 0 holds the tabs; what is left of it (AI Team) is the first group here. */}
        {GROUPS.filter((g) => rest.some((n) => n.group === g)).map((g) => (
          <List key={g} header={GROUP_LABEL[g]} className="!mb-6">
            {rest.filter((n) => n.group === g).map((n) => {
              const count = ready && n.badge ? data[n.badge] : 0;
              const team = n.to === "/team";
              return (
                <ListRow
                  key={n.to}
                  icon={team ? undefined : n.icon}
                  leading={team ? <span className="flex h-8 items-center"><PresenceStack max={3} ring="rgb(var(--surface-3))" /></span> : undefined}
                  tile={n.tile}
                  title={n.label}
                  subtitle={team && working ? `${working} ${working === 1 ? "helper" : "helpers"} working now` : undefined}
                  detail={count > 0 ? `${count} waiting` : null}
                  onClick={() => { setMore(false); navigate(n.to); }}
                  aria-current={isActive(n.to, pathname) ? "page" : undefined}
                />
              );
            })}
          </List>
        ))}
        <List footer={<SyncBadge />}>
          <ListRow leading={<Avatar email={data.user?.email} size={30} />} title={demo ? "Sample data" : data.user?.email} />
          <ListRow title="Sign out" onClick={onSignOut} chevron={false} />
        </List>
      </Sheet>
    </>
  );
}

/* ------------------------------------------------------------------ page header (DESIGN-V7 4.4) */
/**
 * The page's one Fraunces moment: a large serif title (34 phone / 44 desktop) that scrolls away under the TopBar,
 * which then shows the same title small. eyebrow: only when it carries information (a date, a module, a range).
 * hero (optional): a hero or glass card rendered under the header. size="detail": the 34 px title on every width
 * (detail and reading pages, section 10).
 */
export function PageHeader({ title, subtitle, eyebrow, actions, className, hero, size }) {
  return (
    <>
      <div className={cx("-mt-11 mb-6 flex flex-col gap-4 md:mb-8 lg:mb-10 lg:mt-0 lg:flex-row lg:items-end lg:justify-between", hero && "!mb-6 lg:!mb-8", className)}>
        <div className="flex min-w-0 items-start justify-between gap-2">
          <div className="min-w-0">
            {eyebrow && <div className="eyebrow-caps mb-2">{eyebrow}</div>}
            <h1 className={cx("font-display text-display-m text-ink", size !== "detail" && "lg:text-display-l")}>{title}</h1>
            {subtitle && <p className="mt-2 max-w-[60ch] text-body text-ink-mute">{subtitle}</p>}
          </div>
          <TodaySearch className="mt-0.5" />
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {hero && <div className="mb-8 lg:mb-10">{hero}</div>}
    </>
  );
}
