import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Lightbulb, ShieldCheck, Check, X, ArrowUpRight, BookOpenText, RotateCcw, ChevronDown, AlertTriangle } from "lucide-react";
import { useData } from "../lib/store.jsx";
import { navigate, useLocation, Link } from "../lib/router.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { Button, Card, Chip, StatusChip, Segmented, Skeleton, EmptyState, cx } from "../components/ui.jsx";
import { Confirm } from "../components/Sheet.jsx";
import { KindLabel } from "../components/Health.jsx";
import { SCOPE_LABEL, PROPOSAL_STATUS, PROTECTED_NOTE, confidenceWords, diffWords, fileLabel } from "../lib/learning.js";
import { TYPE_META, itemTitle } from "../lib/model.js";
import { formatDate, relative } from "../lib/format.js";
import { list, listItem } from "../lib/motion.js";

const day = (v) => formatDate(v, { day: "numeric", month: "short", year: "numeric" });

export default function Lessons() {
  const d = useData();
  const { search } = useLocation();
  const loading = d.status === "loading" || (d.lessons === null && d.proposals === null && !d.learningFailed);
  const pending = (d.proposals || []).filter((p) => p.status === "pending");
  // No tab in the link: open on the updates while one waits for the owner, else on the lessons.
  const [chosen, setTabState] = useState(() => {
    const t = search.get("tab");
    return t === "updates" || t === "lessons" ? t : null;
  });
  // Decided once, when the data arrives, so deciding the last update doesn't flip the page to the other tab.
  const loaded = d.proposals !== null;
  useEffect(() => {
    if (!chosen && loaded) setTabState(pending.length ? "updates" : "lessons");
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const tab = chosen || (pending.length ? "updates" : "lessons");
  const setTab = (t) => { setTabState(t); navigate(`/lessons?tab=${t}`, { replace: true }); };
  const active = (d.lessons || []).filter((l) => l.status === "active");

  return (
    <div className="mx-auto max-w-[920px] px-4 py-6 sm:px-8 lg:py-10">
      <PageHeader
        title="Lessons"
        subtitle="What we learned from your reviews, and changes we'd like to make to our writing guides. Nothing changes until you approve it."
      />
      <Segmented
        className="mb-6"
        value={tab}
        onChange={setTab}
        layoutId="lessons-tab"
        label="Show"
        options={[
          { value: "updates", label: "Playbook updates", count: pending.length },
          { value: "lessons", label: "Lessons", count: active.length },
        ]}
      />
      {d.learningFailed && d.lessons === null && d.proposals === null ? (
        <Card><EmptyState icon={AlertTriangle} title="Couldn't load lessons">Check your internet. We try again every 30 seconds.</EmptyState></Card>
      ) : loading ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-36 rounded-2xl" />)}</div>
      ) : tab === "updates" ? (
        <Updates proposals={d.proposals || []} lessons={d.lessons || []} />
      ) : (
        <LessonList lessons={d.lessons || []} />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ playbook updates */
function Updates({ proposals, lessons }) {
  const pending = proposals.filter((p) => p.status === "pending").sort((a, b) => a.created_at.localeCompare(b.created_at));
  const done = proposals.filter((p) => p.status !== "pending");
  const [showDone, setShowDone] = useState(false);
  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3 rounded-2xl bg-info/[0.07] p-4 shadow-[inset_0_0_0_1px_rgb(var(--info)/0.14)]" data-testid="protected-note">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-info" />
        <div className="min-w-0 text-callout text-ink-soft">
          <div className="font-semibold text-ink">How this works</div>
          <p className="mt-0.5">The playbook is the set of guides we follow to write your blogs, pictures and reels. When your reviews show a pattern, we suggest a small change here. If you approve, it goes into the guide in the next weekly run.</p>
          <p className="mt-1.5 font-semibold text-ink">{PROTECTED_NOTE}</p>
        </div>
      </div>

      {pending.length ? (
        <motion.div variants={list} initial="initial" animate="animate" className="space-y-5">
          {pending.map((p) => <ProposalCard key={p.id} p={p} lessons={lessons} />)}
        </motion.div>
      ) : (
        <Card><EmptyState icon={BookOpenText} title="No changes to look at">When your reviews show a pattern, we suggest a change here. At most three a week.</EmptyState></Card>
      )}

      {done.length > 0 && (
        <div>
          <button type="button" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone} className="flex items-center gap-1.5 rounded-lg px-1 py-1 text-callout font-semibold text-ink-soft hover:text-ink">
            <ChevronDown className={cx("h-4 w-4 transition-transform", showDone && "rotate-180")} /> Earlier updates ({done.length})
          </button>
          {showDone && <div className="mt-3 space-y-4">{done.map((p) => <ProposalCard key={p.id} p={p} lessons={lessons} />)}</div>}
        </div>
      )}
    </div>
  );
}

function Diff({ before, after }) {
  const parts = useMemo(() => diffWords(before, after), [before, after]);
  const box = "min-w-0 whitespace-pre-wrap break-words rounded-xl px-3.5 py-3 text-[13.5px] leading-[21px] text-ink-soft";
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div>
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-faint">Now</div>
        <div className={cx(box, "bg-ink/[0.035]")} data-testid="diff-before">
          {parts.filter((x) => x.type !== "add").map((x, i) => (x.type === "del"
            ? <del key={i} className="rounded-[4px] bg-brand/[0.1] px-0.5 text-brand-deep decoration-brand-deep/60 dark:text-brand-bright"><span className="sr-only">[removed: </span>{x.text}<span className="sr-only">]</span></del>
            : <span key={i}>{x.text}</span>))}
        </div>
      </div>
      <div>
        <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-faint">After the change</div>
        <div className={cx(box, "bg-ok/[0.05] shadow-[inset_0_0_0_1px_rgb(var(--ok)/0.14)]")} data-testid="diff-after">
          {parts.filter((x) => x.type !== "del").map((x, i) => (x.type === "add"
            ? <ins key={i} className="rounded-[4px] bg-ok/[0.12] px-0.5 text-ok no-underline [text-decoration:underline_rgb(var(--ok)/0.5)_1.5px] [text-underline-offset:3px]"><span className="sr-only">[added: </span>{x.text}<span className="sr-only">]</span></ins>
            : <span key={i}>{x.text}</span>))}
        </div>
      </div>
    </div>
  );
}

function ProposalCard({ p, lessons }) {
  const d = useData();
  const [ask, setAsk] = useState(null); // 'approved' | 'rejected'
  const basedOn = (p.lesson_ids || []).map((id) => lessons.find((l) => l.id === id)).filter(Boolean);
  const guide = fileLabel(p.file);
  const pendingState = p.status === "pending";
  return (
    <motion.article variants={listItem} className="card overflow-hidden" data-testid="proposal" data-status={p.status}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2 px-5 pb-3 pt-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-headline font-semibold text-ink">{guide}{p.section ? <span className="font-medium text-ink-mute"> · {p.section}</span> : null}</h2>
          <div className="mt-0.5 text-[12.5px] text-ink-mute">
            Suggested {relative(p.created_at)}
            {p.status === "applied" && p.applied_at ? ` · in the guide since ${day(p.applied_at)}` : p.decided_at ? ` · ${p.status === "rejected" ? "rejected" : "approved"} ${day(p.decided_at)}` : ""}
          </div>
        </div>
        <StatusChip map={PROPOSAL_STATUS} status={p.status} />
      </div>
      <div className="space-y-4 px-5 pb-5">
        {p.rationale && (
          <div>
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-faint">Why</div>
            <p className="text-callout leading-[19px] text-ink-soft">{p.rationale}</p>
          </div>
        )}
        <Diff before={p.before} after={p.after} />
        {basedOn.length > 0 && (
          <div className="text-[12.5px] text-ink-mute">
            <span className="font-semibold text-ink-soft">Based on: </span>
            {basedOn.map((l, i) => <span key={l.id}>{i > 0 ? "; " : ""}“{l.rule}”</span>)}
          </div>
        )}
      </div>
      {pendingState && (
        <div className="hairline-t flex flex-col-reverse gap-2 bg-surface-sunken/60 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-end">
          <span className="text-[12px] text-ink-mute sm:mr-auto">Only this text changes. Nothing else in the guide.</span>
          <Button variant="secondary" icon={X} onClick={() => setAsk("rejected")}>Reject</Button>
          <Button variant="primary" icon={Check} onClick={() => setAsk("approved")}>Approve</Button>
        </div>
      )}
      <Confirm
        open={ask === "approved"}
        onClose={() => setAsk(null)}
        title="Approve this change?"
        description={`We change the ${guide.toLowerCase()} in the next weekly run. New blogs, pictures and reels follow the new text after that.`}
        confirmLabel="Approve change"
        onConfirm={() => d.actions.decideProposal(p, "approved").catch(() => {})}
      >
        <p className="rounded-xl bg-ink/[0.04] px-3.5 py-2.5 text-[12.5px] text-ink-soft">To change it back later, reject a future suggestion or ask us to undo it. {PROTECTED_NOTE.split(".")[0]}.</p>
      </Confirm>
      <Confirm
        open={ask === "rejected"}
        onClose={() => setAsk(null)}
        title="Reject this change?"
        description={`The ${guide.toLowerCase()} stays as it is now.`}
        confirmLabel="Reject change"
        tone="danger"
        onConfirm={() => d.actions.decideProposal(p, "rejected").catch(() => {})}
      />
    </motion.article>
  );
}

/* ------------------------------------------------------------------ lessons */
function LessonList({ lessons }) {
  const active = lessons.filter((l) => l.status === "active").sort((a, b) => Number(b.confidence) - Number(a.confidence));
  const retired = lessons.filter((l) => l.status === "retired");
  const [showRetired, setShowRetired] = useState(false);
  return (
    <div className="space-y-5">
      <p className="text-callout text-ink-mute">We follow these in every weekly run, most certain first. Stop using any lesson you don't agree with.</p>
      {active.length ? (
        <motion.ol variants={list} initial="initial" animate="animate" className="space-y-3">
          {active.map((l, i) => <LessonCard key={l.id} l={l} rank={i + 1} />)}
        </motion.ol>
      ) : (
        <Card><EmptyState icon={Lightbulb} title="No lessons yet">After each weekly run we look at what you approved and what you sent back, and write down what we learned.</EmptyState></Card>
      )}
      {retired.length > 0 && (
        <div>
          <button type="button" onClick={() => setShowRetired((v) => !v)} aria-expanded={showRetired} className="flex items-center gap-1.5 rounded-lg px-1 py-1 text-callout font-semibold text-ink-soft hover:text-ink">
            <ChevronDown className={cx("h-4 w-4 transition-transform", showRetired && "rotate-180")} /> Not used any more ({retired.length})
          </button>
          {showRetired && <ol className="mt-3 space-y-3">{retired.map((l) => <LessonCard key={l.id} l={l} />)}</ol>}
        </div>
      )}
    </div>
  );
}

function LessonCard({ l, rank }) {
  const d = useData();
  const [ask, setAsk] = useState(false);
  const conf = confidenceWords(l.confidence);
  const sources = (l.source_item_ids || []).map((id) => d.itemById.get(id)).filter(Boolean);
  const missing = (l.source_item_ids || []).length - sources.length;
  const retired = l.status === "retired";
  return (
    <motion.li variants={listItem} className={cx("card p-5", retired && "opacity-90")} data-testid="lesson" data-status={l.status}>
      <div className="flex items-start gap-3">
        {rank ? <span className="tnum mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-[12px] font-bold text-ink-soft" aria-hidden>{rank}</span> : null}
        <div className="min-w-0 flex-1">
          <h2 className={cx("text-body font-semibold leading-[21px]", retired ? "text-ink-mute" : "text-ink")}>{l.rule}</h2>
          {l.evidence && <p className="mt-1.5 text-callout leading-[19px] text-ink-soft"><span className="font-semibold text-ink-soft">Why we think so: </span>{l.evidence}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Chip size="sm" tone="neutral" dot={false}>{SCOPE_LABEL[l.scope] || "General"}</Chip>
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink-soft" data-testid="lesson-confidence">
              How sure: {conf.label}{conf.pct !== null ? ` (${conf.pct}%)` : ""}
              <KindLabel kind="estimate" />
            </span>
            <span className="text-[12px] text-ink-faint">Updated {relative(l.updated_at || l.created_at)}</span>
          </div>
          {(sources.length > 0 || missing > 0) && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] font-semibold text-ink-mute">Seen in:</span>
              {sources.map((it) => {
                const Icon = TYPE_META[it.type]?.icon;
                return (
                  <Link key={it.id} to={`/review/${it.id}?filter=all`} data-testid="lesson-source" className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full bg-surface px-2.5 text-[12px] font-medium text-ink-soft shadow-[0_0_0_1px_var(--hairline)] transition-colors hover:bg-surface-sunken hover:text-ink">
                    {Icon && <Icon className="h-3 w-3 shrink-0 text-ink-mute" />}
                    <span className="truncate">{it.type === "blog" ? itemTitle(it) : `${TYPE_META[it.type]?.label} · ${itemTitle(d.itemById.get(it.parent_id)) || itemTitle(it)}`}</span>
                    <ArrowUpRight className="h-3 w-3 shrink-0 opacity-60" aria-hidden />
                  </Link>
                );
              })}
              {missing > 0 && <span className="text-[12px] text-ink-faint">{missing === 1 ? "1 older piece" : `${missing} older pieces`}</span>}
            </div>
          )}
        </div>
      </div>
      <div className="mt-2 flex justify-end">
        {retired ? (
          <Button size="sm" variant="secondary" icon={RotateCcw} onClick={() => d.actions.setLessonStatus(l, "active").catch(() => {})}>Use again</Button>
        ) : (
          <Button size="sm" variant="ghost" icon={X} onClick={() => setAsk(true)}>Stop using</Button>
        )}
      </div>
      <Confirm
        open={ask}
        onClose={() => setAsk(false)}
        title="Stop using this lesson?"
        description="We stop following it from the next weekly run. You can turn it back on under Not used any more."
        confirmLabel="Stop using it"
        tone="danger"
        onConfirm={() => d.actions.setLessonStatus(l, "retired").catch(() => {})}
      >
        <p className="rounded-xl bg-ink/[0.04] px-3.5 py-2.5 text-callout text-ink-soft">“{l.rule}”</p>
      </Confirm>
    </motion.li>
  );
}
