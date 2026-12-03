import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, m as motion } from "framer-motion";
import {
  ChevronRight, ChevronLeft, Lock, Check, X, Sun, Moon, Monitor, Plus, LogOut, MonitorSmartphone, Mail, Timer, CalendarDays, Users, Linkedin,
  HardDrive, ShieldCheck, History as HistoryIcon, Palette,
} from "lucide-react";
import { StorageMeter } from "../components/Health.jsx";
import { useAuth } from "../lib/auth.js";
import { Confirm } from "../components/Sheet.jsx";
import { useData } from "../lib/store.jsx";
import { PageHeader, useTheme } from "../components/Shell.jsx";
import { List, ListRow, IconTile } from "../components/List.jsx";
import { LinkedInSettings } from "../components/linkedin/Settings.jsx";
import { Button, Card, Field, Stepper, StatusChip, Skeleton, Segmented, EmptyState, Avatar, Switch, cx } from "../components/ui.jsx";
import { RUN_STATUS, RUN_KIND, pausedText } from "../lib/model.js";
import { formatDateTime, duration, relative } from "../lib/format.js";
import { spring } from "../lib/motion.js";
import { useHotkeys, MOD } from "../lib/hotkeys.js";
import { navigate, useLocation } from "../lib/router.jsx";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const FIELDS = ["blogs_per_week", "carousels_per_blog", "graphics_per_blog", "videos_per_blog", "publish_days", "audience", "avoid_topics", "extra_guidance"];
const DEFAULTS = { blogs_per_week: 3, carousels_per_blog: 1, graphics_per_blog: 2, videos_per_blog: 1, publish_days: ["Monday", "Wednesday", "Friday"], audience: "", avoid_topics: [], extra_guidance: "" };

const pick = (s) => Object.fromEntries(FIELDS.map((k) => [k, s?.[k] ?? DEFAULTS[k]]));

/**
 * A settings row. The control sits inline on the right (steppers, switches: critique 1 #14); `stack` puts a wide
 * control (a button with a long label, a form) under the text on a phone.
 */
function Row({ label, hint, children, stack }) {
  return (
    <div className={cx("flex min-h-[56px] items-center justify-between gap-x-4 gap-y-3 px-4 py-3 lg:px-6", stack && "max-sm:flex-col max-sm:items-stretch")}>
      <div className="min-w-0 flex-1">
        <div className="text-headline font-semibold text-ink">{label}</div>
        {hint && <div className="mt-0.5 text-footnote text-ink-mute">{hint}</div>}
      </div>
      <div className={cx("shrink-0", stack && "max-sm:[&>*]:w-full")}>{children}</div>
    </div>
  );
}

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
// v6: iOS Settings colours, and the groups the phone index shows (UI-SPEC V6.4).
const SECTION_TILE = { week: "red", readers: "orange", linkedin: "blue", storage: "gray", rules: "green", security: "indigo", look: "pink", runs: "teal" };
const SECTION_GROUPS = [["week", "readers"], ["linkedin", "storage"], ["rules", "security", "look", "runs"]];

function TokenInput({ value, onChange, placeholder }) {
  const [text, setText] = useState("");
  const add = () => {
    const t = text.trim();
    if (t && !value.includes(t)) onChange([...value, t]);
    setText("");
  };
  return (
    <div className="input flex min-h-[44px] flex-wrap items-center gap-1.5 !py-1.5">
      <AnimatePresence initial={false}>
        {value.map((v) => (
          <motion.span key={v} layout initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} transition={spring} className="inline-flex h-7 items-center gap-1 rounded-tag bg-ink/[0.06] pl-2.5 pr-1 text-footnote font-medium text-ink">
            {v}
            <button type="button" onClick={() => onChange(value.filter((x) => x !== v))} className="hit rounded-tag p-0.5 text-ink-mute hover:bg-ink/10 hover:text-ink" aria-label={`Remove ${v}`}><X className="h-3.5 w-3.5" /></button>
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
        className="min-h-[44px] min-w-[160px] flex-1 bg-transparent py-1 text-body lg:min-h-[32px] outline-none placeholder:text-ink-faint"
      />
      {text.trim() && <button type="button" onClick={add} className="hit rounded-tag p-1 text-ink-mute hover:text-ink" aria-label="Add"><Plus className="h-4 w-4" /></button>}
    </div>
  );
}

export default function Settings() {
  const d = useData();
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

  const sections = [
    ["week", "Each week"], ["readers", "Who we write for"], ["linkedin", "LinkedIn"], ["storage", "Storage and clean-up"],
    ["rules", "Our rules"], ["security", "Account and security"], ["look", "Look"], ["runs", "History"],
  ];

  // Phone: a grouped index; each section opens on its own page (?s=week), like iOS Settings (UI-SPEC E.14).
  const desktop = useIsDesktop();
  const { search } = useLocation();
  const ids = sections.map(([id]) => id);
  const hashId = window.location.hash.slice(1);
  const pageId = desktop ? null : ids.includes(search.get("s")) ? search.get("s") : ids.includes(hashId) ? hashId : null;
  useEffect(() => { if (!desktop) window.scrollTo({ top: 0 }); }, [pageId, desktop]);

  const blocks = {
    week: (
            <section id="week" className="scroll-mt-20">
              <h2 className="mb-3 text-title-2 font-bold">Each week</h2>
              <Card className="divide-y divide-[color:var(--hairline)]">
                <Row label="Blogs per week" hint={madeWith.length ? `Each blog gets its own ${madeWith.length > 1 ? `${madeWith.slice(0, -1).join(", ")} and ${madeWith[madeWith.length - 1]}` : madeWith[0]}.` : "Each blog also gets a LinkedIn post."}><Stepper label="blogs per week" value={form.blogs_per_week} onChange={set("blogs_per_week")} min={1} max={7} /></Row>
                {!paused.has("carousel") && <Row label="Carousels per blog"><Stepper label="carousels per blog" value={form.carousels_per_blog} onChange={set("carousels_per_blog")} min={0} max={3} /></Row>}
                {!paused.has("graphic") && <Row label="Graphics per blog" hint="Square and wide versions of each."><Stepper label="graphics per blog" value={form.graphics_per_blog} onChange={set("graphics_per_blog")} min={0} max={5} /></Row>}
                {!paused.has("video") && <Row label="Reels per blog" hint="You record the voice. The reel is timed to it."><Stepper label="reels per blog" value={form.videos_per_blog} onChange={set("videos_per_blog")} min={0} max={2} /></Row>}
                {paused.size > 0 && (
                  <Row label="Paused" hint={pausedText(paused)}>
                    <span className="text-body text-ink-mute" data-testid="formats-paused">{paused.size === 3 ? "Blogs only" : `${paused.size} paused`}</span>
                  </Row>
                )}
                <div className="flex items-center justify-between px-4 py-3 text-callout lg:px-6">
                  <span className="text-ink-mute">Every week you review</span>
                  <span className="tnum font-semibold text-ink">{perWeek} pieces</span>
                </div>
                <div className="px-4 py-4 lg:px-6">
                  <div className="mb-3 text-headline font-semibold text-ink">Go-live days</div>
                  <div className="grid grid-cols-7 gap-1.5">
                    {DAYS.map((dd) => {
                      const on = form.publish_days.includes(dd);
                      return (
                        <button
                          key={dd}
                          type="button"
                          onClick={() => set("publish_days")(on ? form.publish_days.filter((x) => x !== dd) : DAYS.filter((x) => x === dd || form.publish_days.includes(x)))}
                          className={cx("flex h-12 min-w-[44px] flex-col items-center justify-center rounded-control text-footnote font-semibold transition-colors", on ? "bg-accent text-on-accent" : "bg-fill text-ink-mute hover:bg-fill-strong")}
                          aria-pressed={on}
                          aria-label={dd}
                        >
                          {dd.slice(0, 3)}
                        </button>
                      );
                    })}
                  </div>
                  <p className={cx("mt-3 text-footnote", daysMismatch ? "text-warn" : "text-ink-mute")}>
                    {daysMismatch ? `You picked ${form.publish_days.length} days for ${form.blogs_per_week} blogs. Extra blogs share a day; spare days stay empty.` : "Blogs go live at 10:00 am India time on these days. You can pick another time for any blog when you approve it."}
                  </p>
                </div>
              </Card>
            </section>
    ),
    readers: (
            <section id="readers" className="scroll-mt-20">
              <h2 className="mb-3 text-title-2 font-bold">Who we write for</h2>
              <Card className="space-y-5 p-4 lg:p-6">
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
              <h2 className="mb-3 text-title-2 font-bold">Our rules</h2>
              <Card className="divide-y divide-[color:var(--hairline)]">
                {[
                  ["Only real stock photos and videos, and your own", "We keep the licence for every file."],
                  ["No AI pictures, videos or voices", "Studio never makes pictures, videos or voices with AI. You record the voice."],
                  ["Nothing goes out without you", "Nothing goes live or gets posted until you approve it."],
                ].map(([t, h]) => (
                  <div key={t} className="flex items-start gap-3 px-4 py-4 lg:px-6">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-fill text-ink-soft"><Lock className="h-4 w-4" /></span>
                    <div className="flex-1"><div className="text-headline font-semibold">{t}</div><div className="text-footnote text-ink-mute">{h}</div></div>
                  </div>
                ))}
              </Card>
            </section>
    ),
    security: <SecuritySection />,
    look: (
            <section id="look" className="scroll-mt-20">
              <h2 className="mb-3 text-title-2 font-bold">Look</h2>
              <Card>
                <Row label="Light or dark" hint="Auto follows your phone or computer." stack>
                  <Segmented value={theme} onChange={setTheme} layoutId="theme-settings" label="Theme" options={[{ value: "light", label: "Light", icon: Sun }, { value: "dark", label: "Dark", icon: Moon }, { value: "system", label: "Auto", icon: Monitor }]} />
                </Row>
              </Card>
            </section>
    ),
    runs: <RunsLog />,
  };

  return (
    <div className="page">
      {pageId ? (
        <div className="mb-6">
          <button type="button" onClick={() => navigate("/settings")} className="-ml-2 flex h-11 items-center gap-0.5 rounded-control pr-3 text-body text-tint active:opacity-60" data-testid="settings-back">
            <ChevronLeft className="h-7 w-7" strokeWidth={2} aria-hidden /> Settings
          </button>
          <h1 className="mt-2 text-title-l font-bold text-ink">{sections.find(([id]) => id === pageId)?.[1]}</h1>
        </div>
      ) : (
        <PageHeader title="Settings" subtitle="What Studio makes each week, who it's for, LinkedIn, storage and your account." />
      )}

      {loading ? (
        <div className="page-read space-y-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-40 rounded-control" />)}</div>
      ) : !desktop ? (
        pageId ? (
          <div className="settings-page" data-testid={`settings-page-${pageId}`}>{blocks[pageId]}</div>
        ) : (
          <nav aria-label="Settings sections" data-testid="settings-index">
            {SECTION_GROUPS.map((g) => (
              <List key={g[0]} className="!mb-6">
                {g.map((id) => (
                  <ListRow key={id} icon={SECTION_ICON[id]} tile={SECTION_TILE[id]} title={sections.find(([x]) => x === id)?.[1]} onClick={() => navigate(`/settings?s=${id}`)} />
                ))}
              </List>
            ))}
          </nav>
        )
      ) : (
        <div className="lg:grid lg:grid-cols-[200px_minmax(0,680px)] lg:gap-10">
          <nav className="sticky top-10 hidden self-start lg:block" aria-label="Settings sections">
            <ul className="space-y-0.5">
              {sections.map(([id, label]) => (
                <li key={id}><a href={`#${id}`} onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ block: "start" }); history.replaceState(history.state, "", `#${id}`); }} className="flex h-9 items-center gap-2.5 rounded-tag px-2 text-callout text-ink hover:bg-fill"><IconTile icon={SECTION_ICON[id]} tile={SECTION_TILE[id]} size={22} />{label}</a></li>
              ))}
            </ul>
          </nav>
          <div className="min-w-0 space-y-10">
            {ids.map((id) => <div key={id}>{blocks[id]}</div>)}
          </div>
        </div>
      )}

      <AnimatePresence>
        {dirty && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={spring}
            className="raised fixed inset-x-3 bottom-[calc(84px+var(--safe-bottom))] z-40 mx-auto flex max-w-[560px] items-center gap-2 rounded-control p-2 pl-4 lg:bottom-6 lg:left-[256px]"
          >
            <span className="flex-1 text-callout font-medium text-ink-soft">Not saved yet</span>
            <Button variant="secondary" onClick={() => setForm(saved)}>Discard</Button>
            <Button variant="primary" icon={Check} onClick={save} loading={busy} kbd={`${MOD}S`}>Save</Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** E.14.1 Storage and clean-up (D4): the meter, the one switch (settings.data.storage_sweep_live), what it would delete. */
function StorageSection() {
  const d = useData();
  const on = d.settings?.storage_sweep_live === true;
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const flip = async (v) => {
    if (v) { setAsk(true); return; }
    setBusy(true);
    try { await d.actions.setAutoCleanup(false); } catch { /* toast shown */ } finally { setBusy(false); }
  };
  return (
    <section id="storage" className="scroll-mt-20">
      <h2 className="mb-3 text-title-2 font-bold">Storage and clean-up</h2>
      <StorageMeter loading={d.status === "loading"} usage={d.storage} failed={d.storageFailed} live={on} onRetry={d.actions.reload} />
      <Card className="mt-3">
        <Row label="Automatic clean-up" hint={on ? "On. Every night Studio deletes old copies it no longer needs." : "Off. Studio deletes nothing by itself."}>
          <span data-testid="cleanup-switch"><Switch checked={on} onChange={flip} label="Automatic clean-up" disabled={busy} /></span>
        </Row>
        <details className="group hairline-t px-4 py-3 lg:px-6 [&_summary::-webkit-details-marker]:hidden">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-1.5 text-callout font-semibold text-ink-soft hover:text-ink">
            <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" /> What it would delete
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
        description="Every night Studio will delete old copies it no longer needs, using the rules above. Deleted files can't be brought back. You can turn this off at any time."
        confirmLabel="Turn on"
        onConfirm={() => d.actions.setAutoCleanup(true)}
      />
    </section>
  );
}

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
      <h2 className="mb-3 text-title-2 font-bold">History</h2>
      <Card className="divide-y divide-[color:var(--hairline)] overflow-hidden">
        {!d.runs.length && <EmptyState title="Nothing yet" className="!py-10">Each time we make blogs, fix something or put a blog live, it shows up here.</EmptyState>}
        {d.runs.map((r) => {
          const isOpen = open === r.id;
          const USAGE = { blogs: "blogs", carousels: "carousels", graphics: "graphics", videos: "reels", revisions: "fixes", published: "put live" };
          const usage = r.usage ? Object.entries(r.usage).filter(([k, v]) => USAGE[k] && typeof v === "number").map(([k, v]) => `${v} ${USAGE[k]}`).join(", ") : "";
          return (
            <div key={r.id}>
              <button onClick={() => toggle(r)} className="flex min-h-[56px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-fill lg:px-6" aria-expanded={isOpen}>
                <motion.span animate={{ rotate: isOpen ? 90 : 0 }} transition={spring}><ChevronRight className="h-4 w-4 text-ink-faint" /></motion.span>
                <div className="min-w-0 flex-1">
                  <div className="text-footnote font-semibold">{RUN_KIND[r.kind] || r.kind}</div>
                  <div className="truncate text-caption text-ink-mute">{formatDateTime(r.started_at)}{r.finished_at ? ` · took ${duration(r.started_at, r.finished_at)}` : ` · started ${relative(r.started_at)}`}{usage ? ` · ${usage}` : ""}</div>
                </div>
                <StatusChip map={RUN_STATUS} status={r.status} size="sm" />
              </button>
              <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25, ease: [0.32, 0.72, 0, 1] }} className="overflow-hidden">
                    <div className="px-5 pb-4">
                      <p className={cx("mb-2 rounded-control px-3 py-2 text-footnote font-medium", r.status === "failed" ? "bg-danger-tint text-danger" : "bg-ink/[0.04] text-ink-soft")}>
                        {r.status === "failed" ? (r.kind === "publish" ? "This didn't work. It tries again on its own, every 30 minutes." : "This didn't work. Your approved work is safe.") : r.status === "running" ? "Still working on it." : "Finished without problems."}
                      </p>
                      <details className="group [&_summary::-webkit-details-marker]:hidden">
                        <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-footnote font-semibold text-ink-soft hover:text-ink">
                          <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" /> Technical details (for your developer)
                        </summary>
                        <div className="mt-2">
                          {r.error && <div className="mb-2 rounded-control bg-ink/[0.04] px-3 py-2 text-caption text-ink-soft">{r.error}</div>}
                          {logs[r.id] == null ? (
                            <div className="space-y-1.5 rounded-control bg-ink/[0.035] p-3"><Skeleton className="h-3 w-3/4" /><Skeleton className="h-3 w-2/3" /><Skeleton className="h-3 w-1/2" /></div>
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
      <h2 className="mb-3 text-title-2 font-bold">Account and security</h2>
      <Card className="divide-y divide-[color:var(--hairline)]">
        <div className="flex items-center gap-3 px-4 py-4 lg:px-6">
          <Avatar email={user?.email || ""} size={36} />
          <div className="min-w-0 flex-1">
            <div className="break-all text-body font-semibold text-ink">{user?.email || "Signed in"}</div>
            <div className="text-footnote text-ink-mute">{demo ? "Demo with sample data" : "Private: only this email can sign in"}</div>
          </div>
          <Button variant="secondary" icon={LogOut} onClick={() => run("local")} loading={busy === "local"}>Sign out</Button>
        </div>
        {[
          [Mail, "Sign in with your password or an email code", "Leave the password empty on the sign-in screen to get a code by email instead."],
          [Timer, "Signs out by itself", "After 30 minutes without use (with a 60-second warning), and when Studio has been in the background for more than 12 hours."],
        ].map(([I, t, h]) => (
          <div key={t} className="flex items-start gap-3 px-4 py-4 lg:px-6">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-fill text-ink-soft"><I className="h-4 w-4" /></span>
            <div className="flex-1"><div className="text-headline font-semibold">{t}</div><div className="text-footnote text-ink-mute">{h}</div></div>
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
