import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Lightbulb, Lock, Check, X, ArrowUpRight, BookOpenText, RotateCcw, ChevronDown, AlertTriangle, Info } from "lucide-react";
import { useData } from "../lib/store.jsx";
import { navigate, useLocation, Link } from "../lib/router.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { Button, Card, StatusChip, Segmented, Skeleton, EmptyState, cx } from "../components/ui.jsx";
import { Confirm } from "../components/Sheet.jsx";
import { SCOPE_LABEL, PROPOSAL_STATUS, LESSON_STATUS, PROTECTED_NOTE, confidenceWords, diffWords, changedShare, fileLabel } from "../lib/learning.js";
import { TYPE_META, itemTitle } from "../lib/model.js";
import { formatDate, relative } from "../lib/format.js";
import { list, listItem } from "../lib/motion.js";

const day = (v) => formatDate(v, { day: "numeric", month: "short" });
const HOW_KEY = "dhiti.how-guides.seen";

/** UI-SPEC E.11: guide changes and lessons (D1: suggested lessons are never rules until the owner confirms them). */
export default function Lessons() {
  const d = useData();
  const { search } = useLocation();
  const loading = d.status === "loading" || (d.lessons === null && d.proposals === null && !d.learningFailed);
  const pending = (d.proposals || []).filter((p) => p.status === "pending");
  const lessons = d.lessons || [];
  const [chosen, setTabState] = useState(() => {
    const t = search.get("tab");
    return t === "updates" || t === "lessons" ? t : null;
  });
  // Decided once, when the data arrives, so deciding the last change doesn't flip the page to the other tab.
  const loaded = d.proposals !== null;
  useEffect(() => {
    if (!chosen && loaded) setTabState(pending.length ? "updates" : "lessons");
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  // A link to the other tab while this page is open (Today rows, search) switches the tab.
  const wanted = search.get("tab");
  useEffect(() => { if (wanted === "updates" || wanted === "lessons") setTabState(wanted); }, [wanted]);
  const tab = chosen || (pending.length ? "updates" : "lessons");
  const setTab = (t) => { setTabState(t); navigate(`/lessons?tab=${t}`, { replace: true }); };

  return (
    <div className="mx-auto max-w-[760px] px-4 pb-8 pt-2 md:px-6 md:pt-4 lg:px-10 lg:pt-10">
      <PageHeader title="Guides & lessons" subtitle="How Studio learns from your reviews. Nothing changes until you say yes." />
      <HowItWorks />
      <Segmented
        className="mb-6 w-full [&>button]:flex-1 lg:w-auto"
        value={tab}
        onChange={setTab}
        layoutId="lessons-tab"
        label="Show"
        options={[
          { value: "updates", label: "Guide changes", count: pending.length },
          // Both tabs count what waits for you (critique 1 #21); each group below shows its own count.
          { value: "lessons", label: "Lessons", count: lessons.filter((l) => l.status === "candidate").length },
        ]}
      />
      {d.learningFailed && d.lessons === null && d.proposals === null ? (
        <Card><EmptyState icon={AlertTriangle} title="Couldn't load guides and lessons">Check your internet. Studio tries again every 30 seconds.</EmptyState></Card>
      ) : loading ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-36 rounded-2xl" />)}</div>
      ) : tab === "updates" ? (
        <Updates proposals={d.proposals || []} lessons={lessons} />
      ) : (
        <LessonList lessons={lessons} />
      )}
    </div>
  );
}

/** Collapsed after the first visit (remembered in this browser). */
function HowItWorks() {
  const [open, setOpen] = useState(() => { try { return !localStorage.getItem(HOW_KEY); } catch { return true; } });
  useEffect(() => { try { localStorage.setItem(HOW_KEY, "1"); } catch { /* private mode */ } }, []);
  return (
    <Card className="mb-6 overflow-hidden" data-testid="protected-note">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left">
        <Info className="h-5 w-5 shrink-0 text-ink-mute" strokeWidth={1.75} />
        <span className="flex-1 text-callout font-semibold text-ink">How this works</span>
        <ChevronDown className={cx("h-5 w-5 text-ink-mute transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="px-4 pb-4 pl-12 text-callout text-ink-soft">
          <p>Studio follows writing guides for your blogs, pictures and reels. When your reviews show a pattern, it suggests a change or a lesson. You decide.</p>
          <p className="mt-2 flex items-start gap-2 font-medium text-ink"><Lock className="mt-0.5 h-4 w-4 shrink-0" /> {PROTECTED_NOTE}</p>
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ guide changes */
function Updates({ proposals, lessons }) {
  const pending = proposals.filter((p) => p.status === "pending").sort((a, b) => a.created_at.localeCompare(b.created_at));
  const done = proposals.filter((p) => p.status !== "pending");
  const [showDone, setShowDone] = useState(false);
  return (
    <div className="space-y-5">
      {pending.length ? (
        <motion.div variants={list} initial="initial" animate="animate" className="space-y-5">
          {pending.map((p) => <ProposalCard key={p.id} p={p} lessons={lessons} />)}
        </motion.div>
      ) : (
        <Card><EmptyState icon={BookOpenText} title="No guide changes waiting">Studio suggests them on Mondays when it sees a pattern.</EmptyState></Card>
      )}

      {done.length > 0 && (
        <div>
          <button type="button" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone} className="flex min-h-[44px] items-center gap-1.5 rounded-lg px-1 text-callout font-semibold text-ink-soft hover:text-ink">
            <ChevronDown className={cx("h-4 w-4 transition-transform", showDone && "rotate-180")} /> Earlier changes ({done.length})
          </button>
          {showDone && <div className="mt-3 space-y-4">{done.map((p) => <ProposalCard key={p.id} p={p} lessons={lessons} />)}</div>}
        </div>
      )}
    </div>
  );
}

/** D.11: merged runs, no whitespace marks, plain text when most of it changes, decided changes muted. */
function Diff({ before, after, decided }) {
  const parts = useMemo(() => diffWords(before, after), [before, after]);
  const most = useMemo(() => changedShare(before, after, parts) > 0.5, [before, after, parts]);
  const plain = decided || most;
  const box = cx("min-w-0 whitespace-pre-wrap break-words rounded-[10px] bg-surface-sunken px-4 py-3 text-callout", decided ? "text-ink-mute" : "text-ink-soft");
  const side = (keep, mark) => parts.filter((x) => x.type !== keep && x.side !== keep).map((x, i) => (x.type === mark
    ? (mark === "del"
      ? <del key={i} className="diff-del"><span className="sr-only">[removed: </span>{x.text}<span className="sr-only">]</span></del>
      : <ins key={i} className="diff-add"><span className="sr-only">[added: </span>{x.text}<span className="sr-only">]</span></ins>)
    : <span key={i}>{x.text}</span>));
  return (
    <div>
      {most && !decided && <p className="mb-2 text-footnote text-ink-mute">Most of this text changes.</p>}
      <div className="grid gap-3 lg:grid-cols-2">
        <div>
          <div className="mb-1.5 text-footnote font-semibold text-ink-mute">Now</div>
          <div className={box} data-testid="diff-before">{plain ? before.replace(/\n+$/, "") : side("add", "del")}</div>
        </div>
        <div>
          <div className="mb-1.5 text-footnote font-semibold text-ink-mute">After the change</div>
          <div className={box} data-testid="diff-after">{plain ? after.replace(/\n+$/, "") : side("del", "add")}</div>
        </div>
      </div>
    </div>
  );
}

function ProposalCard({ p, lessons }) {
  const d = useData();
  const [ask, setAsk] = useState(false);
  const basedOn = (p.lesson_ids || []).map((id) => lessons.find((l) => l.id === id)).filter(Boolean);
  const guide = fileLabel(p.file);
  const pendingState = p.status === "pending";
  return (
    <motion.article variants={listItem} className="card overflow-hidden" data-testid="proposal" data-status={p.status}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 pb-3 pt-4 lg:px-6 lg:pt-6">
        <div className="min-w-0 flex-1">
          <h2 className={cx("text-headline font-semibold", pendingState ? "text-ink" : "text-ink-soft")}>{guide}{p.section ? ` · ${p.section}` : ""}</h2>
          <div className="mt-0.5 text-footnote text-ink-mute">
            Suggested {relative(p.created_at)}
            {p.status === "applied" && p.applied_at ? ` · in the guide since ${day(p.applied_at)}` : p.decided_at && !pendingState ? ` · ${p.status === "rejected" ? "rejected" : "approved"} ${day(p.decided_at)}` : ""}
          </div>
        </div>
        <StatusChip map={PROPOSAL_STATUS} status={p.status} />
      </div>
      <div className="space-y-4 px-4 pb-4 lg:px-6 lg:pb-6">
        {p.rationale && (
          <div>
            <div className="mb-1 text-footnote font-semibold text-ink-mute">Why</div>
            <p className="text-callout text-ink-soft">{p.rationale}</p>
          </div>
        )}
        <Diff before={p.before} after={p.after} decided={!pendingState} />
        {basedOn.length > 0 && (
          <div className="text-footnote text-ink-mute">
            <span className="font-semibold text-ink-soft">Based on: </span>
            {basedOn.map((l, i) => <span key={l.id}>{i > 0 ? "; " : ""}“{l.rule}”</span>)}
          </div>
        )}
      </div>
      {pendingState && (
        <div className="hairline-t px-4 py-3 sm:flex sm:items-center sm:gap-2 lg:px-6">
          <p className="mb-3 text-footnote text-ink-mute sm:mb-0 sm:mr-auto">Only this text changes. Nothing else in the guide.</p>
          <Decision>
            <Button variant="secondary" icon={X} onClick={() => d.actions.decideProposal(p, "rejected").catch(() => {})} data-testid="proposal-reject">Reject</Button>
            <Button variant="primary" icon={Check} onClick={() => setAsk(true)} data-testid="proposal-approve">Approve</Button>
          </Decision>
        </div>
      )}
      <Confirm
        open={ask}
        onClose={() => setAsk(false)}
        title="Approve this change?"
        description={`Studio adds it to the ${guide.toLowerCase()} on Monday, with the new blogs. To undo it later, ask for the guide to be edited back.`}
        confirmLabel="Approve change"
        onConfirm={() => d.actions.decideProposal(p, "approved").catch(() => {})}
      />
    </motion.article>
  );
}

/** One decision layout everywhere (critique 1 #17): secondary left, primary right; two equal columns on a phone. */
function Decision({ children }) {
  return <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">{children}</div>;
}

/* ------------------------------------------------------------------ lessons (D1) */
function LessonList({ lessons }) {
  const suggested = lessons.filter((l) => l.status === "candidate").sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));
  const following = lessons.filter((l) => l.status === "active").sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));
  const retired = lessons.filter((l) => l.status === "retired");
  const [showRetired, setShowRetired] = useState(false);
  if (!lessons.length) return <Card><EmptyState icon={Lightbulb} title="No lessons yet">Studio suggests lessons on Mondays.</EmptyState></Card>;
  return (
    <div className="space-y-8">
      <section data-testid="lessons-suggested">
        <h2 className="text-title-3 font-semibold text-ink">Suggested · not used yet ({suggested.length})</h2>
        <p className="mt-1 text-callout text-ink-mute">Studio noticed these. They are not used until you confirm them.</p>
        {suggested.length ? (
          <ol className="mt-3 space-y-3">{suggested.map((l) => <LessonCard key={l.id} l={l} />)}</ol>
        ) : <p className="mt-3 text-callout text-ink-mute">Nothing suggested right now.</p>}
      </section>
      <section data-testid="lessons-following">
        <h2 className="text-title-3 font-semibold text-ink">Following ({following.length})</h2>
        <p className="mt-1 text-callout text-ink-mute">Lessons you confirmed. Studio follows them from now on.</p>
        {following.length ? (
          <ol className="mt-3 space-y-3">{following.map((l) => <LessonCard key={l.id} l={l} />)}</ol>
        ) : <p className="mt-3 text-callout text-ink-mute">None yet. Confirm a suggested lesson to follow it.</p>}
      </section>
      {retired.length > 0 && (
        <section>
          <button type="button" onClick={() => setShowRetired((v) => !v)} aria-expanded={showRetired} className="flex min-h-[44px] items-center gap-1.5 rounded-lg px-1 text-callout font-semibold text-ink-soft hover:text-ink">
            <ChevronDown className={cx("h-4 w-4 transition-transform", showRetired && "rotate-180")} /> Not used ({retired.length})
          </button>
          {showRetired && <ol className="mt-3 space-y-3">{retired.map((l) => <LessonCard key={l.id} l={l} />)}</ol>}
        </section>
      )}
    </div>
  );
}

function LessonCard({ l }) {
  const d = useData();
  const sources = (l.source_item_ids || []).map((id) => d.itemById.get(id)).filter(Boolean);
  const n = (l.source_item_ids || []).length;
  const seen = n ? `Seen in ${n} ${n === 1 ? "piece" : "pieces"}` : "From your general feedback";
  const status = l.status;
  const muted = status === "retired";
  return (
    <li className={cx("card p-4 lg:p-6", muted && "opacity-90")} data-testid="lesson" data-status={status}>
      {/* The rule gets the full width; the status chip sits on the meta line (critique 1 #21). */}
      <h3 className={cx("text-headline font-semibold", muted ? "text-ink-mute" : "text-ink")}>{l.rule}</h3>
      {l.evidence && <p className="mt-1.5 text-callout text-ink-soft">Why: {l.evidence}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
        <StatusChip map={LESSON_STATUS} status={status} size="sm" />
        <p className="text-footnote text-ink-mute" data-testid="lesson-confidence">
          {status === "candidate"
            ? `${seen} · How sure: ${confidenceWords(l.confidence).label} (estimate)`
            : status === "active"
              ? `You confirmed this on ${day(l.updated_at || l.created_at)} · ${seen}`
              : `${SCOPE_LABEL[l.scope] || "General"} · ${seen}`}
        </p>
      </div>
      {sources.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {sources.map((it) => {
            const Icon = TYPE_META[it.type]?.icon;
            return (
              <Link key={it.id} to={`/review/${it.id}?filter=all`} data-testid="lesson-source" className="hit inline-flex h-11 max-w-full items-center gap-1.5 rounded-full bg-fill px-3.5 lg:h-8 lg:px-3 text-footnote font-medium text-ink-soft transition-colors hover:bg-fill-strong hover:text-ink">
                {Icon && <Icon className="h-3.5 w-3.5 shrink-0 text-ink-mute" />}
                <span className="truncate">{it.type === "blog" ? itemTitle(it) : `${TYPE_META[it.type]?.label} · ${itemTitle(d.itemById.get(it.parent_id)) || itemTitle(it)}`}</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden />
              </Link>
            );
          })}
        </div>
      )}
      <div className="mt-4">
        {status === "candidate" && (
          <Decision>
            <Button variant="secondary" icon={X} onClick={() => d.actions.setLessonStatus(l, "retired")} data-testid="lesson-dismiss">Dismiss</Button>
            <Button variant="primary" icon={Check} onClick={() => d.actions.setLessonStatus(l, "active")} data-testid="lesson-confirm">Confirm</Button>
          </Decision>
        )}
        {status === "active" && <div className="flex justify-end"><Button variant="plain" icon={X} onClick={() => d.actions.setLessonStatus(l, "retired")} data-testid="lesson-stop">Stop following</Button></div>}
        {status === "retired" && <div className="flex justify-end"><Button variant="plain" icon={RotateCcw} onClick={() => d.actions.setLessonStatus(l, "active")}>Follow again</Button></div>}
      </div>
    </li>
  );
}
