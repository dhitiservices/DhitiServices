import { useMemo, useState } from "react";
import { m as motion } from "framer-motion";
import { ArrowRight, Telescope, CheckCircle2, CalendarClock, AlertCircle, ChevronRight, Play, Bot, Radar, Lightbulb } from "lucide-react";
import { StorageMeter, Scorecard, weekWords } from "../components/Health.jsx";
import { useNeeds, plural } from "../lib/needs.js";
import { useData } from "../lib/store.jsx";
import { navigate, Link } from "../lib/router.jsx";
import { Button, Card, Skeleton, EmptyState, cx } from "../components/ui.jsx";
import { Confirm } from "../components/Sheet.jsx";
import { ITEM_STATUS } from "../lib/model.js";
import { greeting, formatLongDay, formatDate, formatTime, dateOnly, addDays, todayIST, weekStartIST, weekRange } from "../lib/format.js";
import { spring } from "../lib/motion.js";
import { List, ListRow } from "../components/List.jsx";
import { useTeam, teamSummary } from "../lib/agents.js";
import { NumberTiles, useDigestNumbers } from "../components/Numbers.jsx";
import { TodaySearch } from "../components/Shell.jsx";
import { thisWeek } from "../lib/market.js";

const n = plural;

/** "Monday's blog goes live at 10:00 am." */
function nextWords(item) {
  if (!item) return "New blogs arrive on Monday morning.";
  return `Next: ${formatDate(item.scheduled_for, { weekday: "long" })}'s blog goes live at ${formatTime(item.scheduled_for)}.`;
}

export default function Overview() {
  const d = useData();
  const loading = d.status === "loading";
  const now = new Date();
  const needs = useNeeds(d);
  const live = d.settings?.storage_sweep_live === true;

  // "Coming up": from today to the Sunday of next week, so the whole next go-live week shows (critique 1 #6).
  const week = useMemo(() => {
    const today = todayIST();
    const horizon = addDays(weekStartIST(), 13);
    const rows = [];
    for (const t of d.topics) {
      if (t.status === "skipped") continue;
      const blog = d.items.find((i) => i.topic_id === t.id && i.type === "blog");
      if (blog?.status === "published" || blog?.status === "rejected") continue;
      const when = blog?.scheduled_for ? new Date(blog.scheduled_for) : dateOnly(t.planned_publish_date);
      if (!when) continue;
      const ymd = new Date(when.getTime() + 330 * 60000).toISOString().slice(0, 10);
      if (ymd < today || ymd > horizon) continue;
      // Paused formats (v6) are not counted: "1 of 1 approved", not "1 of 5".
      const kids = d.items.filter((i) => i.topic_id === t.id && i.status !== "rejected" && !d.paused?.has(i.type));
      rows.push({ topic: t, blog, when, kids });
    }
    return rows.sort((a, b) => a.when - b.when).slice(0, 7);
  }, [d.topics, d.items, d.paused]); // eslint-disable-line react-hooks/exhaustive-deps

  const nextLive = useMemo(() => d.items
    .filter((i) => i.type === "blog" && i.status === "approved" && i.scheduled_for && new Date(i.scheduled_for) > now)
    .sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for))[0] || null, [d.items]); // eslint-disable-line react-hooks/exhaustive-deps

  const weeklyJob = d.jobs.find((j) => j.kind === "run_weekly");
  const weeklyActive = !!weeklyJob && (weeklyJob.status === "queued" || weeklyJob.status === "running");
  const comingBlogs = week.some((r) => r.blog);
  const brief = d.briefs[0];
  // One AI Team load for the Team and Market cards (v6.10).
  const { team, failed: teamFailed } = useTeam(d.backend);

  return (
    <div className="page -mt-11 lg:mt-0">
      <div className="mb-4 lg:mb-6">
        <div className="flex min-h-[20px] items-center justify-between gap-2">
          <span className="text-footnote font-medium text-ink-mute">{formatLongDay(now)}</span>
          <TodaySearch className="-my-3" />
        </div>
        <h1 className="font-display text-display-m text-ink lg:text-display-l">{greeting(now)}</h1>
      </div>

      {/* With nothing else to do, a failure still gets its own notice; otherwise it is the card's first row. */}
      {!loading && needs.failed && !needs.rows.length && <ProblemNotice failed={needs.failed} />}
      {loading ? (
        <Skeleton className="h-[376px] rounded-card lg:h-[370px]" />
      ) : (
        <NeedsYou needs={needs} nextLive={nextLive} weeklyActive={weeklyActive} comingBlogs={comingBlogs} onRunWeekly={() => d.actions.runWeekly()} />
      )}

      <div className="mt-8 grid grid-cols-1 gap-8 lg:mt-12 lg:grid-cols-12 lg:gap-12">
        <div className="min-w-0 space-y-8 lg:col-span-7 lg:space-y-12">
          <section>
            <SectionHead title="Coming up" action={<Link to="/calendar" className="hit inline-flex items-center gap-1 text-callout font-semibold text-ink hover:underline">Calendar <ArrowRight className="h-4 w-4" /></Link>} />
            {loading ? (
              <Card className="space-y-2 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[60px]" />)}</Card>
            ) : week.length ? (
              <Card className="overflow-hidden">
                <ol>{week.map((row, i) => <WeekRow key={row.topic.id} row={row} first={i === 0} />)}</ol>
              </Card>
            ) : (
              <Card><EmptyState icon={CalendarClock} title="Nothing planned yet">New blogs arrive on Monday morning.</EmptyState></Card>
            )}
          </section>

          <section data-testid="today-week">
            <SectionHead title="This week so far" action={<Link to="/reports" className="hit inline-flex items-center gap-1 text-callout font-semibold text-ink hover:underline">Reports <ArrowRight className="h-4 w-4" /></Link>} />
            <ThisWeek backend={d.backend} />
          </section>

          <section>
            <SectionHead title={numbersTitle(d.scorecards)} action={weekWords(d.scorecards) ? <span className="tnum text-footnote font-medium text-ink-mute">{weekWords(d.scorecards)}</span> : null} />
            <Scorecard loading={loading} cards={d.scorecards} failed={d.learningFailed && d.scorecards === null} />
          </section>
        </div>

        <div className="min-w-0 space-y-8 lg:col-span-5 lg:space-y-12">
          <section>
            <SectionHead title="Storage" />
            <StorageMeter loading={loading} usage={d.storage} failed={d.storageFailed} live={live} onRetry={d.actions.reload} compact />
          </section>
          <section>
            <SectionHead title="Latest research" />
            <ResearchCard loading={loading} brief={brief} />
          </section>
          {!loading && (
            <section>
              <SectionHead title="Market" />
              <MarketCard team={team} failed={teamFailed} />
            </section>
          )}
          {!loading && (
            <section>
              <SectionHead title="AI Team" />
              <TeamCard d={d} team={team} failed={teamFailed} />
            </section>
          )}
        </div>
      </div>

      <div className="mt-6 lg:mt-10">
        <Link to="/settings#runs" className="hit inline-flex items-center gap-1 rounded-tag py-2 text-callout font-semibold text-ink hover:underline">
          See what Studio did lately <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}

function SectionHead({ title, action }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 className="text-title-2 font-bold text-ink">{title}</h2>
      {action}
    </div>
  );
}

/** "1 thing went wrong": a notice of its own only when nothing else needs the owner; opens the problem itself. */
function ProblemNotice({ failed }) {
  return (
    <button
      type="button"
      onClick={() => navigate(failed.to)}
      className="mb-3 flex min-h-[56px] w-full items-center gap-3 rounded-control bg-danger-tint px-4 py-3 text-left transition-opacity hover:opacity-90"
      data-testid="needs-failed"
    >
      <AlertCircle className="h-5 w-5 shrink-0 text-danger" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-headline font-semibold text-danger">{failed.label}</span>
        <span className="block text-footnote font-medium text-ink-soft">{failed.action}</span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-danger" aria-hidden />
    </button>
  );
}

/** The scorecard names its dates: "Scorecard this week" or "Last week's scorecard", never a wrong "last week". (v6.11:
 *  "This week so far" is now the live counts card above it.) */
function numbersTitle(cards) {
  const ws = cards?.[0]?.week_start;
  if (!ws) return "Weekly scorecard";
  const thisMon = weekStartIST();
  if (ws === thisMon) return "Scorecard this week";
  if (ws === addDays(thisMon, -7)) return "Last week's scorecard";
  return "Weekly scorecard";
}

/** v6.11: this week's counts from digest_numbers (Monday to Sunday, IST), all MEASURED. Leads are "found". */
function ThisWeek({ backend }) {
  const week = useMemo(() => thisWeek(), []);
  const live = useDigestNumbers(backend, week.start, week.end);
  return (
    <>
      <NumberTiles numbers={live.data} loading={live.status === "loading"} failed={live.status === "error"} testid="today-week-tiles" />
      <p className="mt-2 text-footnote text-ink-mute">
        {live.status === "error" ? "Couldn't count them right now, so they show as UNAVAILABLE." : `Counted now, ${weekRange(week.start)}. Leads found are not pipeline.`}
      </p>
    </>
  );
}

/** v6.10: what Scout left for the owner: new opportunities and suggested competitors, each a link to the Market page. */
function MarketCard({ team, failed }) {
  const comps = team?.competitors;
  const opps = team?.opportunities;
  if (!team && !failed) return <Card className="p-4"><Skeleton className="h-11" /></Card>;
  if (failed || comps?.failed || opps?.failed) {
    return (
      <List className="!mb-0" data-testid="today-market">
        <ListRow icon={Radar} tile="teal" title="Market" subtitle="Couldn't check Scout's ideas right now." to="/market" testid="today-market-row" />
      </List>
    );
  }
  const fresh = opps.rows.filter((o) => o.status === "new").length;
  const proposed = comps.rows.filter((c) => c.status === "proposed").length;
  return (
    <List className="!mb-0" data-testid="today-market">
      {!fresh && !proposed ? (
        <ListRow icon={Radar} tile="teal" title="Nothing new from Scout" subtitle="New ideas come with the Monday brief." to="/market" testid="today-market-row" />
      ) : (
        <>
          {fresh > 0 && <ListRow icon={Lightbulb} tile="yellow" title={n(fresh, "new opportunity", "new opportunities")} subtitle="Blog topics and lead searches to use or dismiss" to="/market" testid="today-market-opps" />}
          {proposed > 0 && <ListRow icon={Radar} tile="teal" title={n(proposed, "suggested competitor", "suggested competitors")} subtitle="Waiting for you to confirm or reject" to="/market#competitors" testid="today-market-comps" />}
        </>
      )}
    </List>
  );
}

function NeedsYou({ needs, nextLive, weeklyActive, comingBlogs, onRunWeekly }) {
  const [ask, setAsk] = useState(false);
  const { rows, total, mins, failed } = needs;
  if (!rows.length) {
    return (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="card p-5 lg:p-7" data-testid="next-step" data-state="caught-up">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-control bg-ok-tint text-ok"><CheckCircle2 className="h-6 w-6" strokeWidth={1.75} /></span>
          <div className="min-w-0 flex-1">
            <h2 className="text-title-2 font-bold text-ink">You're done for today</h2>
            <p className="mt-1 text-callout text-ink-mute">{weeklyActive ? "Studio is making new blogs now. They show up here when they're ready." : nextWords(nextLive)}</p>
            {!comingBlogs && !weeklyActive && (
              <Button variant="secondary" icon={Play} className="mt-4" onClick={() => setAsk(true)}>Make this week's blogs now</Button>
            )}
          </div>
        </div>
        <Confirm
          open={ask}
          onClose={() => setAsk(false)}
          title="Make this week's blogs now?"
          description="Studio starts the weekly work now. New blogs show up here in about an hour."
          confirmLabel="Start"
          onConfirm={onRunWeekly}
        />
      </motion.div>
    );
  }
  const first = rows[0];
  const headline = total ? `${n(total, "thing needs", "things need")} you` : "Something needs a look";
  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={spring}
      className={cx("mesh-ink relative overflow-hidden rounded-card p-5 text-white shadow-lift lg:p-7", failed && "mesh-plain")}
      data-testid="next-step"
      data-state={first.key}
      aria-labelledby="needs-title"
    >
      <h2 id="needs-title" className="text-title-1 font-bold" data-testid="needs-count" data-count={total}>{headline}</h2>
      {mins > 0 && <p className="mt-1 text-callout text-white/75">About {mins} {mins === 1 ? "minute" : "minutes"}</p>}
      {/* The main action sits right under the headline, so it is on the first screen of a phone (critique 1 #7). */}
      <Button variant="inverse" size="lg" iconRight={ArrowRight} onClick={() => navigate(first.to)} className="mt-4 w-full lg:w-auto" data-testid="next-step-cta">
        {first.cta}
      </Button>
      {/* A failure is the first row, named for the exact problem, but not part of the headline count (critique 2 #13). */}
      {failed && (
        <button type="button" onClick={() => navigate(failed.to)} className="-mx-3 mt-4 flex min-h-[56px] w-[calc(100%+24px)] items-center gap-3 rounded-control bg-white/[0.1] px-3 text-left transition-colors hover:bg-white/[0.14]" data-testid="needs-failed">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-white text-danger-fill"><AlertCircle className="h-5 w-5" strokeWidth={2} aria-hidden /></span>
          <span className="min-w-0 flex-1 py-2">
            <span className="block text-headline font-semibold">{failed.label}</span>
            <span className="block text-footnote font-medium text-white/75">{failed.action}</span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-white/60" aria-hidden />
        </button>
      )}
      <ul className={cx("grid gap-x-6", failed ? "mt-2" : "mt-4", rows.length >= 4 && "lg:grid-cols-2")}>
        {rows.map((r) => (
          <li key={r.key}>
            <button type="button" onClick={() => navigate(r.to)} className="flex min-h-[56px] w-full items-center gap-3 border-t border-white/[0.12] text-left transition-colors hover:bg-white/[0.04]" data-testid={`needs-${r.key}`}>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-white/[0.12] text-white"><r.icon className="h-5 w-5" strokeWidth={1.75} /></span>
              <span className="min-w-0 flex-1 text-headline font-medium">{r.label}</span>
              <ChevronRight className="h-5 w-5 shrink-0 text-white/60" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </motion.section>
  );
}

const TONE_TEXT = { brand: "text-ink", ok: "text-ok", warn: "text-warn", danger: "text-danger", info: "text-ink-soft", neutral: "text-ink-mute", active: "text-ink-soft" };

/**
 * "Ready for you · 1 of 5 approved": counts pieces in words. No chip at the end (UI-SPEC E.2, critique 2 #5): the
 * subline's first words carry the status in its tone colour, and the title may use two lines.
 */
function WeekRow({ row, first }) {
  const { topic, blog, when, kids } = row;
  const approved = kids.filter((i) => ["approved", "published"].includes(i.status)).length;
  const meta = blog ? ITEM_STATUS[blog.status] : { label: "Planned", tone: "neutral" };
  const rest = blog?.status === "approved" && blog.scheduled_for
    ? `goes live ${formatTime(blog.scheduled_for)}`
    // v6 blogs only: "0 of 1 approved" for the blog alone repeats its status, so say nothing more.
    : kids.length && kids.every((i) => i.type === "blog") ? "" : kids.length ? `${approved} of ${kids.length} approved` : "nothing made yet";
  return (
    <li>
      <button
        type="button"
        onClick={() => navigate(blog ? `/review/${blog.id}?filter=all` : "/calendar")}
        className={cx("flex min-h-[68px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-fill active:bg-fill-strong lg:min-h-[60px]", !first && "hairline-t")}
        data-testid="week-row"
      >
        <span className={cx("flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-control", blog?.status === "approved" ? "bg-ok-tint text-ok" : "bg-fill text-ink")}>
          <span className="text-caption font-semibold leading-3">{formatDate(when, { weekday: "short" })}</span>
          <span className="tnum text-headline font-bold leading-5">{formatDate(when, { day: "numeric" })}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-headline font-medium text-ink">{blog?.body?.frontmatter?.title || topic.title}</span>
          <span className="mt-0.5 block truncate text-footnote text-ink-mute"><span className={cx("font-semibold", TONE_TEXT[meta?.tone] || "text-ink-soft")}>{meta?.label || "Planned"}</span>{rest && ` · ${rest}`}</span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-ink-icon" aria-hidden />
      </button>
    </li>
  );
}

function ResearchCard({ loading, brief }) {
  if (loading) return <Card className="p-5"><Skeleton className="h-4 w-32" /><Skeleton className="mt-4 h-16" /></Card>;
  if (!brief) return <Card><EmptyState icon={Telescope} title="No research yet">Every Monday Studio reads the news and forums, then writes a short report here.</EmptyState></Card>;
  return (
    <Card as="button" onClick={() => navigate(`/research/${brief.id}`)} className="group flex w-full flex-col p-4 text-left card-interactive lg:p-6">
      <span className="tnum text-footnote font-semibold text-ink-mute">For blogs going live {weekRange(brief.week_start)}</span>
      <span className="mt-2 line-clamp-2 text-callout text-ink-soft">{brief.summary}</span>
      <span className="mt-3 inline-flex items-center gap-1 text-callout font-semibold text-ink">Read it <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" /></span>
    </Card>
  );
}


/** v6.6: one row for the whole AI Team: what is waiting for the owner across every helper, and who needs attention. */
function TeamCard({ d, team, failed }) {
  const sum = useMemo(() => teamSummary({ ...d, team, teamFailed: failed }), [d, team, failed]);
  const words = sum.loading
    ? "Checking your helpers…"
    : [sum.waiting ? `${n(sum.waiting, "thing", "things")} waiting for you across the team` : "Nothing waiting for you",
      sum.attention.length ? `${sum.attention.join(", ")} ${sum.attention.length === 1 ? "needs" : "need"} attention` : "No problems"].join(" · ");
  return (
    <List className="!mb-0" data-testid="today-team">
      <ListRow icon={Bot} tile="red" title="See every helper" subtitle={words} to="/team" testid="today-team-row" />
    </List>
  );
}
