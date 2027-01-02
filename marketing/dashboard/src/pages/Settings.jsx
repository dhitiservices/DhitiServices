import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, m as motion } from "framer-motion";
import {
  ChevronRight, ChevronLeft, Lock, Check, X, Sun, Moon, Monitor, Plus, LogOut, MonitorSmartphone, Mail, Timer, CalendarDays, Users, Linkedin,
  HardDrive, ShieldCheck, History as HistoryIcon, Palette, Camera, Ban, UserCheck,
} from "lucide-react";
import { StorageMeter } from "../components/Health.jsx";
import { AnimatedNumber } from "../components/Figures.jsx";
import { AgentAvatar } from "../components/Agent.jsx";
import { Glide } from "../components/Glide.jsx";
import { AGENT_BY_KEY } from "../lib/agents-registry.js";
import { storageState, mb } from "../lib/learning.js";
import { useAuth } from "../lib/auth.js";
import { Confirm } from "../components/Sheet.jsx";
import { useData } from "../lib/store.jsx";
import { PageHeader, useTheme } from "../components/Shell.jsx";
import { List, ListRow, IconTile } from "../components/List.jsx";
import { LinkedInSettings } from "../components/linkedin/Settings.jsx";
import { Button, Card, StatusChip, Field, Stepper, Skeleton, EmptyState, Avatar, Switch, cx } from "../components/ui.jsx";
import { useTeam } from "../lib/agents.js";
import { claudeUse, JOBS, cleanupState, isStuck, notRunning, publishState, runResult, writingState } from "../lib/truth.js";
import { RUN_STATUS, RUN_KIND, TYPE_META, pausedText } from "../lib/model.js";
import { formatDateTime, duration, relative } from "../lib/format.js";
import { spring, snappy } from "../lib/motion.js";
import { useHotkeys, MOD } from "../lib/hotkeys.js";
import { navigate, useLocation } from "../lib/router.jsx";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const FIELDS = ["blogs_per_week", "carousels_per_blog", "graphics_per_blog", "videos_per_blog", "publish_days", "audience", "avoid_topics", "extra_guidance"];
const DEFAULTS = { blogs_per_week: 3, carousels_per_blog: 1, graphics_per_blog: 2, videos_per_blog: 1, publish_days: ["Monday", "Wednesday", "Friday"], audience: "", avoid_topics: [], extra_guidance: "" };

const pick = (s) => Object.fromEntries(FIELDS.map((k) => [k, s?.[k] ?? DEFAULTS[k]]));

/**
 * A settings row. The control sits inline on the right (steppers, switches: critique 1 #14); `stack` puts a wide
 * control (a button with a long label, a form) under the text on a phone. `lead` (optional): an avatar or tile.
 */
function Row({ label, hint, children, stack, lead }) {
  return (
    <div className={cx("flex min-h-[56px] items-center justify-between gap-x-4 gap-y-3 px-4 py-3.5 lg:px-6", stack && "max-sm:flex-col max-sm:items-stretch")}>
      {lead && <span className="shrink-0 self-start">{lead}</span>}
      <div className="min-w-0 flex-1">
        <div className="text-headline font-semibold text-ink">{label}</div>
        {hint && <div className="mt-0.5 text-footnote text-ink-mute">{hint}</div>}
      </div>
      <div className={cx("shrink-0", stack && "max-sm:[&>*]:w-full")}>{children}</div>
    </div>
  );
}

/** Section heading: Jakarta title-2 600 (3.2 SectionTitle). Kept as the first child so the phone page can hide it. */
const H2 = ({ children, id }) => <h2 id={id} className="mb-3 text-title-2 font-semibold text-ink">{children}</h2>;

function useIsDesktop() {
  const q = "(min-width: 1024px)";
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return m;
}

const SECTION_ICON = { week: CalendarDays, readers: Users, linkedin: Linkedin, storage: HardDrive, rules: Lock, security: ShieldCheck, look: Palette, runs: HistoryIcon };
// v6 tile names, kept so the v7 soft tiles can tint a glyph where colour means something (List.jsx TILE).
const SECTION_TILE = { week: "red", readers: "orange", linkedin: "blue", storage: "gray", rules: "green", security: "indigo", look: "pink", runs: "teal" };
const SECTION_GROUPS = [["week", "readers"], ["linkedin", "storage"], ["rules", "security", "look", "runs"]];
const THEME_WORD = { light: "Light", dark: "Dark", system: "Auto" };

function TokenInput({ value, onChange, placeholder }) {
  const [text, setText] = useState("");
  const add = () => {
    const t = text.trim();
    if (t && !value.includes(t)) onChange([...value, t]);
    setText("");
  };
  return (
    <div className="input flex min-h-[44px] flex-wrap items-center gap-1.5 !py-1.5 focus-within:shadow-[0_0_0_1px_var(--input-focus),0_0_0_4px_var(--input-ring)]">
      <AnimatePresence initial={false}>
        {value.map((v) => (
          <motion.span key={v} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} transition={spring} className="inline-flex min-h-7 max-w-full items-center gap-1 rounded-card bg-fill py-1 pl-3 pr-1 text-footnote font-medium text-ink">
            {v}
            <button type="button" onClick={() => onChange(value.filter((x) => x !== v))} className="hit rounded-full p-0.5 text-ink-mute hover:bg-fill-strong hover:text-ink" aria-label={`Remove ${v}`}><X className="h-3.5 w-3.5" /></button>
          </motion.span>
        ))}
      </AnimatePresence>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); }
          else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={add}
        placeholder={value.length ? "Add another…" : placeholder}
        className="min-h-[44px] min-w-[160px] flex-1 bg-transparent py-1 text-body outline-none placeholder:text-ink-mute focus-visible:outline-none lg:min-h-[32px]"
      />
      {text.trim() && <button type="button" onClick={add} className="hit rounded-tag p-1 text-ink-mute hover:text-ink" aria-label="Add"><Plus className="h-4 w-4" /></button>}
    </div>
  );
}

/* ---------------------------------------------------------------- Look: three theme preview tiles (6.15) */
// Each preview is drawn in its own theme's colours (it shows that theme, whatever the current one is). Inline styles:
// no extra CSS for a few small swatches. The swatch is aria-hidden; each tile is named "Light", "Dark" or "Auto".
const LOOK = {
  light: { canvas: "#F7F7F8", side: "rgb(255 255 255 / .62)", card: "#FFFFFF", ink: "rgb(21 22 26 / .82)", soft: "rgb(21 22 26 / .13)", edge: "rgb(21 22 26 / .08)", glow: "rgb(255 138 124 / .22)" },
  dark: { canvas: "#0C0C0D", side: "#18181A", card: "#222225", ink: "rgb(246 241 236 / .88)", soft: "rgb(246 241 236 / .16)", edge: "rgb(255 255 255 / .09)", glow: "rgb(92 10 6 / .55)" },
};
function MiniWindow({ t, style }) {
  const bar = (w, c, h = 4) => <span className="block rounded-full" style={{ width: w, height: h, background: c }} />;
  return (
    <span className="absolute inset-0 flex" style={{ background: `radial-gradient(120% 90% at 100% 0%, ${t.glow}, transparent 60%), ${t.canvas}`, ...style }}>
      <span className="flex flex-col gap-[5px]" style={{ width: "27%", padding: "9px 7px", background: t.side, boxShadow: `inset -1px 0 0 ${t.edge}` }}>
        {bar("70%", t.ink, 5)}
        <span className="mt-1 block" />
        {bar("80%", t.soft)}{bar("62%", t.soft)}{bar("72%", t.soft)}
      </span>
      <span className="flex min-w-0 flex-1 flex-col" style={{ padding: "10px 9px" }}>
        {bar("46%", t.ink, 6)}
        <span className="mt-2 flex flex-col gap-[5px]" style={{ padding: 7, borderRadius: 6, background: t.card, boxShadow: `0 0 0 1px ${t.edge}, 0 2px 6px -2px rgb(40 24 20 / .14)` }}>
          {bar("78%", t.soft)}{bar("54%", t.soft)}
        </span>
        <span className="mt-[5px] flex flex-col gap-[5px]" style={{ padding: 7, borderRadius: 6, background: t.card, boxShadow: `0 0 0 1px ${t.edge}` }}>
          {bar("64%", t.soft)}
        </span>
      </span>
    </span>
  );
}

function ThemePicker({ value, onChange, className }) {
  const opts = [["light", "Light", Sun], ["dark", "Dark", Moon], ["system", "Auto", Monitor]];
  const onKeyDown = (e) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = opts.findIndex(([v]) => v === value);
    onChange(opts[(i + step + opts.length) % opts.length][0]);
    requestAnimationFrame(() => e.currentTarget?.querySelector('[aria-checked="true"]')?.focus());
  };
  return (
    <div role="radiogroup" aria-label="Theme" onKeyDown={onKeyDown} className={cx("grid grid-cols-3 gap-3 lg:gap-4", className)} data-testid="theme-tiles">
      {opts.map(([v, label, Icon]) => {
        const on = v === value;
        return (
          <motion.button
            key={v}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(v)}
            whileTap={{ scale: 0.97 }}
            transition={snappy}
            className="group flex min-w-0 flex-col items-stretch gap-2.5 rounded-card p-1 text-center"
          >
            <span
              aria-hidden
              className={cx("relative block overflow-hidden rounded-control transition-transform duration-quick ease-standard group-hover:-translate-y-0.5", !on && "shadow-hair-strong")}
              style={on ? { aspectRatio: "16 / 11", outline: "2px solid rgb(var(--ink))", outlineOffset: 2 } : { aspectRatio: "16 / 11" }}
            >
              {v === "system" ? (
                <>
                  <MiniWindow t={LOOK.light} />
                  <MiniWindow t={LOOK.dark} style={{ clipPath: "polygon(56% 0, 100% 0, 100% 100%, 44% 100%)" }} />
                </>
              ) : <MiniWindow t={LOOK[v]} />}
            </span>
            <span className={cx("flex items-center justify-center gap-1.5 text-callout", on ? "font-semibold text-ink" : "font-medium text-ink-mute")}>
              <Icon className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
              {label}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------- Desktop index: soft tiles, a raised pill that follows the scroll */
function SectionIndex({ sections }) {
  const [active, setActive] = useState(sections[0][0]);
  const lock = useRef(0);
  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      if (Date.now() < lock.current) return;
      let cur = sections[0][0];
      for (const [id] of sections) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= 160) cur = id;
      }
      const doc = document.documentElement;
      if (window.innerHeight + window.scrollY >= doc.scrollHeight - 4) cur = sections[sections.length - 1][0];
      setActive(cur);
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(read); };
    read();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on, { passive: true });
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); if (raf) cancelAnimationFrame(raf); };
  }, [sections]);
  const go = (e, id) => {
    e.preventDefault();
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    lock.current = Date.now() + (smooth ? 900 : 0);
    setActive(id);
    document.getElementById(id)?.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
    history.replaceState(history.state, "", `#${id}`);
  };
  return (
    <nav className="sticky top-20 hidden self-start lg:block" aria-label="Settings sections">
      <ul className="relative space-y-0.5" data-glide>
        {sections.map(([id, label]) => {
          const on = id === active;
          return (
            <li key={id}>
              <a
                href={`#${id}`}
                onClick={(e) => go(e, id)}
                aria-current={on ? "location" : undefined}
                className={cx("relative flex h-10 items-center gap-3 rounded-control px-1.5 text-callout transition-colors duration-quick", on ? "font-semibold text-ink" : "font-medium text-ink-soft hover:bg-fill hover:text-ink")}
              >
                {on && <Glide id="settings-index" className="absolute inset-0 rounded-control bg-surface shadow-sm dark:bg-surface-raised dark:shadow-card" />}
                <IconTile icon={SECTION_ICON[id]} tile={SECTION_TILE[id]} size={28} className={cx("relative", on && "!text-ink")} />
                <span className="relative min-w-0 truncate">{label}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export default function Settings() {
  const d = useData();
  const { user, demo } = useAuth();
  const loading = d.status === "loading";
  const saved = useMemo(() => pick(d.settings), [d.settings]);
  const [form, setForm] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [theme, setTheme] = useTheme();
  // Polls refresh d.settings every 30 s: only replace the form when the person has no unsaved edits.
  const savedKey = JSON.stringify(saved);
  const lastSaved = useRef(savedKey);
  useEffect(() => {
    // Read the previous key now: React may run the updater later, after the ref below has moved on.
    const prev = lastSaved.current;
    setForm((f) => (JSON.stringify(f) === prev ? JSON.parse(savedKey) : f));
    lastSaved.current = savedKey;
  }, [savedKey]);
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    if (!dirty || busy) return;
    setBusy(true);
    try { await d.actions.saveSettings(form); } catch { /* toast shown */ } finally { setBusy(false); }
  };
  useHotkeys({ "mod+s": () => (dirty ? save() : false) });
  // Closing or reloading the tab with unsaved settings asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id && !loading) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [loading]);

  // v6: formats the owner paused (settings.formats_paused) make nothing, so they don't count and their steppers hide.
  const paused = d.paused || new Set();
  const per = (t, k) => (paused.has(t) ? 0 : form[k]);
  const perWeek = form.blogs_per_week * (1 + per("carousel", "carousels_per_blog") + per("graphic", "graphics_per_blog") + per("video", "videos_per_blog"));
  const madeWith = [!paused.has("carousel") && "carousel", !paused.has("graphic") && "graphics", !paused.has("video") && "reel"].filter(Boolean);
  const daysMismatch = form.publish_days.length !== form.blogs_per_week;
  // The week in pieces ("3 blogs · 3 carousels · 6 graphics"), shown under the total when more than one kind is made.
  const mix = [["blog", form.blogs_per_week], ["carousel", form.blogs_per_week * per("carousel", "carousels_per_blog")], ["graphic", form.blogs_per_week * per("graphic", "graphics_per_blog")], ["video", form.blogs_per_week * per("video", "videos_per_blog")]]
    .filter(([, n]) => n > 0)
    .map(([t, n]) => ({ t, n, words: `${n} ${(n === 1 ? TYPE_META[t].label : TYPE_META[t].plural).toLowerCase()}` }));

  const sections = useMemo(() => [
    ["week", "Each week"], ["readers", "Who we write for"], ["linkedin", "LinkedIn"], ["storage", "Storage and clean-up"],
    ["rules", "Our rules"], ["security", "Account and security"], ["look", "Look"], ["runs", "History"],
  ], []);

  // Phone: a grouped index; each section opens on its own page (?s=week), like iOS Settings (UI-SPEC E.14).
  const desktop = useIsDesktop();
  const { search } = useLocation();
  const ids = sections.map(([id]) => id);
  const hashId = window.location.hash.slice(1);
  const pageId = desktop ? null : ids.includes(search.get("s")) ? search.get("s") : ids.includes(hashId) ? hashId : null;
  useEffect(() => { if (!desktop) window.scrollTo({ top: 0 }); }, [pageId, desktop]);

  // Index details on a phone, from data already loaded (no new fetch).
  const storage = storageState(d.storage, d.settings?.storage_sweep_live === true);
  const writing = writingState(d);
  const publishing = publishState(d);
  const detail = {
    week: `${perWeek} pieces`,
    linkedin: d.linkedin?.status === "connected" ? "Connected" : "",
    storage: storage ? mb(storage.used) : "",
    look: THEME_WORD[theme] || "",
  };

  // Unsaved changes: one capsule with Discard and Save (the one red on the screen while something is unsaved).
  const saveBar = (
    <AnimatePresence>
      {dirty && (
        <motion.div
          initial={{ y: 24, opacity: 0, scale: 0.98 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: 24, opacity: 0, transition: { duration: 0.16 } }}
          transition={spring}
          className={cx(
            "raised z-40 mx-auto flex max-w-[460px] items-center gap-2 rounded-full p-1.5 pl-5",
            desktop ? "sticky bottom-6 mt-10" : "fixed inset-x-3 bottom-[calc(var(--tabbar-space)+8px)]",
          )}
          data-testid="save-bar"
        >
          <span className="flex min-w-0 flex-1 items-center gap-2 text-callout font-medium text-ink-soft">
            <span className="h-2 w-2 shrink-0 rounded-full bg-warn" aria-hidden />
            <span className="truncate">Not saved yet</span>
          </span>
          <Button variant="plain" className="!rounded-full" onClick={() => setForm(saved)}>Discard</Button>
          <Button variant="primary" className="!rounded-full" icon={Check} onClick={save} loading={busy} kbd={`${MOD} S`}>Save</Button>
        </motion.div>
      )}
    </AnimatePresence>
  );

  const blocks = {
    week: (
      <section id="week" className="scroll-mt-20">
        <H2>Each week</H2>
        <Card className="divide-y divide-[color:var(--hairline)]">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 px-4 pb-4 pt-5 lg:px-6 lg:pt-6" data-testid="week-total">
            <div className="min-w-0">
              <div className="text-footnote font-medium text-ink-mute">The plan for one week</div>
              <div className="mt-1 flex items-baseline gap-2">
                <AnimatedNumber value={perWeek} className="num text-num-l text-ink" />
                <span className="text-body text-ink-mute">pieces</span>
              </div>
            </div>
            <ul className="flex flex-wrap gap-1.5 pb-1" aria-label={mix.map((x) => x.words).join(", ")}>
              {mix.map(({ t: k, words }) => {
                const I = TYPE_META[k].icon;
                return (
                  <li key={k} className="tnum inline-flex h-7 items-center gap-1.5 rounded-full bg-fill pl-2 pr-2.5 text-footnote font-medium text-ink-soft" aria-hidden>
                    <I className="h-3.5 w-3.5 text-ink-mute" strokeWidth={2} />{words}
                  </li>
                );
              })}
            </ul>
          </div>
          <Row label="Blogs per week" hint={madeWith.length ? `Each blog gets its own ${madeWith.length > 1 ? `${madeWith.slice(0, -1).join(", ")} and ${madeWith[madeWith.length - 1]}` : madeWith[0]}.` : "Each blog also gets a LinkedIn post."}><Stepper label="blogs per week" value={form.blogs_per_week} onChange={set("blogs_per_week")} min={1} max={7} /></Row>
          {!paused.has("carousel") && <Row label="Carousels per blog"><Stepper label="carousels per blog" value={form.carousels_per_blog} onChange={set("carousels_per_blog")} min={0} max={3} /></Row>}
          {!paused.has("graphic") && <Row label="Graphics per blog" hint="Square and wide versions of each."><Stepper label="graphics per blog" value={form.graphics_per_blog} onChange={set("graphics_per_blog")} min={0} max={5} /></Row>}
          {!paused.has("video") && <Row label="Reels per blog" hint="You record the voice. The reel is timed to it."><Stepper label="reels per blog" value={form.videos_per_blog} onChange={set("videos_per_blog")} min={0} max={2} /></Row>}
          {paused.size > 0 && (
            <Row label="Paused" hint={pausedText(paused)}>
              <span className="text-callout text-ink-mute" data-testid="formats-paused">{paused.size === 3 ? "Blogs only" : `${paused.size} paused`}</span>
            </Row>
          )}
          <div className="px-3 py-4 sm:px-4 lg:px-6 lg:py-5">
            <div className="mb-3 px-1 text-headline font-semibold text-ink sm:px-0">Go-live days</div>
            <div className="grid grid-cols-7 gap-1 sm:gap-1.5 lg:gap-2">
              {DAYS.map((dd) => {
                const on = form.publish_days.includes(dd);
                return (
                  <motion.button
                    key={dd}
                    type="button"
                    whileTap={{ scale: 0.95 }}
                    transition={snappy}
                    onClick={() => set("publish_days")(on ? form.publish_days.filter((x) => x !== dd) : DAYS.filter((x) => x === dd || form.publish_days.includes(x)))}
                    className={cx(
                      "flex h-[52px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-control text-footnote font-semibold transition-colors duration-quick lg:h-11 lg:flex-row lg:gap-1.5 lg:text-callout",
                      on ? "bg-ink text-surface shadow-sm" : "bg-fill text-ink-soft hover:bg-fill-strong hover:text-ink",
                    )}
                    aria-pressed={on}
                    aria-label={dd}
                  >
                    <span className={cx("flex h-3.5 items-center transition-opacity duration-quick", on ? "opacity-100" : "opacity-0")} aria-hidden><Check className="h-3.5 w-3.5" strokeWidth={2.75} /></span>
                    {dd.slice(0, 3)}
                  </motion.button>
                );
              })}
            </div>
            <p className={cx("mt-3 px-1 text-footnote sm:px-0", daysMismatch ? "text-warn" : "text-ink-mute")}>
              {daysMismatch ? `You picked ${form.publish_days.length} days for ${form.blogs_per_week} blogs. Extra blogs share a day; spare days stay empty.` : "Approved blogs are planned for 10:00 am India time on these days. You can pick another time for any blog when you approve it."}
            </p>
            {/* The plan is a rule. What really ran is said beside it (lib/truth.js). */}
            <div className="mt-3 space-y-1 border-t border-[color:var(--hairline)] px-1 pt-3 text-footnote text-ink-mute sm:px-0" data-testid="week-jobs">
              <p className={notRunning(writing) ? "text-warn" : undefined}><span className="font-semibold">Blog writing:</span> {writing.rule} {writing.words}</p>
              <p className={notRunning(publishing) ? "text-warn" : undefined}><span className="font-semibold">Publishing:</span> {publishing.rule} {publishing.words}</p>
            </div>
          </div>
        </Card>
      </section>
    ),
    readers: (
      <section id="readers" className="scroll-mt-20">
        <H2>Who we write for</H2>
        <Card className="space-y-6 p-4 lg:p-6">
          <Field label="Readers" hint="Who every blog is written for.">
            <textarea rows={4} className="input resize-y" value={form.audience} onChange={(e) => set("audience")(e.target.value)} />
          </Field>
          <Field as="div" label="Topics to avoid" hint="Press Enter to add one. Studio never writes about these.">
            <TokenInput value={form.avoid_topics} onChange={set("avoid_topics")} placeholder="e.g. Visa advice" />
          </Field>
          <Field label="Notes for the writer" hint="Anything to know this month: offers, events, tone.">
            <textarea rows={4} className="input resize-y" value={form.extra_guidance} onChange={(e) => set("extra_guidance")(e.target.value)} placeholder="e.g. Mention our new Saswad centre in one post this month." />
          </Field>
        </Card>
      </section>
    ),
    linkedin: <LinkedInSettings />,
    storage: <StorageSection />,
    rules: (
      <section id="rules" className="scroll-mt-20">
        <H2>Our rules</H2>
        <Card className="divide-y divide-[color:var(--hairline)]">
          {[
            [Camera, "Only real stock photos and videos, and your own", "We keep the licence for every file."],
            [Ban, "No AI pictures, videos or voices", "Studio never makes pictures, videos or voices with AI. You record the voice."],
            [UserCheck, "Nothing goes out without you", "Nothing goes live or gets posted until you approve it."],
          ].map(([I, t, h]) => (
            <div key={t} className="flex items-start gap-3.5 px-4 py-4 lg:px-6">
              <IconTile icon={I} size={32} />
              <div className="min-w-0 flex-1 pt-0.5"><div className="text-headline font-semibold text-ink">{t}</div><div className="mt-0.5 text-footnote text-ink-mute">{h}</div></div>
            </div>
          ))}
        </Card>
      </section>
    ),
    security: <SecuritySection />,
    look: (
      <section id="look" className="scroll-mt-20">
        <H2>Look</H2>
        <Card className="p-4 lg:p-6">
          <div className="text-headline font-semibold text-ink">Light or dark</div>
          <div className="mt-0.5 text-footnote text-ink-mute">Auto follows your phone or computer.</div>
          <ThemePicker value={theme} onChange={setTheme} className="mt-4 lg:mt-5 lg:max-w-[520px]" />
        </Card>
      </section>
    ),
    runs: <RunsLog />,
  };

  return (
    <div className="page">
      {pageId ? (
        <div className="mb-6">
          <button type="button" onClick={() => navigate("/settings")} className="-ml-2 flex h-11 items-center gap-0.5 rounded-control pr-3 text-body font-medium text-ink-soft hover:text-ink active:opacity-60" data-testid="settings-back">
            <ChevronLeft className="h-7 w-7" strokeWidth={2} aria-hidden /> Settings
          </button>
          <h1 className="mt-2 font-display text-display-m text-ink">{sections.find(([id]) => id === pageId)?.[1]}</h1>
        </div>
      ) : (
        <PageHeader title="Settings" subtitle="What Studio is set to make each week, who it's for, LinkedIn, storage and your account." />
      )}

      {loading ? (
        <div className="space-y-4 lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-12 lg:space-y-0">
          <div className="hidden space-y-2 lg:block">{sections.map(([id]) => <Skeleton key={id} className="h-10 rounded-control" />)}</div>
          <div className="max-w-[760px] space-y-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-40 rounded-card" />)}</div>
        </div>
      ) : !desktop ? (
        pageId ? (
          <div className="settings-page" data-testid={`settings-page-${pageId}`}>{blocks[pageId]}</div>
        ) : (
          <nav aria-label="Settings sections" data-testid="settings-index">
            {/* The account, as iOS Settings starts: who is signed in, one tap to Account and security. */}
            <button
              type="button"
              onClick={() => navigate("/settings?s=security")}
              className="card mb-6 flex w-full items-center gap-4 p-4 text-left transition-colors duration-100 active:bg-fill"
            >
              <span className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-ink text-title-2 font-semibold text-canvas" aria-hidden>{(user?.email?.[0] || "D").toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="block break-all text-headline font-semibold text-ink">{user?.email || "Signed in"}</span>
                <span className="mt-0.5 block text-footnote text-ink-mute">{demo ? "Demo with sample data" : "Private: only this email can sign in"}</span>
              </span>
              <ChevronRight className="-mr-1 h-4 w-4 shrink-0 text-ink-icon" strokeWidth={2.25} aria-hidden />
            </button>
            {SECTION_GROUPS.map((g) => (
              <List key={g[0]} className="!mb-6">
                {g.map((id) => (
                  <ListRow key={id} icon={SECTION_ICON[id]} tile={SECTION_TILE[id]} title={sections.find(([x]) => x === id)?.[1]} detail={detail[id]} chevron onClick={() => navigate(`/settings?s=${id}`)} />
                ))}
              </List>
            ))}
          </nav>
        )
      ) : (
        <div className="lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-12">
          <SectionIndex sections={sections} />
          <div className="min-w-0 max-w-[760px]">
            <div className="space-y-14">{ids.map((id) => <div key={id}>{blocks[id]}</div>)}</div>
            {/* Desktop: the capsule sticks to the foot of the window, centred under the cards it saves. */}
            {saveBar}
          </div>
        </div>
      )}

      {/* Phone: the capsule floats above the tab bar, so the page gets room to scroll the last row clear of it. */}
      {!desktop && dirty && <div className="h-20" aria-hidden />}
      {!desktop && saveBar}
    </div>
  );
}

/** E.14.1 Storage and clean-up (D4): the meter, the one switch (settings.data.storage_sweep_live), what it would delete. */
function StorageSection() {
  const d = useData();
  const on = d.settings?.storage_sweep_live === true;
  const { team, failed } = useTeam(d.backend); // the clean-up log, as AI Team loads it
  const log = cleanupState({ rows: team?.purges?.rows, status: failed || team?.purges?.failed ? "failed" : team ? "ready" : "loading" });
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const flip = async (v) => {
    if (v) { setAsk(true); return; }
    setBusy(true);
    try { await d.actions.setAutoCleanup(false); } catch { /* toast shown */ } finally { setBusy(false); }
  };
  return (
    <section id="storage" className="scroll-mt-20">
      <H2>Storage and clean-up</H2>
      <StorageMeter loading={d.status === "loading"} usage={d.storage} failed={d.storageFailed} live={on} onRetry={d.actions.reload} />
      <Card className="mt-3">
        <Row lead={<AgentAvatar agent={AGENT_BY_KEY.storage} size={40} status={!on ? "paused" : log.state === "ok" ? "working" : "unknown"} />} label="Automatic clean-up" hint={on ? <span data-testid="cleanup-state">Switched on. {JOBS.storage.rule} {log.words}</span> : "Off. Studio deletes nothing by itself."}>
          <span data-testid="cleanup-switch"><Switch checked={on} onChange={flip} label="Automatic clean-up" disabled={busy} /></span>
        </Row>
        <details className="group hairline-t px-4 py-3 lg:px-6 [&_summary::-webkit-details-marker]:hidden">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-1.5 text-callout font-semibold text-ink-soft hover:text-ink">
            <ChevronRight className="h-4 w-4 text-ink-icon transition-transform duration-quick group-open:rotate-90" aria-hidden /> What it would delete
          </summary>
          <div className="pb-2 pl-6 text-callout text-ink-soft">
            <ul className="list-disc space-y-1 pl-4">
              <li>Versions older than the last two</li>
              <li>Reel clips once the reel is approved, live or not used</li>
              <li>Website cover copies once the blog is live (the website keeps its own copy)</li>
              <li>Work that failed more than 7 days ago and was never approved</li>
            </ul>
            <div className="mt-3 font-semibold text-ink">Never deleted</div>
            <ul className="mt-1 list-disc space-y-1 pl-4">
              <li>Your library</li>
              <li>Fact-check sources</li>
              <li>Anything a blog or LinkedIn post still uses</li>
              <li>Reels waiting for your voice</li>
              <li>Anything being made</li>
            </ul>
          </div>
        </details>
      </Card>
      <Confirm
        open={ask}
        onClose={() => setAsk(false)}
        title="Turn on automatic clean-up?"
        description="When the nightly clean-up runs, it deletes old copies Studio no longer needs, using the rules above. Deleted files can't be brought back. You can turn this off at any time."
        confirmLabel="Turn on"
        onConfirm={() => d.actions.setAutoCleanup(true)}
      />
    </section>
  );
}

/** A run's status (3.3): a quiet neutral chip with a tone dot, so five "Done" rows are not five green blocks and a
 *  past failure is marked by its dot, not a red fill (8.1: Settings keeps its reds for Save and the danger button). */
/** A run that started long ago without an end is not "working". */
const NO_END = { running: { label: "No end recorded", tone: "neutral" } };
// Which helper did the work (AI Team identities, 3.14): the writer makes and fixes, the publisher puts blogs live.
const RUN_AGENT = { weekly: "blog-writer", jobs: "blog-writer", publish: "publisher", manual: "blog-writer" };

function RunsLog() {
  const d = useData();
  const [open, setOpen] = useState(null);
  const [logs, setLogs] = useState({});
  const toggle = async (r) => {
    setOpen((o) => (o === r.id ? null : r.id));
    if (logs[r.id] === undefined) {
      setLogs((l) => ({ ...l, [r.id]: null }));
      try {
        const text = await d.actions.fetchRunLog(r.id);
        setLogs((l) => ({ ...l, [r.id]: text || "No details for this one." }));
      } catch (e) {
        setLogs((l) => ({ ...l, [r.id]: `Couldn't load the details: ${e.message}` }));
      }
    }
  };
  return (
    <section id="runs" className="scroll-mt-20">
      <H2>History</H2>
      <Card className="divide-y divide-[color:var(--hairline)] overflow-hidden">
        {!d.runs.length && <EmptyState title="Nothing yet" className="!py-10">Each time we make blogs, fix something or put a blog live, it shows up here.</EmptyState>}
        {d.runs.map((r) => {
          const isOpen = open === r.id;
          const USAGE = { blogs: "blogs", carousels: "carousels", graphics: "graphics", videos: "reels", revisions: "fixes", published: "put live" };
          const usage = r.usage ? Object.entries(r.usage).filter(([k, v]) => USAGE[k] && typeof v === "number").map(([k, v]) => `${v} ${USAGE[k]}`).join(", ") : "";
          return (
            <div key={r.id}>
              {/* Phone: the status sits beside the title and the details line gets the full width (no 3-line wrap). */}
              <button type="button" onClick={() => toggle(r)} className="grid min-h-[64px] w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-3 text-left transition-colors duration-100 hover:bg-[var(--hover)] active:bg-fill sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] lg:min-h-[60px] lg:px-6" aria-expanded={isOpen}>
                <AgentAvatar agent={AGENT_BY_KEY[RUN_AGENT[r.kind] || "blog-writer"]} size={28} className="row-span-2 self-start max-sm:mt-0.5 sm:self-center" />
                <div className="min-w-0 text-callout font-semibold text-ink">{RUN_KIND[r.kind] || r.kind}</div>
                <StatusChip map={isStuck(r) ? NO_END : RUN_STATUS} status={r.status} size="sm" quiet className="justify-self-end sm:row-span-2" />
                <ChevronRight className={cx("row-span-2 h-4 w-4 shrink-0 text-ink-icon transition-transform duration-quick ease-standard max-sm:hidden", isOpen && "rotate-90")} strokeWidth={2.25} aria-hidden />
                <div className="tnum col-start-2 min-w-0 text-footnote text-ink-mute max-sm:col-span-2 sm:row-start-2 sm:truncate">{formatDateTime(r.started_at)}{r.finished_at ? ` · took ${duration(r.started_at, r.finished_at)}` : ` · started ${relative(r.started_at)}`}{usage ? ` · ${usage}` : ""}</div>
              </button>
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}>
                    <div className="px-4 pb-4 lg:pl-[64px] lg:pr-6">
                      <p className={cx("mb-2 rounded-control px-3 py-2 text-footnote font-medium", r.status === "failed" ? "bg-danger-tint text-danger" : "bg-fill text-ink-soft")}>
                        {runResult(r, d.runs)}
                      </p>
                      <p className="tnum mb-2 text-footnote text-ink-mute" data-testid="claude-use">{claudeUse(r)}</p>
                      <details className="group [&_summary::-webkit-details-marker]:hidden">
                        <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-footnote font-semibold text-ink-soft hover:text-ink">
                          <ChevronRight className="h-3.5 w-3.5 transition-transform duration-quick group-open:rotate-90" aria-hidden /> Technical details (for your developer)
                        </summary>
                        <div className="mt-2">
                          {r.error && <div className="mb-2 rounded-control bg-fill px-3 py-2 text-caption text-ink-soft">{r.error}</div>}
                          {logs[r.id] == null ? (
                            <div className="space-y-1.5 rounded-control bg-fill p-3"><Skeleton className="h-3 w-3/4" /><Skeleton className="h-3 w-2/3" /><Skeleton className="h-3 w-1/2" /></div>
                          ) : (
                            <pre className="tnum max-h-[360px] overflow-auto whitespace-pre-wrap rounded-control bg-[#161110] p-4 font-sans text-caption leading-[19px] text-white/80 dark:bg-black/40">{logs[r.id]}</pre>
                          )}
                        </div>
                      </details>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </Card>
    </section>
  );
}

/** Account and sessions: who is signed in, how sign-in works, sign out here or on every device. */
function SecuritySection() {
  const { user, signOut, demo } = useAuth();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(null);
  const run = async (scope) => { setBusy(scope); try { await signOut(scope); } finally { setBusy(null); } };
  return (
    <section id="security" className="scroll-mt-20">
      <H2>Account and security</H2>
      <Card className="divide-y divide-[color:var(--hairline)]">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-3 px-4 py-4 lg:px-6">
          <Avatar email={user?.email || ""} size={40} />
          <div className="min-w-0 flex-1">
            <div className="break-words text-body font-semibold text-ink">{user?.email || "Signed in"}</div>
            <div className="text-footnote text-ink-mute">{demo ? "Demo with sample data" : "Private: only this email can sign in"}</div>
          </div>
          <Button variant="secondary" icon={LogOut} className="max-sm:w-full" onClick={() => run("local")} loading={busy === "local"}>Sign out</Button>
        </div>
        {[
          [Mail, "Sign in with your password or an email code", "Leave the password empty on the sign-in screen to get a code by email instead."],
          [Timer, "Signs out by itself", "After 30 minutes without use (with a 60-second warning), and when Studio has been in the background for more than 12 hours."],
        ].map(([I, t, h]) => (
          <div key={t} className="flex items-start gap-3.5 px-4 py-4 lg:px-6">
            <IconTile icon={I} size={32} />
            <div className="min-w-0 flex-1 pt-0.5"><div className="text-headline font-semibold text-ink">{t}</div><div className="mt-0.5 text-footnote text-ink-mute">{h}</div></div>
          </div>
        ))}
        <ExtraSafety />
        <ChangePassword />
        <Row label="Sign out everywhere" hint="Signs you out on every phone and computer, this one too." stack>
          <Button variant="secondary" icon={MonitorSmartphone} onClick={() => setConfirm(true)} loading={busy === "global"}>Sign out everywhere</Button>
        </Row>
      </Card>
      <Confirm
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Sign out everywhere?"
        description="Every phone and computer signed in to Studio is signed out within an hour (this one right away). You'll need a new email code to come back."
        confirmLabel="Sign out everywhere"
        onConfirm={() => run("global")}
      />
    </section>
  );
}

/** Extra safety: when on, only email-code sign-ins can see anything (enforced by the database). */
function ExtraSafety() {
  const d = useData();
  const { signOut, demo } = useAuth();
  const on = !!d.settings?.require_email_code;
  const [ask, setAsk] = useState(false);
  const apply = async (v) => {
    try { await d.actions.saveSettings({ require_email_code: v }); } catch { return; }
    if (v && !demo) await signOut("global");
  };
  return (
    <>
      <Row label="Extra safety" hint={on ? "On: you must sign in with an email code. Passwords alone do not work." : "Off: you can sign in with your password. Turn on if you think someone is trying to get in."}>
        <Switch checked={on} onChange={(v) => (v ? setAsk(true) : apply(false))} label="Extra safety" />
      </Row>
      <Confirm
        open={ask}
        onClose={() => setAsk(false)}
        title="Turn on extra safety?"
        description="You will be signed out on every device. Then sign in again with an email code (leave the password empty)."
        confirmLabel="Turn on and sign out"
        onConfirm={async () => { setAsk(false); await apply(true); }}
      />
    </>
  );
}

/** Change the sign-in password. */
function ChangePassword() {
  const backendAuth = useAuth();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!backendAuth?.setPassword) return null;
  const save = async (e) => {
    e.preventDefault();
    if (pw.length < 10) { setMsg("Use at least 10 characters."); return; }
    setBusy(true); setMsg(null);
    try { await backendAuth.setPassword(pw); setPw(""); setOpen(false); setMsg("Password changed."); }
    catch (err) { setMsg(err?.message || "Could not change the password. Try again."); }
    finally { setBusy(false); }
  };
  return (
    <Row label="Password" hint={msg || "Change the password you use to sign in."} stack>
      {open ? (
        <form onSubmit={save} className="flex gap-2">
          <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New password" className="input h-11 rounded-control px-3 lg:h-10" aria-label="New password" />
          <Button type="submit" variant="primary" loading={busy}>Save</Button>
        </form>
      ) : (
        <Button variant="secondary" onClick={() => { setOpen(true); setMsg(null); }}>Change password</Button>
      )}
    </Row>
  );
}
