import { useEffect, useMemo } from "react";
import { m as motion, AnimatePresence } from "framer-motion";
import { Telescope, Lightbulb, ArrowUpRight, ChevronRight } from "lucide-react";
import { useData } from "../lib/store.jsx";
import { navigate } from "../lib/router.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { Glide } from "../components/Glide.jsx";
import { Card, Chip, Skeleton, EmptyState, StatusChip, cx } from "../components/ui.jsx";
import { AnimatedNumber } from "../components/Figures.jsx";
import { AgentAvatar } from "../components/Agent.jsx";
import { AGENT_BY_KEY } from "../lib/agents-registry.js";
import { TOPIC_STATUS, ITEM_STATUS } from "../lib/model.js";
import { formatDate, dateOnly, relative, hostOf, weekRange } from "../lib/format.js";
import { list, listItem } from "../lib/motion.js";
import { safeHref } from "../lib/safe.js";
import { notRunning, weekAge, writingState } from "../lib/truth.js";

/* Research (DESIGN-V7 6.9): a reading page in the 680 px measure. The brief title leads, the
   summary sits in the one cream hero with its counts settling in, and everything below is calm lists a reader can
   scan: planned blogs with date tiles, trends, buyer problems, ideas, competitors and numbered sources. */

function SourceLinks({ urls = [] }) {
  if (!urls?.length) return null;
  return (
    <div className="mt-2.5 flex flex-wrap gap-1.5">
      {urls.map((u) => (
        <a key={u} href={safeHref(u)} target="_blank" rel="noopener noreferrer" className="hit inline-flex h-6 items-center gap-1 rounded-full bg-fill px-2.5 text-caption font-medium text-ink-soft transition-colors hover:bg-fill-strong hover:text-ink">
          {hostOf(u) || "source"} <ArrowUpRight className="h-3 w-3" aria-hidden />
        </a>
      ))}
    </div>
  );
}

// Section heads are words and a count only (no leading icon).
function Section({ title, count, children, id }) {
  return (
    <section className="mt-12" aria-labelledby={id}>
      <div className="mb-3 flex items-baseline gap-2.5">
        <h2 id={id} className="min-w-0 text-title-2 font-semibold text-ink">{title}</h2>
        {count != null && <span className="tnum text-title-2 font-medium text-ink-mute">{count}</span>}
      </div>
      {children}
    </section>
  );
}

/** One card, rows split by inset hairlines (list rows, 3.6). */
function Rows({ children, className }) {
  return <motion.ul variants={list} initial="initial" animate="animate" className={cx("card overflow-hidden", className)}>{children}</motion.ul>;
}
function Row({ first, children, className, inset = 16 }) {
  return (
    <motion.li variants={listItem} className={cx("relative", className)}>
      {!first && <span className="pointer-events-none absolute right-0 top-0 hairline-t" style={{ left: inset }} aria-hidden />}
      {children}
    </motion.li>
  );
}

/** The four counts in the hero: the figure in Space Grotesk, the word under it. */
function Count({ n, one, many }) {
  return (
    <div className="min-w-0">
      <AnimatedNumber value={n} className="num text-num-m text-ink" />{" "}
      <span className="block text-footnote text-ink-soft">{n === 1 ? one : many}</span>
    </div>
  );
}

export default function Research({ id }) {
  const d = useData();
  const loading = d.status === "loading";
  const brief = id ? d.briefs.find((b) => b.id === id) : d.briefs[0];
  useEffect(() => { if (!id && brief && d.status === "ready") navigate(`/research/${brief.id}`, { replace: true }); }, [id, brief, d.status]);
  const topics = useMemo(() => d.topics.filter((t) => t.brief_id === brief?.id), [d.topics, brief]);
  const writer = AGENT_BY_KEY["blog-writer"];
  const writing = writingState(d);

  if (loading) {
    return (
      <div className="page page-read">
        <div>
          <Skeleton className="h-4 w-48 rounded-tag" /><Skeleton className="mt-3 h-10 w-72 rounded-tag" />
          <Skeleton className="mt-8 h-56 rounded-sheet lg:rounded-hero" />
          <Skeleton className="mt-12 h-6 w-56 rounded-tag" />
          <div className="card mt-3 overflow-hidden">{[0, 1, 2].map((i) => <div key={i} className={cx("flex items-center gap-4 p-4", i > 0 && "hairline-t")}><Skeleton className="h-12 w-11 rounded-control" /><span className="flex-1 space-y-2"><Skeleton className="h-4 w-3/4 rounded-tag" /><Skeleton className="h-3 w-1/3 rounded-tag" /></span></div>)}</div>
        </div>
      </div>
    );
  }
  if (!brief) {
    return (
      <div className="page">
        <PageHeader title="Research" />
        <Card><EmptyState icon={Telescope} title="No research yet">Blog writing starts with a short report here, from the news, forums and other companies. {writing.rule} {writing.words}</EmptyState></Card>
      </div>
    );
  }

  const n = (a) => a?.length || 0;
  const old = weekAge(brief.week_start);

  return (
    <div className="page page-read">
      {/* Header: the reading title (34 px on every width), the week it is for as the eyebrow, the brief switcher. */}
      <PageHeader
        size="detail"
        className="lg:!mb-8"
        eyebrow={<span className="tnum">Research · for blogs planned for {weekRange(brief.week_start)}</span>}
        title={`Week of ${formatDate(dateOnly(brief.week_start), { day: "numeric", month: "long" })}`}
        actions={d.briefs.length > 1 ? (
          <div className="no-scrollbar -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <div className="inline-flex gap-0.5 rounded-control bg-surface-sunken p-[3px]">
              {d.briefs.map((b) => {
                const on = b.id === brief.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => navigate(`/research/${b.id}`, { replace: true })}
                    className={cx("tnum relative h-11 shrink-0 rounded-[9px] px-3.5 text-callout transition-colors duration-quick lg:h-[34px]", on ? "font-semibold text-ink" : "font-medium text-ink-soft hover:text-ink")}
                  >
                    {on && <Glide id="brief-pill" className="absolute inset-0 rounded-[9px] bg-seg-thumb shadow-seg" />}
                    <span className="relative">{formatDate(dateOnly(b.week_start), { day: "numeric", month: "short" })}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      />

      {/* Old research never reads as this week's: its period and age, and why there is nothing newer. */}
      {old && (
        <p className="mb-5 rounded-card bg-warn-tint px-4 py-3 text-callout text-ink" role="status" data-testid="research-age">
          <span className="font-semibold">{old}</span>{brief.id === d.briefs[0]?.id && notRunning(writing) ? ` There is nothing newer. Blog writing: ${writing.words}` : brief.id !== d.briefs[0]?.id ? " A newer report is in the list above." : ""}
        </p>
      )}

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={brief.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }}>
          {/* The page's one hero (hero-cream): summary, who wrote it and when, then the counts. */}
          <Card variant="hero-cream" className="relative p-5 lg:p-8" data-testid="research-summary">
            <div className="flex items-start justify-between gap-4">
              <div className="eyebrow-caps text-ink-soft">Summary</div>
              <span className="flex items-center gap-2 text-footnote text-ink-soft">
                <span className="tnum">Research · {relative(brief.created_at)}</span>
                <AgentAvatar agent={writer} size={28} />
              </span>
            </div>
            <p className="mt-3 text-pretty text-body text-ink lg:text-title-3 lg:font-normal">{brief.summary}</p>
            <div className="mt-5 grid grid-cols-4 gap-x-3 border-t border-[color:var(--hairline)] pt-4 sm:gap-x-6 lg:mt-6 lg:pt-5">
              <Count n={n(brief.trends)} one="trend" many="trends" />
              <Count n={n(brief.pain_points)} one="problem" many="problems" />
              <Count n={n(brief.opportunities)} one="idea" many="ideas" />
              <Count n={n(brief.sources)} one="source" many="sources" />
            </div>
          </Card>

          {topics.length > 0 && (
            <Section id="rs-blogs" title="Blogs planned from this research" count={topics.length}>
              <Rows>
                {topics.map((t, k) => {
                  // Same words as Calendar and Review: the blog's own status once there is a blog.
                  const blog = d.items.find((i) => i.topic_id === t.id && i.type === "blog");
                  const when = t.planned_publish_date ? dateOnly(t.planned_publish_date) : null;
                  return (
                    <Row key={t.id} first={k === 0} inset={76}>
                      <button type="button" onClick={() => navigate(blog ? `/review/${blog.id}?filter=all` : "/calendar")} className="group flex min-h-[76px] w-full items-center gap-4 px-4 py-3.5 text-left transition-colors duration-100 hover:bg-[var(--hover)] active:bg-fill">
                        <span className="date-tile bg-fill text-ink" aria-hidden={!when}>
                          <span className="text-caption font-semibold text-ink-mute">{when ? formatDate(when, { weekday: "short" }) : "TBD"}</span>
                          <span className="num -mt-0.5 text-num-m">{when ? formatDate(when, { day: "numeric" }) : "–"}</span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-footnote text-ink-mute">{t.category}{!when && " · No date yet"}</span>
                          <span className="mt-0.5 line-clamp-2 text-headline font-semibold text-ink">{t.title}</span>
                          {t.rationale && <span className="mt-1 line-clamp-2 text-footnote text-ink-mute">{t.rationale}</span>}
                          {/* Phones: the chip under the text, so long titles keep their width. */}
                          <span className="mt-2 flex sm:hidden">{blog ? <StatusChip map={ITEM_STATUS} status={blog.status} size="sm" quiet /> : <StatusChip map={TOPIC_STATUS} status={t.status} size="sm" quiet />}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          <span className="max-sm:hidden">{blog ? <StatusChip map={ITEM_STATUS} status={blog.status} size="sm" quiet /> : <StatusChip map={TOPIC_STATUS} status={t.status} size="sm" quiet />}</span>
                          <ChevronRight className="h-5 w-5 text-ink-icon transition-transform duration-quick group-hover:translate-x-0.5" aria-hidden />
                        </span>
                      </button>
                    </Row>
                  );
                })}
              </Rows>
            </Section>
          )}

          {n(brief.trends) > 0 && (
            <Section id="rs-trends" title="Trends" count={brief.trends.length}>
              <Rows>
                {brief.trends.map((t, i) => (
                  <Row key={i} first={i === 0}>
                    <div className="p-4 lg:px-5">
                      <div className="text-headline font-semibold text-ink">{t.title}</div>
                      <p className="mt-1 text-callout text-ink-soft">{t.detail}</p>
                      <SourceLinks urls={t.source_urls} />
                    </div>
                  </Row>
                ))}
              </Rows>
            </Section>
          )}

          {n(brief.pain_points) > 0 && (
            <Section id="rs-pains" title="What buyers struggle with" count={brief.pain_points.length}>
              <Rows>
                {brief.pain_points.map((p, i) => (
                  <Row key={i} first={i === 0}>
                    <div className="p-4 lg:px-5">
                      <Chip tone="neutral" dot={false} size="sm">{p.audience}</Chip>
                      <div className="mt-2 text-headline font-semibold text-ink">{p.pain}</div>
                      {p.evidence && <p className="mt-1 text-callout text-ink-soft">{p.evidence}</p>}
                      <SourceLinks urls={p.source_urls} />
                    </div>
                  </Row>
                ))}
              </Rows>
            </Section>
          )}

          {n(brief.opportunities) > 0 && (
            <Section id="rs-ideas" title="Ideas worth writing" count={brief.opportunities.length}>
              <Rows>
                {brief.opportunities.map((o, i) => (
                  <Row key={i} first={i === 0} inset={52}>
                    <div className="flex gap-3 p-4 lg:px-5">
                      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ok-tint text-ok" aria-hidden><Lightbulb className="h-3.5 w-3.5" strokeWidth={2} /></span>
                      <div className="min-w-0 flex-1">
                        <div className="text-headline font-semibold text-ink">{o.idea}</div>
                        {o.why_now && <p className="mt-1 text-callout text-ink-soft"><span className="font-semibold text-ink-mute">Why now: </span>{o.why_now}</p>}
                        <SourceLinks urls={o.source_urls} />
                      </div>
                    </div>
                  </Row>
                ))}
              </Rows>
            </Section>
          )}

          {n(brief.competitor_notes) > 0 && (
            <Section id="rs-others" title="What others do" count={brief.competitor_notes.length}>
              <Rows>
                {brief.competitor_notes.map((c, i) => (
                  <Row key={i} first={i === 0} inset={68}>
                    <div className="flex gap-4 p-4 lg:px-5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-footnote font-semibold text-canvas" aria-hidden>{(c.competitor || "?")[0]}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-headline font-semibold text-ink">{c.competitor}</span>
                          {c.url && <a href={safeHref(c.url)} target="_blank" rel="noopener noreferrer" className="hit text-footnote font-medium text-ink-soft underline decoration-ink/30 underline-offset-2 hover:decoration-ink">{hostOf(c.url)}</a>}
                        </div>
                        <p className="mt-1 text-callout text-ink-soft">{c.observation}</p>
                      </div>
                    </div>
                  </Row>
                ))}
              </Rows>
            </Section>
          )}

          {n(brief.sources) > 0 && (
            <Section id="rs-sources" title="Sources" count={brief.sources.length}>
              <Rows>
                {brief.sources.map((s, i) => (
                  <Row key={i} first={i === 0} inset={56}>
                    <a href={safeHref(s.url)} target="_blank" rel="noopener noreferrer" className="group flex min-h-[60px] items-center gap-3 px-4 py-3 transition-colors duration-100 hover:bg-[var(--hover)] active:bg-fill lg:px-5">
                      <span className="tnum w-6 shrink-0 text-right text-callout font-semibold text-ink-mute" aria-hidden>{i + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-callout font-semibold text-ink">{s.title || s.url}</span>
                        <span className="mt-1 inline-flex h-[22px] max-w-full items-center rounded-full bg-fill px-2 text-caption font-medium text-ink-soft"><span className="truncate">{hostOf(s.url)}</span></span>
                      </span>
                      <ArrowUpRight className="h-4 w-4 shrink-0 text-ink-icon transition-transform duration-quick group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
                    </a>
                  </Row>
                ))}
              </Rows>
            </Section>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
