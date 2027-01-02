// AI Team (v6.6; UI-SPEC "V6.6 AI Team"; looks: DESIGN-V7 6.3). Every AI helper working for Dhiti, what it did and what
// is waiting for the owner, from the registry in lib/agents.js and the rows already in Supabase.
//
// /team: "the team at work": the nine helpers' faces with their status dots and three figures (ran on time, open items,
// need attention or not running), then one card per helper: status, "Waiting for you: N" (links to Review, Leads, Website or
// Market), last run. /team/:key: what it does, when it runs, what it reads, facts as tiles (MEASURED / UNAVAILABLE),
// the last 10 things it did as a timeline and what it costs (UNAVAILABLE unless a run recorded a cost). Read only:
// nothing is started or sent from here.
import { useMemo } from "react";
import { Bot, ChevronLeft, ChevronRight, RotateCcw, Clock, CalendarClock, AlertTriangle } from "lucide-react";
import { useData } from "../lib/store.jsx";
import { navigate, Link } from "../lib/router.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { List, ListRow } from "../components/List.jsx";
import { AgentAvatar, StatusDot } from "../components/Agent.jsx";
import { AnimatedNumber, StatTile } from "../components/Figures.jsx";
import { Button, Chip, EmptyState, Card, Skeleton, KindChip, SectionTitle, useMedia, cx } from "../components/ui.jsx";
import { relative, formatDateTime } from "../lib/format.js";
import { AGENTS, AGENT_BY_KEY, AGENT_STATUS, agentView, useTeam } from "../lib/agents.js";

const asText = (v) => String(v);

function StateChip({ state, size = "sm" }) {
  const m = AGENT_STATUS[state] || AGENT_STATUS.unknown;
  // A calm chip: words in ink, the state in its 6 px dot (red only for a helper that really failed, 8.1).
  return <Chip size={size} tone={m.tone} quiet dot>{m.label}</Chip>;
}

/** "Waiting for you: 2 >": a neutral chip with the 6 px red dot (3.3); the link opens what waits. */
function WaitingBadge({ w, className }) {
  if (!w?.count) return null;
  return (
    <Link
      to={w.to}
      className={cx("group/w inline-flex min-h-[44px] items-center lg:min-h-[32px]", className)}
      data-testid="agent-waiting"
      aria-label={`Waiting for you: ${w.count} ${w.label}. Open`}
    >
      <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-fill pl-2.5 pr-1.5 text-footnote font-semibold text-ink transition-colors duration-quick group-hover/w:bg-fill-strong" aria-hidden>
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-ink-soft" />
        <span>Waiting for you: <span className="tnum">{w.count}</span></span>
        <ChevronRight className="h-4 w-4 text-ink-mute transition-transform duration-quick group-hover/w:translate-x-0.5" />
      </span>
    </Link>
  );
}

export default function Team({ id }) {
  const d = useData();
  const { team, failed, load } = useTeam(d.backend);
  const ctx = useMemo(() => ({ ...d, team, teamFailed: failed }), [d, team, failed]);
  if (id) return <AgentDetail key={id} agent={AGENT_BY_KEY[id]} ctx={ctx} onRetry={load} />;
  return <TeamList ctx={ctx} failed={failed} onRetry={load} />;
}

/* ------------------------------------------------------------------ the hero: the team at work */
function Figure({ value, label }) {
  return (
    <div className="min-w-0">
      {value == null ? <span className="text-headline text-ink-mute">Loading</span> : <AnimatedNumber value={value} className="num text-num-l text-ink lg:text-num-xl" />}
      <div className="mt-0.5 text-footnote font-medium text-ink-mute lg:mt-1">{label}</div>
    </div>
  );
}

function TeamHero({ views, waiting, attention }) {
  // Only a record within the helper's own rhythm counts, never a schedule (lib/truth.js).
  const loading = views.some((x) => x.v.loading);
  const onTime = views.filter((x) => x.v.onTime).length;
  return (
    <div className="card p-5 lg:glass-card lg:rounded-hero lg:p-8" data-testid="team-summary">
      <div className="flex items-center gap-6 lg:gap-8">
        {/* All nine, each with its status dot (working ones pulse). Decorative: every helper's card below says it in words. */}
        <ul className="grid shrink-0 grid-cols-3 gap-3 lg:flex" aria-hidden>
          {views.map(({ a, v }) => (
            <li key={a.key} className="group relative flex justify-center">
              <span className="max-lg:hidden"><AgentAvatar agent={a} size={56} status={v.loading ? undefined : v.state} /></span>
              <span className="lg:hidden"><AgentAvatar agent={a} size={48} status={v.loading ? undefined : v.state} /></span>
              <span className="pointer-events-none absolute left-1/2 top-full z-10 mt-2 -translate-x-1/2 whitespace-nowrap rounded-tag bg-ink px-2 py-1 text-caption font-semibold text-canvas opacity-0 transition-opacity duration-quick group-hover:opacity-100 max-lg:hidden">
                {a.nick || a.name}
              </span>
            </li>
          ))}
        </ul>
        <div className="grid min-w-0 flex-1 gap-4 lg:ml-auto lg:flex lg:flex-none lg:gap-8 lg:border-l lg:border-[var(--hairline)] lg:pl-8">
          <Figure value={loading ? null : onTime} label="Ran on time" />
          {/* Counts are ink: the red stays on the dot of a helper that really failed (8.1). */}
          <Figure value={loading ? null : waiting} label="Open items" />
          <Figure value={loading ? null : attention.length} label="Stopped or failed" />
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ the list */
function TeamList({ ctx, failed, onRetry }) {
  const views = AGENTS.map((a) => ({ a, v: agentView(a, ctx) }));
  const waiting = views.reduce((t, x) => t + (x.v.waiting?.count || 0), 0);
  const attention = views.filter((x) => x.v.state === "attention" || x.v.state === "stopped");
  const loading = ctx.status === "loading";
  return (
    <div className="page" data-testid="team-page">
      <PageHeader
        title="AI Team"
        subtitle="Every AI helper working for Dhiti, what it did and what is waiting for you."
        hero={loading ? <Skeleton className="h-52 rounded-card lg:h-36 lg:rounded-hero" /> : <TeamHero views={views} waiting={waiting} attention={attention} />}
      />

      {failed && (
        <div className="mb-6 flex items-center gap-3 rounded-card bg-warn-tint px-4 py-3 text-callout text-ink" role="status">
          <AlertTriangle className="h-5 w-5 shrink-0 text-warn" aria-hidden />
          <span className="flex-1">Couldn't load leads, website checks, market, reports and the clean-up log. Their numbers show as UNAVAILABLE.</span>
          <Button size="sm" variant="secondary" icon={RotateCcw} onClick={onRetry}>Try again</Button>
        </div>
      )}

      {/* On a phone what waits for the owner comes first, one tap each (never on top of a card). */}
      {!loading && waiting > 0 && (
        <List header="Waiting for you" className="sm:hidden" data-testid="team-waiting">
          {views.filter((x) => x.v.waiting?.count > 0).map(({ a, v }) => (
            <ListRow key={a.key} leading={<AgentAvatar agent={a} size={32} />} title={`${v.waiting.count} ${v.waiting.label}`} subtitle={a.name} to={v.waiting.to} testid="agent-waiting-row" />
          ))}
        </List>
      )}

      {loading ? (
        <div className="grid gap-3 lg:grid-cols-2 lg:gap-4 xl:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-44 rounded-card" />)}</div>
      ) : (
        <section data-testid="team-list">
          {/* What needs the owner first: needs attention, not running, waiting, working, then the rest. 9 = 3 x 3 from 1280 px; in two
              columns the odd last card spans the row, so there is no orphan. */}
          <div className="grid gap-3 lg:grid-cols-2 lg:gap-4 xl:grid-cols-3">
            {[...views].sort((x, y) => (ORDER[x.v.state] ?? 9) - (ORDER[y.v.state] ?? 9)).map(({ a, v }) => <AgentCard key={a.key} a={a} v={v} />)}
          </div>
        </section>
      )}
    </div>
  );
}

const ORDER = { attention: 0, stopped: 1, waiting: 2, setup: 3, working: 4, quiet: 5, unknown: 6, paused: 7, planned: 8 };
/** States whose note says more than the date of the last run. */
const NOTE_FIRST = ["paused", "setup", "attention", "planned", "stopped", "quiet", "unknown"];

/** One helper. A stretched link: the whole card opens the helper; the "Waiting for you" link sits above it. */
function AgentCard({ a, v }) {
  const waitingNow = v.state === "waiting" && v.waiting?.count > 0;
  const lastWords = v.loading ? "Loading…" : NOTE_FIRST.includes(v.state) && v.note ? v.note : v.last ? `${v.last.label} ${relative(v.last.at)}` : v.note || a.schedule;
  return (
    <div className="card card-interactive flex min-w-0 flex-col p-4 lg:p-5 lg:last:odd:col-span-2 xl:last:odd:col-span-1" data-testid="agent-row" data-agent={a.key} data-state={v.state}>
      <div className="flex items-start gap-3.5">
        <AgentAvatar agent={a} size={40} />
        <div className="min-w-0 flex-1 pt-0.5">
          <Link to={`/team/${a.key}`} className="block text-title-3 font-semibold text-ink after:absolute after:inset-0 after:rounded-card after:content-['']" data-testid="agent-link">
            {a.name}<span className="sr-only">: {v.loading ? "Loading" : AGENT_STATUS[v.state].label}</span>
          </Link>
          {a.nick && <div className="text-footnote text-ink-mute">{a.nick}</div>}
        </div>
        <ChevronRight className="mt-2 h-[18px] w-[18px] shrink-0 text-ink-icon" strokeWidth={2.25} aria-hidden />
      </div>
      <p className="mt-2.5 line-clamp-3 text-callout text-ink-soft lg:line-clamp-none">{a.does}</p>
      <div className="mt-auto flex flex-wrap items-center gap-x-2.5 gap-y-1.5 pt-4">
        {waitingNow ? (
          <>
            <Chip size="sm" tone="neutral" dot className="sm:hidden">Waiting for you: {v.waiting.count}</Chip>
            <WaitingBadge w={v.waiting} className="relative z-[1] max-sm:hidden" />
          </>
        ) : !v.loading && <StateChip state={v.state} />}
        <span className="tnum min-w-0 text-footnote text-ink-mute" data-testid="agent-last">{lastWords}</span>
        {v.state !== "waiting" && v.waiting?.count > 0 && (
          <>
            <span className="text-footnote font-semibold text-ink sm:hidden">· {v.waiting.count} waiting for you</span>
            <WaitingBadge w={v.waiting} className="relative z-[1] max-sm:hidden" />
          </>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ one helper */
const NUMERIC = /^[\d.,]+%?$/;
/** A fact as a tile (the one StatTile anatomy): counts in the numeral voice ("4 of 5": the 4 large), times and plans in
 *  words. A missing value says so in words, never a dash. */
function FactTile({ f }) {
  const text = f.value == null ? null : String(f.value);
  const of = text && /^([\d.,]+) of ([\d.,]+)$/.exec(text);
  const figure = text == null || NUMERIC.test(text) ? undefined : of ? (
    <span className="mt-1 block text-ink">
      <AnimatedNumber value={of[1]} format={asText} className="num text-num-l" />{" "}
      <span className="tnum ml-0.5 text-headline font-medium text-ink-mute">of {of[2]}</span>
    </span>
  ) : <span className="mt-1.5 text-title-3 font-semibold text-ink">{text}</span>;
  return <StatTile label={f.label} value={text} format={asText} figure={figure} sub={f.sub} kind={f.kind} missingText="Not recorded yet" className="min-h-32" data-kind={f.kind || undefined} />;
}

// A failed run is amber here: red on a helper page is only the "Needs attention" dot of a helper that failed (8.1).
const DOT_TONE = { danger: "bg-warn", ok: "bg-ok" };

/** What it did lately, as a timeline: a dot per thing in its tone on a hairline, newest first. */
function Activity({ v }) {
  if (v.loading) return <Card className="p-4"><Skeleton className="h-10" /></Card>;
  if (!v.activity.length) return <Card className="px-4 py-4 text-body text-ink-mute">{v.state === "unknown" ? "Nothing to show from the records Studio could load." : "Nothing on record."}</Card>;
  const last = v.activity.length - 1;
  return (
    <Card as="ol" className="overflow-hidden py-1.5">
      {v.activity.map((x, i) => {
        const body = (
          <>
            {/* the line runs from the first dot to the last */}
            <span className={cx("absolute left-6 w-px bg-[var(--hairline-strong)]", i === 0 ? "top-5" : "top-0", i === last ? "h-5" : "bottom-0", last === 0 && "hidden")} aria-hidden />
            <span className="absolute left-5 top-4 flex">
              {x.tone === "active" ? <StatusDot status="working" size={8} ring="rgb(var(--surface))" /> : <span className={cx("h-2 w-2 rounded-full", DOT_TONE[x.tone] || "bg-ink-icon")} style={{ boxShadow: "0 0 0 3px rgb(var(--surface))" }} aria-hidden />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-headline font-medium text-ink">{x.title}</span>
              {x.sub && <span className="tnum mt-0.5 block text-footnote text-ink-mute">{x.sub}</span>}
              <span className="tnum mt-0.5 block text-footnote text-ink-mute sm:hidden">{formatDateTime(x.at)}</span>
            </span>
            <span className="tnum mt-0.5 shrink-0 text-footnote text-ink-mute max-sm:hidden">{formatDateTime(x.at)}</span>
            {x.to && <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-ink-icon" strokeWidth={2.25} aria-hidden />}
          </>
        );
        const cls = "relative flex min-h-[56px] items-start gap-3 py-2.5 pl-12 pr-4";
        return (
          <li key={i}>
            {x.to
              ? <Link to={x.to} className={cx(cls, "transition-colors duration-100 hover:bg-[var(--hover)] active:bg-fill")} data-testid="agent-activity-row">{body}</Link>
              : <div className={cls} data-testid="agent-activity-row">{body}</div>}
          </li>
        );
      })}
    </Card>
  );
}

function AgentDetail({ agent, ctx, onRetry }) {
  if (!agent) {
    return (
      <div className="page page-read" data-testid="team-page">
        <Back />
        <Card><EmptyState icon={Bot} title="This helper isn't here" action={<Button variant="secondary" onClick={() => navigate("/team")}>Back to AI Team</Button>}>It may have been renamed.</EmptyState></Card>
      </div>
    );
  }
  const v = agentView(agent, ctx);
  const unavailable = v.facts.some((f) => f.kind === "unavailable");
  // From 1280 px the page gets a right rail (the facts and the cost), like Lead detail; below it, one column.
  const wide = useMedia("(min-width: 1280px)");
  const facts = v.loading ? <Skeleton className="mb-10 h-32 rounded-card" /> : v.facts.length > 0 && (
    <section className={SECTION} data-testid="agent-facts">
      <SectionTitle>Now</SectionTitle>
      <div className={cx("grid grid-cols-2 gap-3", !wide && v.facts.length % 2 && "sm:grid-cols-3")}>
        {v.facts.map((f) => <FactTile key={f.label} f={f} />)}
      </div>
      {unavailable && (
        <p className="mt-2 px-4 text-footnote text-ink-mute">
          <button type="button" onClick={onRetry} className="hit font-semibold text-ink underline underline-offset-2">Try loading again</button>
        </p>
      )}
    </section>
  );
  const cost = (
    <section className={SECTION}>
      <SectionTitle>What it costs</SectionTitle>
      <List footer={v.cost.note} className="!mb-0" data-testid="agent-cost">
        {v.cost.rows.length ? v.cost.rows.map((r) => (
          <ListRow key={r.label} title={r.label} accessory={<span className="flex shrink-0 items-center gap-2"><span className="tnum text-body text-ink-mute">{r.value}</span><KindChip kind="measured" /></span>} />
        )) : <ListRow title="Cost" subtitle="Not recorded yet" accessory={<KindChip kind="unavailable" />} />}
      </List>
    </section>
  );
  return (
    <div className="page page-read" data-testid="team-page" data-agent={agent.key}>
      <Back />
      <header className="mb-6 flex items-start gap-4 lg:mb-8 lg:gap-5">
        <AgentAvatar agent={agent} size={64} className="mt-1" />
        <div className="min-w-0 flex-1">
          {agent.module && <div className="eyebrow-caps mb-1.5">{agent.module}</div>}
          <h1 className="break-words font-display text-display-m text-ink" data-testid="agent-name">{agent.name}</h1>
          {agent.subtitle && <div className="mt-1 text-callout text-ink-mute">{agent.subtitle}</div>}
          <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="agent-state">{v.loading ? <span className="text-footnote text-ink-mute">Loading</span> : <StateChip state={v.state} size="md" />}</div>
        </div>
      </header>
      <div className="read-grid">
        <div className="min-w-0">
          <p className="mb-6 text-body text-ink-soft lg:mb-8">{agent.does}</p>
          {v.note && (
            <p className={cx("mb-8 rounded-card px-4 py-3 text-callout text-ink", v.state === "attention" ? "bg-danger-tint" : v.state === "stopped" ? "bg-warn-tint" : "bg-fill")} data-testid="agent-note">
              {/* The note says where to fix it, so it is the way there (never a dead end). */}
              {v.noteTo ? <Link to={v.noteTo} className="hit underline decoration-1 underline-offset-2">{v.note}</Link> : v.note}
            </p>
          )}

          {v.waiting?.count > 0 && (
            <List>
              <ListRow
                leading={<AgentAvatar agent={agent} size={32} />}
                title={<span className="font-semibold">Waiting for you: {v.waiting.count}</span>}
                subtitle={`${v.waiting.count} ${v.waiting.label}`}
                to={v.waiting.to}
                testid="agent-waiting-row"
              />
            </List>
          )}

          {!wide && facts}

          <section className={SECTION}>
            <SectionTitle>How it works</SectionTitle>
            <List className="!mb-0">
              <ListRow icon={CalendarClock} tile="gray" title="When it is meant to run" subtitle={agent.schedule} />
              {v.last && <ListRow icon={Clock} tile="gray" title={v.last.label} subtitle={formatDateTime(v.last.at)} detail={relative(v.last.at)} />}
            </List>
            {agent.reads.length > 0 && (
              <details className="group mt-2 px-4 text-footnote text-ink-mute">
                <summary className="hit inline-flex cursor-pointer list-none items-center gap-1 rounded-tag py-1 font-semibold text-ink-soft hover:text-ink">
                  <ChevronRight className="h-4 w-4 transition-transform duration-quick group-open:rotate-90" aria-hidden /> Details
                </summary>
                <p className="mt-1">What it reads to show this page: {agent.reads.join(" · ")}</p>
              </details>
            )}
          </section>

          {agent.status !== "planned" && (
            <section className={SECTION} data-testid="agent-activity">
              <SectionTitle>What it did lately</SectionTitle>
              <Activity v={v} />
              {v.activity.length > 0 && <p className="mt-2 px-4 text-footnote text-ink-mute">The last 10 things, newest first.</p>}
            </section>
          )}

          {!wide && cost}
        </div>
        {wide && <aside className="read-rail">{facts}{cost}</aside>}
      </div>
    </div>
  );
}
// Sections on a detail page: 40 px apart on a phone, 56 px on a desktop (one rhythm with Today and Lead detail).
const SECTION = "mb-10 lg:mb-14";

function Back() {
  return (
    <button type="button" onClick={() => navigate("/team")} className="-ml-2 mb-4 flex h-11 items-center gap-0.5 rounded-control pr-3 text-body font-medium text-ink-soft hover:text-ink active:opacity-60" data-testid="team-back">
      <ChevronLeft className="h-7 w-7" strokeWidth={2} aria-hidden /> AI Team
    </button>
  );
}
