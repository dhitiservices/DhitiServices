import { useEffect, useMemo, useState } from "react";
import { m as motion } from "framer-motion";
import { Lightbulb, Lock, Check, X, ChevronRight, RotateCcw, ChevronDown, AlertTriangle, Info } from "lucide-react";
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

/**
 * UI-SPEC E.11: one list, "Suggestions from your reviews" (critique 2 #7): guide changes and suggested lessons
 * together, each with No thanks / Approve. A suggested lesson that a pending guide change is based on is not asked
 * separately (the answer to the change is the answer to that lesson). D1: a lesson is never a rule until the owner
 * says yes. Then what Studio follows, then the decided history.
 */
export default function Lessons() {
  const d = useData();
  const loading = d.status === "loading" || (d.lessons === null && d.proposals === null && !d.learningFailed);
  const proposals = d.proposals || [];
  const lessons = d.lessons || [];
  const pending = proposals.filter((p) => p.status === "pending");
  const carried = new Set(pending.flatMap((p) => p.lesson_ids || []));
  const suggestions = [
    ...pending.map((p) => ({ kind: "change", at: p.created_at, p })),
    ...lessons.filter((l) => l.status === "candidate" && !carried.has(l.id)).map((l) => ({ kind: "lesson", at: l.created_at, l })),
  ].sort((x, y) => String(x.at).localeCompare(String(y.at)));
  const following = lessons.filter((l) => l.status === "active").sort((a, b) => (b.updated_at || "").localeCompare(a.updated_at || ""));
  const decided = proposals.filter((p) => p.status !== "pending");
  const retired = lessons.filter((l) => l.status === "retired");
  const [showDone, setShowDone] = useState(false);
  const [showRetired, setShowRetired] = useState(false);

  return (
    <div className="page">
      <div className="page-read">
        <PageHeader title="Guides & lessons" subtitle="How Studio learns from your reviews. Nothing changes until you say yes." />
        <HowItWorks />
        {d.learningFailed && d.lessons === null && d.proposals === null ? (
          <Card><EmptyState icon={AlertTriangle} title="Couldn't load guides and lessons">Check your internet. Studio tries again every 30 seconds.</EmptyState></Card>
        ) : loading ? (
          <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-36 rounded-control" />)}</div>
        ) : (
          <div className="space-y-10">
            <section data-testid="suggestions">
              <h2 className="text-title-2 font-bold text-ink">Suggestions from your reviews{suggestions.length ? <>{" "}<span className="tnum ml-1 font-semibold text-ink-mute">{suggestions.length}</span></> : null}</h2>
              <p className="mt-1 text-callout text-ink-mute">Studio noticed these in your reviews. Nothing is used until you approve it.</p>
              {suggestions.length ? (
                <motion.ol variants={list} initial="initial" animate="animate" className="mt-4 space-y-4">
                  {suggestions.map((x) => (x.kind === "change"
                    ? <ProposalCard key={x.p.id} p={x.p} lessons={lessons} />
                    : <LessonCard key={x.l.id} l={x.l} />))}
                </motion.ol>
              ) : (
                <Card className="mt-4"><EmptyState icon={Lightbulb} title="Nothing waiting">Studio suggests changes on Mondays when it sees a pattern in your reviews.</EmptyState></Card>
              )}
            </section>

            <section data-testid="lessons-following">
              <h2 className="text-title-2 font-bold text-ink">Studio follows these{" "}<span className="tnum ml-1 font-semibold text-ink-mute">{following.length}</span></h2>
              <p className="mt-1 text-callout text-ink-mute">Lessons you approved.</p>
              {following.length ? (
                <ol className="mt-4 space-y-3">{following.map((l) => <LessonCard key={l.id} l={l} />)}</ol>
              ) : <p className="mt-3 text-callout text-ink-mute">None yet.</p>}
            </section>

            {(decided.length > 0 || retired.length > 0) && (
              <section className="space-y-2">
                {decided.length > 0 && (
                  <div>
                    <button type="button" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone} className="flex min-h-[44px] items-center gap-1.5 rounded-tag px-1 text-callout font-semibold text-ink-soft hover:text-ink">
                      <ChevronDown className={cx("h-4 w-4 transition-transform", showDone && "rotate-180")} /> Earlier guide changes ({decided.length})
                    </button>
                    {showDone && <ol className="mt-3 space-y-4">{decided.map((p) => <ProposalCard key={p.id} p={p} lessons={lessons} />)}</ol>}
                  </div>
                )}
                {retired.length > 0 && (
                  <div>
                    <button type="button" onClick={() => setShowRetired((v) => !v)} aria-expanded={showRetired} className="flex min-h-[44px] items-center gap-1.5 rounded-tag px-1 text-callout font-semibold text-ink-soft hover:text-ink">
                      <ChevronDown className={cx("h-4 w-4 transition-transform", showRetired && "rotate-180")} /> Lessons not used ({retired.length})
                    </button>
                    {showRetired && <ol className="mt-3 space-y-3">{retired.map((l) => <LessonCard key={l.id} l={l} />)}</ol>}
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Open on the first visit on a wide screen only; on a phone it starts closed, so the first decision is on the first
 * screen (critique 2 #8). The choice is remembered in this browser.
 */
function HowItWorks() {
  const [open, setOpen] = useState(() => {
    try {
      const v = localStorage.getItem(HOW_KEY);
      if (v === "open") return true;
      if (v) return false;
    } catch { /* private mode */ }
    return typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;
  });
  const toggle = () => setOpen((v) => { try { localStorage.setItem(HOW_KEY, v ? "closed" : "open"); } catch { /* private mode */ } return !v; });
  useEffect(() => { try { if (!localStorage.getItem(HOW_KEY)) localStorage.setItem(HOW_KEY, "closed"); } catch { /* private mode */ } }, []);
  return (
    <Card className="mb-8 overflow-hidden" data-testid="protected-note">
      <button type="button" onClick={toggle} aria-expanded={open} className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left">
        <Info className="h-5 w-5 shrink-0 text-ink-mute" strokeWidth={1.75} />
        <span className="flex-1 text-callout font-semibold text-ink">How this works</span>
        <ChevronDown className={cx("h-5 w-5 text-ink-mute transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="px-4 pb-4 pl-12 text-callout text-ink-soft">
          <p>Studio follows writing guides for your blogs, pictures and reels. When your reviews show a pattern, it suggests a change to a guide or a lesson to follow. You decide.</p>
          <p className="mt-2 flex items-start gap-2 font-medium text-ink"><Lock className="mt-0.5 h-4 w-4 shrink-0" /> {PROTECTED_NOTE}</p>
        </div>
      )}
    </Card>
  );
}

/** D.11: merged runs, no whitespace marks, plain text when most of it changes, decided changes muted. */
function Diff({ before, after, decided }) {
  const parts = useMemo(() => diffWords(before, after), [before, after]);
  const most = useMemo(() => changedShare(before, after, parts) > 0.5, [before, after, parts]);
  const plain = decided || most;
  const box = cx("min-w-0 whitespace-pre-wrap break-words rounded-control bg-surface-sunken px-4 py-3 text-callout", decided ? "text-ink-mute" : "text-ink-soft");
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
    <motion.li variants={listItem} className="card overflow-hidden" data-testid="proposal" data-status={p.status}>
      <div className="flex items-start gap-3 px-4 pb-3 pt-4 lg:px-6 lg:pt-6">
        <div className="min-w-0 flex-1">
          <h3 className={cx("text-headline font-semibold", pendingState ? "text-ink" : "text-ink-soft")}>{p.section ? `${guide}: ${p.section}` : guide}</h3>
          {/* On a phone the status sits on this line, so the title doesn't wrap around it (critique 2 #8). */}
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-footnote text-ink-mute">
            {!pendingState && <span className="sm:hidden"><StatusChip map={PROPOSAL_STATUS} status={p.status} size="sm" /></span>}
            <span>
              Change to a guide · suggested {relative(p.created_at)}
              {p.status === "applied" && p.applied_at ? ` · in the guide since ${day(p.applied_at)}` : p.decided_at && !pendingState ? ` · ${p.status === "rejected" ? "not used" : "approved"} ${day(p.decided_at)}` : ""}
            </span>
          </div>
        </div>
        {!pendingState && <span className="hidden shrink-0 sm:block"><StatusChip map={PROPOSAL_STATUS} status={p.status} /></span>}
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
            <span className="font-semibold text-ink-soft">From your reviews: </span>
            {basedOn.map((l, i) => <span key={l.id}>{i > 0 ? "; " : ""}“{l.rule}”</span>)}
          </div>
        )}
      </div>
      {pendingState && (
        <div className="hairline-t px-4 py-3 sm:flex sm:items-center sm:gap-2 lg:px-6">
          <p className="mb-3 text-footnote text-ink-mute sm:mb-0 sm:mr-auto">Only this text changes. Nothing else in the guide.</p>
          <Decision>
            <Button variant="secondary" icon={X} onClick={() => d.actions.decideProposal(p, "rejected").catch(() => {})} data-testid="proposal-reject">No thanks</Button>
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
    </motion.li>
  );
}

/** One decision layout everywhere (critique 1 #17): secondary left, primary right; two equal columns on a phone. */
function Decision({ children }) {
  return <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">{children}</div>;
}

function LessonCard({ l }) {
  const d = useData();
  const sources = (l.source_item_ids || []).map((id) => d.itemById.get(id)).filter(Boolean);
  const n = (l.source_item_ids || []).length;
  const allBlogs = sources.length === n && sources.every((it) => it.type === "blog");
  const seen = n ? `Seen in ${n} ${allBlogs ? (n === 1 ? "blog" : "blogs") : n === 1 ? "piece" : "pieces"}` : "From your notes";
  const status = l.status;
  const muted = status === "retired";
  const scope = SCOPE_LABEL[l.scope] || "General";
  // One meta line, no repeats (critique 2 #7): "Lesson · Google search · Seen in 1 blog · not sure yet".
  const meta = status === "candidate"
    ? `Lesson · ${scope} · ${seen} · ${confidenceWords(l.confidence).label}`
    : status === "active"
      ? `${scope} · approved ${day(l.updated_at || l.created_at)} · ${seen}`
      : `${scope} · ${seen}`;
  return (
    <motion.li variants={listItem} className={cx("card p-4 lg:p-6", muted && "opacity-90")} data-testid="lesson" data-status={status}>
      <h3 className={cx("text-headline font-semibold", muted ? "text-ink-mute" : "text-ink")}>{l.rule}</h3>
      <p className="mt-1 text-footnote text-ink-mute" data-testid="lesson-confidence">{meta}</p>
      {l.evidence && <p className="mt-2 text-callout text-ink-soft">{l.evidence}</p>}
      {sources.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {sources.map((it) => {
            const Icon = TYPE_META[it.type]?.icon;
            return (
              <Link key={it.id} to={`/review/${it.id}?filter=all`} data-testid="lesson-source" className="hit inline-flex h-11 max-w-full items-center gap-1.5 rounded-full bg-fill px-3.5 lg:h-8 lg:px-3 text-footnote font-medium text-ink-soft transition-colors hover:bg-fill-strong hover:text-ink">
                {Icon && <Icon className="h-3.5 w-3.5 shrink-0 text-ink-mute" />}
                <span className="truncate">{it.type === "blog" ? itemTitle(it) : `${TYPE_META[it.type]?.label} · ${itemTitle(d.itemById.get(it.parent_id)) || itemTitle(it)}`}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden />
              </Link>
            );
          })}
        </div>
      )}
      <div className="mt-4">
        {status === "candidate" && (
          <Decision>
            <Button variant="secondary" icon={X} onClick={() => d.actions.setLessonStatus(l, "retired")} data-testid="lesson-dismiss">No thanks</Button>
            <Button variant="primary" icon={Check} onClick={() => d.actions.setLessonStatus(l, "active")} data-testid="lesson-confirm">Approve</Button>
          </Decision>
        )}
        {status === "active" && <div className="flex justify-end"><Button variant="plain" icon={X} onClick={() => d.actions.setLessonStatus(l, "retired")} data-testid="lesson-stop">Stop following</Button></div>}
        {status === "retired" && <div className="flex justify-end"><Button variant="plain" icon={RotateCcw} onClick={() => d.actions.setLessonStatus(l, "active")}>Follow again</Button></div>}
      </div>
    </motion.li>
  );
}
