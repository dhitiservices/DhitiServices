// Market (v6.10, Module 3 "Market & Competitor Intelligence"; UI-SPEC "V6.10 Market page"). The helper is Scout.
//
// /market: the brief of the chosen week (week picker when there are several; at most 5 items, each with its source, published
// and verified dates, or "Nothing material"), the opportunities Scout suggests (New / Queued / Used /
// Dismissed), the competitors (suggested ones to confirm or reject, up to 8 watched with their pages, the ones not
// watched), the page changes of the last 30 days (text only, never rendered as HTML) and the monthly review.
// Data: backend.fetchMarket (market_briefs, market_items, opportunities, competitors, competitor_pages with the granted
// columns only, competitor_changes, competitor_reviews), loaded by this page only. The writes are the RPCs
// competitor_set_status and opportunity_act; after each one the page reloads from the database.
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Radar, AlertTriangle, RotateCcw, CalendarDays, ChevronDown, Check, CheckCircle2, ArrowUpRight, X, Eye, EyeOff,
  PenLine, UsersRound, Undo2, Lightbulb, ChevronRight, History, FileSearch,
} from "lucide-react";
import { useData } from "../lib/store.jsx";
import { useToast } from "../components/Toast.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { List, ListRow } from "../components/List.jsx";
import { Sheet } from "../components/Sheet.jsx";
import { Button, Chip, Segmented, EmptyState, Skeleton, Card, Counter, cx } from "../components/ui.jsx";
import { useIsMobile } from "../components/Sheet.jsx";
import { AgentAvatar } from "../components/Agent.jsx";
import { AGENT_BY_KEY } from "../lib/agents-registry.js";
import { relative, weekStartIST } from "../lib/format.js";
import { safeHref } from "../lib/safe.js";
import {
  itemKind, oppKind, OPP_TABS, canAct, COMPETITOR_MAX, NOTE_MAX, canMoveCompetitor, friendlyError, briefWeekLabel,
  monthLabel, shortDayLabel, dayLabel, domainLabel, pagePath, diffLines, recentChanges, readReview,
} from "../lib/market.js";
import { splitRefs } from "../lib/leads.js";
import { jobState, monthAge, newestOf, weekAge } from "../lib/truth.js";

const TAB_KEY = "dhiti.market.tab";
const SECTION = "mb-10 lg:mb-14";
const SCOUT = AGENT_BY_KEY["market-watch"];

/* ------------------------------------------------------------------ data */
function useMarket(backend) {
  const [state, setState] = useState({ status: "loading", data: null, error: null });
  const load = useCallback(async () => {
    try {
      const data = await backend.fetchMarket();
      setState({ status: "ready", data, error: null });
      return data;
    } catch (error) {
      setState((s) => ({ status: s.data ? "ready" : "error", data: s.data, error }));
      throw error;
    }
  }, [backend]);
  useEffect(() => { load().catch(() => {}); }, [load]);
  return { ...state, load };
}

function ExtLink({ href, children, className, label, testid }) {
  const safe = safeHref(href);
  if (!safe) return <span className={className}>{children}</span>;
  return <a href={safe} target="_blank" rel="noopener noreferrer" aria-label={label} className={cx("text-ink underline decoration-ink/30 underline-offset-2 hover:decoration-ink", className)} data-testid={testid}>{children}</a>;
}

function SectionHead({ id, title, aside, children }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 lg:mb-4">
      <h2 id={id} className="text-title-2 font-semibold text-ink">{title}</h2>
      {aside && <span className="text-footnote text-ink-mute">{aside}</span>}
      {children}
    </div>
  );
}

/** Small print under a block: the house footnote, aligned with the card edge. */
const Foot = ({ children, className }) => <p className={cx("mt-2 text-footnote text-ink-mute", className)}>{children}</p>;

export default function Market() {
  const d = useData();
  const m = useMarket(d.backend);
  const toast = useToast();
  const [weekSel, setWeekSel] = useState(null);
  const [weekOpen, setWeekOpen] = useState(false);
  const [busy, setBusy] = useState(null); // the id being saved

  const data = m.data;
  const thisMon = weekStartIST();
  const briefs = useMemo(() => [...(data?.briefs || [])].sort((a, b) => String(b.week_start).localeCompare(String(a.week_start))), [data?.briefs]);
  // This week is always offered (so a missing brief shows as missing), then every week with a brief.
  const weeks = useMemo(() => [...new Set([thisMon, ...briefs.map((b) => String(b.week_start).slice(0, 10))])].sort((a, b) => b.localeCompare(a)), [briefs, thisMon]);
  const week = weekSel && weeks.includes(weekSel) ? weekSel : thisMon;
  const brief = briefs.find((b) => String(b.week_start).slice(0, 10) === week) || null;
  const itemsById = useMemo(() => new Map((data?.items || []).map((x) => [x.id, x])), [data?.items]);
  const compById = useMemo(() => new Map((data?.competitors || []).map((c) => [c.id, c])), [data?.competitors]);

  // /market#competitors (from the AI Team) scrolls to the competitors once they are on screen.
  useEffect(() => {
    if (m.status !== "ready" || !window.location.hash) return;
    const el = document.getElementById(window.location.hash.slice(1));
    if (el) requestAnimationFrame(() => el.scrollIntoView({ block: "start" }));
  }, [m.status]);

  /** One owner action: the RPC, then a reload from the database. Returns true when it saved. */
  const act = async (key, fn, done) => {
    setBusy(key);
    try {
      await fn();
      await m.load().catch(() => {});
      toast({ tone: "ok", ...done });
      return true;
    } catch (e) {
      toast({ tone: "danger", ...friendlyError(e) });
      await m.load().catch(() => {});
      return false;
    } finally { setBusy(null); }
  };

  if (m.status === "error") {
    return (
      <div className="page page-read" data-testid="market-page">
        <PageHeader title="Market" />
        <Card data-testid="market-error">
          <EmptyState icon={AlertTriangle} title="Couldn't load the market brief" action={<Button variant="primary" icon={RotateCcw} onClick={() => m.load().catch(() => {})}>Try again</Button>}>
            {m.error?.message ? `Details: ${m.error.message}` : "Check your internet and try again."}
          </EmptyState>
        </Card>
      </div>
    );
  }
  const loading = m.status === "loading";

  return (
    <div className="page" data-testid="market-page">
      <div>
        <PageHeader
          title="Market"
          subtitle="What changed in the travel market and at competitors, and what Scout suggests doing about it. Nothing is published or sent from here."
          actions={weeks.length > 1 ? (
            <Button variant="secondary" icon={CalendarDays} iconRight={ChevronDown} onClick={() => setWeekOpen(true)} data-testid="market-week">
              Week of {briefWeekLabel(week)}
            </Button>
          ) : null}
        />

        {loading ? (
          <div className="space-y-4" aria-busy>
            <Skeleton className="h-44 rounded-sheet lg:h-52 lg:rounded-hero" />
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-40 rounded-card" />)}
          </div>
        ) : (
          <>
            <BriefSection
              week={week}
              thisMon={thisMon}
              brief={brief}
              items={(data.items || []).filter((x) => String(x.week_start).slice(0, 10) === week)}
              compById={compById}
              job={jobState("brief", { at: newestOf(briefs, "created_at") })}
              latest={briefs[0] && String(briefs[0].week_start).slice(0, 10) !== week ? briefs[0] : null}
              onLatest={() => setWeekSel(String(briefs[0].week_start).slice(0, 10))}
            />
            <OpportunitiesSection opps={data.opportunities || []} itemsById={itemsById} busy={busy} act={act} backend={d.backend} />
            <CompetitorsSection competitors={data.competitors || []} pages={data.pages || []} busy={busy} act={act} backend={d.backend} />
            <ChangesSection changes={data.changes || []} compById={compById} pages={data.pages || []} />
            <ReviewSection reviews={data.reviews || []} failed={data.reviewsFailed} />
          </>
        )}
      </div>

      <WeekSheet open={weekOpen} onClose={() => setWeekOpen(false)} weeks={weeks} briefs={briefs} thisMon={thisMon} value={week} onChange={(w) => { setWeekSel(w); setWeekOpen(false); }} />
    </div>
  );
}

/* ------------------------------------------------------------------ the brief */
/** The age of a brief, idea or review older than two weeks (lib/truth.js). Nothing for a fresh one. */
const Age = ({ line, className }) => (line ? <p className={cx("text-footnote font-medium text-warn", className)} data-testid="age-line">{line}</p> : null);

function BriefSection({ week, thisMon, brief, items, compById, latest, onLatest, job }) {
  const old = brief ? weekAge(week) : null;
  const title = `${week === thisMon ? "This week's brief" : "Brief"} · ${briefWeekLabel(week)}`;
  const read = brief ? `${brief.changes_read || 0} competitor ${brief.changes_read === 1 ? "change" : "changes"}` : "";
  // The page's one hero (hero-cream): the brief's headline, its counts, and who wrote it. The heading is the eyebrow.
  const eyebrow = (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h2 id="brief-h" className="eyebrow-caps text-ink-soft">{title}</h2>
        {brief?.created_at && <p className="mt-1 text-footnote text-ink-mute">Scout · written {relative(brief.created_at)}</p>}
        <Age line={old} className="mt-1" />
      </div>
      <AgentAvatar agent={SCOUT} size={40} className="max-sm:hidden" />
      <AgentAvatar agent={SCOUT} size={28} className="sm:hidden" />
    </div>
  );
  return (
    <section className={SECTION} data-testid="market-brief" data-week={week} data-state={!brief ? "none" : brief.nothing_material ? "nothing" : "items"} aria-labelledby="brief-h">
      {!brief ? (
        <>
          <SectionHead id="brief-h" title={title} />
          <Card data-testid="brief-none">
            <EmptyState
              icon={Radar}
              title={week === thisMon ? "No brief for this week" : "No brief that week"}
              action={latest ? <Button variant="secondary" onClick={onLatest} data-testid="brief-latest">See the brief of {briefWeekLabel(latest.week_start)}</Button> : null}
            >
              {job.rule} {job.words}
            </EmptyState>
          </Card>
        </>
      ) : brief.nothing_material ? (
        <Card variant="hero-cream" className="relative p-5 lg:p-8" data-testid="brief-nothing">
          {eyebrow}
          <div className="mt-5 flex items-start gap-3 lg:mt-6">
            <CheckCircle2 className="mt-1 h-6 w-6 shrink-0 text-ok" strokeWidth={1.75} aria-hidden />
            <div className="min-w-0">
              <p className="text-title-2 font-semibold text-ink lg:text-title-1">{week === thisMon ? "Nothing material this week." : "Nothing material that week."}</p>
              <p className="mt-2 max-w-[60ch] text-callout text-ink-soft" data-testid="brief-changes-read">
                Scout read {read} and found nothing that changes what Dhiti should do.
              </p>
              {brief.summary && !/^nothing material\.?$/i.test(brief.summary.trim()) && <p className="mt-2 text-footnote text-ink-mute">{brief.summary}</p>}
            </div>
          </div>
        </Card>
      ) : (
        <>
          <Card variant="hero-cream" className="relative p-5 lg:p-8" data-testid="brief-summary">
            {eyebrow}
            <p className="mt-5 max-w-[46ch] text-pretty text-title-2 font-semibold text-ink lg:mt-6 lg:text-title-1">{brief.summary}</p>
            <p className="tnum mt-4 text-footnote text-ink-soft">{brief.item_count} {brief.item_count === 1 ? "item" : "items"} · {read} read</p>
          </Card>
          <ol className="mt-4 space-y-3 lg:mt-5 lg:space-y-4">
            {items.slice(0, 5).map((it, i) => <BriefItem key={it.id} it={it} n={i + 1} comp={it.competitor_id ? compById.get(it.competitor_id) : null} />)}
          </ol>
        </>
      )}
    </section>
  );
}

function BriefItem({ it, comp, n }) {
  const k = itemKind(it.kind);
  const dom = domainLabel(it.source_url);
  return (
    <li id={`item-${it.id}`} className="card scroll-mt-24 p-4 lg:flex lg:gap-6 lg:p-6" data-testid="brief-item" data-kind={it.kind}>
      {/* Desktop: the item's place in the brief as a quiet numeral, so five items read as one list. */}
      {n != null && <span className="num hidden w-8 shrink-0 pt-0.5 text-num-m text-ink-mute lg:block" aria-hidden>{String(n).padStart(2, "0")}</span>}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip size="sm" tone={k.tone}>{k.label}</Chip>
          {comp && <Chip size="sm" tone="neutral">{comp.name}</Chip>}
        </div>
        <h3 className="mt-2.5 text-title-3 font-semibold text-ink">{it.title}</h3>
        <p className="mt-1.5 max-w-[72ch] text-callout text-ink-soft"><span className="font-semibold text-ink">Why it matters: </span>{it.why_it_matters}</p>
        {it.quote && <blockquote className="mt-3 max-w-[72ch] rounded-r-tag border-l-2 border-[color:var(--separator)] bg-surface-sunken px-3 py-2 text-callout text-ink-soft" data-testid="item-quote">“{it.quote}”</blockquote>}
        <div className="mt-2 flex flex-wrap items-center gap-x-4">
          <ExtLink href={it.source_url} className="inline-flex min-h-[44px] max-w-full items-center gap-1 py-1 text-callout" label={`${it.source_title || dom}, ${dom} (opens in a new tab)`} testid="item-source">
            <span className="min-w-0 break-words">{it.source_title || dom}</span>
            {it.source_title && <span className="shrink-0 text-ink-mute">· {dom}</span>}
            <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden />
          </ExtLink>
          <p className="text-footnote text-ink-mute" data-testid="item-dates">
            {it.published_date ? `Published ${dayLabel(it.published_date)}` : "Publish date not given"} · Verified {dayLabel(it.verified_on)}
          </p>
        </div>
      </div>
    </li>
  );
}

function WeekSheet({ open, onClose, weeks, briefs, thisMon, value, onChange }) {
  return (
    <Sheet open={open} onClose={onClose} title="Pick a week" grouped width={440} footer={<Button variant="primary" onClick={onClose} data-autofocus>Done</Button>}>
      <List className="pt-1">
        {weeks.map((w) => {
          const b = briefs.find((x) => String(x.week_start).slice(0, 10) === w);
          return (
            <ListRow
              key={w}
              title={`Week of ${briefWeekLabel(w)}${w === thisMon ? " (this week)" : ""}`}
              subtitle={!b ? "No brief" : b.nothing_material ? "Nothing material" : `${b.item_count} ${b.item_count === 1 ? "item" : "items"}`}
              onClick={() => onChange(w)}
              aria-pressed={w === value}
              accessory={w === value ? <Check className="h-5 w-5 shrink-0 text-ink" strokeWidth={2.5} aria-hidden /> : <span className="w-5" />}
              testid="week-option"
            />
          );
        })}
      </List>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ opportunities */
function loadTab() { try { return sessionStorage.getItem(TAB_KEY) || "new"; } catch { return "new"; } }

function OpportunitiesSection({ opps, itemsById, busy, act, backend }) {
  const [tab, setTabState] = useState(loadTab);
  const setTab = (v) => { setTabState(v); try { sessionStorage.setItem(TAB_KEY, v); } catch { /* private mode */ } };
  const [dismissFor, setDismissFor] = useState(null);
  const counts = useMemo(() => Object.fromEntries(OPP_TABS.map((t) => [t.value, opps.filter((o) => o.status === t.value).length])), [opps]);
  const rows = opps.filter((o) => o.status === tab);

  const queue = (o) => act(o.id, () => backend.opportunityAct(o.id, "queue"), oppKind(o.kind).done);
  const reopen = (o) => act(o.id, () => backend.opportunityAct(o.id, "reopen"), { title: "Brought back", description: "It's under New again." });
  const tabLabel = OPP_TABS.find((t) => t.value === tab)?.label;
  const phone = useIsMobile();

  return (
    <section className={SECTION} data-testid="market-opps" aria-labelledby="opp-h">
      <SectionHead id="opp-h" title="Opportunities" />
      <div className="no-scrollbar -mx-4 mb-3 overflow-x-auto px-4 py-0.5 md:mx-0 md:px-0 lg:mb-4">
        <Segmented
          value={tab}
          onChange={setTab}
          label="Opportunity status"
          layoutId="opp-tab"
          variant={phone ? undefined : "tabs"}
          className={phone ? "min-w-max" : "w-full justify-start [&>button]:flex-none"}
          options={OPP_TABS.map((t) => ({ value: t.value, label: t.label, count: counts[t.value] }))}
        />
      </div>
      {!rows.length ? (
        <Card data-testid="opps-none">
          <EmptyState icon={Lightbulb} title={tab === "new" ? "No new ideas" : `Nothing in ${tabLabel}`}>
            {tab === "new" ? "Scout suggests blog topics and lead searches when it writes a brief." : tab === "used" ? "Ideas show here once Studio has used them." : "Ideas you move here show up in this list."}
          </EmptyState>
        </Card>
      ) : (
        <ul className="card overflow-hidden">
          {rows.map((o, i) => (
            <OppRow key={o.id} o={o} first={i === 0} primary={i === 0} itemsById={itemsById} busy={busy === o.id} disabled={!!busy} onQueue={() => queue(o)} onDismiss={() => setDismissFor(o)} onReopen={() => reopen(o)} />
          ))}
        </ul>
      )}
      <Foot>A blog topic is used the next time Studio plans blogs. A lead search goes to the lead researcher. Nothing is published or sent.</Foot>
      <ReasonSheet
        open={!!dismissFor}
        onClose={() => setDismissFor(null)}
        title="Why dismiss this idea?"
        description="Saved with the idea. It helps Scout suggest better ones."
        context={dismissFor?.title}
        required
        submitLabel="Dismiss"
        placeholder="For example: we wrote about this last month."
        testid="dismiss"
        onSubmit={async (note) => { if (await act(dismissFor.id, () => backend.opportunityAct(dismissFor.id, "dismiss", note), { title: "Idea dismissed", description: "It's under Dismissed now, with your reason." })) setDismissFor(null); }}
      />
    </section>
  );
}

function OppRow({ o, first, primary, itemsById, busy, disabled, onQueue, onDismiss, onReopen }) {
  const k = oppKind(o.kind);
  const linked = (o.market_item_ids || []).map((id) => itemsById.get(id)).filter(Boolean);
  return (
    <li className={cx("px-4 py-4 lg:flex lg:items-start lg:gap-8 lg:px-5", !first && "border-t border-[color:var(--hairline)]")} data-testid="opp" data-id={o.id} data-status={o.status} data-kind={o.kind}>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip size="sm" tone={k.tone}>{k.label}</Chip>
          {o.status === "used" && <Chip size="sm" tone="ok">Used</Chip>}
          {o.status === "queued" && <Chip size="sm" tone="active">Queued</Chip>}
        </div>
        <h3 className="mt-2 text-headline font-semibold text-ink">{o.title}</h3>
        <p className="mt-0.5 max-w-[72ch] text-callout text-ink-soft">{o.rationale}</p>
        {(o.service || o.audience) && <p className="mt-1.5 text-footnote text-ink-mute">For: {[o.service, o.audience].filter(Boolean).join(" · ")}</p>}
        {linked.length > 0 && (
          <p className="mt-0.5 text-footnote text-ink-mute" data-testid="opp-items">
            From the brief of {briefWeekLabel(o.week_start)}: {linked.map((x) => `“${x.title}”`).join(", ")}
          </p>
        )}
        {["new", "queued"].includes(o.status) && <Age line={weekAge(o.week_start)} className="mt-1" />}
        {o.status === "queued" && <p className="mt-1 text-footnote text-ink-mute">{o.kind === "blog_topic" ? "Waiting for the next time Studio plans blogs." : "Waiting for the lead researcher to make a new batch."}</p>}
        {o.status === "used" && o.used_ref && <p className="mt-2 rounded-control bg-fill px-3 py-2 text-callout text-ink" data-testid="opp-used"><span className="font-semibold">Used: </span>{o.used_ref}</p>}
        {o.owner_note && o.status !== "used" && <p className="mt-2 rounded-control bg-fill px-3 py-2 text-callout text-ink" data-testid="opp-note"><span className="font-semibold">{o.status === "dismissed" ? "Why dismissed: " : "Your note: "}</span>{o.owner_note}</p>}
      </div>
      {o.status !== "used" && (
        <div className="mt-3 flex flex-wrap gap-2 lg:mt-0 lg:shrink-0 lg:justify-end lg:pt-0.5">
          {/* One red per screen (DESIGN-V7 8.1): only the top idea's main action is primary. */}
          {canAct(o.status, "queue") && <Button size="sm" variant={primary ? "primary" : "secondary"} icon={o.kind === "lead_search" ? UsersRound : PenLine} onClick={onQueue} disabled={disabled} loading={busy} data-testid="opp-queue">{k.use}</Button>}
          {canAct(o.status, "reopen") && <Button size="sm" variant="secondary" icon={Undo2} onClick={onReopen} disabled={disabled} loading={busy} data-testid="opp-reopen">Bring back</Button>}
          {canAct(o.status, "dismiss") && <Button size="sm" variant="secondary" icon={X} onClick={onDismiss} disabled={disabled} data-testid="opp-dismiss">Dismiss</Button>}
        </div>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ competitors */
function CompetitorsSection({ competitors, pages, busy, act, backend }) {
  const [rejectFor, setRejectFor] = useState(null);
  const [stopFor, setStopFor] = useState(null);
  const [showRejected, setShowRejected] = useState(false);
  const proposed = competitors.filter((c) => c.status === "proposed");
  const watched = competitors.filter((c) => c.status === "confirmed");
  const rejected = competitors.filter((c) => c.status === "rejected");
  const pagesOf = (id) => pages.filter((p) => p.competitor_id === id);
  const full = watched.length >= COMPETITOR_MAX;
  const ids = new Set(watched.map((c) => c.id));
  const check = jobState("competitors", { at: newestOf(pages, "last_checked", (p) => ids.has(p.competitor_id)) });

  const set = (c, status, note, done) => {
    if (!canMoveCompetitor(c.status, status)) return Promise.resolve(false);
    return act(c.id, () => backend.competitorSetStatus(c.id, status, note || null), done);
  };

  return (
    <section className={cx(SECTION, "scroll-mt-24")} id="competitors" data-testid="market-competitors" aria-labelledby="comp-h">
      <SectionHead id="comp-h" title="Competitors">
        <span className="tnum flex items-center gap-2 text-footnote text-ink-mute" data-testid="comp-count">
          <span className="flex gap-1" aria-hidden>
            {Array.from({ length: COMPETITOR_MAX }, (_, i) => <span key={i} className={cx("h-2 w-2 rounded-full", i < watched.length ? "bg-ink" : "bg-fill-strong")} />)}
          </span>
          {watched.length} of {COMPETITOR_MAX} watched
        </span>
      </SectionHead>

      {proposed.length > 0 && (
        <div className="mb-6" data-testid="comp-proposed">
          <h3 className="mb-2 text-headline font-semibold text-ink">Suggested by Scout · {proposed.length}</h3>
          {full && <p className="mb-2 text-footnote text-ink-mute" data-testid="comp-full">You watch {COMPETITOR_MAX} of {COMPETITOR_MAX}. Stop watching one before you confirm another.</p>}
          <ul className="card overflow-hidden">
            {proposed.map((c, i) => (
              <li key={c.id} className={cx("px-4 py-4 lg:flex lg:items-start lg:gap-8 lg:px-5", i > 0 && "border-t border-[color:var(--hairline)]")} data-testid="competitor" data-id={c.id} data-status={c.status}>
                <div className="min-w-0 flex-1">
                <CompHead c={c} />
                <p className="mt-1 text-callout text-ink-soft"><span className="font-semibold text-ink">Why: </span>{c.why}</p>
                {c.evidence_url && (
                  <ExtLink href={c.evidence_url} className="inline-flex min-h-[44px] max-w-full items-center gap-1 py-1 text-callout" label={`Evidence, ${domainLabel(c.evidence_url)} (opens in a new tab)`} testid="comp-evidence">
                    <FileSearch className="h-4 w-4 shrink-0" aria-hidden /><span className="min-w-0 break-words">Evidence · {domainLabel(c.evidence_url)}</span><ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden />
                  </ExtLink>
                )}
                {pagesOf(c.id).length > 0 && <p className="text-footnote text-ink-mute">Pages Scout would watch: {pagesOf(c.id).map((p) => p.label).join(", ")}</p>}
                </div>
                <div className="mt-3 flex flex-wrap gap-2 lg:mt-1 lg:shrink-0">
                  <Button size="sm" variant="secondary" icon={Eye} onClick={() => set(c, "confirmed", null, { title: `Watching ${c.name}`, description: "It's on Scout's list now. Its pages are read the next time the page check runs." })} disabled={!!busy} loading={busy === c.id} data-testid="comp-confirm">Confirm</Button>
                  <Button size="sm" variant="secondary" icon={X} onClick={() => setRejectFor(c)} disabled={!!busy} data-testid="comp-reject">Reject</Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <h3 className="mb-2 text-headline font-semibold text-ink">Watched · {watched.length}</h3>
      {watched.length ? (
        <ul className="grid items-start gap-3 lg:grid-cols-2 lg:gap-4" data-testid="comp-watched">
          {watched.map((c) => <WatchedCompetitor key={c.id} c={c} pages={pagesOf(c.id)} busy={busy} onStop={() => setStopFor(c)} />)}
        </ul>
      ) : (
        <Card data-testid="comp-none">
          <EmptyState icon={Radar} title="No competitors watched yet">
            {proposed.length ? "Confirm the ones Scout suggested above. Only confirmed competitors are watched." : "Scout suggests competitors when it writes a brief. Only the ones you confirm are watched."}
          </EmptyState>
        </Card>
      )}

      {rejected.length > 0 && (
        <div className="mt-4" data-testid="comp-rejected">
          <button type="button" onClick={() => setShowRejected((v) => !v)} aria-expanded={showRejected} className="-ml-1 flex min-h-[44px] items-center gap-1.5 rounded-tag px-1 text-callout font-semibold text-ink-soft hover:text-ink" data-testid="comp-rejected-toggle">
            <ChevronRight className={cx("h-4 w-4 transition-transform", showRejected && "rotate-90")} aria-hidden />
            Not watched · {rejected.length}
          </button>
          {showRejected && (
            <ul className="card mt-1 overflow-hidden">
              {rejected.map((c, i) => (
                <li key={c.id} className={cx("px-4 py-4 lg:px-5", i > 0 && "border-t border-[color:var(--hairline)]")} data-testid="competitor" data-id={c.id} data-status={c.status}>
                  <CompHead c={c} />
                  {c.owner_note && <p className="mt-1 text-callout text-ink-soft" data-testid="comp-note"><span className="font-semibold text-ink">Your reason: </span>{c.owner_note}</p>}
                  <div className="mt-3">
                    <Button size="sm" variant="secondary" icon={Undo2} onClick={() => set(c, "proposed", null, { title: `${c.name} is back`, description: "It's under Suggested again, for you to confirm or reject." })} disabled={!!busy} loading={busy === c.id} data-testid="comp-bring-back">Bring back</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <Foot className="mt-3"><span data-testid="comp-check">{watched.length > 0 && `Page check: ${check.rule.charAt(0).toLowerCase()}${check.rule.slice(1)} ${check.words} `}</span>Scout watches only the competitors you confirm, {COMPETITOR_MAX} at most. It reads their public pages and never LinkedIn.</Foot>

      <ReasonSheet
        open={!!rejectFor}
        onClose={() => setRejectFor(null)}
        title={`Reject ${rejectFor?.name || ""}?`}
        description="Scout won't watch it. You can bring it back later."
        submitLabel="Reject"
        placeholder="For example: they don't work in travel."
        testid="reject"
        onSubmit={async (note) => { if (await set(rejectFor, "rejected", note, { title: `${rejectFor.name} rejected`, description: "It's under Not watched now." })) setRejectFor(null); }}
      />
      <ReasonSheet
        open={!!stopFor}
        onClose={() => setStopFor(null)}
        title={`Stop watching ${stopFor?.name || ""}?`}
        description="Scout stops checking its pages. Changes already found stay here. You can bring it back later."
        submitLabel="Stop watching"
        placeholder="For example: they closed their travel team."
        testid="stop"
        onSubmit={async (note) => { if (await set(stopFor, "rejected", note, { title: `Stopped watching ${stopFor.name}`, description: "It's under Not watched now." })) setStopFor(null); }}
      />
    </section>
  );
}

/** A watched competitor: its pages fold away behind one summary row (last check, errors), so the list stays short. */
function WatchedCompetitor({ c, pages, busy, onStop }) {
  const [open, setOpen] = useState(false);
  const errors = pages.filter((p) => p.last_error).length;
  const checked = pages.map((p) => p.last_checked).filter(Boolean).sort().pop();
  return (
    <li className="card px-4 py-4 lg:px-5" data-testid="competitor" data-id={c.id} data-status={c.status}>
      <CompHead c={c} />
      {/* Two lines kept for the reason on desktop, so the cards in a row line up when every one is closed. */}
      {c.why && <p className="mt-1 text-footnote text-ink-mute lg:min-h-[36px]">{c.why}</p>}
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-2 flex min-h-[44px] w-full items-center gap-2 rounded-control border border-[color:var(--hairline-strong)] px-3 py-2 text-left transition-colors hover:bg-fill" data-testid="comp-pages-toggle">
        <span className="min-w-0 flex-1 text-callout text-ink">
          {pages.length} watched {pages.length === 1 ? "page" : "pages"}
          <span className="text-ink-mute">{checked ? ` · checked ${relative(checked)}` : " · not checked yet"}</span>
          {errors > 0 && <span className="text-warn"> · {errors} {errors === 1 ? "error" : "errors"}</span>}
        </span>
        <ChevronRight className={cx("h-[18px] w-[18px] shrink-0 text-ink-icon transition-transform", open && "rotate-90")} aria-hidden />
      </button>
      {open && (
        <ul className="mt-1 overflow-hidden rounded-control border border-[color:var(--hairline-strong)]" data-testid="comp-pages">
          {pages.length ? pages.map((p, i) => (
            <li key={p.id} className={cx("px-3 py-2", i > 0 && "border-t border-[color:var(--hairline)]")} data-testid="comp-page">
              <div className="flex flex-wrap items-center gap-x-2">
                <span className="text-callout font-semibold text-ink">{p.label}</span>
                <ExtLink href={p.url} className="inline-flex min-h-[44px] min-w-0 max-w-full items-center gap-1 break-all text-callout" label={`${p.label}: ${p.url} (opens in a new tab)`}>
                  <span className="min-w-0">{pagePath(p.url)}</span><ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden />
                </ExtLink>
              </div>
              <p className="text-footnote text-ink-mute">
                {p.last_checked ? `Checked ${relative(p.last_checked)}` : "Not checked yet"}
                {p.last_changed ? ` · Changed ${relative(p.last_changed)}` : p.last_checked ? " · No change seen yet" : ""}
              </p>
              {p.last_error && <p className="text-footnote text-warn" data-testid="page-error">Last check: {p.last_error}</p>}
            </li>
          )) : <li className="px-3 py-2 text-footnote text-ink-mute">No pages yet. Scout adds them when it writes a brief.</li>}
        </ul>
      )}
      {c.owner_note && <p className="mt-2 text-footnote text-ink-mute">Your note: {c.owner_note}</p>}
      <div className="mt-3">
        <Button size="sm" variant="secondary" icon={EyeOff} onClick={onStop} disabled={!!busy} data-testid="comp-stop">Stop watching</Button>
      </div>
    </li>
  );
}

function CompHead({ c }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <h4 className="text-headline font-semibold text-ink">{c.name}</h4>
      {c.website && (
        <ExtLink href={c.website} className="inline-flex min-h-[44px] items-center gap-1 text-footnote" label={`${c.name} website, ${domainLabel(c.website)} (opens in a new tab)`}>
          {domainLabel(c.website)}<ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
        </ExtLink>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ recent changes */
function ChangesSection({ changes, compById, pages }) {
  const rows = useMemo(() => recentChanges(changes, 30), [changes]);
  const pageById = useMemo(() => new Map(pages.map((p) => [p.id, p])), [pages]);
  const check = jobState("competitors", { at: newestOf(pages, "last_checked") });
  const [open, setOpen] = useState(() => new Set());
  const toggle = (id) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <section className={SECTION} data-testid="market-changes" aria-labelledby="chg-h">
      <SectionHead id="chg-h" title="Recent changes · last 30 days" aside={rows.length ? `${rows.length} ${rows.length === 1 ? "change" : "changes"}` : null} />
      {!rows.length ? (
        <Card data-testid="changes-none"><EmptyState icon={History} title={check.state === "ok" ? "No changes in the last 30 days" : "No changes on record"}>{check.state === "ok" ? `The page check keeps only what changed. ${check.words}` : `The page check finds changes. ${check.words}`}</EmptyState></Card>
      ) : (
        <ul className="card overflow-hidden">
          {rows.map((c, i) => {
            const comp = compById.get(c.competitor_id);
            const page = pageById.get(c.page_id);
            const isOpen = open.has(c.id);
            const added = diffLines(c.added);
            const removed = diffLines(c.removed);
            return (
              <li key={c.id} className={cx(i > 0 && "border-t border-[color:var(--hairline)]")} data-testid="change" data-id={c.id}>
                <button type="button" onClick={() => toggle(c.id)} aria-expanded={isOpen} className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--hover)] lg:px-5" data-testid="change-toggle">
                  <span className="min-w-0 flex-1">
                    <span className="block text-headline font-semibold text-ink">{comp?.name || "A competitor"}</span>
                    <span className="block text-footnote text-ink-mute">{page?.label || "Page"} · {relative(c.detected_at)}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="tnum text-footnote font-semibold text-ink-soft">+{c.lines_added} <span className="text-ink-mute">−{c.lines_removed}</span><span className="sr-only"> lines</span></span>
                    <Chip size="sm" tone={c.reviewed ? "ok" : "neutral"}>{c.reviewed ? "Reviewed" : "Not reviewed yet"}</Chip>
                  </span>
                  <ChevronRight className={cx("h-[18px] w-[18px] shrink-0 text-ink-icon transition-transform", isOpen && "rotate-90")} aria-hidden />
                </button>
                {isOpen && (
                  <div className="px-4 pb-4 lg:px-5" data-testid="change-detail">
                    {page?.url && (
                      <ExtLink href={page.url} className="inline-flex min-h-[44px] max-w-full items-center gap-1 break-all text-callout" label={`${page.label}: ${page.url} (opens in a new tab)`}>
                        <span className="min-w-0">{page.url}</span><ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden />
                      </ExtLink>
                    )}
                    {/* Text only: React renders these lines as text, so page HTML in a change can never run. */}
                    <div className="space-y-1 text-callout">
                      {added.map((l, j) => <p key={`a${j}`} className="diff-add whitespace-pre-wrap break-words rounded-tag px-2 py-1" data-testid="change-added"><span aria-hidden>+ </span><span className="sr-only">Added: </span>{l}</p>)}
                      {removed.map((l, j) => <p key={`r${j}`} className="diff-del whitespace-pre-wrap break-words rounded-tag px-2 py-1" data-testid="change-removed"><span aria-hidden>− </span><span className="sr-only">Removed: </span>{l}</p>)}
                      {!added.length && !removed.length && <p className="text-ink-mute">No text was kept for this change.</p>}
                    </div>
                    {(c.lines_added > added.length || c.lines_removed > removed.length) && <p className="mt-1 text-footnote text-ink-mute">Some lines were too long to keep.</p>}
                    {c.note && <p className="mt-2 text-footnote text-ink-mute">Scout's note: {c.note}</p>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Foot>Green lines were added to the page, red lines were taken off. Reviewed means Scout read it for a brief.</Foot>
    </section>
  );
}

/* ------------------------------------------------------------------ monthly review */
function ReviewSection({ reviews, failed }) {
  const [idx, setIdx] = useState(0);
  const [pick, setPick] = useState(false);
  const sorted = useMemo(() => [...reviews].sort((a, b) => String(b.month).localeCompare(String(a.month))), [reviews]);
  const r = sorted[Math.min(idx, Math.max(0, sorted.length - 1))] || null;
  const data = r ? readReview(r.data) : null;
  return (
    <section className={SECTION} data-testid="market-review" data-month={r?.month || ""} aria-labelledby="rev-h">
      <SectionHead id="rev-h" title={`Monthly review${r ? ` · ${monthLabel(r.month)}` : ""}`}>
        {sorted.length > 1 && (
          <Button size="sm" variant="plain" icon={CalendarDays} iconRight={ChevronDown} onClick={() => setPick(true)} data-testid="review-month" className="-mr-2">Pick a month</Button>
        )}
      </SectionHead>
      {failed && !r ? (
        <div className="card p-4 text-callout text-ink-mute">Couldn't load the monthly reviews. Try again later.</div>
      ) : !r ? (
        <Card data-testid="review-none"><EmptyState icon={Radar} title="No monthly review on record">Meant to be written on the 1st of each month: what each watched competitor does well, where they are weak, and the gaps Dhiti can fill.</EmptyState></Card>
      ) : (
        <>
          <Age line={monthAge(r.month)} className="mb-3" />
          {data.summary && <p className="mb-4 max-w-[72ch] text-body text-ink-soft" data-testid="review-summary">{data.summary}</p>}
          <ul className="space-y-3">
            {data.competitors.map((c, i) => (
              <li key={`${c.name}-${i}`} className="card p-4 lg:p-6" data-testid="review-competitor">
                <h3 className="text-title-3 font-semibold text-ink">{c.name}</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <Points title="Strengths" items={c.strengths} sources={c.sources} />
                  <Points title="Weaknesses" items={c.weaknesses} sources={c.sources} />
                  <Points title="Gaps Dhiti can fill" items={c.gaps} sources={c.sources} strong />
                </div>
                {c.sources.length > 0 && (
                  <div className="mt-4 border-t border-[color:var(--hairline)] pt-3">
                    <h4 className="text-footnote font-semibold text-ink-soft">Sources</h4>
                    <ol className="mt-1 space-y-2">
                      {c.sources.map((s) => (
                        <li key={s.n} className="flex items-start gap-2.5" data-testid="review-source" data-n={s.n}>
                          <span className="tnum mt-[11px] flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-fill px-1 text-caption font-semibold text-ink" aria-label={`Source ${s.n}`}>{s.n}</span>
                          <div className="min-w-0 flex-1">
                            {s.url ? (
                              <ExtLink href={s.url} className="inline-flex min-h-[44px] max-w-full items-center gap-1 text-callout" label={`Source ${s.n}: ${s.title || domainLabel(s.url)}, ${domainLabel(s.url)} (opens in a new tab)`}>
                                <span className="min-w-0 break-words">{s.title || pagePath(s.url)}</span><span className="shrink-0 text-ink-mute">· {domainLabel(s.url)}</span><ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden />
                              </ExtLink>
                            ) : <p className="py-3 text-callout text-ink-mute">{s.title || "No link given"}</p>}
                            {s.quote && <blockquote className="rounded-r-tag border-l-2 border-[color:var(--separator)] bg-surface-sunken px-3 py-1.5 text-callout text-ink-soft" data-testid="review-quote">“{s.quote}”</blockquote>}
                            <p className="mt-0.5 text-footnote text-ink-mute">{s.verified_on ? `Verified ${shortDayLabel(s.verified_on)}` : "Verified date not given"}</p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <Foot>Written {relative(r.created_at)}, from the competitors' public pages.</Foot>
        </>
      )}
      <Sheet open={pick} onClose={() => setPick(false)} title="Pick a month" grouped width={440} footer={<Button variant="primary" onClick={() => setPick(false)} data-autofocus>Done</Button>}>
        <List className="pt-1">
          {sorted.map((x, i) => (
            <ListRow
              key={x.id || x.month}
              title={monthLabel(x.month)}
              subtitle={`${readReview(x.data).competitors.length} competitors`}
              onClick={() => { setIdx(i); setPick(false); }}
              aria-pressed={i === idx}
              accessory={i === idx ? <Check className="h-5 w-5 shrink-0 text-ink" strokeWidth={2.5} aria-hidden /> : <span className="w-5" />}
              testid="month-option"
            />
          ))}
        </List>
      </Sheet>
    </section>
  );
}

function Points({ title, items, sources, strong }) {
  return (
    <div className={cx("rounded-control p-3", strong ? "bg-ok-tint" : "border border-[color:var(--hairline-strong)]")}>
      <h4 className="text-footnote font-semibold text-ink">{title}</h4>
      {items.length ? (
        <ul className="mt-1 list-disc space-y-1 pl-4 text-callout text-ink-soft">{items.map((x, i) => <li key={i} data-testid="review-point"><Cited text={x} sources={sources} /></li>)}</ul>
      ) : <p className="mt-1 text-callout text-ink-mute">None noted.</p>}
    </div>
  );
}

/** One sentence with its [n] markers as small superscript links to source n (new tab). Text only, never HTML. */
function Cited({ text, sources }) {
  return splitRefs(text).map((p, i) => {
    if (p.ref == null) return <span key={i}>{p.text}</span>;
    const s = sources.find((x) => x.n === p.ref);
    const href = s ? safeHref(s.url) : undefined;
    if (!href) return <span key={i} className="align-super text-caption text-ink-mute">[{p.ref}]</span>;
    return (
      <a key={i} href={href} target="_blank" rel="noopener noreferrer" className="ml-0.5 align-super text-caption font-semibold text-ink-soft hover:underline" aria-label={`Source ${p.ref}: ${s.title || domainLabel(s.url)} (opens in a new tab)`} data-testid="review-ref">[{p.ref}]</a>
    );
  });
}

/* ------------------------------------------------------------------ the reason sheet */
function ReasonSheet({ open, onClose, title, description, context, required, submitLabel, placeholder, testid, onSubmit }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setText(""); }, [open]);
  const v = text.trim();
  const ok = (!required || v.length >= 2) && v.length <= NOTE_MAX;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      width={480}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ok || busy} loading={busy} onClick={async () => { setBusy(true); try { await onSubmit(v || null); } finally { setBusy(false); } }} data-testid={`${testid}-submit`}>{submitLabel}</Button>
        </>
      }
    >
      {context && <div className="mb-4 rounded-control bg-fill px-4 py-3 text-callout font-semibold text-ink">{context}</div>}
      <label className="block">
        <span className="mb-1.5 flex items-baseline justify-between gap-2">
          <span className="text-footnote font-semibold text-ink-soft">{required ? "Reason (needed)" : "Reason (optional)"}</span>
          <Counter value={text} max={NOTE_MAX} />
        </span>
        <textarea rows={3} value={text} maxLength={NOTE_MAX + 50} onChange={(e) => setText(e.target.value)} aria-invalid={v.length > NOTE_MAX || undefined} placeholder={placeholder} className="input resize-y" data-testid={`${testid}-note`} />
      </label>
    </Sheet>
  );
}
