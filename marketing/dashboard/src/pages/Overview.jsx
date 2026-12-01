import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight, Telescope, Mic, CheckCircle2, CalendarClock, AlertCircle, Images, Linkedin, FileText, ChevronRight, Lightbulb,
  BookOpenText, HardDrive, Play,
} from "lucide-react";
import { StorageMeter, Scorecard, weekWords } from "../components/Health.jsx";
import { storageState } from "../lib/learning.js";
import { useData } from "../lib/store.jsx";
import { navigate, Link } from "../lib/router.jsx";
import { Button, Card, Chip, StatusChip, Skeleton, EmptyState, cx } from "../components/ui.jsx";
import { Confirm } from "../components/Sheet.jsx";
import { ITEM_STATUS, TYPE_META, voiceoverState } from "../lib/model.js";
import { greeting, formatLongDay, formatDate, formatTime, dateOnly, addDays, todayIST, weekStartIST, weekRange } from "../lib/format.js";
import { spring } from "../lib/motion.js";

const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;

/** "Monday's blog goes live at 10:00 am." */
function nextWords(item) {
  if (!item) return "New blogs arrive on Monday morning.";
  return `Next: ${formatDate(item.scheduled_for, { weekday: "long" })}'s blog goes live at ${formatTime(item.scheduled_for)}.`;
}

/**
 * The needs-you rows (UI-SPEC E.2), in a fixed order. Only non-zero groups. The numbered rows add up exactly to the
 * headline (the one needs-you number). Failures are not in the card: they get their own danger notice above it, so
 * the rows and the headline always agree (critique 1 #3). Storage has no number.
 */
function useNeeds(d) {
  return useMemo(() => {
    const review = d.reviewItems || [];
    const blogs = review.filter((i) => i.type === "blog" && i.status === "pending_review");
    const pics = review.filter((i) => i.type !== "blog" && i.status === "pending_review");
    const voice = review.filter((i) => i.status === "awaiting_voiceover" && voiceoverState(i, d.jobs).state !== "rendering");
    const posts = d.postsToOk || [];
    const updates = (d.proposals || []).filter((p) => p.status === "pending");
    const lessons = (d.lessons || []).filter((l) => l.status === "candidate");
    const store = storageState(d.storage, d.settings?.storage_sweep_live === true);
    const failedItems = d.items.filter((i) => i.status === "failed");
    const failedPosts = d.socialPosts.filter((p) => p.status === "failed" || (p.status === "published" && p.comment_status === "failed"));
    const rows = [];
    if (blogs.length) rows.push({ key: "blogs", icon: FileText, count: blogs.length, label: n(blogs.length, "blog to read", "blogs to read"), to: `/review/${blogs[0].id}`, cta: blogs.length === 1 ? "Start with the blog" : "Start with the blogs", mins: 5 * blogs.length });
    if (pics.length) rows.push({ key: "pics", icon: Images, count: pics.length, label: n(pics.length, "picture or reel to check", "pictures and reels to check"), to: `/review/${pics[0].id}`, cta: "Check the pictures", mins: pics.reduce((m, i) => m + (i.type === "video" ? 2 : 1), 0) });
    if (voice.length) rows.push({ key: "voice", icon: Mic, count: voice.length, label: n(voice.length, "reel needs your voice", "reels need your voice"), to: `/review/${voice[0].id}`, cta: "Record your voice", mins: 5 * voice.length });
    if (posts.length) rows.push({ key: "posts", icon: Linkedin, count: posts.length, label: n(posts.length, "LinkedIn post to OK", "LinkedIn posts to OK"), to: `/review/${posts[0].blog_item_id}`, cta: "Check the LinkedIn post", mins: posts.length });
    if (updates.length) rows.push({ key: "guides", icon: BookOpenText, count: updates.length, label: n(updates.length, "guide change", "guide changes"), to: "/lessons?tab=updates", cta: "Look at the guide change", mins: updates.length });
    if (lessons.length) rows.push({ key: "lessons", icon: Lightbulb, count: lessons.length, label: n(lessons.length, "suggested lesson", "suggested lessons"), to: "/lessons?tab=lessons", cta: "Look at the lessons", mins: lessons.length });
    if (store?.level === "alert") rows.push({ key: "storage", icon: HardDrive, label: "Storage is almost full", to: "/published?files=1", cta: "Free up space", mins: 0 });
    // Something went wrong: a separate notice that opens the exact problem (focus=problem scrolls to it).
    const k = failedItems.length + failedPosts.length;
    const failed = k ? {
      count: k,
      label: n(k, "thing went wrong", "things went wrong"),
      to: failedItems[0] ? `/review/${failedItems[0].id}?filter=changes&focus=problem` : `/review/${failedPosts[0].blog_item_id}?filter=all&focus=problem`,
    } : null;
    const total = rows.reduce((t, r) => t + (r.count || 0), 0);
    const mins = rows.reduce((t, r) => t + r.mins, 0);
    return { rows, total, mins, failed };
  }, [d.reviewItems, d.jobs, d.postsToOk, d.proposals, d.lessons, d.storage, d.settings, d.items, d.socialPosts]);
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
      const kids = d.items.filter((i) => i.topic_id === t.id && i.status !== "rejected");
      rows.push({ topic: t, blog, when, kids });
    }
    return rows.sort((a, b) => a.when - b.when).slice(0, 7);
  }, [d.topics, d.items]);

  const nextLive = useMemo(() => d.items
    .filter((i) => i.type === "blog" && i.status === "approved" && i.scheduled_for && new Date(i.scheduled_for) > now)
    .sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for))[0] || null, [d.items]); // eslint-disable-line react-hooks/exhaustive-deps

  const weeklyJob = d.jobs.find((j) => j.kind === "run_weekly");
  const weeklyActive = !!weeklyJob && (weeklyJob.status === "queued" || weeklyJob.status === "running");
  const comingBlogs = week.some((r) => r.blog);
  const brief = d.briefs[0];

  return (
    <div className="mx-auto max-w-[1040px] px-4 pb-8 pt-2 md:px-6 md:pt-4 lg:px-10 lg:pt-10">
      <div className="mb-4 lg:mb-6">
        <div className="text-footnote font-medium text-ink-mute">{formatLongDay(now)}</div>
        <h1 className="text-title-1 font-bold text-ink lg:text-display">{greeting(now)}</h1>
      </div>

      {!loading && needs.failed && <ProblemNotice failed={needs.failed} />}
      {loading ? (
        <Skeleton className="h-[280px] rounded-3xl" />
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
        </div>
      </div>

      <div className="mt-6 lg:mt-10">
        <Link to="/settings#runs" className="hit inline-flex items-center gap-1 rounded-lg py-2 text-callout font-semibold text-ink hover:underline">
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

/** "1 thing went wrong": its own danger notice above the needs-you card; opens the problem itself. */
function ProblemNotice({ failed }) {
  return (
    <button
      type="button"
      onClick={() => navigate(failed.to)}
      className="mb-3 flex min-h-[56px] w-full items-center gap-3 rounded-2xl bg-danger-tint px-4 py-3 text-left transition-opacity hover:opacity-90"
      data-testid="needs-failed"
    >
      <AlertCircle className="h-5 w-5 shrink-0 text-danger" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 flex-1 text-headline font-semibold text-danger">{failed.label}</span>
      <span className="shrink-0 text-callout font-semibold text-danger">See what</span>
      <ChevronRight className="h-5 w-5 shrink-0 text-danger" aria-hidden />
    </button>
  );
}

/** The numbers section names its dates: "This week so far" or "Last week's numbers", never a wrong "last week". */
function numbersTitle(cards) {
  const ws = cards?.[0]?.week_start;
  if (!ws) return "Weekly numbers";
  const thisMon = weekStartIST();
  if (ws === thisMon) return "This week so far";
  if (ws === addDays(thisMon, -7)) return "Last week's numbers";
  return "Weekly numbers";
}

function NeedsYou({ needs, nextLive, weeklyActive, comingBlogs, onRunWeekly }) {
  const [ask, setAsk] = useState(false);
  const { rows, total, mins } = needs;
  if (!rows.length) {
    return (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="card p-5 lg:p-7" data-testid="next-step" data-state="caught-up">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-ok-tint text-ok"><CheckCircle2 className="h-6 w-6" strokeWidth={1.75} /></span>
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
      className="mesh-ink relative overflow-hidden rounded-3xl p-5 text-white shadow-lift lg:p-7"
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
      <ul className={cx("mt-4 grid gap-x-6", rows.length >= 4 && "lg:grid-cols-2")}>
        {rows.map((r) => (
          <li key={r.key}>
            <button type="button" onClick={() => navigate(r.to)} className="flex min-h-[56px] w-full items-center gap-3 border-t border-white/[0.12] text-left transition-colors hover:bg-white/[0.04]" data-testid={`needs-${r.key}`}>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-white/[0.12] text-white"><r.icon className="h-5 w-5" strokeWidth={1.75} /></span>
              <span className="min-w-0 flex-1 text-headline font-medium">{r.label}</span>
              <ChevronRight className="h-5 w-5 shrink-0 text-white/60" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </motion.section>
  );
}

/** "Ready for you · 1 of 5 approved": counts pieces in words, no per-piece chips (they live in Calendar). */
function WeekRow({ row, first }) {
  const { topic, blog, when, kids } = row;
  const approved = kids.filter((i) => ["approved", "published"].includes(i.status)).length;
  const status = blog ? ITEM_STATUS[blog.status]?.label : "Planned";
  const sub = blog?.status === "approved" && blog.scheduled_for
    ? `Approved · goes live ${formatTime(blog.scheduled_for)}`
    : kids.length ? `${status} · ${approved} of ${kids.length} approved` : "Planned · nothing made yet";
  return (
    <li>
      <button
        type="button"
        onClick={() => navigate(blog ? `/review/${blog.id}?filter=all` : "/calendar")}
        className={cx("flex min-h-[68px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-fill active:bg-fill-strong lg:min-h-[60px]", !first && "hairline-t")}
      >
        <span className={cx("flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl", blog?.status === "approved" ? "bg-ok-tint text-ok" : "bg-fill text-ink")}>
          <span className="text-caption font-semibold leading-3">{formatDate(when, { weekday: "short" })}</span>
          <span className="tnum text-headline font-bold leading-5">{formatDate(when, { day: "numeric" })}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-headline font-medium text-ink">{blog?.body?.frontmatter?.title || topic.title}</span>
          <span className="block truncate text-footnote text-ink-mute">{sub}</span>
        </span>
        {blog ? <StatusChip map={ITEM_STATUS} status={blog.status} size="sm" /> : <Chip size="sm">Planned</Chip>}
      </button>
    </li>
  );
}

function ResearchCard({ loading, brief }) {
  if (loading) return <Card className="p-5"><Skeleton className="h-4 w-32" /><Skeleton className="mt-4 h-16" /></Card>;
  if (!brief) return <Card><EmptyState icon={Telescope} title="No research yet">Every Monday Studio reads the news and forums, then writes a short report here.</EmptyState></Card>;
  return (
    <Card as="button" onClick={() => navigate(`/research/${brief.id}`)} className="group flex w-full flex-col p-4 text-left transition-shadow hover:card-lift lg:p-6">
      <span className="tnum text-footnote font-semibold text-ink-mute">For blogs going live {weekRange(brief.week_start)}</span>
      <span className="mt-2 line-clamp-2 text-callout text-ink-soft">{brief.summary}</span>
      <span className="mt-3 inline-flex items-center gap-1 text-callout font-semibold text-ink">Read it <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" /></span>
    </Card>
  );
}

