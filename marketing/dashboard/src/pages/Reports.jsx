// Reports (v6.11, Module 4 "weekly digest and monthly leadership report"; UI-SPEC "V6.11 Reports page"). The helper is
// Strategist.
//
// /reports: live numbers for this week (digest_numbers, Monday to Sunday IST, counted now), then Weekly / Monthly, the
// list of periods and the chosen digest: the Marathi summary (5 lines at most) first, the English report (plain text
// with '#' headings and '- ' bullets, rendered as React text, never as HTML), and the numbers frozen when it was
// written, each MEASURED or UNAVAILABLE with the reason. Read only: Strategist writes digests through the intel
// function; nothing is sent from this page.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Newspaper, AlertTriangle, RotateCcw, Check, ChevronRight } from "lucide-react";
import { useData } from "../lib/store.jsx";
import { useLocation } from "../lib/router.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { List, ListRow } from "../components/List.jsx";
import { Button, Segmented, EmptyState, Skeleton, Card, KindChip, cx } from "../components/ui.jsx";
import { NumbersTable, useDigestNumbers } from "../components/Numbers.jsx";
import { useIsMobile } from "../components/Sheet.jsx";
import { AgentAvatar, StatusDot } from "../components/Agent.jsx";
import { AnimatedNumber } from "../components/Figures.jsx";
import { AGENT_BY_KEY } from "../lib/agents-registry.js";
import { relative } from "../lib/format.js";
import { thisWeek, briefWeekLabel, periodLabel, marathiLines, parseReport, inlineParts, TODAY_KEYS, NUMBER_LABEL, formatNumber } from "../lib/market.js";

const KIND_KEY = "dhiti.reports.kind";
const KINDS = [
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
];
const SHOWN = 6;
const STRATEGIST = AGENT_BY_KEY.digest;

function useReports(backend) {
  const [state, setState] = useState({ status: "loading", data: null, error: null });
  const load = useCallback(async () => {
    try {
      const [weekly, monthly] = await Promise.all([backend.fetchReports("weekly"), backend.fetchReports("monthly")]);
      setState({ status: "ready", data: { weekly: weekly || [], monthly: monthly || [] }, error: null });
    } catch (error) {
      setState((s) => ({ status: s.data ? "ready" : "error", data: s.data, error }));
    }
  }, [backend]);
  useEffect(() => { load(); }, [load]);
  return { ...state, load };
}

function startKind(search) {
  const q = search.get("kind");
  if (q === "weekly" || q === "monthly") return q;
  try { const s = sessionStorage.getItem(KIND_KEY); return s === "monthly" ? "monthly" : "weekly"; } catch { return "weekly"; }
}

export default function Reports() {
  const d = useData();
  const { search } = useLocation();
  const reps = useReports(d.backend);
  const [kind, setKindState] = useState(() => startKind(search));
  const [sel, setSel] = useState(null);
  const [more, setMore] = useState(false);
  const setKind = (v) => { setKindState(v); setSel(null); setMore(false); try { sessionStorage.setItem(KIND_KEY, v); } catch { /* private mode */ } };
  const week = useMemo(() => thisWeek(), []);
  const live = useDigestNumbers(d.backend, week.start, week.end);
  const phone = useIsMobile();

  if (reps.status === "error") {
    return (
      <div className="page page-read" data-testid="reports-page">
        <PageHeader title="Reports" />
        <Card data-testid="reports-error">
          <EmptyState icon={AlertTriangle} title="Couldn't load the reports" action={<Button variant="primary" icon={RotateCcw} onClick={reps.load}>Try again</Button>}>
            {reps.error?.message ? `Details: ${reps.error.message}` : "Check your internet and try again."}
          </EmptyState>
        </Card>
      </div>
    );
  }
  const loading = reps.status === "loading";
  const list = reps.data?.[kind] || [];
  const digest = list.find((x) => x.id === sel) || list[0] || null;
  const shown = more ? list : list.slice(0, SHOWN);

  return (
    <div className="page" data-testid="reports-page">
      <div>
        <PageHeader
          title="Reports"
          eyebrow={STRATEGIST ? <span className="flex items-center gap-2"><AgentAvatar agent={STRATEGIST} size={20} />{STRATEGIST.nick}</span> : null}
          subtitle="The weekly digest and the monthly report for leadership, written by Strategist from Studio's own records. Numbers are counted, never guessed."
        />

        <LiveCard live={live} week={week} />

        <div className="no-scrollbar -mx-4 mb-4 overflow-x-auto px-4 py-0.5 md:mx-0 md:px-0 lg:mb-6">
          <Segmented
            value={kind}
            onChange={setKind}
            label="Report kind"
            layoutId="report-kind"
            variant={phone ? undefined : "tabs"}
            className={phone ? undefined : "w-full justify-start [&>button]:flex-none"}
            options={KINDS.map((k) => ({ value: k.value, label: k.label, count: reps.data ? reps.data[k.value].length : undefined }))}
          />
        </div>

        {loading ? (
          <div className="space-y-4 lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-10 lg:space-y-0" aria-busy><Skeleton className="h-28 rounded-card" /><Skeleton className="h-64 rounded-card" /></div>
        ) : !list.length ? (
          <Card data-testid="reports-empty" data-kind={kind}>
            <EmptyState icon={Newspaper} title={kind === "weekly" ? "No weekly digest yet" : "No monthly report yet"}>
              {kind === "weekly"
                ? "Strategist writes the first one on Monday, from last week's numbers."
                : "Strategist writes the first monthly report on the 1st of the month, from last month's numbers."}
            </EmptyState>
          </Card>
        ) : (
          // Desktop: the periods as a short list on the left, the chosen digest as a reading view on the right.
          <div className="lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start lg:gap-10 xl:gap-14">
            <List header={kind === "weekly" ? "Weekly digests" : "Monthly reports"} className="!mb-8 lg:!mb-0" data-testid="report-periods">
              {shown.map((x) => (
                <ListRow
                  key={x.id}
                  title={periodLabel(x)}
                  subtitle={`Written ${relative(x.created_at)}`}
                  onClick={() => setSel(x.id)}
                  aria-pressed={x.id === digest?.id}
                  accessory={x.id === digest?.id ? <Check className="h-5 w-5 shrink-0 text-ink" strokeWidth={2.5} aria-hidden /> : <span className="w-5" />}
                  testid="report-period"
                  data-id={x.id}
                />
              ))}
              {list.length > SHOWN && !more && <ListRow title={<span className="font-semibold text-ink">Show {list.length - SHOWN} older</span>} onClick={() => setMore(true)} chevron={false} testid="report-more" />}
            </List>
            {digest && <DigestView key={digest.id} digest={digest} />}
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ live numbers */
/** The six counts of this week as stat tiles: label, the figure (Space Grotesk), and MEASURED or UNAVAILABLE. */
function LiveTiles({ numbers, loading }) {
  const grid = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:gap-4";
  if (loading) return <div className={grid} aria-busy>{TODAY_KEYS.map(([k]) => <Skeleton key={k} className="h-[101px] rounded-card lg:h-[123px]" />)}</div>;
  const m = numbers?.measured && typeof numbers.measured === "object" ? numbers.measured : {};
  return (
    <div className={grid} data-testid="live-tiles">
      {TODAY_KEYS.map(([k, label]) => {
        const v = m[k];
        const kind = typeof v === "number" ? "measured" : "unavailable";
        return (
          // The figure and its label chip share the bottom line (chip on the right, on the figure's baseline), so a
          // one-digit count does not sit in a tall empty box.
          <div key={k} className="card flex min-w-0 flex-col p-4 lg:p-5" data-testid="number-tile" data-key={k} data-kind={kind}>
            <div className="text-footnote font-medium text-ink-mute">{label}</div>
            <div className="mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-2 pt-2">
              {kind === "measured"
                ? <AnimatedNumber value={formatNumber(v, NUMBER_LABEL[k]?.unit || "count")} format={String} className="num text-num-l text-ink lg:text-num-xl" />
                : <div className="text-callout text-ink-mute">Not counted yet</div>}
              <KindChip kind={kind} className="mb-1 lg:mb-1.5" />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function LiveCard({ live, week }) {
  const [all, setAll] = useState(false);
  return (
    <section className="mb-10 lg:mb-14" data-testid="reports-live" aria-labelledby="live-h">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 lg:mb-4">
        <h2 id="live-h" className="text-title-2 font-semibold text-ink">Live numbers · {briefWeekLabel(week.start)}</h2>
        <span className="hairline inline-flex h-7 items-center gap-2 rounded-full px-3 text-footnote font-semibold text-ink-soft">
          <StatusDot status={live.status === "ready" ? "live" : "paused"} size={8} />Live, counted now
        </span>
      </div>
      {live.status === "error" ? (
        <div className="card flex flex-wrap items-center gap-3 p-4 text-callout text-ink-mute" data-testid="live-error">
          <span className="flex-1">Couldn't count this week's numbers right now. They show as UNAVAILABLE until they load.</span>
          <Button size="sm" variant="secondary" icon={RotateCcw} onClick={live.load}>Try again</Button>
        </div>
      ) : (
        <>
          <LiveTiles numbers={live.data} loading={live.status === "loading"} />
          <p className="mt-2 text-footnote text-ink-mute">This week so far, Monday to Sunday (India time). Leads are found, not pipeline.</p>
          {live.status === "ready" && (
            <>
              <button type="button" onClick={() => setAll((v) => !v)} aria-expanded={all} className="-ml-1 mt-1 flex min-h-[44px] items-center gap-1.5 rounded-tag px-1 text-callout font-semibold text-ink hover:text-ink-soft" data-testid="live-all">
                <ChevronRight className={cx("h-4 w-4 transition-transform duration-200 motion-reduce:transition-none", all && "rotate-90")} aria-hidden />
                {all ? "Hide the other numbers" : "Show every number"}
              </button>
              {all && <div className="mt-3"><NumbersTable numbers={live.data} testid="live-numbers" /></div>}
            </>
          )}
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ one digest */
function DigestView({ digest }) {
  const mr = marathiLines(digest.marathi);
  const blocks = useMemo(() => parseReport(digest.english), [digest.english]);
  return (
    <article className="mb-10 min-w-0" data-testid="digest" data-id={digest.id} data-kind={digest.kind} aria-labelledby="dg-h">
      <header className="mb-5">
        <h2 id="dg-h" className="font-display text-display-s text-ink">{digest.kind === "monthly" ? "Monthly report" : "Weekly digest"} · {periodLabel(digest).replace(/^Week of /, "")}</h2>
        <p className="mt-1 flex items-center gap-2 text-footnote text-ink-mute">
          {STRATEGIST && <AgentAvatar agent={STRATEGIST} size={20} />}
          <span>{STRATEGIST ? `${STRATEGIST.nick} · ` : ""}Written {relative(digest.created_at)}</span>
        </p>
      </header>

      {/* The page's one hero: the Marathi summary, first. Its heading stays sentence case (tests read it). */}
      <Card as="section" variant="hero-cream" className="relative mb-5 p-5 lg:p-7" data-testid="digest-marathi" aria-labelledby="mr-h">
        <h3 id="mr-h" className="text-footnote font-semibold text-ink-soft">Marathi summary</h3>
        <div lang="mr-Latn" className="mt-3 max-w-[64ch] space-y-1.5">
          {mr.lines.map((l, i) => <p key={i} className="text-body text-ink lg:text-[18px] lg:leading-[28px]" data-testid="marathi-line">{l}</p>)}
        </div>
        {mr.hidden > 0 && <p className="mt-2 text-footnote text-ink-mute">{mr.hidden} more {mr.hidden === 1 ? "line" : "lines"} not shown. The summary is 5 lines at most.</p>}
      </Card>

      <section className="card mb-10 p-5 lg:p-8" data-testid="digest-english" aria-label="English report">
        <div className="max-w-[68ch]"><ReportText blocks={blocks} /></div>
      </section>

      <h3 className="mb-3 text-title-2 font-semibold text-ink">Numbers</h3>
      <NumbersTable numbers={digest.numbers} testid="digest-numbers" footer="Counted when the digest was written. They never change afterwards." />
    </article>
  );
}

/** Markdown-lite as React elements: headings, bullets and paragraphs, **bold** and safe links. Never HTML. */
function ReportText({ blocks }) {
  if (!blocks.length) return <p className="text-callout text-ink-mute">This report has no text.</p>;
  return (
    <div className="space-y-3.5">
      {blocks.map((b, i) => {
        if (b.type === "h") {
          // The page has h1 (Reports) and h2 (this digest); report headings start at h3.
          const Tag = b.level === 1 ? "h3" : "h4";
          return <Tag key={i} className={cx("font-semibold text-ink", b.level === 1 ? "text-title-2" : "pt-2 text-headline")}><Inline text={b.text} /></Tag>;
        }
        if (b.type === "ul") return <ul key={i} className="list-disc space-y-1 pl-5 text-body text-ink-soft">{b.items.map((x, j) => <li key={j}><Inline text={x} /></li>)}</ul>;
        return <p key={i} className="text-body text-ink-soft"><Inline text={b.text} /></p>;
      })}
    </div>
  );
}

function Inline({ text }) {
  return inlineParts(text).map((p, i) => (
    p.t === "b" ? <strong key={i} className="font-semibold text-ink">{p.text}</strong>
      : p.t === "a" ? <a key={i} href={p.href} target="_blank" rel="noopener noreferrer nofollow" className="text-ink underline underline-offset-2">{p.text}</a>
        : <span key={i}>{p.text}</span>
  ));
}
