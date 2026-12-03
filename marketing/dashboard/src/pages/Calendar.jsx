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
          <div className="flex flex-wrap items-center gap-1.5">
            {ws !== thisWeek && <Button variant="secondary" onClick={() => { setDir(0); setWeek(thisWeek); }}>Go to this week</Button>}
            <div className="flex items-center rounded-control bg-fill">
              <IconButton icon={ChevronLeft} label="Previous week" onClick={() => move(-1)} className="h-11 w-11 lg:h-10 lg:w-10" />
              {/* The range says which week it is in words (critique 1 #6): "Next week · 7–13 Dec". */}
              <span className="tnum min-w-[150px] text-center text-footnote font-semibold" data-testid="cal-range">{weekLabel(ws, thisWeek)}</span>
              <IconButton icon={ChevronRight} label="Next week" onClick={() => move(1)} className="h-11 w-11 lg:h-10 lg:w-10" />
            </div>
          </div>
        }
      />

      <AnimatePresence mode="wait" initial={false} custom={dir}>
        <motion.div
          key={ws}
          custom={dir}
          initial={{ opacity: 0, x: dir * 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: dir * -24, transition: { duration: 0.12 } }}
          transition={spring}
          className="grid gap-2.5 md:grid-cols-[repeat(5,minmax(0,1fr))_repeat(2,minmax(0,0.5fr))]"
        >
          {days.map((day) => {
            const topics = weekTopics.filter((t) => t.planned_publish_date === day.ymd);
            const isToday = day.ymd === today;
            const isPublish = publishDays.includes(day.name);
            const past = day.ymd < today;
            return (
              <div key={day.ymd} className={cx("flex flex-col rounded-control p-2", !emptyWeek && "md:min-h-[220px]", isPublish ? "bg-surface-sunken" : "bg-fill/50", !loading && !topics.length && !isPublish && !isToday && "max-md:hidden")}>
                <div className="flex items-center gap-2 px-1.5 pb-2 pt-1">
                  <span className={cx("text-footnote font-semibold", isToday ? "text-ink" : "text-ink-mute")}>{day.name.slice(0, 3)}</span>
                  <span className={cx("tnum flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-callout font-bold", isToday ? "bg-accent text-on-accent" : past ? "text-ink-mute" : "text-ink")}>
                    {Number(day.ymd.slice(8))}
                  </span>
                  {/* Narrow desktop columns show a green dot only (the words stay for screen readers). */}
                  {isPublish && <span className="ml-auto flex items-center gap-1 whitespace-nowrap rounded-full bg-ok-tint px-2 py-0.5 text-caption font-semibold text-ok md:px-1.5 md:py-1.5 2xl:px-2 2xl:py-0.5" title="Go-live day"><span className="hidden h-1.5 w-1.5 rounded-full bg-ok md:block 2xl:hidden" aria-hidden /><span className="md:sr-only 2xl:not-sr-only">Go-live day</span></span>}
                </div>
                <div className={cx("flex flex-1 flex-col gap-2", emptyWeek && "hidden")}>
                  {loading ? (
                    isPublish && <Skeleton className="h-32 rounded-control" />
                  ) : topics.length ? (
                    topics.map((t) => <TopicCard key={t.id} topic={t} onSkip={() => setSkip(t)} />)
                  ) : (
                    <div className="hidden flex-1 items-center justify-center text-caption text-ink-faint md:flex">{isPublish && !past ? "Free" : ""}</div>
                  )}
                </div>
              </div>
            );
          })}
        </motion.div>
      </AnimatePresence>

      {!loading && unscheduled.length > 0 && (
        <div className="mt-8">
          <h2 className="mb-3 text-title-2 font-bold">No date yet</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{unscheduled.map((t) => <TopicCard key={t.id} topic={t} onSkip={() => setSkip(t)} />)}</div>
        </div>
      )}

      {!loading && nextTopics.length > 0 && (
        <section className="mt-8" aria-labelledby="cal-next">
          <div className="mb-3 flex items-end justify-between gap-3">
            <h2 id="cal-next" className="text-title-2 font-bold">{ws === thisWeek ? "Next week" : "The week after"}</h2>
            <button type="button" onClick={() => move(1)} className="hit tnum text-callout font-semibold text-ink hover:underline">Open {weekRange(nextWs)}</button>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {nextTopics.slice(0, 6).map((t) => {
              const blog = d.items.find((i) => i.topic_id === t.id && i.type === "blog");
              return (
                <button key={t.id} type="button" onClick={() => (blog ? navigate(`/review/${blog.id}`) : move(1))} className="card flex items-center gap-3 p-3 text-left transition-shadow hover:card-lift">
                  <span className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-control bg-fill text-ink">
                    <span className="text-caption font-semibold leading-3">{t.planned_publish_date ? formatDate(dateOnly(t.planned_publish_date), { weekday: "short" }) : "TBD"}</span>
                    <span className="tnum text-callout font-bold leading-5">{t.planned_publish_date ? Number(t.planned_publish_date.slice(8)) : "–"}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-footnote font-semibold text-ink">{t.title}</span>
                    <span className="block truncate text-caption text-ink-mute">{t.category || "Blog idea"}</span>
                  </span>
                  {blog ? <StatusChip map={ITEM_STATUS} status={blog.status} size="sm" /> : <StatusChip map={TOPIC_STATUS} status={t.status} size="sm" />}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {emptyWeek && (
        <div className="card mt-6">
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
      className={cx("card group relative p-3 transition-shadow hover:card-lift", skipped && "opacity-55")}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 break-words pr-8 text-footnote text-ink-mute lg:pr-7 lg:text-caption" title={topic.category || undefined}>{topic.category || "Blog idea"}</div>
          <button
            onClick={() => blog && navigate(`/review/${blog.id}`)}
            className={cx("mt-1 line-clamp-3 min-h-[44px] w-full text-left text-headline font-medium text-ink lg:min-h-0 lg:text-callout", blog && "hover:underline", skipped && "line-through")}
          >
            {blog?.body?.frontmatter?.title || topic.title}
          </button>
        </div>
        <div className="absolute right-1.5 top-1.5">
        {!skipped ? (
          <Menu
            items={[
              blog && { label: "Open blog", icon: FileText, onClick: () => navigate(`/review/${blog.id}`) },
              { label: "Skip this idea", icon: SkipForward, onClick: onSkip },
            ]}
            trigger={({ toggle, open, triggerProps }) => <IconButton icon={MoreHorizontal} label="More" onClick={toggle} active={open} {...triggerProps} className="h-11 w-11 lg:h-8 lg:w-8" />}
          />
        ) : (
          <IconButton icon={Undo2} label="Bring it back" size="sm" onClick={() => d.actions.restoreTopic(topic)} />
        )}
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {blog ? <StatusChip map={ITEM_STATUS} status={blog.status} size="sm" /> : <StatusChip map={TOPIC_STATUS} status={topic.status} size="sm" />}
        {blog?.scheduled_for && blog.status === "approved" && <span className="tnum text-caption font-medium text-ink-mute">{formatTime(blog.scheduled_for)}</span>}
      </div>
      {/* v6 blogs only: a lone blog's "Blog · 0 of 1 approved" repeats the chip above, so it is left out */}
      {items.length > 0 && !items.every((i) => i.type === "blog") && (
        <div className="mt-2.5 text-footnote text-ink-soft" data-testid="cal-pieces">
          <div>{pieceWords(items)}</div>
          <div className="text-ink-mute">{items.filter((i) => ["approved", "published"].includes(i.status)).length} of {items.length} approved</div>
        </div>
      )}
    </motion.div>
  );
}
