// Today (DESIGN-V7 6.2): "the morning brief". The long date, the Fraunces greeting with the red full stop, then the warm
// ink hero with what needs the owner (the count, its minutes, the one action and the rows), then a bento of what is
// coming up and how the week is going. Numbers settle in (AnimatedNumber: the DOM text is always the true value).
// First sight in a session gets a short choreography (2.9); later visits only the page fade.
import { useMemo, useRef, useState } from "react";
import { m as motion } from "framer-motion";
import { ArrowRight, Telescope, CheckCircle2, CalendarClock, AlertCircle, ChevronRight, Play, BarChart3, HardDrive, RotateCw, ArrowUpRight, ArrowDownRight } from "lucide-react";
import { KindLabel, weekWords } from "../components/Health.jsx";
import { useNeeds, plural } from "../lib/needs.js";
import { useData } from "../lib/store.jsx";
import { navigate, Link } from "../lib/router.jsx";
import { Button, Card, Skeleton, EmptyState, KindChip, cx } from "../components/ui.jsx";
import { Confirm } from "../components/Sheet.jsx";
import { ITEM_STATUS } from "../lib/model.js";
import { greeting, formatLongDay, formatDate, formatTime, dateOnly, addDays, todayIST, weekStartIST, weekRange } from "../lib/format.js";
import { easeDecel, dur } from "../lib/motion.js";
import { usePointerLight } from "../lib/pointer.js";
import { List, ListRow } from "../components/List.jsx";
import { AnimatedNumber, Sparkline } from "../components/Figures.jsx";
import { AgentAvatar, PresenceStack } from "../components/Agent.jsx";
import { useTeam, teamSummary, AGENT_BY_KEY } from "../lib/agents.js";
import { useDigestNumbers } from "../components/Numbers.jsx";
import { TodaySearch } from "../components/Shell.jsx";
import { thisWeek, formatNumber, TODAY_KEYS, NUMBER_LABEL } from "../lib/market.js";
import { storageState, scorecardRows, WARN_PCT, ALERT_PCT } from "../lib/learning.js";

const n = plural;
const asText = (v) => String(v);

/** "Monday's blog goes live at 10:00 am." */
function nextWords(item) {
  if (!item) return "New blogs arrive on Monday morning.";
  return `Next: ${formatDate(item.scheduled_for, { weekday: "long" })}'s blog goes live at ${formatTime(item.scheduled_for)}.`;
}

/** First sight in this session (2.9): true once, then false for every later visit. Private windows: no choreography. */
function useFirstSight() {
  const [first] = useState(() => {
    try {
      const seen = sessionStorage.getItem("dhiti.today.seen");
      sessionStorage.setItem("dhiti.today.seen", "1");
      return !seen;
    } catch { return false; }
  });
  return first;
}

/** Entrance props for a block: rise + fade at `delay` seconds on first sight, nothing otherwise (the page fade). */
const arrive = (on, delay, y = 8, duration = dur.standard) => (on
  ? { initial: { opacity: 0, y }, animate: { opacity: 1, y: 0 }, transition: { duration, ease: easeDecel, delay } }
  : {});

export default function Overview() {
  const d = useData();
  const loading = d.status === "loading";
  const now = new Date();
  const needs = useNeeds(d);
  const live = d.settings?.storage_sweep_live === true;
  const first = useFirstSight();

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
  // Bento tiles arrive 30 ms apart from 320 ms (max 8), on first sight only.
  const tile = (i) => arrive(first, 0.32 + Math.min(i, 7) * 0.03);

  return (
    <div className="page -mt-11 lg:mt-0">
      <motion.header className="mb-5 lg:mb-8" {...arrive(first, 0, 0)}>
        <div className="flex min-h-[20px] items-center justify-between gap-2">
          <span className="eyebrow-caps">{formatLongDay(now)}</span>
          <TodaySearch className="-my-3" />
        </div>
        <h1 className="mt-1.5 font-display text-display-m text-ink lg:mt-2 lg:text-display-l">
          {greeting(now)}<span className="text-brand" aria-hidden="true">.</span>
        </h1>
      </motion.header>

      {/* With nothing else to do, a failure still gets its own notice; otherwise it is the hero's first row. */}
      {!loading && needs.failed && !needs.rows.length && <ProblemNotice failed={needs.failed} />}
      {loading ? (
        <Skeleton className="h-[420px] rounded-sheet lg:h-[288px] lg:rounded-hero" />
      ) : (
        <NeedsYou needs={needs} nextLive={nextLive} weeklyActive={weeklyActive} comingBlogs={comingBlogs} onRunWeekly={() => d.actions.runWeekly()} first={first} />
      )}

      <div className="mt-10 grid grid-cols-1 gap-10 lg:mt-14 lg:grid-cols-12 lg:gap-x-8 lg:gap-y-14">
        <div className="min-w-0 space-y-10 lg:col-span-7 lg:space-y-14">
          <motion.section {...tile(0)}>
            <SectionHead title="Coming up" action={<MoreLink to="/calendar">Calendar</MoreLink>} />
            {loading ? (
              <Card className="space-y-2 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[60px]" />)}</Card>
            ) : week.length ? (
              <Card className="overflow-hidden">
                <ol>{week.map((row, i) => <WeekRow key={row.topic.id} row={row} first={i === 0} />)}</ol>
              </Card>
            ) : (
              <Card><EmptyState icon={CalendarClock} title="Nothing planned yet">New blogs arrive on Monday morning.</EmptyState></Card>
            )}
          </motion.section>

          <motion.section data-testid="today-week" {...tile(2)}>
            <SectionHead title="This week so far" action={<MoreLink to="/reports">Reports</MoreLink>} />
            <ThisWeek backend={d.backend} />
          </motion.section>

          <motion.section {...tile(4)}>
            <SectionHead title={numbersTitle(d.scorecards)} action={weekWords(d.scorecards) ? <span className="tnum text-footnote font-medium text-ink-mute">{weekWords(d.scorecards)}</span> : null} />
            <Scorecard loading={loading} cards={d.scorecards} failed={d.learningFailed && d.scorecards === null} />
          </motion.section>
        </div>

        <div className="min-w-0 space-y-10 lg:col-span-5 lg:space-y-14">
          <motion.section {...tile(1)}>
            <SectionHead title="Storage" />
            <StorageCard loading={loading} usage={d.storage} failed={d.storageFailed} live={live} onRetry={d.actions.reload} />
          </motion.section>
          <motion.section {...tile(3)}>
            <SectionHead title="Latest research" />
            <ResearchCard loading={loading} brief={brief} />
          </motion.section>
          {!loading && (
            <motion.section {...tile(5)}>
              <SectionHead title="Market" />
              <MarketCard team={team} failed={teamFailed} />
            </motion.section>
          )}
          {!loading && (
            <motion.section {...tile(6)}>
              <SectionHead title="AI Team" />
              <TeamCard d={d} team={team} failed={teamFailed} />
            </motion.section>
          )}
        </div>
      </div>

      <div className="mt-10 lg:mt-14">
        <Link to="/settings#runs" className="hit group inline-flex items-center gap-1 rounded-tag py-2 text-callout font-semibold text-ink-soft hover:text-ink">
          See what Studio did lately <ArrowRight className="h-4 w-4 transition-transform duration-quick group-hover:translate-x-0.5" aria-hidden />
        </Link>
      </div>
    </div>
  );
}

function SectionHead({ title, action }) {
  return (
    <div className="mb-3 flex min-h-[28px] items-end justify-between gap-3 lg:mb-4">
      <h2 className="text-title-2 font-semibold text-ink">{title}</h2>
      {action}
    </div>
  );
}

/** "Calendar ->": links are ink with an arrow (2.2), never red. */
function MoreLink({ to, children }) {
  return (
    <Link to={to} className="hit group inline-flex items-center gap-1 rounded-tag text-callout font-semibold text-ink-soft hover:text-ink">
      {children} <ArrowRight className="h-4 w-4 transition-transform duration-quick group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}

/** "1 thing went wrong": a notice of its own only when nothing else needs the owner; opens the problem itself. */
function ProblemNotice({ failed }) {
  return (
    <button
      type="button"
      onClick={() => navigate(failed.to)}
      className="mb-4 flex min-h-[56px] w-full items-center gap-3 rounded-card bg-danger-tint px-4 py-3 text-left transition-opacity hover:opacity-90"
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

/* ------------------------------------------------------------------ the hero */
function NeedsYou({ needs, nextLive, weeklyActive, comingBlogs, onRunWeekly, first: firstSight }) {
  const [ask, setAsk] = useState(false);
  const ref = useRef(null);
  usePointerLight(ref);
  const { rows, total, mins, failed } = needs;
  const enter = firstSight
    ? { initial: { opacity: 0, y: 12, scale: 0.985 }, animate: { opacity: 1, y: 0, scale: 1 }, transition: { duration: dur.hero, ease: easeDecel, delay: 0.08 } }
    : { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { duration: dur.standard, ease: easeDecel } };

  if (!rows.length) {
    return (
      <motion.div {...enter} className="hero-cream relative overflow-hidden rounded-sheet p-5 lg:rounded-hero lg:p-8" data-testid="next-step" data-state="caught-up">
        <div className="flex items-start gap-4 lg:items-center lg:gap-5">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-control bg-ok-tint text-ok shadow-xs lg:h-14 lg:w-14 lg:rounded-card">
            <CheckCircle2 className="h-6 w-6 lg:h-7 lg:w-7" strokeWidth={1.75} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-hero-line font-semibold text-ink">You're done for today</h2>
            <p className="mt-1 text-body text-ink-soft">{weeklyActive ? "Studio is making new blogs now. They show up here when they're ready." : nextWords(nextLive)}</p>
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
  return (
    <motion.section
      ref={ref}
      {...enter}
      className="hero-ink relative overflow-hidden rounded-sheet p-5 lg:rounded-hero lg:p-8"
      data-testid="next-step"
      data-state={first.key}
      aria-labelledby="needs-title"
    >
      <span className="pointer-light" aria-hidden />
      <div className="relative grid gap-5 lg:grid-cols-5 lg:gap-10">
        <div className="flex min-w-0 flex-col lg:col-span-2">
          {/* One heading, two looks: the count in the numeral voice and its sentence. textContent stays "4 things need you". */}
          {/* Inline, not flex: the space between the spans stays real text (innerText and the accessible name keep it). */}
          <h2 id="needs-title" data-testid="needs-count" data-count={total}>
            {total ? (
              <>
                <AnimatedNumber value={total} className="inline-block whitespace-nowrap [&_.anum-d]:overflow-clip num mr-1 text-num-hero lg:mb-3 lg:mr-0 lg:block" />{" "}
                <span className="text-hero-line font-semibold">{total === 1 ? "thing needs" : "things need"} you</span>
              </>
            ) : <span className="text-hero-line font-semibold">Something needs a look</span>}
          </h2>
          {mins > 0 && <p className="mt-1.5 text-headline opacity-80 lg:mt-2">About {mins} {mins === 1 ? "minute" : "minutes"}</p>}
          {/* The main action sits right under the headline, so it is on the first screen of a phone (critique 1 #7). */}
          <div className="mt-5 lg:mt-auto lg:pt-8">
            <Button variant="inverse" size="lg" iconRight={ArrowRight} onClick={() => navigate(first.to)} className="w-full lg:w-auto" data-testid="next-step-cta">
              {first.cta}
            </Button>
          </div>
        </div>

        <div className="min-w-0 space-y-2 lg:col-span-3 lg:flex lg:flex-col lg:justify-end">
          {/* A failure is the first row, named for the exact problem, but not part of the headline count (critique 2 #13).
              Its icon is the one red thing in the hero. */}
          {failed && (
            <button type="button" onClick={() => navigate(failed.to)} className={HERO_ROW} data-testid="needs-failed">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-red-400/15 text-red-400"><AlertCircle className="h-5 w-5" strokeWidth={2} aria-hidden /></span>
              <span className="min-w-0 flex-1 py-2.5">
                <span className="block text-headline font-semibold">{failed.label}</span>
                <span className="block text-footnote font-medium opacity-80">{failed.action}</span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 opacity-60" aria-hidden />
            </button>
          )}
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={r.key}>
                <button type="button" onClick={() => navigate(r.to)} className={HERO_ROW} data-testid={`needs-${r.key}`}>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-white/10"><r.icon className="h-5 w-5" strokeWidth={1.75} aria-hidden /></span>
                  <span className="min-w-0 flex-1 py-2.5 text-headline font-medium">{r.label}</span>
                  <ChevronRight className="h-5 w-5 shrink-0 opacity-60" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </motion.section>
  );
}
// Glass rows inside the ink hero: a faint white fill and edge; hover brightens the fill.
const HERO_ROW = "flex min-h-[56px] w-full items-center gap-3 rounded-card border border-white/10 bg-white/5 px-3 text-left transition-colors duration-quick hover:bg-white/10 active:bg-white/15";

/* ------------------------------------------------------------------ this week (digest numbers) */
/** v6.11: this week's counts from digest_numbers (Monday to Sunday, IST), all MEASURED. Leads are "found". */
function ThisWeek({ backend }) {
  const week = useMemo(() => thisWeek(), []);
  const live = useDigestNumbers(backend, week.start, week.end);
  const failed = live.status === "error";
  const m = live.data?.measured && typeof live.data.measured === "object" ? live.data.measured : {};
  return (
    <>
      {live.status === "loading" ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:gap-4">{TODAY_KEYS.map(([k]) => <Skeleton key={k} className="h-[124px] rounded-card lg:h-[132px]" />)}</div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:gap-4" data-testid="today-week-tiles">
          {TODAY_KEYS.map(([k, label]) => {
            const v = failed ? null : m[k];
            const kind = typeof v === "number" ? "measured" : "unavailable";
            return (
              <div key={k} className="card flex min-h-[124px] min-w-0 flex-col p-4 lg:min-h-[132px] lg:p-5" data-testid="number-tile" data-key={k} data-kind={kind}>
                <div className="text-footnote font-medium text-ink-mute">{label}</div>
                {kind === "measured"
                  ? <AnimatedNumber value={formatNumber(v, NUMBER_LABEL[k]?.unit || "count")} format={asText} className="inline-block whitespace-nowrap [&_.anum-d]:overflow-clip num mt-1.5 text-num-l text-ink" />
                  : <div className="num mt-1.5 text-num-l text-ink-mute">–</div>}
                <div className="mt-auto pt-3"><KindChip kind={kind} /></div>
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-3 text-footnote text-ink-mute">
        {failed ? "Couldn't count them right now, so they show as UNAVAILABLE." : `Counted now, ${weekRange(week.start)}. Leads found are not pipeline.`}
      </p>
    </>
  );
}

/* ------------------------------------------------------------------ scorecard */
/** Last week in words and in the tone of the change: "Better than last week (0.9)" (critique 2 #12). */
function Change({ r }) {
  const t = r.trend;
  if (!t) return <span className="text-footnote text-ink-mute">{r.change}</span>;
  const words = t.dir === "same" ? "Same as last week" : t.good ? "Better than last week" : "Worse than last week";
  const Arrow = t.dir === "up" ? ArrowUpRight : t.dir === "down" ? ArrowDownRight : null;
  return (
    <span className={cx("inline-flex items-center gap-1 text-footnote", t.good === true ? "font-medium text-ok" : t.good === false ? "font-medium text-warn" : "text-ink-mute")} data-testid="score-change">
      {Arrow && <Arrow className="h-3.5 w-3.5 shrink-0" strokeWidth={2.25} aria-hidden />}
      <span>{words} <span className="tnum font-normal text-ink-mute">({t.prev})</span></span>
    </span>
  );
}

/** "3 of 4": the counted part in the numeral voice, "of 4" quieter. Plain values settle in as they are. */
function Figure({ value, suffix }) {
  const of = /^(\S+) of (\S+)$/.exec(String(value));
  return (
    <span className="mt-1.5 block text-ink">
      {of ? (
        <>
          <AnimatedNumber value={of[1]} format={asText} className="inline-block whitespace-nowrap [&_.anum-d]:overflow-clip num text-num-l" />{" "}
          <span className="tnum text-headline font-medium text-ink-mute">of {of[2]}</span>
        </>
      ) : <AnimatedNumber value={value} format={asText} className="inline-block whitespace-nowrap [&_.anum-d]:overflow-clip num text-num-l" />}
      {suffix && <>{" "}<span className="text-footnote font-medium text-ink-mute">{suffix}</span></>}
    </span>
  );
}

function ScoreTile({ r, prev, open, onToggle }) {
  const spark = r.window && r.trend && Number.isFinite(prev) && Number.isFinite(Number(r.metric?.value)) ? [prev, Number(r.metric.value)] : null;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="card card-interactive flex min-h-[136px] min-w-0 flex-col items-start p-4 text-left lg:p-5"
      data-testid="score-tile"
      data-kind={r.kind}
    >
      <span className="line-clamp-2 text-footnote font-medium text-ink-mute">{r.label}</span>
      {r.value !== null ? (
        <span className="flex w-full items-end justify-between gap-2">
          <Figure value={r.value} suffix={r.suffix} />
          {spark && <Sparkline values={spark} className="mb-1.5 shrink-0" />}
        </span>
      // A missing number says why in words, with no dash glyph and no second label (6.17, critique v7 #24).
      ) : <span className="mt-2 text-[15px] leading-[22px] text-ink-mute">{r.change}</span>}
      {r.value !== null && <span className="mt-auto pt-3"><Change r={r} /></span>}
      {/* Every number is measured unless it says otherwise: the label shows only for the exceptions. */}
      {r.kind !== "Measured" && r.value !== null && <span className="pt-2"><KindLabel kind={r.kind} /></span>}
      {open && r.note && <span className="mt-2 text-footnote text-ink-soft">{r.note}</span>}
    </button>
  );
}

/**
 * UI-SPEC E.2: the week's tiles (2 columns), then the 30-day numbers in their own row, "Last 30 days". Tiles are
 * measured unless a label says Estimate, Not connected or Not measured. Tap: the note.
 */
function Scorecard({ loading, cards, failed }) {
  const [open, setOpen] = useState(null);
  if (failed) return <Card><EmptyState icon={BarChart3} title="Couldn't load the numbers">Studio tries again in 30 seconds.</EmptyState></Card>;
  if (loading || cards === null) return <div className="grid grid-cols-2 gap-3 lg:gap-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[136px] rounded-card" />)}</div>;
  const rows = scorecardRows(cards);
  if (!rows.length) return <Card><EmptyState icon={BarChart3} title="No weekly numbers yet">They arrive every Monday, with the new blogs.</EmptyState></Card>;
  const week = rows.filter((r) => !r.window);
  const month = rows.filter((r) => r.window);
  const prevOf = (key) => { const v = cards?.[1]?.metrics?.[key]?.value; return v == null || v === "" ? NaN : Number(v); };
  const tile = (r) => <ScoreTile key={r.key} r={r} prev={prevOf(r.key)} open={open === r.key} onToggle={() => setOpen(open === r.key ? null : r.key)} />;
  return (
    <div data-testid="scorecard">
      <p className="-mt-1 mb-3 text-footnote text-ink-mute lg:mb-4">Measured from Studio's own records, unless a number says otherwise.</p>
      <div className="grid grid-cols-2 gap-3 lg:gap-4">{week.map(tile)}</div>
      {month.length > 0 && (
        <>
          <h3 className="mb-3 mt-8 text-title-3 font-semibold text-ink lg:mb-4">Last 30 days</h3>
          <div className="grid grid-cols-2 gap-3 lg:gap-4">{month.map(tile)}</div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ storage */
const BAR = { calm: "bg-ok", warn: "bg-warn", alert: "bg-danger" };
const hhmm = (d) => new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });

/**
 * UI-SPEC D.9 on Today: "412 MB used" as the headline figure, "About 612 MB left of 1,024 MB", a meter in three
 * zones (calm, Warning, Almost full) whose fill slides in once, a measured time and what to do. A failed check says so.
 */
function StorageCard({ loading, usage, failed, live, onRetry }) {
  if (loading) return <Card className="p-5 lg:p-6"><Skeleton className="h-11 w-44" /><Skeleton className="mt-2 h-4 w-56" /><Skeleton className="mt-6 h-2" /><Skeleton className="mt-6 h-4 w-48" /></Card>;
  const s = storageState(usage, live);
  if (!s) {
    return (
      <Card className="flex items-start gap-3 p-5 lg:p-6" data-testid="storage-meter" data-level="unknown">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-fill text-ink-soft"><HardDrive className="h-5 w-5" strokeWidth={1.75} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <div className="text-headline font-semibold text-ink">Couldn't check storage</div>
          <p className="mt-0.5 text-footnote text-ink-mute">{failed ? "Studio tries again in 30 seconds. Your work is safe." : "Checking…"}</p>
          {failed && onRetry && <Button size="sm" variant="secondary" icon={RotateCw} className="mt-3" onClick={onRetry}>Try again</Button>}
        </div>
      </Card>
    );
  }
  const width = Math.min(100, Math.max(s.pct, s.used > 0 ? 1.5 : 0));
  const usedMb = Math.round(s.used / 1048576);
  return (
    <Card className="p-5 lg:p-6" data-testid="storage-meter" data-level={s.level}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-ink">
            {/* "412 MB used": the figure settles in; the unit is words (a space inside the figure would collapse). */}
            <AnimatedNumber value={usedMb} className="inline-block whitespace-nowrap [&_.anum-d]:overflow-clip num text-num-xl" />{" "}
            <span className="ml-0.5 text-title-3 font-medium text-ink-mute">MB used</span>
          </div>
          <div className="tnum mt-1 text-callout text-ink-mute">{s.leftWords}</div>
        </div>
        <KindLabel className="mt-1">{s.measuredAt ? `Measured ${hhmm(s.measuredAt)}` : "Measured"}</KindLabel>
      </div>
      <div
        className="relative mt-6 h-2 overflow-hidden rounded-full bg-fill"
        role="meter"
        aria-label="Storage used"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(s.pct)}
        aria-valuetext={`${s.usedWords}. ${s.leftWords}.`}
      >
        {/* The fill slides in from the left once (translate, not width): its rounded end keeps its shape. */}
        <motion.div
          className={cx("absolute inset-0 rounded-full", BAR[s.level])}
          initial={{ x: "-100%" }}
          animate={{ x: `${width - 100}%` }}
          transition={{ duration: dur.settle, ease: easeDecel, delay: 0.36 }}
        />
        {[WARN_PCT, ALERT_PCT].map((t) => <span key={t} className="absolute top-0 h-full w-[3px] -translate-x-1/2 bg-surface" style={{ left: `${t}%` }} aria-hidden />)}
      </div>
      <div className="relative mt-2 h-4 text-caption text-ink-mute" aria-hidden>
        <span className="absolute -translate-x-full whitespace-nowrap pr-1" style={{ left: `${WARN_PCT}%` }}>Warning</span>
        <span className="absolute right-0 whitespace-nowrap">Almost full</span>
      </div>
      <p className={cx("mt-4 text-callout", s.level === "calm" ? "text-ink-soft" : "text-ink")} data-testid="storage-reason">{s.todo}</p>
      {s.level !== "calm" && (
        <Link to="/published?files=1" className="hit mt-2 inline-flex items-center gap-1 text-callout font-semibold text-ink hover:underline">
          Free up space <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ research, market, AI Team */
function ResearchCard({ loading, brief }) {
  if (loading) return <Card className="p-5 lg:p-6"><Skeleton className="h-4 w-40" /><Skeleton className="mt-4 h-6 w-4/5" /><Skeleton className="mt-3 h-10" /></Card>;
  if (!brief) return <Card><EmptyState icon={Telescope} title="No research yet">Every Monday Studio reads the news and forums, then writes a short report here.</EmptyState></Card>;
  const lead = brief.trends?.[0]?.title;
  return (
    <Card as="button" onClick={() => navigate(`/research/${brief.id}`)} className="group flex w-full flex-col p-5 text-left card-interactive lg:p-6">
      <span className="flex items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-fill text-ink-soft"><Telescope className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden /></span>
        <span className="tnum text-footnote font-semibold text-ink-mute">For blogs going live {weekRange(brief.week_start)}</span>
      </span>
      {lead && <span className="mt-4 text-title-3 font-semibold text-ink">{lead}</span>}
      <span className={cx("line-clamp-3 text-callout text-ink-soft", lead ? "mt-1.5" : "mt-4")}>{brief.summary}</span>
      <span className="mt-4 inline-flex items-center gap-1 text-callout font-semibold text-ink">Read it <ArrowRight className="h-4 w-4 transition-transform duration-quick group-hover:translate-x-0.5" aria-hidden /></span>
    </Card>
  );
}

/** v6.10: what Scout left for the owner: new opportunities and suggested competitors, each a link to the Market page. */
function MarketCard({ team, failed }) {
  const comps = team?.competitors;
  const opps = team?.opportunities;
  const scout = <AgentAvatar agent={AGENT_BY_KEY["market-watch"]} size={32} />;
  if (!team && !failed) return <Card className="p-4"><Skeleton className="h-11" /></Card>;
  if (failed || comps?.failed || opps?.failed) {
    return (
      <List className="!mb-0" data-testid="today-market">
        <ListRow leading={scout} title="Market" subtitle="Couldn't check Scout's ideas right now." to="/market" testid="today-market-row" />
      </List>
    );
  }
  const fresh = opps.rows.filter((o) => o.status === "new").length;
  const proposed = comps.rows.filter((c) => c.status === "proposed").length;
  return (
    <List className="!mb-0" data-testid="today-market">
      {!fresh && !proposed ? (
        <ListRow leading={scout} title="Nothing new from Scout" subtitle="New ideas come with the Monday brief." to="/market" testid="today-market-row" />
      ) : (
        <>
          {fresh > 0 && <ListRow leading={scout} title={n(fresh, "new opportunity", "new opportunities")} subtitle="Blog topics and lead searches to use or dismiss" to="/market" testid="today-market-opps" />}
          {proposed > 0 && <ListRow leading={scout} title={n(proposed, "suggested competitor", "suggested competitors")} subtitle="Waiting for you to confirm or reject" to="/market#competitors" testid="today-market-comps" />}
        </>
      )}
    </List>
  );
}

/** v6.6: one card for the whole AI Team: the helpers' faces, what is waiting for the owner, and who needs attention. */
function TeamCard({ d, team, failed }) {
  const sum = useMemo(() => teamSummary({ ...d, team, teamFailed: failed }), [d, team, failed]);
  const words = sum.loading
    ? "Checking your helpers…"
    : [sum.waiting ? `${n(sum.waiting, "thing", "things")} waiting for you across the team` : "Nothing waiting for you",
      sum.attention.length ? `${sum.attention.join(", ")} ${sum.attention.length === 1 ? "needs" : "need"} attention` : "No problems"].join(" · ");
  return (
    <div data-testid="today-team">
      <Link to="/team" className="card card-interactive group flex items-center gap-4 p-4 lg:p-5" data-testid="today-team-row">
        <span className="min-w-0 flex-1">
          <PresenceStack size={28} className="mb-3" />
          <span className="block text-headline font-semibold text-ink">See every helper</span>
          <span className="mt-0.5 block text-footnote text-ink-mute">{words}</span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-ink-icon transition-transform duration-quick group-hover:translate-x-0.5" aria-hidden />
      </Link>
    </div>
  );
}

/* ------------------------------------------------------------------ coming up */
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
  const ok = blog?.status === "approved";
  return (
    <li className="relative">
      {!first && <span className="pointer-events-none absolute left-[76px] right-0 top-0 h-px origin-top scale-y-50 bg-[var(--hairline)]" aria-hidden />}
      <button
        type="button"
        onClick={() => navigate(blog ? `/review/${blog.id}?filter=all` : "/calendar")}
        className="flex min-h-[72px] w-full items-center gap-4 px-4 py-3 text-left transition-colors duration-100 hover:bg-[var(--hover)] active:bg-fill lg:min-h-[68px]"
        data-testid="week-row"
      >
        <span className={cx("flex h-12 w-11 shrink-0 flex-col items-center justify-center rounded-control", ok ? "bg-ok-tint text-ok" : "bg-fill text-ink")}>
          <span className={cx("text-caption font-semibold", ok ? "text-ok" : "text-ink-mute")}>{formatDate(when, { weekday: "short" })}</span>
          <span className="num -mt-0.5 text-num-m">{formatDate(when, { day: "numeric" })}</span>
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
