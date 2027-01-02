// Content (Studio v8): every idea, draft, update and live post as one list on one path, idea to improve. It replaces
// looking in Research, Calendar, Review and Live for the same post. /content is the list; /content/:id (an item, a topic
// or an article's address) is one piece: where it stands, what to do next, its channel posts and its numbers.
import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, CalendarClock, ChevronLeft, FileText, Play, Search, Undo2, X } from "lucide-react";
import { Link, navigate, useLocation } from "../lib/router.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { Button, Card, Chip, EmptyState, SectionTitle, Segmented, Skeleton, cx } from "../components/ui.jsx";
import { Confirm, Sheet } from "../components/Sheet.jsx";
import { PublishTimePicker } from "../components/PublishTimePicker.jsx";
import { Channels, ChannelDots } from "../components/Channels.jsx";
import { useStudio } from "../lib/studio.js";
import { notRunning, onDay, publishState, writingState } from "../lib/truth.js";
import { coverage, STAGES, daysSince, filterPieces, openJobs, publishCheck, skippedIdeas, stageCounts, stepsOf, topicOf } from "../lib/lifecycle.js";
import { articleMetrics } from "../lib/growth.js";
import { ARTICLES, ARTICLES_AT, PLAN, SERVICE_NAMES, articleBySlug, liveUrl } from "../lib/articles.js";
import { defaultBlogSlot } from "../lib/slots.js";
import { formatDate, dateOnly, formatDateTime, fromISTInput, plural, toISTInput } from "../lib/format.js";

const STAGE_CHIP = { idea: ["Idea", "neutral"], making: ["In progress", "active"], review: ["For you", "brand"], scheduled: ["Scheduled", "ok"], live: ["Live", "info"] };
const day = (v, o = { day: "numeric", month: "short", year: "numeric" }) => (v ? formatDate(String(v).length === 10 ? dateOnly(v) : v, o) : "");
const num = (v) => (v == null ? "–" : Number(v).toLocaleString("en-IN"));

export default function Content({ id }) {
  const s = useStudio();
  return id ? <Detail id={id} s={s} key={id} /> : <ListView s={s} />;
}

/* ------------------------------------------------------------------ list */
const PAGE = 30;
function ListView({ s }) {
  const { search } = useLocation();
  const stage = STAGES.some((x) => x.value === search.get("stage")) ? search.get("stage") : "all";
  const topic = search.get("topic") || "all";
  const packs = search.get("pack") === "review";
  const [q, setQ] = useState(search.get("q") || "");
  const [shown, setShown] = useState(PAGE);
  const set = (patch) => {
    const n = new URLSearchParams(search);
    for (const [k, v] of Object.entries(patch)) (v && v !== "all" ? n.set(k, v) : n.delete(k));
    const str = n.toString();
    navigate(`/content${str ? `?${str}` : ""}`, { replace: true });
  };
  useEffect(() => { setShown(PAGE); }, [stage, topic, q, packs]);
  const topics = useMemo(() => [...new Set(s.pieces.map(topicOf).filter(Boolean))].sort(), [s.pieces]);
  const packsOf = useMemo(() => { const m = new Map(); for (const p of s.packs.rows) if (p.status !== "cancelled") m.set(p.slug, [...(m.get(p.slug) || []), p]); return m; }, [s.packs]);
  const base = useMemo(() => s.pieces.filter((p) => !packs || (packsOf.get(p.slug) || []).some((x) => x.status === "pending_review")), [s.pieces, packs, packsOf]);
  const rows = useMemo(() => filterPieces(base, { stage, q, topic }), [base, stage, q, topic]);
  const ordered = stage === "idea" ? [...rows].sort((a, b) => String(a.planned || "9").localeCompare(String(b.planned || "9"))) : rows; // ideas: the next one first
  const counts = useMemo(() => stageCounts(filterPieces(base, { q, topic })), [base, q, topic]);
  const numbers = useMemo(() => new Map(s.pieces.filter((p) => p.stage === "live").map((p) => [p.slug, articleMetrics(s.metrics, p.slug)])), [s.pieces, s.metrics]);
  const filtered = q || topic !== "all" || packs;
  return (
    <div className="page" data-testid="content-page">
      <PageHeader title="Content" subtitle="Every post on one path, from idea to results." />
      <div className="edge-fade no-scrollbar -mx-4 mb-4 overflow-x-auto px-4 md:mx-0 md:px-0">
        <Segmented variant="tabs" label="Stage" layoutId="stage" className="min-w-full" value={stage} onChange={(v) => set({ stage: v })}
          options={STAGES.map((x) => ({ value: x.value, label: x.label, count: s.d.status === "ready" ? counts[x.value] : null }))} />
      </div>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <label className="relative block flex-1">
          <span className="sr-only">Search content</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink-icon" aria-hidden />
          <input type="search" className="search-field" placeholder="Search title, keyword or topic" value={q} onChange={(e) => setQ(e.target.value)} data-testid="content-search" />
        </label>
        <label className="sm:w-60"><span className="sr-only">Topic</span>
          <select className="input h-11 !py-0 lg:h-10" value={topic} onChange={(e) => set({ topic: e.target.value })}>
            <option value="all">All topics</option>{topics.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
      </div>
      {stage === "idea" && !filtered && PLAN.capabilities.length > 0 && <Coverage pieces={s.pieces} />}
      {packs && <button type="button" onClick={() => set({ pack: null })} className="mb-4 inline-flex h-9 items-center gap-1.5 rounded-full bg-fill pl-3.5 pr-2.5 text-footnote font-semibold text-ink">Channel posts to approve <X className="h-3.5 w-3.5" aria-label="Remove filter" /></button>}
      {s.d.status === "loading" ? <div className="space-y-2">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-[68px]" />)}</div>
        : !rows.length ? (
          <Card><EmptyState icon={FileText} title={filtered ? "Nothing matches" : "Nothing here"} action={filtered && <Button onClick={() => { setQ(""); set({ topic: null, pack: null }); }}>Clear filters</Button>}>{filtered ? "Try another word or topic." : stage === "review" ? "Nothing waits for you right now." : "This stage is empty."}</EmptyState></Card>
        ) : (
          <Card className="overflow-hidden" data-testid="content-list">
            <ul className="divide-y divide-[var(--hairline)]">
              {ordered.slice(0, shown).map((p) => <Row key={p.key} p={p} m={numbers.get(p.slug)} packs={packsOf.get(p.slug) || []} improve={stage === "improve"} />)}
            </ul>
          </Card>
        )}
      {rows.length > shown && <div className="mt-4 text-center"><Button onClick={() => setShown((n) => n + PAGE)}>Show {Math.min(PAGE, rows.length - shown)} more</Button></div>}
      {stage === "idea" && (!filtered || search.get("ask") === "blogs") && <AskForBlogs s={s} open={search.get("ask") === "blogs"} setOpen={(v) => set({ ask: v ? "blogs" : null })} />}
      {stage === "idea" && !filtered && <SkippedIdeas s={s} />}
      <p className="mt-4 text-footnote text-ink-mute">Live posts come from the website files as of {day(ARTICLES_AT)}, when this Studio was built. Search numbers are for 7 days and show a dash when Google has none for a post.</p>
    </div>
  );
}

/** Asks for the weekly writing run, always with a second yes. It says so when nothing would pick the request up. */
function AskForBlogs({ s, open, setOpen }) {
  if (s.d.status !== "ready") return null;
  const waiting = openJobs(s.d.jobs).find((j) => j.kind === "run_weekly" && !j.stuck);
  const writing = writingState(s.d);
  return (
    <div className="mt-6" data-testid="ask-blogs">
      {waiting ? <p className="text-callout text-ink-mute">New blogs were asked for {onDay(waiting.created_at)}. {waiting.status === "running" ? "Studio is writing them." : "The request is waiting."}</p>
        : <Button icon={Play} onClick={() => setOpen(true)}>Ask for this week's blogs</Button>}
      <Confirm open={open && !waiting} onClose={() => setOpen(false)} title="Ask for this week's blogs?" confirmLabel="Ask for them" onConfirm={() => s.d.actions.runWeekly()}
        description={notRunning(writing) ? `Blog writing is not running now${writing.at ? `, last run ${onDay(writing.at)}` : ""}. The request would only wait until it runs again. Nothing goes live without your yes.` : "Studio writes them in its next writing run. Each one comes to Review, and nothing goes live without your yes."} />
    </div>
  );
}

/** Ideas the owner skipped, with the way back. */
function SkippedIdeas({ s }) {
  const rows = skippedIdeas(s.d.topics, s.d.items);
  if (!rows.length) return null;
  return (
    <details className="mt-6" data-testid="skipped-ideas">
      <summary className="flex min-h-[44px] cursor-pointer items-center text-callout font-semibold text-ink-soft hover:text-ink">{plural(rows.length, "skipped idea")}</summary>
      <Card className="mt-2 overflow-hidden"><ul className="divide-y divide-[var(--hairline)]">{rows.map((t) => (
        <li key={t.id} className="flex min-h-[60px] items-center gap-4 px-4 py-2.5 lg:px-5"><span className="min-w-0 flex-1 text-callout text-ink">{t.title}</span><Button size="sm" icon={Undo2} onClick={() => s.d.actions.restoreTopic(t)}>Bring it back</Button></li>))}</ul></Card>
    </details>
  );
}

/** The one chip of a piece. A date only counts as "Scheduled" when nothing would stop it on that day. */
function chipOf(p) {
  if (p.item?.status === "approved" && (p.item.error || ["stale", "exists"].includes(publishCheck(p.item, ARTICLES, ARTICLES_AT).state))) return ["Can't go live", "warn"];
  return p.overdue ? ["Past its date", "warn"] : p.undated ? ["No date", "warn"] : p.failed ? ["Failed", "danger"] : p.stalled ? ["Not finished", "warn"] : STAGE_CHIP[p.stage];
}

function Row({ p, m, packs, improve }) {
  const [label, tone] = chipOf(p);
  const sub = improve && p.improve ? p.improve.words : [p.update && p.stage !== "live" && "Update", topicOf(p), p.stage === "live" ? [p.date ? `Went live ${day(p.date)}` : "Go-live date not on record", p.updated && `updated ${day(p.updated)}`].filter(Boolean).join(", ") : p.planned ? `Planned ${day(p.planned, { day: "numeric", month: "short" })}` : "No date yet"].filter(Boolean).join(" · ");
  return (
    <li>
      <Link to={`/content/${p.id || p.slug}`} className="flex min-h-[64px] items-center gap-4 px-4 py-3 transition-colors duration-100 hover:bg-[var(--hover)] active:bg-fill lg:px-5" data-testid="content-row" data-stage={p.stage}>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-headline font-medium text-ink">{p.title}</span>
          <span className="mt-0.5 flex min-w-0 items-center gap-2.5 text-footnote text-ink-mute"><span className="truncate">{sub}</span><ChannelDots posts={packs} /></span>
        </span>
        {p.stage === "live" && <span className="hidden w-40 shrink-0 justify-end gap-5 text-right md:flex">
          <span><span className="tnum block text-callout font-medium text-ink">{num(m?.page?.impressions)}</span><span className="text-caption text-ink-mute">shown</span></span>
          <span><span className="tnum block text-callout font-medium text-ink">{num(m?.page?.clicks)}</span><span className="text-caption text-ink-mute">clicks</span></span>
        </span>}
        <Chip tone={tone} quiet={tone !== "warn" && tone !== "danger"} dot size="sm">{label}</Chip>
      </Link>
    </li>
  );
}

/* ------------------------------------------------------------------ one piece */
function Detail({ id, s }) {
  const piece = s.pieces.find((p) => p.id === id) || s.pieces.find((p) => p.stage === "live" && p.slug === id) || s.pieces.find((p) => p.slug === id);
  const back = <Link to="/content" className="hit mb-3 inline-flex items-center gap-1 text-callout font-semibold text-ink-soft hover:text-ink"><ChevronLeft className="h-4 w-4" aria-hidden />Content</Link>;
  if (!piece) {
    return <div className="page">{back}{s.loading ? <Skeleton className="h-64" /> : <Card><EmptyState icon={FileText} title="This post isn't here" action={<Button onClick={() => navigate("/content")}>All content</Button>}>It may have been turned down or renamed.</EmptyState></Card>}</div>;
  }
  const topic = piece.topic || s.d.topicById?.get(piece.item?.topic_id);
  const packs = s.packs.rows.filter((p) => p.slug === piece.slug && p.status !== "cancelled");
  const m = piece.stage === "live" ? articleMetrics(s.metrics, piece.slug) : null;
  const a = piece.article;
  const [label, tone] = chipOf(piece);
  const steps = stepsOf(piece, { topic, metrics: m, packs, metricsFailed: s.metricsFailed });
  return (
    <div className="page" data-testid="content-detail" data-stage={piece.stage}>
      {back}
      <header className="mb-8 max-w-[760px]">
        <div className="mb-2 flex flex-wrap items-center gap-2"><Chip tone={tone} dot>{label}</Chip>{piece.update && <Chip>Update of a live post</Chip>}<span className="text-footnote text-ink-mute">{topicOf(piece)}</span></div>
        <h1 className="font-display text-display-m text-ink">{piece.title}</h1>
      </header>
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-10">
          <NextStep piece={piece} s={s} />
          {(piece.stage === "live" || packs.length > 0) && (
            <section id="channels"><SectionTitle>Channels</SectionTitle><Channels slug={piece.slug} sourceSha={a?.sha256} packs={s.packs} events={s.packEvents} reload={s.reload} /></section>
          )}
          {piece.plan && <PlanBrief x={piece.plan} />}
          {m && <Numbers m={m} failed={s.metricsFailed} />}
        </div>
        <aside className="min-w-0 space-y-10">
          <section><SectionTitle>Path</SectionTitle><Steps steps={steps} /></section>
          {a && <Facts a={a} />}
          {piece.plan && <PlanFacts x={piece.plan} />}
        </aside>
      </div>
    </div>
  );
}

function NextStep({ piece, s }) {
  const { item } = piece;
  const [when, setWhen] = useState(null);
  const [busy, setBusy] = useState(false);
  const check = item?.status === "approved" ? publishCheck(item, ARTICLES, ARTICLES_AT) : null;
  const blocked = check && ["stale", "exists"].includes(check.state);
  const held = item?.status === "approved" ? item.error : null; // the publisher stopped it and said why
  const settings = s.d.settings;
  const openPicker = () => setWhen(toISTInput(defaultBlogSlot(item, s.d.topicById?.get(item.topic_id), { items: s.d.items, settings })));
  const save = async () => { setBusy(true); try { await s.d.actions.reschedule(item, fromISTInput(when)); setWhen(null); } finally { setBusy(false); } };
  let title; let words; let buttons;
  if (held || (blocked && !piece.overdue)) {
    title = held ? "Approved, but the publisher stopped it" : "Approved, but it can't go live"; words = held ? `${held.replace(/[.\s]*$/, "")}. It stops again each time until this is fixed, so a new date does not help. Take it back and ask for the fix.` : `${check.words} Take it back. Studio can write it again from today's version.`;
    buttons = <><Button variant="primary" icon={Undo2} onClick={() => s.d.actions.unapprove(item)} data-testid="take-back">Take it back to Review</Button><Button variant="plain" onClick={() => navigate(`/review/${item.id}?filter=all`)}>Read it</Button></>;
  } else if (piece.undated) {
    title = "Approved, but it has no date"; words = "Without a date the publisher takes it the first time it runs. Give it a day, or take it back.";
    buttons = <><Button variant="primary" icon={CalendarClock} onClick={openPicker} data-testid="give-date">Give it a date</Button><Button icon={Undo2} onClick={() => s.d.actions.unapprove(item)}>Take it back to Review</Button></>;
  } else if (piece.overdue) {
    title = `Approved, but ${plural(daysSince(item.scheduled_for), "day")} past its date`;
    words = `${check.words} ${check.state === "clear" ? "Give it a new date, or take it back if you changed your mind." : "Take it back. Studio can write it again from today's version."}`;
    buttons = <>{!blocked && <Button variant="primary" icon={CalendarClock} onClick={openPicker} data-testid="give-date">Give it a new date</Button>}<Button variant={blocked ? "primary" : "secondary"} icon={Undo2} onClick={() => s.d.actions.unapprove(item)} data-testid="take-back">Take it back to Review</Button><Button variant="plain" onClick={() => navigate(`/review/${item.id}?filter=all`)}>Read it</Button></>;
  } else if (piece.stage === "review") {
    title = "Waits for your yes or no"; words = "Read it once in full. Sources and the quality score are next to the text."; buttons = <Button variant="primary" onClick={() => navigate(`/review/${item.id}`)}>Read and decide</Button>;
  } else if (piece.stage === "scheduled") {
    const pub = publishState(s.d);
    title = `${new Date(item.scheduled_for) > new Date() ? "Planned for" : "Was planned for"} ${formatDateTime(item.scheduled_for)}`; words = `${check.words} ${pub.state === "ok" || (pub.state === "idle" && !pub.due) ? "The publisher puts it live when its time comes." : `Publisher: ${pub.words}`}`; buttons = <><Button icon={CalendarClock} onClick={openPicker}>Change the date</Button><Button variant="plain" onClick={() => navigate(`/review/${item.id}?filter=all`)}>Read it</Button></>;
  } else if (piece.stage === "making") {
    title = piece.failed ? "It couldn't be made" : item?.status === "changes_requested" ? "Sent back with your note" : piece.stalled ? "Started, but not finished" : "Being written"; words = piece.stalled ? "The run that was writing it ended before it was done. The next writing run can pick it up again." : piece.failed ? item?.error || "The run stopped. Open it to try again." : item?.feedback || "It comes to Review when it is ready."; buttons = item && <Button onClick={() => navigate(`/review/${item.id}?filter=all`)}>Open</Button>;
  } else if (piece.stage === "idea") {
    title = piece.plan ? "In the plan, not written yet" : "An idea, not written yet"; words = piece.plan ? piece.plan.problem : piece.topic?.rationale || (notRunning(writingState(s.d)) ? "Blog writing is not running now." : "It is written in the weekly run."); buttons = piece.topic && <Button variant="plain" onClick={() => s.d.actions.skipTopic(piece.topic)}>Skip this idea</Button>;
  } else {
    title = piece.improve ? piece.improve.words.replace(` of “${piece.title}”`, "").replace(`“${piece.title}”`, "this post") : s.metricsFailed ? "Live" : "Live, nothing flagged"; words = !piece.improve && s.metricsFailed ? "Couldn't load the numbers, so nothing was checked." : piece.improve ? "Studio drafts the change on a branch. You approve it before it goes live." : "Studio checks it again with every new batch of numbers."; 
    buttons = <><a href={liveUrl(piece.slug)} target="_blank" rel="noopener noreferrer" className="btn-secondary inline-flex h-11 items-center gap-2 rounded-control px-4 text-callout font-semibold lg:h-10">Open the live page <ArrowUpRight className="h-4 w-4" aria-hidden /></a>{piece.improve && piece.improve.key !== "editorial" && <Button variant="plain" onClick={() => navigate("/growth")}>See the evidence</Button>}</>;
  }
  return (
    <section className={cx("card p-5 lg:p-6", piece.overdue && "shadow-[0_0_0_1px_rgb(var(--warn)/0.5)]")} data-testid="next-step">
      <h2 className="text-title-2 font-semibold text-ink">{title}</h2>
      <p className="mt-1.5 max-w-[62ch] text-body text-ink-soft">{words}</p>
      {buttons && <div className="mt-5 flex flex-wrap gap-2">{buttons}</div>}
      <Sheet open={!!when} onClose={() => setWhen(null)} title="When should it go live?" description="It goes out on that day only while publishing is switched on." width={460}
        footer={<Button variant="primary" loading={busy} onClick={save} data-testid="save-date">Save the date</Button>}>
        {when && <PublishTimePicker value={when} onChange={setWhen} publishDays={settings.publish_days || []} />}
      </Sheet>
    </section>
  );
}

const DOT = { done: "bg-ink", now: "bg-surface shadow-[inset_0_0_0_2px_rgb(var(--ink))]", todo: "bg-fill-strong", unknown: "bg-surface shadow-[inset_0_0_0_1px_rgb(var(--ink-mute))]" };
const SAY = { done: "done", now: "now", todo: "not yet", unknown: "not recorded" };
function Steps({ steps: all }) {
  // A post that went live outside Studio has no record of its early steps: say that once, not seven times.
  const k = all.findIndex((x) => x.state !== "unknown");
  const steps = k > 2 ? [{ key: "before", label: "Idea to approval", state: "unknown", note: "Published outside Studio, so these steps were not recorded here." }, ...all.slice(k)] : all;
  return (
    <ol className="card p-4" data-testid="steps">
      {steps.map((x, i) => (
        <li key={x.key} className="relative flex gap-3 pb-3.5 last:pb-0" data-state={x.state}>
          {i < steps.length - 1 && <span className="absolute bottom-0 left-[5px] top-4 w-px bg-[var(--separator)]" aria-hidden />}
          <span className={cx("relative mt-[5px] h-[11px] w-[11px] shrink-0 rounded-full", DOT[x.state])} aria-hidden />
          <span className="min-w-0"><span className={cx("block text-callout", x.state === "now" ? "font-semibold text-ink" : x.state === "done" ? "font-medium text-ink" : "text-ink-mute")}>{x.label}<span className="sr-only">, {SAY[x.state]}</span></span><span className="block text-footnote text-ink-mute">{x.note}</span></span>
        </li>
      ))}
    </ol>
  );
}

function Numbers({ m, failed }) {
  const cell = (label, v, hint) => <div className="min-w-0 px-4 py-4"><dt className="text-footnote text-ink-mute">{label}</dt><dd className="mt-1"><span className="num text-num-m text-ink">{v}</span><span className="block text-caption text-ink-mute">{hint}</span></dd></div>;
  const g = m.page; const l = m.landing;
  return (
    <section data-testid="piece-numbers">
      <SectionTitle>Numbers</SectionTitle>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card className="overflow-hidden"><div className="px-4 pt-4 text-headline font-semibold text-ink">Google Search</div>
          {g ? <><dl className="grid grid-cols-3">{cell("Shown", num(g.impressions), g.prev ? `${num(g.prev.impressions)} the week before` : "No earlier week")}{cell("Clicks", num(g.clicks), g.prev ? `${num(g.prev.clicks)} before` : "")}{cell("Position", g.position?.toFixed(1) ?? "–", "average")}</dl><p className="px-4 pb-4 text-footnote text-ink-mute">7 days to {day(g.day)}, Search Console</p></>
            : <p className="p-4 text-callout text-ink-mute">{failed ? "Couldn't load search numbers." : "Google has not reported this post in the last data we have. That means missing, not zero."}</p>}</Card>
        <Card className="overflow-hidden"><div className="px-4 pt-4 text-headline font-semibold text-ink">Visits that started here</div>
          {l ? <><dl className="grid grid-cols-3">{cell("Sessions", num(l.sessions), "all sources")}{cell("Engaged", num(l.engaged), "stayed or acted")}{cell("Key events", num(l.key_events), "marked in GA4")}</dl><p className="px-4 pb-4 text-footnote text-ink-mute">7 days to {day(l.day)}, Google Analytics</p></>
            : <p className="p-4 text-callout text-ink-mute">{failed ? "Couldn't load visit numbers." : "Not among the top landing pages in the last data we have."}</p>}</Card>
      </div>
    </section>
  );
}

const CHANNEL_NAMES = { linkedin: "LinkedIn", newsletter: "Groundwork", carousel: "Carousel", instagram: "Instagram", video: "Video" };
const capName = (key) => PLAN.capabilities.find((c) => c.key === key)?.name || key;
/** What the writer starts from. Sources are candidates until someone has opened them. */
function PlanBrief({ x }) {
  return (
    <section data-testid="plan-brief"><SectionTitle>Brief</SectionTitle>
      <Card className="divide-y divide-[var(--hairline)]">{[["For", x.buyer], ["What is new in it", x.new_here], ["Closest live post", `${articleBySlug.get(x.nearest.slug)?.title || x.nearest.slug}. ${x.nearest.why}`], ["Check before writing", x.check_first], ["Your yes first", x.ask_owner]].filter(([, v]) => v).map(([k, v]) => <div key={k} className="px-5 py-3.5"><h3 className="text-footnote font-semibold text-ink-mute">{k}</h3><p className="mt-0.5 max-w-[68ch] text-callout text-ink first-letter:uppercase">{v}</p></div>)}
        <div className="px-5 py-3.5"><h3 className="text-footnote font-semibold text-ink-mute">Sources to open and check</h3><ul className="mt-1 space-y-1">{x.sources.map((u) => <li key={u}><a href={u} target="_blank" rel="noopener noreferrer" className="break-all text-callout text-ink underline underline-offset-2">{u.replace(/^https?:\/\/(www\.)?/, "")}</a></li>)}</ul></div></Card>
    </section>
  );
}
function PlanFacts({ x }) {
  const rows = [["Kind of work", capName(x.capability)], ["Search phrase", x.keyword], ["Search volume", "Not known"], ["Reader wants", x.intent], ["Supports", SERVICE_NAMES[x.service_link.split("/")[2]]], ["Then goes to", x.channels.map((c) => CHANNEL_NAMES[c] || c).join(", ")]];
  return <section><SectionTitle>About this post</SectionTitle><dl className="card divide-y divide-[var(--hairline)]">{rows.map(([k, v]) => <div key={k} className="flex items-baseline justify-between gap-4 px-4 py-2.5"><dt className="shrink-0 text-footnote text-ink-mute">{k}</dt><dd className="text-right text-callout text-ink first-letter:uppercase">{v}</dd></div>)}</dl></section>;
}
/** Posts per kind of work, so the plan fills the gaps and not the favourites. */
function Coverage({ pieces }) {
  const rows = coverage({ capabilities: PLAN.capabilities, articles: ARTICLES, pieces });
  return (
    <section className="mb-6" data-testid="coverage"><SectionTitle>What we write about</SectionTitle>
      <Card className="overflow-x-auto"><table className="w-full text-left text-callout"><thead><tr className="text-footnote text-ink-mute"><th className="px-4 py-2.5 font-medium lg:px-5">Kind of work</th><th className="px-3 py-2.5 text-right font-medium">Live</th><th className="px-3 py-2.5 text-right font-medium">Planned</th><th className="px-4 py-2.5 font-medium max-md:hidden lg:px-5">Next</th></tr></thead>
        <tbody>{rows.map((c) => <tr key={c.key} className="border-t border-[var(--hairline)]"><td className="px-4 py-2.5 font-medium text-ink lg:px-5">{c.name}</td><td className="tnum px-3 py-2.5 text-right text-ink">{c.live}</td><td className="tnum px-3 py-2.5 text-right text-ink">{c.ahead}</td><td className="px-4 py-2.5 text-ink-mute max-md:hidden lg:px-5">{c.next ? <Link to={`/content/${c.next.slug}`} className="hover:text-ink">{day(c.next.planned, { day: "numeric", month: "short" })}, {c.next.title}</Link> : "–"}</td></tr>)}</tbody></table></Card>
    </section>
  );
}

function Facts({ a }) {
  const x = a.map || {};
  const rows = [["Search phrase", x.keyword], ["Reader wants", x.intent], ["Stage", x.stage], ["Written for", x.audience], ["Supports", SERVICE_NAMES[x.service] || (x.service === "none" ? "No service, by choice" : null)],
    ["Length", `${a.words.toLocaleString("en-IN")} words`], ["Sources", `${a.sources} linked`], ["Links in", a.inbound ? `${plural(a.inbound, "post")} link here` : "No post links here"], ["First went live", day(a.date)], ["Last updated", a.updated && a.updated > a.date ? day(a.updated) : null]].filter(([, v]) => v);
  const over = (x.overlaps || []).filter((o) => articleBySlug.has(o));
  return (
    <section><SectionTitle>About this post</SectionTitle>
      <dl className="card divide-y divide-[var(--hairline)]">{rows.map(([k, v]) => <div key={k} className="flex items-baseline justify-between gap-4 px-4 py-2.5"><dt className="shrink-0 text-footnote text-ink-mute">{k}</dt><dd className="text-right text-callout text-ink first-letter:uppercase">{v}</dd></div>)}</dl>
      {over.length > 0 && <p className="mt-3 text-footnote text-ink-mute">Close in topic to {over.map((o, i) => <span key={o}>{i ? " and " : ""}<Link to={`/content/${o}`} className="font-semibold text-ink underline underline-offset-2">{articleBySlug.get(o).title}</Link></span>)}. Keep their search phrases apart.</p>}
    </section>
  );
}
