// Today (Studio v8): what to do now, in order, each with its reason. Three actions, what waits for a yes, decisions that
// are late, what goes out next, the two numbers that moved, and whether the automatic jobs ran. Nothing decorative; a
// missing number says so. Weekly counts, research, market and storage have their own screens now.
import { useMemo, useState } from "react";
import { AlertCircle, ArrowDownRight, ArrowRight, ArrowUpRight, Check, CheckCircle2, ChevronRight, CircleDashed, RotateCcw } from "lucide-react";
import { Link, navigate } from "../lib/router.jsx";
import { Button, Card, Chip, Skeleton, cx } from "../components/ui.jsx";
import { DateTile } from "../components/ItemBits.jsx";
import { TodaySearch } from "../components/Shell.jsx";
import { useStudio } from "../lib/studio.js";
import { change, headline, rangeWords } from "../lib/growth.js";
import { istDay, openJobs } from "../lib/lifecycle.js";
import { JOB_KIND } from "../lib/model.js";
import { notRunning, onDay, publishState, writingState } from "../lib/truth.js";
import { formatLongDay, dateOnly, greeting, formatTime, plural, todayIST } from "../lib/format.js";

const TOP = 3;
const num = (v) => (v == null ? "–" : Number(v).toLocaleString("en-IN"));

export default function Overview() {
  const s = useStudio();
  const [more, setMore] = useState(false);
  const now = new Date();
  const asked = openJobs(s.d.jobs);
  const ready = s.d.status === "ready" && !s.loading;
  const quiet = notRunning(writingState(s.d)); // a planned date is no promise while nothing writes
  const next = useMemo(() => {
    const today = todayIST();
    const posts = s.pieces.filter((p) => !p.overdue && !p.stalled && p.stage !== "live" && p.planned && istDay(p.planned) >= today)
      .map((p) => ({ key: p.key, at: p.planned, title: p.title, sub: p.stage === "scheduled" ? (new Date(p.item.scheduled_for) > now ? `Approved, planned for ${formatTime(p.item.scheduled_for)}` : `Was planned for ${formatTime(p.item.scheduled_for)}, not live yet`) : p.stage === "review" ? "Needs your yes first" : p.stage === "making" ? "Being written" : quiet ? "In the plan, but blog writing is not running" : "In the plan, not written yet", to: `/content/${p.id || p.slug}` }));
    const channels = s.packs.rows.filter((p) => p.status === "approved" && p.scheduled_for && p.scheduled_for >= today)
      .map((p) => ({ key: p.id, at: p.scheduled_for, title: s.pieces.find((x) => x.slug === p.slug)?.title || p.slug, sub: `${{ linkedin: "LinkedIn post", newsletter: "Groundwork issue", carousel: "Carousel", instagram: "Instagram post" }[p.channel]}, you post it`, to: `/content/${p.slug}` }));
    return [...posts, ...channels].sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(0, 5);
  }, [s.pieces, s.packs, quiet]);

  return (
    <div className="page -mt-11 lg:mt-0" data-testid="today-page">
      <header className="mb-6 lg:mb-8">
        <div className="flex min-h-[20px] items-center justify-between gap-2"><span className="text-footnote font-medium text-ink-mute">{formatLongDay(now)}</span><TodaySearch className="-my-3" /></div>
        <h1 className="mt-1 font-display text-display-m text-ink lg:text-display-l">{greeting(now)}</h1>
      </header>

      <section aria-labelledby="first-h" data-testid="top-actions">
        <Head id="first-h" title="Do these first" />
        {!ready ? <Skeleton className="h-[232px] rounded-card" /> : s.actions.length ? (
          <Card className="overflow-hidden">
            <ol className="divide-y divide-[var(--hairline)]">{s.actions.slice(0, more ? s.actions.length : TOP).map((a, i) => <Action key={a.key} a={a} n={i + 1} primary={i === 0} />)}</ol>
            {s.actions.length > TOP && <button type="button" aria-expanded={more} onClick={() => setMore(!more)} data-testid="more-actions" className="min-h-[44px] w-full border-t border-[var(--hairline)] px-4 text-left text-callout font-semibold text-ink-soft transition-colors hover:bg-[var(--hover)] hover:text-ink lg:px-5">{more ? "Show only the first three" : `${s.actions.length - TOP} more`}</button>}
          </Card>
        ) : (
          <Card className="flex items-center gap-4 p-5" data-testid="all-clear"><CheckCircle2 className="h-6 w-6 shrink-0 text-ok" strokeWidth={1.75} aria-hidden /><div><p className="text-headline font-semibold text-ink">Nothing needs you right now</p><p className="text-callout text-ink-mute">{s.partial ? "Nothing in the parts that loaded. Some parts did not load, so look again in a minute." : s.health.every((h) => ["ok", "idle"].includes(h.state)) ? "No late decisions, no failed step, and every job ran on time." : "No late decisions and no failed step."}</p></div></Card>
        )}
      </section>

      {ready && asked.length > 0 && <p className="mt-3 text-footnote text-ink-mute" data-testid="asked">{asked.map((j) => `${JOB_KIND[j.kind] || "A request"}: ${j.status === "running" ? "started" : "asked"} ${onDay(j.started_at || j.created_at)}, ${j.stuck ? "no end on record, it may have stopped" : j.status === "running" ? "not finished yet" : "not started yet"}.`).join(" ")}{quiet && asked.some((j) => j.kind !== "publish_now") ? " Blog writing is not running now." : ""}{asked.some((j) => j.kind === "publish_now") && notRunning(publishState(s.d)) ? " The publisher is not running now." : ""}</p>}

      <div className="mt-10 grid grid-cols-1 gap-10 lg:mt-12 lg:grid-cols-12 lg:gap-x-8 lg:gap-y-12">
        <div className="min-w-0 space-y-10 lg:col-span-7 lg:space-y-12">
          <Inbox s={s} ready={ready} />
          <section data-testid="coming-up">
            <Head title="Going out next" to="/calendar" link="Calendar" />
            {!ready ? <Skeleton className="h-40" /> : next.length ? (
              <Card className="overflow-hidden"><ol className="divide-y divide-[var(--hairline)]">{next.map((r) => (
                <li key={r.key}><Link to={r.to} className="flex min-h-[64px] items-center gap-4 px-4 py-2.5 transition-colors hover:bg-[var(--hover)]">
                  <DateTile date={String(r.at).length === 10 ? dateOnly(r.at) : r.at} />
                  <span className="min-w-0 flex-1"><span className="line-clamp-2 text-headline font-medium text-ink">{r.title}</span><span className="block truncate text-footnote text-ink-mute">{r.sub}</span></span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-ink-icon" aria-hidden /></Link></li>))}</ol></Card>
            ) : <Card className="p-5"><p className="text-headline font-semibold text-ink">Nothing is scheduled</p><p className="mt-0.5 text-callout text-ink-mute">{s.health.find((h) => h.key === "writing")?.state === "ok" ? "The next weekly run plans new posts." : "New posts are planned by the weekly run, which has not run lately."}</p></Card>}
          </section>
        </div>
        <div className="min-w-0 space-y-10 lg:col-span-5 lg:space-y-12">
          <Signals s={s} ready={ready} />
          <RunStatus s={s} ready={ready} />
        </div>
      </div>
    </div>
  );
}

function Head({ title, to, link, id }) {
  return <div className="mb-3 flex items-end justify-between gap-3"><h2 id={id} className="text-title-2 font-semibold text-ink">{title}</h2>{to && <Link to={to} className="hit inline-flex items-center gap-1 text-callout font-semibold text-ink-soft hover:text-ink">{link}<ArrowRight className="h-4 w-4" aria-hidden /></Link>}</div>;
}

function Action({ a, n, primary }) {
  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:gap-5 lg:px-5" data-testid="top-action" data-key={a.key}>
      <span className={cx("num hidden w-6 shrink-0 text-center text-num-m sm:block", a.tone === "danger" ? "text-danger" : "text-ink-mute")} aria-hidden>{n}</span>
      <span className="min-w-0 flex-1"><span className="block text-title-3 font-semibold text-ink">{a.title}</span><span className="mt-0.5 block max-w-[64ch] text-callout text-ink-soft">{a.why}{a.mins ? ` About ${plural(a.mins, "minute")}.` : ""}</span></span>
      <Button variant={primary ? "primary" : "secondary"} onClick={() => navigate(a.to)} className="w-full shrink-0 sm:w-auto sm:min-w-[104px]" aria-label={`${a.cta}: ${a.title}`}>{a.cta}</Button>
    </li>
  );
}

const SHOW = 4;
/** Everything that waits for a yes or a no: new posts, channel posts and decisions whose date has passed. */
function Inbox({ s, ready }) {
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    const late = s.overdue.map((o) => ({ key: `late:${o.key}`, to: o.to, title: o.title, sub: o.kind === "approved" ? { stale: "Written from an older version, can't go out", exists: "Already live at this address", stopped: "The publisher stopped it" }[o.check] || (o.undated ? "Approved, but it has no date" : "Approved, but it did not go out") : o.why, chip: o.failed ? ["Did not go out", "danger"] : o.today ? ["Today", "brand"] : o.undated ? ["No date", "warn"] : o.waiting ? [`Waiting ${plural(o.days, "day")}`, "neutral"] : [`${plural(o.days, "day")} late`, "warn"] }));
    const lateIds = new Set(s.overdue.map((o) => o.key));
    const review = s.pieces.filter((p) => p.stage === "review" && !lateIds.has(p.id)).map((p) => ({ key: p.key, to: `/review/${p.id}`, title: p.title, sub: p.update ? "Update of a live post" : "New post", chip: ["Ready for you", "brand"] }));
    const packs = s.packs.rows.filter((p) => p.status === "pending_review").map((p) => ({ key: p.id, to: `/content/${p.slug}`, title: s.pieces.find((x) => x.slug === p.slug)?.title || p.slug, sub: { linkedin: "LinkedIn post", newsletter: "Groundwork issue", carousel: "Carousel", instagram: "Instagram post and reel" }[p.channel], chip: ["Ready for you", "brand"] }));
    return [...late, ...review, ...packs];
  }, [s.overdue, s.pieces, s.packs]);
  return (
    <section data-testid="inbox">
      <Head title="Waiting for your decision" />
      {!ready ? <Skeleton className="h-40" /> : rows.length ? (
        <Card className="overflow-hidden"><ul className="divide-y divide-[var(--hairline)]">{rows.slice(0, all ? rows.length : SHOW).map((r) => (
          <li key={r.key}><Link to={r.to} className="flex min-h-[64px] items-center gap-4 px-4 py-3 transition-colors hover:bg-[var(--hover)] lg:px-5" data-testid="inbox-row">
            <span className="min-w-0 flex-1"><span className="line-clamp-2 text-headline font-medium text-ink">{r.title}</span><span className="block text-footnote text-ink-mute">{r.sub}</span></span>
            <Chip tone={r.chip[1]} dot size="sm">{r.chip[0]}</Chip></Link></li>))}</ul>
          {rows.length > SHOW && <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="min-h-[44px] w-full border-t border-[var(--hairline)] px-4 text-left text-callout font-semibold text-ink-soft transition-colors hover:bg-[var(--hover)] hover:text-ink lg:px-5">{all ? "Show fewer" : `Show all ${rows.length}`}</button>}</Card>
      ) : <Card className="p-5 text-callout text-ink-mute">{s.packs.failed ? "No blog waits for you." : "Nothing waits for your yes or no."}</Card>}
      {ready && s.packs.failed && <p className="mt-2 flex items-center justify-between gap-3 text-footnote text-ink-mute">Couldn't load the channel posts, so they are missing here.<Button size="sm" icon={RotateCcw} onClick={s.reload}>Try again</Button></p>}
    </section>
  );
}

/** Two traffic figures and the leads that want a next step. Search and visits are never added together. */
function Signals({ s, ready }) {
  const h = useMemo(() => headline(s.metrics), [s.metrics]);
  const pick = [[h.search[1], "Clicks from Google"], [h.visits[0], "Visits, all sources"]];
  const due = s.followups.filter((f) => f.due_on && f.due_on <= todayIST()).length;
  return (
    <section data-testid="signals">
      <Head title="Traffic and leads" to="/growth" link="Growth" />
      {!ready ? <Skeleton className="h-52" /> : (
        <Card className="overflow-hidden">
          {s.error || s.metricsFailed ? <div className="flex items-center justify-between gap-3 p-5"><p className="text-callout text-ink-mute">Couldn't load the numbers.</p><Button size="sm" icon={RotateCcw} onClick={s.reload}>Try again</Button></div> : (
            <dl className="grid grid-cols-2 divide-x divide-[var(--hairline)]">{pick.map(([m, label]) => {
              const c = change(m.p); const Arrow = c.pct > 0 ? ArrowUpRight : c.pct < 0 ? ArrowDownRight : null;
              return <div key={m.key} className="p-4 lg:p-5"><dt className="text-footnote text-ink-mute">{label}</dt><dd><span className="num mt-1 block text-num-l text-ink">{num(m.p.value)}</span><span className={cx("flex items-start gap-1 text-footnote", c.pct > 0 ? "text-ok" : "text-ink-mute")}>{Arrow && <Arrow className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />}{c.pct != null ? `${Math.abs(c.pct)}% ${c.pct >= 0 ? "up" : "down"}` : c.words}</span><span className="tnum block text-footnote text-ink-mute">{rangeWords(m.p)}</span></dd></div>;
            })}</dl>
          )}
          <Link to="/leads" className="flex min-h-[56px] items-center gap-3 border-t border-[var(--hairline)] px-4 py-3 transition-colors hover:bg-[var(--hover)] lg:px-5">
            <span className="min-w-0 flex-1"><span className="block text-headline font-medium text-ink">{s.leads ? (s.leads.new ? `${s.leads.new} leads to review` : "No new leads") : "Couldn't load leads"}</span>{s.leads && <span className="block text-footnote text-ink-mute">{s.leads.withSales} with Sales, {plural(s.leads.meetings, "meeting")} booked{due ? `, ${plural(due, "follow-up")} due` : ""}</span>}</span>
            <ChevronRight className="h-4 w-4 shrink-0 text-ink-icon" aria-hidden />
          </Link>
        </Card>
      )}
    </section>
  );
}

const RUN = { ok: [Check, "text-ok"], stale: [AlertCircle, "text-warn"], never: [CircleDashed, "text-ink-mute"], unknown: [CircleDashed, "text-ink-mute"], idle: [Check, "text-ink-mute"], failed: [AlertCircle, "text-danger"] };
function RunStatus({ s, ready }) {
  const late = s.health.filter((h) => h.state === "stale").length;
  return (
    <section data-testid="run-status">
      <Head title="Automatic jobs" to="/settings#runs" link="History" />
      {!ready ? <Skeleton className="h-52" /> : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-[var(--hairline)]">{s.health.map((h) => { const [Icon, tone] = RUN[h.state]; return (
            <li key={h.key} className="flex min-h-[48px] items-center gap-3 px-4 py-2.5 lg:px-5" data-state={h.state}><Icon className={cx("h-4 w-4 shrink-0", tone)} strokeWidth={2.2} aria-hidden /><span className="min-w-0 flex-1"><span className="block text-callout font-medium text-ink">{h.label}</span><span className="block text-caption text-ink-mute">{h.every}</span></span><span className={cx("shrink-0 text-right text-footnote", h.state === "failed" ? "font-medium text-danger" : h.state === "stale" ? "font-medium text-warn" : "text-ink-mute")}>{h.words}</span></li>); })}</ul>
          {late > 0 && <p className="border-t border-[var(--hairline)] bg-fill px-4 py-3 text-footnote text-ink-soft lg:px-5">{late === 1 ? "One job is" : `${late} jobs are`} not running. If you paused them, nothing is wrong. They restart only with your OK.</p>}
        </Card>
      )}
    </section>
  );
}
