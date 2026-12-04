import { useMemo, useState } from "react";
import { AnimatePresence, m as motion } from "framer-motion";
import { ChevronLeft, ChevronRight, CalendarDays, MoreHorizontal, SkipForward, FileText, Undo2 } from "lucide-react";
import { useData } from "../lib/store.jsx";
import { navigate } from "../lib/router.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { Button, IconButton, StatusChip, Skeleton, EmptyState, cx } from "../components/ui.jsx";
import { Menu } from "../components/Menu.jsx";
import { Confirm } from "../components/Sheet.jsx";
import { TOPIC_STATUS, ITEM_STATUS } from "../lib/model.js";
import { weekStartIST, addDays, dateOnly, formatDate, todayIST, formatTime, weekRange } from "../lib/format.js";
import { spring } from "../lib/motion.js";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export default function Calendar() {
  const d = useData();
  const loading = d.status === "loading";
  const initial = useMemo(() => {
    const thisWeek = weekStartIST();
    const blogOf = (t) => d.items.find((i) => i.topic_id === t.id && i.type === "blog");
    const open = d.topics
      .filter((t) => t.week_start >= thisWeek && t.status !== "skipped" && blogOf(t)?.status !== "published")
      .map((t) => t.week_start)
      .sort()[0];
    return open || thisWeek;
  }, [d.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const [week, setWeek] = useState(null);
  const ws = week || initial;
  const [dir, setDir] = useState(0);
  const [skip, setSkip] = useState(null);
  const today = todayIST();
  const thisWeek = weekStartIST();
  const publishDays = d.settings.publish_days || [];

  const days = DAYS.map((name, i) => ({ name, ymd: addDays(ws, i) }));
  const weekTopics = d.topics.filter((t) => t.week_start === ws || (t.planned_publish_date >= ws && t.planned_publish_date <= addDays(ws, 6)));
  const unscheduled = weekTopics.filter((t) => !t.planned_publish_date);
  const emptyWeek = !loading && weekTopics.length === 0;
  // The week after, as a compact strip under the grid (fills the space short columns leave, one click to open it).
  const nextWs = addDays(ws, 7);
  const nextTopics = d.topics
    .filter((t) => t.status !== "skipped" && (t.week_start === nextWs || (t.planned_publish_date >= nextWs && t.planned_publish_date <= addDays(nextWs, 6))))
    .sort((a, b) => String(a.planned_publish_date || "9").localeCompare(String(b.planned_publish_date || "9")));
  const move = (n) => { setDir(n); setWeek(addDays(ws, n * 7)); };

  return (
    <div className="page">
      <PageHeader
        title="Calendar"
        subtitle={`${weekTopics.filter((t) => t.status !== "skipped").length} blogs planned · they go live on ${publishDays.map((p) => p.slice(0, 3)).join(", ") || "no days yet"}`}
        actions={
          <div className="flex w-full items-center gap-2 lg:w-auto">
            {/* Week stepper (6.6): one secondary group, chevrons either side of the range in words. "Go to this week"
                sits on the same row (inline, like Today in Apple Calendar), left of the stepper on a desktop. */}
            <div className="flex max-w-[260px] flex-1 items-center justify-between rounded-control bg-surface p-0.5 shadow-card dark:bg-white/[0.06] lg:max-w-none lg:flex-none">
              <IconButton icon={ChevronLeft} label="Previous week" onClick={() => move(-1)} className="h-11 w-11 lg:h-9 lg:w-9" />
              {/* The range says which week it is in words (critique 1 #6): "Next week · 7–13 Dec". */}
              <span className="tnum min-w-[156px] px-1 text-center text-callout font-semibold text-ink" data-testid="cal-range" aria-live="polite">{weekLabel(ws, thisWeek)}</span>
              <IconButton icon={ChevronRight} label="Next week" onClick={() => move(1)} className="h-11 w-11 lg:h-9 lg:w-9" />
            </div>
            {ws !== thisWeek && <Button variant="plain" size="sm" className="ml-auto lg:order-first lg:ml-0" onClick={() => { setDir(0); setWeek(thisWeek); }} aria-label="Go to this week"><span className="sm:hidden">This week</span><span className="max-sm:hidden">Go to this week</span></Button>}
          </div>
        }
      />

      {/* Phone to laptop: an agenda, one row per day with a date tile. From 1280 px: seven equal columns in one card,
          go-live days in a soft cream wash, today marked by a 2 px red bar and its date in a blush circle. */}
      <AnimatePresence mode="wait" initial={false} custom={dir}>
        <motion.div
          key={ws}
          custom={dir}
          initial={{ opacity: 0, x: dir * 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: dir * -24, transition: { duration: 0.12 } }}
          transition={spring}
          className={cx("flex flex-col gap-5 xl:grid xl:grid-cols-7 xl:gap-0 xl:overflow-hidden xl:rounded-card xl:bg-surface xl:shadow-card", emptyWeek && "max-xl:hidden")}
          // Saturday and Sunday are narrower when they are not go-live days, so weekday cards get about 185 px.
          style={publishDays.includes(DAYS[5]) || publishDays.includes(DAYS[6]) ? undefined : { gridTemplateColumns: "repeat(5, minmax(0, 1fr)) repeat(2, minmax(0, .55fr))" }}
          data-testid="cal-week"
        >
          {days.map((day, k) => {
            const topics = weekTopics.filter((t) => t.planned_publish_date === day.ymd);
            const isToday = day.ymd === today;
            const isPublish = publishDays.includes(day.name);
            const past = day.ymd < today;
            const free = !loading && !topics.length && isPublish && !past;
            return (
              <div
                key={day.ymd}
                role="group"
                aria-label={`${day.name} ${Number(day.ymd.slice(8))}${isToday ? ", today" : ""}`}
                aria-current={isToday ? "date" : undefined}
                className={cx(
                  "relative flex gap-4 xl:flex-col xl:gap-0",
                  k > 0 && "xl:shadow-[inset_1px_0_0_var(--hairline)]",
                  isPublish && "xl:bg-cream/70 dark:xl:bg-white/[0.03]",
                  !loading && !topics.length && !isPublish && !isToday && "max-xl:hidden",
                )}
              >
                {isToday && <span className="absolute inset-x-0 top-0 hidden h-0.5 bg-brand xl:block" aria-hidden />}

                {/* Agenda date tile (below 1280 px) */}
                <span
                  className={cx(
                    "flex h-14 w-12 shrink-0 flex-col items-center justify-center rounded-control xl:hidden",
                    isToday ? "bg-brand-tint text-tint" : "bg-fill text-ink",
                  )}
                  aria-hidden
                >
                  <span className={cx("text-caption font-semibold", isToday ? "text-tint" : "text-ink-mute")}>{day.name.slice(0, 3)}</span>
                  <span className={cx("num -mt-0.5 text-num-m", past && !isToday && "text-ink-mute")}>{Number(day.ymd.slice(8))}</span>
                </span>

                {/* Column head (from 1280 px) */}
                <div className="hidden items-start justify-between gap-2 px-3 pb-3 pt-4 xl:flex" aria-hidden>
                  <span className="flex min-w-0 flex-col pt-0.5">
                    <span className={cx("text-caption font-semibold", isToday ? "text-ink" : "text-ink-mute")}>{day.name.slice(0, 3)}</span>
                    {isPublish && <span className="mt-1 flex items-center gap-1 whitespace-nowrap text-caption text-ink-mute"><span className="h-1.5 w-1.5 rounded-full bg-ok" />Go-live day</span>}
                  </span>
                  <span
                    className={cx(
                      "num inline-flex h-9 min-w-9 items-center justify-center rounded-full px-1 text-num-m",
                      isToday ? "bg-brand-tint text-tint" : past ? "text-ink-mute" : "text-ink",
                    )}
                  >
                    {Number(day.ymd.slice(8))}
                  </span>
                </div>

                <div className={cx("flex min-w-0 flex-1 flex-col gap-2 xl:px-2 xl:pb-3", !emptyWeek && "xl:min-h-[300px]")}>
                  {/* Agenda line: "Monday · Go-live day" (the column view says go-live with its cream wash) */}
                  <div className="flex min-h-[20px] items-center gap-1 pt-1 text-footnote xl:sr-only">
                    <span className={cx("font-semibold xl:hidden", isToday ? "text-ink" : "text-ink-soft")}>{day.name}</span>
                    {isPublish && <span className="text-ink-mute"><span className="xl:hidden" aria-hidden>· </span>Go-live day</span>}
                  </div>
                  {emptyWeek ? null : loading ? (
                    isPublish && <Skeleton className="h-28 rounded-card" />
                  ) : topics.length ? (
                    topics.map((t) => <TopicCard key={t.id} topic={t} onSkip={() => setSkip(t)} />)
                  ) : free ? (
                    <div className="flex h-12 items-center justify-center rounded-card border border-dashed border-[color:var(--separator)] text-footnote text-ink-mute xl:h-24 xl:text-caption">Free</div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </motion.div>
      </AnimatePresence>

      {!loading && unscheduled.length > 0 && (
        <section className="mt-10" aria-labelledby="cal-nodate">
          <h2 id="cal-nodate" className="mb-3 text-title-2 font-semibold text-ink">No date yet</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{unscheduled.map((t) => <TopicCard key={t.id} topic={t} onSkip={() => setSkip(t)} />)}</div>
        </section>
      )}

      {!loading && nextTopics.length > 0 && (
        <section className="mt-10" aria-labelledby="cal-next">
          <div className="mb-3 flex items-end justify-between gap-3">
            <h2 id="cal-next" className="text-title-2 font-semibold text-ink">{ws === thisWeek ? "Next week" : "The week after"}</h2>
            <button type="button" onClick={() => move(1)} className="hit inline-flex items-center gap-1 tnum text-callout font-semibold text-ink-soft transition-colors hover:text-ink">Open {weekRange(nextWs)}<ChevronRight className="h-4 w-4" aria-hidden /></button>
          </div>
          <div className="card overflow-hidden">
            <ul className="grid sm:grid-cols-2 xl:grid-cols-3">
              {nextTopics.slice(0, 6).map((t, k) => {
                const blog = d.items.find((i) => i.topic_id === t.id && i.type === "blog");
                return (
                  <li key={t.id} className={cx("relative", k > 0 && "max-sm:hairline-t", k > 1 && "sm:max-xl:hairline-t", k > 2 && "xl:hairline-t", k % 2 === 1 && "sm:max-xl:shadow-[inset_1px_0_0_var(--hairline)]", k % 3 !== 0 && "xl:shadow-[inset_1px_0_0_var(--hairline)]")}>
                    <button type="button" onClick={() => (blog ? navigate(`/review/${blog.id}`) : move(1))} className="flex min-h-[72px] w-full items-center gap-3 px-4 py-3 text-left transition-colors duration-100 hover:bg-[var(--hover)] active:bg-fill">
                      <span className="date-tile bg-fill text-ink">
                        <span className="text-caption font-semibold text-ink-mute">{t.planned_publish_date ? formatDate(dateOnly(t.planned_publish_date), { weekday: "short" }) : "TBD"}</span>
                        <span className="num -mt-0.5 text-num-m">{t.planned_publish_date ? Number(t.planned_publish_date.slice(8)) : "–"}</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 text-callout font-semibold text-ink">{t.title}</span>
                        <span className="mt-0.5 flex min-w-0 items-center gap-2">
                          <span className="truncate text-footnote text-ink-mute">{t.category || "Blog idea"}</span>
                        </span>
                      </span>
                      {blog ? <StatusChip map={ITEM_STATUS} status={blog.status} size="sm" quiet /> : <StatusChip map={TOPIC_STATUS} status={t.status} size="sm" quiet />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      )}

      {emptyWeek && (
        <div className="card">
          <EmptyState icon={CalendarDays} title="Nothing planned this week" action={<Button variant="secondary" onClick={() => d.actions.runWeekly()}>Make this week's blogs now</Button>}>
            New blogs arrive on Monday morning.
          </EmptyState>
        </div>
      )}

      <Confirm
        open={!!skip}
        onClose={() => setSkip(null)}
        title="Skip this blog idea?"
        description="It won't be made or go live. Anything already made stays in Review."
        confirmLabel="Skip it"
        onConfirm={() => d.actions.skipTopic(skip)}
      >
        <div className="rounded-control bg-fill p-3 text-callout font-semibold">{skip?.title}</div>
      </Confirm>
    </div>
  );
}

/** "This week · 30 Nov – 6 Dec", "Next week · 7–13 Dec", "Last week · …", else just the dates. */
function weekLabel(ws, thisWeek) {
  const range = weekRange(ws);
  if (ws === thisWeek) return `This week · ${range}`;
  if (ws === addDays(thisWeek, 7)) return `Next week · ${range}`;
  if (ws === addDays(thisWeek, -7)) return `Last week · ${range}`;
  return range;
}

/** "Blog · Carousel · 2 graphics · Reel" */
function pieceWords(items) {
  const k = (t) => items.filter((i) => i.type === t).length;
  const part = (t, one, many) => (k(t) ? (k(t) === 1 ? one : `${k(t)} ${many}`) : null);
  return [part("blog", "Blog", "blogs"), part("carousel", "Carousel", "carousels"), part("graphic", "Graphic", "graphics"), part("video", "Reel", "reels")].filter(Boolean).join(" · ");
}

/** A raised mini card (6.6): category, title, status chip, go-live time. The whole title opens the blog. */
function TopicCard({ topic, onSkip }) {
  const d = useData();
  // Paused formats (v6) are left out of the piece words and the approved count.
  const items = d.items.filter((i) => i.topic_id === topic.id && i.status !== "rejected" && !d.paused?.has(i.type));
  const blog = items.find((i) => i.type === "blog");
  const skipped = topic.status === "skipped";
  return (
    <motion.div
      layout
      transition={spring}
      className={cx("card-raised group relative p-3 card-interactive dark:shadow-[0_0_0_1px_var(--hairline),var(--shadow-md)]", skipped && "opacity-60")}
    >
      <div className="min-w-0">
        <div className="truncate pr-10 text-caption font-semibold text-ink-mute xl:pr-7" title={topic.category || undefined}>{topic.category || "Blog idea"}</div>
        <button
          onClick={() => blog && navigate(`/review/${blog.id}`)}
          className={cx(
            "mt-1 line-clamp-3 min-h-[44px] w-full text-left text-headline font-semibold text-ink xl:min-h-0 xl:text-callout",
            blog && "decoration-ink/30 underline-offset-2 hover:underline",
            skipped && "text-ink-mute line-through",
          )}
        >
          {blog?.body?.frontmatter?.title || topic.title}
        </button>
      </div>
      <div className="absolute right-1 top-1">
        {!skipped ? (
          <Menu
            items={[
              blog && { label: "Open blog", icon: FileText, onClick: () => navigate(`/review/${blog.id}`) },
              { label: "Skip this idea", icon: SkipForward, onClick: onSkip },
            ]}
            trigger={({ toggle, open, triggerProps }) => <IconButton icon={MoreHorizontal} label="More" onClick={toggle} active={open} {...triggerProps} className="h-11 w-11 xl:h-8 xl:w-8" />}
          />
        ) : (
          <IconButton icon={Undo2} label="Bring it back" onClick={() => d.actions.restoreTopic(topic)} className="h-11 w-11 xl:h-8 xl:w-8" />
        )}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
        {blog ? <StatusChip map={ITEM_STATUS} status={blog.status} size="sm" quiet /> : <StatusChip map={TOPIC_STATUS} status={topic.status} size="sm" quiet />}
        {blog?.scheduled_for && blog.status === "approved" && <span className="tnum text-caption font-medium text-ink-mute">{formatTime(blog.scheduled_for)}</span>}
      </div>
      {/* v6 blogs only: a lone blog's "Blog · 0 of 1 approved" repeats the chip above, so it is left out */}
      {items.length > 0 && !items.every((i) => i.type === "blog") && (
        <div className="hairline-t mt-3 pt-2.5 text-caption text-ink-soft" data-testid="cal-pieces">
          <div>{pieceWords(items)}</div>
          <div className="tnum text-ink-mute">{items.filter((i) => ["approved", "published"].includes(i.status)).length} of {items.length} approved</div>
        </div>
      )}
    </motion.div>
  );
}
