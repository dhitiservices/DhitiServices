// Calendar (Studio v8): one month of everything dated: posts that went live (also the ones published outside Studio),
// posts that are approved, waiting, being written or planned, and channel posts. Past months are the history. A post
// that waits for a yes opens straight in Review; everything else opens its own page. Phone: the same month as a list.
import { useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Link, navigate, useLocation } from "../lib/router.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { Button, Card, EmptyState, IconButton, SectionTitle, Segmented, Skeleton, cx } from "../components/ui.jsx";
import { Sheet } from "../components/Sheet.jsx";
import { DateTile } from "../components/ItemBits.jsx";
import { useStudio } from "../lib/studio.js";
import { istDay, isUpdate, slugOf } from "../lib/lifecycle.js";
import { notRunning, writingState } from "../lib/truth.js";
import { CHANNELS, CHANNEL_STATUS } from "../lib/channels.js";
import { PLAN, articleBySlug } from "../lib/articles.js";
import { addDays, dateOnly, formatDate, plural, todayIST, weekStartIST } from "../lib/format.js";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const shift = (m, n) => { const [y, mo] = m.split("-").map(Number); const t = new Date(Date.UTC(y, mo - 1 + n, 1)); return t.toISOString().slice(0, 7); };
const HOLLOW = "shadow-[inset_0_0_0_1.5px_rgb(var(--ink-mute))]"; // planned only: nothing exists yet
const KIND = { live: ["Live", "bg-info"], scheduled: ["Approved", "bg-ok"], review: ["Waits for your yes", "bg-brand"], making: ["Being written", "bg-ink-mute"], idea: ["Idea", HOLLOW], late: ["Past its date", "bg-warn"], channel: ["Channel post", "bg-ink"], campaign: ["Channel idea", HOLLOW] };
const CAMPAIGN = { linkedin: "LinkedIn", newsletter: "Groundwork", instagram: "Instagram", video: "Video", people: "Team story" };
const ideaKey = (c) => `${c.date}-${c.channel}`;
const MAX = 3;

export default function Calendar() {
  const s = useStudio();
  const { search } = useLocation();
  const today = todayIST();
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(search.get("month") || "") ? search.get("month") : today.slice(0, 7);
  const show = ["posts", "channels"].includes(search.get("show")) ? search.get("show") : "all";
  const [open, setOpen] = useState(null);
  const set = (patch) => { const n = new URLSearchParams(search); for (const [k, v] of Object.entries(patch)) (v && v !== "all" ? n.set(k, v) : n.delete(k)); const q = n.toString(); navigate(`/calendar${q ? `?${q}` : ""}`, { replace: true }); };
  const quiet = notRunning(writingState(s.d));
  const publishDays = s.d.settings?.publish_days || [];

  const { byDay, undated } = useMemo(() => {
    const m = new Map(); const rest = [];
    const add = (day, e) => m.set(day, [...(m.get(day) || []), e]);
    if (show !== "channels") {
      // One live post is one piece, but its history can hold several go-lives: the first one and each update.
      const first = new Map(s.pieces.filter((p) => p.stage === "live" && p.article).map((p) => [p.slug, p.article.date]));
      const shown = new Set(s.pieces.map((p) => p.item?.id));
      for (const i of s.d.items) if (i.type === "blog" && i.status === "published" && i.published_at && isUpdate(i) && !shown.has(i.id)) add(istDay(i.published_at), { key: `past:${i.id}`, title: i.body?.frontmatter?.title || i.title, kind: "live", to: `/content/${slugOf(i) || ""}`, note: "Update" });
      for (const p of s.pieces) if (p.stage === "live" && p.update && first.get(p.slug) && first.get(p.slug) !== istDay(p.item.published_at || first.get(p.slug))) add(first.get(p.slug), { key: `first:${p.key}`, title: p.title, kind: "live", to: `/content/${p.slug}`, note: null });
      for (const p of s.pieces) {
        // "When it went live" is the first publication; an update is its own item and has its own date.
        const at = p.stage === "live" ? (p.update ? p.item?.published_at : p.article?.date || p.date) : p.planned;
        const e = { key: p.key, title: p.title, kind: p.overdue ? "late" : p.stage, to: p.stage === "review" ? `/review/${p.id}` : `/content/${p.id || p.slug}`, note: p.update ? "Update" : p.stage === "idea" && quiet ? "Writing is not running" : null };
        if (at) add(istDay(at), e); else if (["review", "scheduled", "idea"].includes(p.stage)) rest.push(e);
      }
    }
    if (show !== "posts") {
      for (const p of s.packs.rows) {
        const at = p.status === "posted" ? p.posted_at : p.scheduled_for;
        if (!at || p.status === "cancelled") continue;
        const title = s.pieces.find((x) => x.slug === p.slug && x.stage === "live")?.title || p.slug;
        add(istDay(at), { key: p.id, title, kind: "channel", to: `/content/${p.slug}`, note: `${CHANNELS.find((c) => c.key === p.channel)?.short}, ${CHANNEL_STATUS[p.status].label.toLowerCase()}` });
      }
    }
    if (show !== "posts") for (const c of PLAN.campaigns) if (c.status === "planned") add(c.date, { key: `plan:${c.date}:${c.title}`, title: c.title, kind: "campaign", to: `/calendar?month=${c.date.slice(0, 7)}${show === "all" ? "" : `&show=${show}`}&idea=${ideaKey(c)}`, note: `${CAMPAIGN[c.channel]}${c.paused ? ", format paused" : ""}` });
    return { byDay: m, undated: rest };
  }, [s.pieces, s.packs, s.d.items, show, quiet]);

  const idea = PLAN.campaigns.find((c) => ideaKey(c) === search.get("idea")) || null;
  const after = idea?.after ? s.pieces.find((p) => p.slug === idea.after) : null;
  const first = `${month}-01`;
  const last = addDays(`${shift(month, 1)}-01`, -1);
  const start = weekStartIST(dateOnly(first));
  const weeks = Math.ceil(((Date.parse(last) - Date.parse(start)) / 86400000 + 1) / 7);
  const cells = Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
  const inMonth = [...byDay.keys()].filter((d) => d.startsWith(month)).sort();
  const count = (k) => inMonth.reduce((t, d) => t + byDay.get(d).filter((e) => k.includes(e.kind)).length, 0);
  const live = count(["live"]); const ahead = count(["scheduled", "review", "making", "idea", "campaign"]); const late = count(["late"]);
  const words = [live && `${live} went live`, ahead && `${ahead} planned`, late && `${late} past their date`].filter(Boolean).join(", ") || "Nothing dated in this month";
  const loading = s.d.status === "loading";

  return (
    <div className="page" data-testid="calendar-page">
      <PageHeader title="Calendar" subtitle={loading ? " " : words}
        actions={
          <div className="flex w-full items-center gap-2 lg:w-auto">
            {month !== today.slice(0, 7) && <Button variant="plain" size="sm" className="order-last lg:order-first" onClick={() => set({ month: null })}>This month</Button>}
            <div className="flex max-w-[280px] flex-1 items-center justify-between rounded-control bg-surface p-0.5 shadow-card dark:bg-white/[0.06] lg:flex-none">
              <IconButton icon={ChevronLeft} label="Previous month" onClick={() => set({ month: shift(month, -1) })} className="h-11 w-11 lg:h-9 lg:w-9" />
              <span className="tnum min-w-[136px] px-1 text-center text-callout font-semibold text-ink" data-testid="cal-range" aria-live="polite">{formatDate(dateOnly(first), { month: "long", year: "numeric" })}</span>
              <IconButton icon={ChevronRight} label="Next month" onClick={() => set({ month: shift(month, 1) })} className="h-11 w-11 lg:h-9 lg:w-9" />
            </div>
          </div>
        } />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <Segmented value={show} onChange={(v) => set({ show: v })} label="Show" layoutId="cal-show" options={[{ value: "all", label: "All" }, { value: "posts", label: "Blog posts" }, { value: "channels", label: "Channels" }]} />
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-ink-mute max-lg:hidden">{Object.entries(KIND).filter(([k]) => k !== "campaign").map(([k, [l, c]]) => <li key={k} className="flex items-center gap-1.5"><span className={cx("h-2 w-2 rounded-full", c)} aria-hidden />{l}</li>)}</ul>
      </div>

      {loading ? <Skeleton className="h-[560px] rounded-card" /> : (
        <>
          {/* Desktop: a month grid. Empty days stay empty; a go-live day has a small label. */}
          <div className="card hidden overflow-hidden lg:block" data-testid="cal-month">
            <div className="grid grid-cols-7 border-b border-[var(--hairline)]" aria-hidden>{DAYS.map((d) => <div key={d} className="px-3 py-2 text-caption font-semibold text-ink-mute">{d.slice(0, 3)}</div>)}</div>
            <div className="grid grid-cols-7">
              {cells.map((ymd, i) => {
                const list = byDay.get(ymd) || [];
                const out = !ymd.startsWith(month); const isToday = ymd === today;
                const free = !out && !list.length && ymd >= today && publishDays.includes(DAYS[i % 7]);
                return (
                  <div key={ymd} role="group" aria-label={`${formatDate(dateOnly(ymd), { weekday: "long", day: "numeric", month: "long" })}, ${plural(list.length, "item")}`} aria-current={isToday ? "date" : undefined}
                    className={cx("min-h-[116px] min-w-0 p-1.5", i >= 7 && "border-t border-[var(--hairline)]", i % 7 > 0 && "border-l border-l-[var(--hairline)]", out && "bg-canvas/60")}>
                    <div className="flex items-center justify-between px-1.5 pb-1 pt-0.5">
                      <span className={cx("tnum inline-flex h-6 min-w-6 items-center justify-center rounded-full text-footnote font-semibold", isToday ? "bg-brand px-1 text-white" : out ? "text-ink-icon" : ymd < today ? "text-ink-mute" : "text-ink")}>{Number(ymd.slice(8))}</span>
                      {free && <span className="text-caption text-ink-mute">Free</span>}
                    </div>
                    {!out && <div className="space-y-0.5">
                      {list.slice(0, list.length > MAX ? MAX - 1 : MAX).map((e) => <Event key={e.key} e={e} />)}
                      {list.length > MAX && <button type="button" onClick={() => setOpen(ymd)} className="w-full rounded-tag px-1.5 py-1 text-left text-caption font-semibold text-ink-soft hover:bg-[var(--hover)]">{list.length - MAX + 1} more</button>}
                    </div>}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Phone: only the days that have something */}
          <div className="space-y-5 lg:hidden" data-testid="cal-agenda">
            {inMonth.map((ymd) => (
              <div key={ymd} className="flex gap-3"><DateTile date={dateOnly(ymd)} /><Card className="min-w-0 flex-1 divide-y divide-[var(--hairline)] overflow-hidden">{byDay.get(ymd).map((e) => <AgendaRow key={e.key} e={e} />)}</Card></div>
            ))}
            {!inMonth.length && <Card><EmptyState icon={CalendarDays} title="Nothing in this month">Use the arrows for another month.</EmptyState></Card>}
          </div>

          {undated.length > 0 && <section className="mt-10"><SectionTitle>No date yet</SectionTitle><Card className="divide-y divide-[var(--hairline)] overflow-hidden">{undated.map((e) => <AgendaRow key={e.key} e={e} />)}</Card></section>}
        </>
      )}
      <Sheet open={!!idea} onClose={() => set({ idea: null })} title={idea?.title || ""} description={idea ? `${idea.series === CAMPAIGN[idea.channel] ? idea.series : `${CAMPAIGN[idea.channel]}, ${idea.series}`}. Planned for ${formatDate(dateOnly(idea.date), { day: "numeric", month: "long" })}.` : undefined} width={480}>
        {idea && <dl className="space-y-4" data-testid="idea">{[["What it is", idea.brief], ["Before it can be made", idea.needs], ["Consent", idea.consent]].map(([k, v]) => <div key={k}><dt className="text-footnote font-semibold text-ink-mute">{k}</dt><dd className="mt-0.5 text-body text-ink first-letter:uppercase">{v}</dd></div>)}
          {idea.after && <div><dt className="text-footnote font-semibold text-ink-mute">Goes out after this article is live</dt><dd className="mt-0.5 text-body text-ink">{after ? <Link to={`/content/${after.id || after.slug}`} className="font-medium underline underline-offset-2">{after.title}</Link> : "Not in Studio yet"}</dd></div>}</dl>}
      </Sheet>
      <Sheet open={!!open} onClose={() => setOpen(null)} title={open ? formatDate(dateOnly(open), { weekday: "long", day: "numeric", month: "long" }) : ""} width={480}>
        <div className="-mx-4 divide-y divide-[var(--hairline)]">{(byDay.get(open) || []).map((e) => <AgendaRow key={e.key} e={e} />)}</div>
      </Sheet>
    </div>
  );
}

function Event({ e }) {
  const [label, dot] = KIND[e.kind];
  return (
    <Link to={e.to} title={`${e.title}. ${e.note || label}`} className="flex gap-1.5 rounded-tag px-1.5 py-1 transition-colors duration-100 hover:bg-[var(--hover)]" data-testid="cal-event" data-kind={e.kind}>
      <span className={cx("mt-[5px] h-2 w-2 shrink-0 rounded-full", dot)} aria-hidden />
      <span className="min-w-0 text-caption"><span className="line-clamp-2 font-medium text-ink">{e.title}</span>{e.note && <span className="block truncate text-ink-mute">{e.note}</span>}<span className="sr-only">, {label}</span></span>
    </Link>
  );
}
function AgendaRow({ e }) {
  const [label, dot] = KIND[e.kind];
  return <Link to={e.to} className="block px-4 py-3 transition-colors hover:bg-[var(--hover)]"><span className="block text-headline font-medium text-ink">{e.title}</span><span className="mt-0.5 flex items-center gap-1.5 text-footnote text-ink-mute"><span className={cx("h-2 w-2 shrink-0 rounded-full", dot)} aria-hidden />{[e.note, label].filter(Boolean).join(" · ")}</span></Link>;
}
