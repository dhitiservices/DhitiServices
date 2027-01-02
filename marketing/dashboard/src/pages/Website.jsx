// Website (v6.5, Module 2 "Website & SEO weekly report"; UI-SPEC "V6.5 Website page").
//
// /website: "Live now" from Google Analytics (v6.12, components/LiveNow.jsx), the newest weekly report (week picker
// when there are several), where visitors came from in the newest 7 days on record (country, channel, landing page; v6.12), the
// five sources with their status from the latest website check, the issues the checks found (Open / Fix requested /
// Ignored / Fixed, grouped by severity), small daily trend charts and "what we cannot measure yet".
// Data: backend.fetchSite (site_runs, site_issues, site_reports, metrics_daily) is loaded by this page only. The one
// write is backend.siteIssueSet (RPC site_issue_set), after which the page reloads from the database.
// Every number is MEASURED (from the collector) or UNAVAILABLE with the reason; nothing is estimated here, and
// nothing on the website changes from this page: "Ask for a fix" only asks; the change comes as a pull request.
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Gauge, Search, BarChart3, Radar, Activity, AlertTriangle, RotateCcw, Wrench, EyeOff, ArrowUpRight, ArrowUp, ArrowDown,
  Minus, ChevronDown, Check, KeyRound, GitPullRequest, ShieldCheck, CalendarDays,
} from "lucide-react";
import { useData } from "../lib/store.jsx";
import { useToast } from "../components/Toast.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { List, ListRow } from "../components/List.jsx";
import { Sheet } from "../components/Sheet.jsx";
import { TrendChart } from "../components/TrendChart.jsx";
import { LiveCard } from "../components/LiveNow.jsx";
import { BarList } from "../components/BarList.jsx";
import { Button, Chip, Segmented, EmptyState, Skeleton, Card, Counter, KindChip, cx } from "../components/ui.jsx";
import { useIsMobile } from "../components/Sheet.jsx";
import { AnimatedNumber, Sparkline, StatTile } from "../components/Figures.jsx";
import { relative, formatDateTime, formatDate, plural, addDays } from "../lib/format.js";
import { safeHref } from "../lib/safe.js";
import { ARTICLES } from "../lib/articles.js";
import { changedAfter } from "../lib/lifecycle.js";
import { ageLine, dayWords, jobState, newestOf, onDay, weekAge } from "../lib/truth.js";
import {
  SOURCES, SOURCE_BY_KEY, SOURCE_STATUS, sourceState, connectedCount, ISSUE_TABS, SEVERITIES, canSetIssue, ISSUE_NOTE_MAX,
  FIX_WORDS, checkWords, pathOf, reportTiles, formatValue, changeOf, reportSummary, cannotMeasure, reportIssueCounts,
  reportTopIssues, reportPsi, reportPsiStatus, reportSearch, fmtOfUnit, mentionsSource, shortDay, weekLabel, lastDays, dailySeries, psiSeries, hasData,
  breakdown, landingPages, flagOf, channelWords,
} from "../lib/site.js";

const SOURCE_ICON = { gsc: { icon: Search, tile: "blue" }, ga4: { icon: BarChart3, tile: "orange" }, psi: { icon: Gauge, tile: "green" }, crawl: { icon: Radar, tile: "indigo" }, uptime: { icon: Activity, tile: "teal" } };
const TAB_KEY = "dhiti.website.tab";

/* ------------------------------------------------------------------ data */
function useSite(backend) {
  const [state, setState] = useState({ status: "loading", data: null, error: null });
  const load = useCallback(async () => {
    try {
      const data = await backend.fetchSite();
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

function ExtLink({ href, children, className, label }) {
  const safe = safeHref(href);
  if (!safe) return <span className={className}>{children}</span>;
  return <a href={safe} target="_blank" rel="noopener noreferrer" aria-label={label} className={cx("text-ink underline decoration-ink/30 underline-offset-2 hover:decoration-ink", className)}>{children}</a>;
}

export default function Website() {
  const d = useData();
  const site = useSite(d.backend);
  const [weekIdx, setWeekIdx] = useState(0);
  const [weekOpen, setWeekOpen] = useState(false);
  const [help, setHelp] = useState(null); // source key

  const data = site.data;
  const runs = data?.runs || [];
  const reports = useMemo(() => [...(data?.reports || [])].sort((a, b) => String(b.week_start).localeCompare(String(a.week_start))), [data?.reports]);
  const latestRun = runs[0] || null;
  const report = reports[Math.min(weekIdx, Math.max(0, reports.length - 1))] || null;

  if (site.status === "error") {
    return (
      <div className="page page-read" data-testid="website-page">
        <PageHeader title="Website" />
        <Card data-testid="website-error">
          <EmptyState icon={AlertTriangle} title="Couldn't load the website report" action={<Button variant="primary" icon={RotateCcw} onClick={() => site.load().catch(() => {})}>Try again</Button>}>
            {site.error?.message ? `Details: ${site.error.message}` : "Check your internet and try again."}
          </EmptyState>
        </Card>
      </div>
    );
  }

  const loading = site.status === "loading";
  // What the newest check on record says. Everything below the live card is only as new as that check.
  const check = jobState("site", { at: latestRun?.started_at, ok: latestRun?.ok !== false, status: site.status });
  const nothingYet = !loading && !runs.length && !reports.length && !(data?.issues || []).length;

  return (
    <div className="page" data-testid="website-page">
      <div>
        <PageHeader
          title="Website"
          subtitle="Who is on the Dhiti website now, how it did in the newest weekly report, what is broken, and what we can't measure yet. Nothing on the site changes from here."
          actions={reports.length > 1 ? (
            <Button variant="secondary" icon={CalendarDays} iconRight={ChevronDown} onClick={() => setWeekOpen(true)} data-testid="website-week">
              {weekLabel(report?.week_start)}
            </Button>
          ) : null}
          hero={<LiveCard backend={d.backend} onHelp={setHelp} />}
        />

        {loading ? (
          <div aria-busy>
            <Skeleton className="mb-3 h-7 w-48" />
            <Skeleton className="h-24 rounded-card" />
            <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">{[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <Skeleton key={i} className="h-[160px] rounded-card lg:h-[168px]" />)}</div>
          </div>
        ) : nothingYet ? (
          <NothingYet onHelp={() => setHelp("gsc")} />
        ) : (
          <>
            <p className={cx("mb-6 text-callout", check.state === "ok" ? "text-ink-mute" : "rounded-card bg-warn-tint px-4 py-3 text-ink")} data-testid="website-check" data-state={check.state}>
              <span className="font-semibold">Website check:</span> {check.words}{check.state === "stale" ? " Everything below is from that check or older." : ""} {check.rule}
            </p>
            <ReportSection report={report} prev={reports.find((r) => r.week_start === addDays(String(report?.week_start || "").slice(0, 10), -7)) || null} runs={runs} latestRun={latestRun} failed={data?.reportsFailed} metrics={data?.metrics || []} />
            <VisitorSources metrics={data?.metrics || []} run={latestRun} failed={data?.metricsFailed} />
            <SourcesList run={latestRun} onHelp={setHelp} />
            <IssuesSection check={check} run={latestRun} issues={data?.issues || []} backend={d.backend} reload={site.load} />
            <Trends metrics={data?.metrics || []} run={latestRun} failed={data?.metricsFailed} />
            <CannotMeasure report={report} run={latestRun} />
          </>
        )}
      </div>

      <WeekSheet open={weekOpen} onClose={() => setWeekOpen(false)} reports={reports} value={weekIdx} onChange={(i) => { setWeekIdx(i); setWeekOpen(false); }} />
      <HelpSheet source={help} run={latestRun} onClose={() => setHelp(null)} />
    </div>
  );
}

/* ------------------------------------------------------------------ nothing yet */
function NothingYet({ onHelp }) {
  return (
    <>
      <Card className="mb-8" data-testid="website-empty">
        <EmptyState icon={Gauge} title="Nothing recorded yet">
          No website check is on record. Search Console and Google Analytics also need read-only access.
        </EmptyState>
      </Card>
      <List header="To get started" footer="The check only reads the site. It never changes it.">
        <ListRow icon={GitPullRequest} tile="gray" title="The website check must be switched on in GitHub" subtitle="It is a read-only GitHub Action. Once on, it is meant to run every Monday." />
        <ListRow icon={KeyRound} tile="blue" title="Give Google read-only access" subtitle="Search Console and Google Analytics. See the steps." onClick={onHelp} testid="website-help-start" />
      </List>
    </>
  );
}

/* ------------------------------------------------------------------ section heads */
// One section title style for the page (title-2, Jakarta 600), with an optional chip and a quiet note on the right.
// Sub-groups inside a section keep the small grey List headers, so there are two clear levels.
const SECTION = "mb-10 lg:mb-14";
function SectionHead({ id, title, chip, aside }) {
  return (
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 lg:mb-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <h2 id={id} className="text-title-2 font-semibold text-ink">{title}</h2>
        {chip}
      </div>
      {aside && <span className="text-footnote text-ink-mute">{aside}</span>}
    </div>
  );
}

/* ------------------------------------------------------------------ weekly report */
// Daily series behind each headline tile's sparkline (the last 4 weeks). Position is left out (lower is better, so a
// rising line would read as good news), and uptime is a flat line at 100 on almost every day.
const SPARK = {
  gsc_clicks: (m, days) => dailySeries(m, days, "gsc", "clicks"),
  gsc_impressions: (m, days) => dailySeries(m, days, "gsc", "impressions"),
  ga4_sessions: (m, days) => dailySeries(m, days, "ga4", "sessions"),
  ga4_users: (m, days) => dailySeries(m, days, "ga4", "total_users"),
  ga4_key_events: (m, days) => dailySeries(m, days, "ga4", "key_events"),
  psi_mobile_performance: (m, days) => psiSeries(m, days, "performance"),
};

function ReportSection({ report, prev, runs, latestRun, failed, metrics }) {
  const days = useMemo(() => lastDays(28), []);
  const sparks = useMemo(() => Object.fromEntries(Object.entries(SPARK).map(([k, f]) => {
    const vals = f(metrics, days).map((p) => p.value);
    return [k, vals.filter((v) => v != null).length >= 4 ? vals : null];
  })), [metrics, days]);
  if (!report) {
    return (
      <section className={SECTION} data-testid="website-report" aria-labelledby="rep-h">
        <SectionHead id="rep-h" title="Weekly report" />
        <div className="card p-4 text-callout text-ink-mute lg:p-5">
          {failed ? "Couldn't load the weekly reports." : "No weekly report is on record. It is meant to be built every Monday, with the website check."}
        </div>
      </section>
    );
  }
  const data = report.data || {};
  // The report keeps the state of each source for its own week; older reports fall back to the run.
  const run = data.sources && typeof data.sources === "object" ? { sources: data.sources } : runs.find((r) => r.id === report.run_id) || latestRun;
  const { tiles, other } = reportTiles(data, prev?.data);
  const { text, nothing } = reportSummary(data);
  const counts = reportIssueCounts(data);
  const top = reportTopIssues(data);
  const psi = reportPsi(data);
  const psiOff = reportPsiStatus(data);
  const search = reportSearch(data);
  const old = weekAge(report.week_start);
  return (
    <section className={SECTION} data-testid="website-report" data-week={report.week_start} aria-labelledby="rep-h">
      <SectionHead
        id="rep-h"
        title="Weekly report"
        aside={[weekLabel(report.week_start).replace(/^Week of /, ""), report.created_at ? `Built ${relative(report.created_at)}` : null].filter(Boolean).join(" · ")}
      />
      <div className="card mb-3 p-4 lg:mb-4 lg:p-6" data-testid="website-summary">
        {old && <p className="mb-2 text-footnote font-medium text-warn" data-testid="report-age">{old}</p>}
        <p className="max-w-[68ch] text-pretty text-title-3 font-semibold text-ink">{nothing && !text ? "Nothing material that week." : text || "No summary in this report."}</p>
        {counts && !counts.unavailable && (
          <p className="tnum mt-1.5 text-footnote text-ink-mute" data-testid="website-counts">
            Issues: {counts.open != null ? `${counts.open} open` : ""}{counts.high ? ` (${counts.high} high)` : ""}{counts.new ? ` · ${counts.new} new` : ""}{counts.fixed ? ` · ${counts.fixed} fixed` : ""}
          </p>
        )}
        {counts?.unavailable && <p className="mt-1.5 text-footnote text-ink-mute" data-testid="website-counts">Issues: not checked that week. {counts.reason}</p>}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4" data-testid="website-tiles">
        {tiles.map((t) => <Tile key={t.key} t={t} run={run} spark={sparks[t.key]} />)}
      </div>
      <p className="mt-2 px-4 text-footnote text-ink-mute">The arrow compares with the week before, only when both weeks were measured.</p>

      {other.length > 0 && (
        <List header="Other numbers in this report" className="!mb-0 mt-8" data-testid="website-other">
          {other.map((it) => (
            <ListRow
              key={it.key}
              title={it.label}
              subtitle={it.kind !== "measured" ? it.note || "Not available that week." : [it.when, it.note].filter(Boolean).join(" · ") || null}
              accessory={
                <span className="flex shrink-0 items-center gap-2.5">
                  {it.value != null && <span className="tnum text-body font-medium text-ink">{`${formatValue(it.value, fmtOfUnit(it.unit), it.unit)}${it.of != null && fmtOfUnit(it.unit) == null ? ` of ${formatValue(it.of)}` : ""}`}</span>}
                  <KindChip kind={it.kind} />
                </span>
              }
            />
          ))}
        </List>
      )}

      {psi.length === 0 && psiOff && (
        <List header="PageSpeed scores that week" className="!mb-0 mt-8" data-testid="website-psi">
          <ListRow title="Not tested that week" subtitle={psiOff.reason || null} accessory={<KindChip kind="unavailable" />} />
        </List>
      )}
      {psi.length > 0 && (
        <List header="PageSpeed scores that week (out of 100)" footer="Averaged over the pages checked." className="!mb-0 mt-8" data-testid="website-psi">
          {psi.map((p) => (
            <ListRow
              key={p.strategy}
              title={p.strategy}
              subtitle={[p.scores.map((s) => `${s.label} ${s.value}`).join(" · "), p.lcp_ms != null ? `Main content shows in ${(p.lcp_ms / 1000).toFixed(1)} s` : null].filter(Boolean).join(" · ")}
              accessory={<KindChip kind="measured" />}
            />
          ))}
        </List>
      )}

      {top.length > 0 && (
        <List header="Top issues that week" className="!mb-0 mt-8" data-testid="website-top">
          {top.map((x, i) => (
            <ListRow
              key={i}
              title={x.title}
              subtitle={[x.url ? pathOf(x.url) : null, x.detail || null, x.todo ? `What to do: ${x.todo}` : null].filter(Boolean).join(" · ")}
              accessory={
                <span className="flex shrink-0 flex-col items-end gap-1">
                  {x.severity && <SeverityChip s={x.severity} />}
                  {x.isNew && <Chip size="sm" tone="info">New</Chip>}
                </span>
              }
            />
          ))}
        </List>
      )}

      {search && <SearchDetail search={search} />}
    </section>
  );
}

/** Top pages and searches from Search Console (MEASURED for its own week, which runs about 3 days behind). */
function SearchDetail({ search }) {
  if (search.status === "unavailable") {
    return (
      <List header="Top pages and searches in Google" className="!mb-0 mt-8" data-testid="website-search">
        <ListRow title="Not available that week" subtitle={search.reason || "Search Console is not connected yet."} accessory={<KindChip kind="unavailable" />} />
      </List>
    );
  }
  if (!search.pages.length && !search.queries.length) return null;
  const when = search.period ? `${shortDay(search.period.start)} – ${shortDay(search.period.end)}` : "";
  const line = (r) => [
    r.impressions != null ? `Shown ${formatValue(r.impressions)} times` : null,
    r.position != null ? `position ${formatValue(r.position, "pos")}` : null,
  ].filter(Boolean).join(" · ");
  const clicks = (r) => (
    <span className="flex shrink-0 items-center gap-2.5">
      {r.clicks != null && <span className="tnum text-body font-medium text-ink">{`${formatValue(r.clicks)} ${r.clicks === 1 ? "click" : "clicks"}`}</span>}
      <KindChip kind={r.clicks == null ? "unavailable" : "measured"} />
    </span>
  );
  return (
    <div className="lg:grid lg:grid-cols-2 lg:gap-4" data-testid="website-search">
      {search.pages.length > 0 && (
        <List header="Top pages in Google" footer={`From Search Console, ${when || "its latest week"}.`} className="!mb-0 mt-8" data-testid="website-search-pages">
          {search.pages.map((r) => <ListRow key={r.name} title={<span className="break-all">{pathOf(r.name)}</span>} subtitle={line(r) || null} accessory={clicks(r)} />)}
        </List>
      )}
      {search.queries.length > 0 && (
        <List header="Top searches that found the site" footer={`From Search Console, ${when || "its latest week"}.`} className="!mb-0 mt-8" data-testid="website-search-queries">
          {search.queries.map((r) => <ListRow key={r.name} title={r.name} subtitle={line(r) || null} accessory={clicks(r)} />)}
        </List>
      )}
    </div>
  );
}

// Severity without red: red on this screen is only the "now" bar (DESIGN-V7 8.1). High is the amber tint (the strongest
// chip here), Medium is neutral with an amber dot, Low is neutral. The word always says it.
const SEV = {
  high: { cls: "bg-warn-tint text-warn", dot: "bg-warn" },
  medium: { cls: "bg-fill text-ink-soft", dot: "bg-warn" },
  low: { cls: "bg-fill text-ink-soft", dot: "bg-ink-mute" },
};
function SeverityChip({ s }) {
  const m = SEVERITIES.find((x) => x.key === s);
  if (!m) return null;
  const k = SEV[s] || SEV.low;
  return (
    <span className={cx("inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-caption font-semibold", k.cls)}>
      <span className={cx("h-1.5 w-1.5 rounded-full", k.dot)} aria-hidden />{m.label}
    </span>
  );
}

/** A headline number (3.12): label, the figure in Space Grotesk, its label chip and the week-on-week change, a
 *  sparkline of the last 4 weeks when there are enough days. Unavailable says why in words, with no dash glyph. */
function Tile({ t, run, spark }) {
  const it = t.item;
  const kind = it?.kind || "unavailable";
  const ch = changeOf(t);
  let why = "";
  if (kind === "unavailable") {
    const st = sourceState(run, t.source).status;
    why = st === "not_connected" ? "Not connected yet" : st === "error" ? "Couldn't read it" : it?.note || "Not in this report";
  }
  const Arrow = ch?.dir === "up" ? ArrowUp : ch?.dir === "down" ? ArrowDown : Minus;
  const when = !why && (t.scope || it?.when) ? [t.scope, it?.when].filter(Boolean).join(" · ") : "";
  // The shared tile anatomy (StatTile): the figure with its trend shape beside it, then the change and the days it
  // covers on one quiet line, and the MEASURED label at the foot, so every tile in a row lines up whatever it carries.
  return (
    <StatTile
      label={t.label}
      kind={kind}
      testid="website-tile"
      data-key={t.key}
      data-kind={kind}
      value={kind === "unavailable" ? null : it.value}
      missingText={why}
      figure={kind === "unavailable" ? undefined : (
        <span className="mt-1 flex items-end justify-between gap-2">
          <AnimatedNumber value={formatValue(it.value, t.fmt, it.unit)} format={(v) => v} className="num text-num-l text-ink" />
          {spark && <Sparkline values={spark} width={64} height={24} className="mb-1.5 shrink-0 max-[380px]:w-12" />}
        </span>
      )}
    >
      {(ch || when) && (
        <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          {ch && (
            <span className={cx("tnum inline-flex items-center gap-0.5 text-footnote font-medium", ch.dir === "same" ? "text-ink-mute" : "text-ink-soft")} data-testid="tile-change">
              <Arrow className="h-3.5 w-3.5" strokeWidth={2.4} aria-hidden />
              <span aria-hidden>{ch.text}</span>
              <span className="sr-only">{ch.dir === "same" ? "Same as the week before" : `${ch.dir === "up" ? "Up" : "Down"} ${ch.text} on the week before`}</span>
            </span>
          )}
          {when && <span className="tnum min-w-0 text-caption text-ink-mute" data-testid="tile-when">{when}</span>}
        </span>
      )}
    </StatTile>
  );
}

function WeekSheet({ open, onClose, reports, value, onChange }) {
  return (
    <Sheet open={open} onClose={onClose} title="Pick a week" grouped width={440} footer={<Button variant="primary" onClick={onClose} data-autofocus>Done</Button>}>
      <List className="pt-1">
        {reports.map((r, i) => (
          <ListRow
            key={r.week_start}
            title={weekLabel(r.week_start)}
            subtitle={reportSummary(r.data).text || null}
            onClick={() => onChange(i)}
            aria-pressed={i === value}
            accessory={i === value ? <Check className="h-5 w-5 shrink-0 text-ink" strokeWidth={2.5} aria-hidden /> : <span className="w-5" />}
            testid="week-option"
          />
        ))}
      </List>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ sources */
function SourcesList({ run, onHelp }) {
  const n = connectedCount(run);
  return (
    <section className={SECTION} data-testid="website-sources" aria-labelledby="src-h">
    <SectionHead id="src-h" title="Sources" aside={<span className="tnum">{run ? `${n} of ${SOURCES.length} connected at the last check` : "Not checked"}</span>} />
    <List
      footer={run ? `Last checked ${formatDateTime(run.finished_at || run.started_at)}.${run.pages_checked ? ` ${plural(run.pages_checked, "page")} checked.` : ""}` : "No website check is on record."}
    >
      {SOURCES.map((s) => {
        const st = sourceState(run, s.key);
        const m = SOURCE_STATUS[st.status];
        const sub = st.status === "ok"
          ? [`Checked ${relative(run?.finished_at || run?.started_at)}`, st.detail].filter(Boolean).join(". ")
          : st.status === "not_connected" ? (s.access ? "Needs read-only access. See how." : "Starts with the website check. See how.")
            : st.status === "error" ? st.detail || "The last check didn't work." : "No result yet.";
        return (
          <ListRow
            key={s.key}
            icon={SOURCE_ICON[s.key].icon}
            tile={SOURCE_ICON[s.key].tile}
            title={s.label}
            subtitle={sub}
            onClick={st.status === "ok" ? undefined : () => onHelp(s.key)}
            accessory={<Chip size="sm" tone={m.tone}>{m.label}</Chip>}
            chevron={st.status !== "ok"}
            testid="website-source"
            data-source={s.key}
            data-status={st.status}
          />
        );
      })}
    </List>
    </section>
  );
}

function HelpSheet({ source, run, onClose }) {
  const s = SOURCE_BY_KEY[source];
  const st = s ? sourceState(run, s.key) : null;
  const google = s?.access;
  return (
    <Sheet
      open={!!s}
      onClose={onClose}
      title={google ? "Grant read-only access" : s?.label}
      description={google
        ? `Studio reads ${s.short} with a Google account made just for it. It can only read. It can't change anything.`
        : "No access is needed. This check reads the public site."}
      grouped
      width={520}
      footer={<Button variant="primary" onClick={onClose} data-autofocus data-testid="help-done">Done</Button>}
    >
      <div className="pt-1" data-testid="website-help" data-source={source}>
        {st?.status === "error" && (
          <p className="mb-6 rounded-control bg-danger-tint px-4 py-3 text-callout text-ink"><span className="font-semibold text-danger">Last check: </span>{st.detail || "It didn't work."}</p>
        )}
        {google ? (
          <>
            <List header="Steps" footer={<>The full steps are in <span className="font-semibold">marketing/GOOGLE-ACCESS.md</span> in the repository{source === "ga4" ? <>. Live now is part D</> : null}.</>}>
              {[
                ["Create a service account", "In Google Cloud, make a service account for Studio and download its key (a JSON file)."],
                ["Add it to Search Console as a Restricted user", "Settings, Users and permissions, Add user, with the service account's email."],
                ["Add it to Google Analytics as a Viewer", "Admin, Property access management, Add, role Viewer."],
                ["Save the key as a GitHub secret", "In the repository's settings, add a secret named GOOGLE_SA_JSON and paste the key there."],
                ...(source === "ga4" ? [["For Live now, save it in Supabase too", "Edge Functions, Secrets: GOOGLE_SA_JSON (the same key) and GA4_PROPERTY_ID (the property number, digits only)."]] : []),
              ].map(([title, sub], i) => (
                <ListRow key={i} leading={<span className="tnum flex h-7 w-7 items-center justify-center rounded-full bg-fill text-footnote font-bold text-ink">{i + 1}</span>} title={title} subtitle={sub} />
              ))}
            </List>
            <List>
              <ListRow icon={ShieldCheck} tile="red" title="Never paste the key in a chat or an email" subtitle={`Only in the GitHub secret${source === "ga4" ? " and the Supabase secret" : ""}. If it was shared by mistake, delete the key in Google Cloud and make a new one.`} />
            </List>
          </>
        ) : (
          <List footer="It needs no set-up of its own. It is part of the website check (a GitHub Action).">
            <ListRow icon={SOURCE_ICON[source]?.icon} tile={SOURCE_ICON[source]?.tile} title={s?.label} subtitle={s?.what} />
          </List>
        )}
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ issues */
const DONE = {
  fix_requested: { title: "Fix requested", description: "Studio will open a pull request for you to approve. Nothing changes on the site until then." },
  ignored: { title: "Issue ignored", description: "It's under Ignored now, with your reason." },
  open: { title: "Issue reopened", description: "It's under Open now." },
};

function loadTab() { try { return sessionStorage.getItem(TAB_KEY) || "open"; } catch { return "open"; } }

function IssuesSection({ check, run, issues, backend, reload }) {
  const toast = useToast();
  const [tab, setTabState] = useState(loadTab);
  const setTab = (v) => { setTabState(v); try { sessionStorage.setItem(TAB_KEY, v); } catch { /* private mode */ } };
  const [busy, setBusy] = useState(null); // issue id
  const [fixFor, setFixFor] = useState(null);
  const [ignoreFor, setIgnoreFor] = useState(null);

  const counts = useMemo(() => Object.fromEntries(ISSUE_TABS.map((t) => [t.value, issues.filter((x) => x.status === t.value).length])), [issues]);
  const rows = issues.filter((x) => x.status === tab);

  const set = async (issue, status, note = null) => {
    if (!canSetIssue(issue.status, status)) return false;
    setBusy(issue.id);
    try {
      await backend.siteIssueSet(issue.id, status, note);
      await reload().catch(() => {});
      toast({ tone: "ok", ...DONE[status] });
      return true;
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't save that", description: e.message });
      await reload().catch(() => {});
      return false;
    } finally { setBusy(null); }
  };

  const tabLabel = ISSUE_TABS.find((t) => t.value === tab)?.label;
  const phone = useIsMobile();
  const seen = newestOf(rows, "last_seen"); // the check that found them, which need not be the newest run
  const newer = changedAfter(ARTICLES, seen).length;
  return (
    <section className={SECTION} data-testid="website-issues" aria-labelledby="iss-h">
      <SectionHead id="iss-h" title="Issues the checks found" />
      {tab === "open" && rows.length > 0 && newer > 0 && <p className="-mt-2 mb-4 text-footnote text-ink-mute" data-testid="issues-older">Last seen {onDay(seen)}. {plural(newer, "post")} went live or changed on a later day, so something here may already be fixed. The next check will tell.</p>}
      <div className={cx("edge-fade no-scrollbar -mx-4 overflow-x-auto px-4 py-0.5 md:mx-0 md:px-0", phone ? "mb-3" : "mb-5")}>
        <Segmented
          value={tab}
          onChange={setTab}
          label="Issue status"
          layoutId="site-issue-tab"
          variant={phone ? undefined : "tabs"}
          className={phone ? "min-w-max" : "w-full justify-start [&>button]:flex-none"}
          options={ISSUE_TABS.map((t) => ({ value: t.value, label: t.label, count: counts[t.value] }))}
        />
      </div>
      {!rows.length ? (
        <Card data-testid="issues-none">
          <EmptyState icon={tab === "open" ? ShieldCheck : Wrench} title={tab === "open" ? (!run ? "Not checked" : "No open issues on record") : `Nothing in ${tabLabel}`}>
            {tab === "open" ? (!run ? "No website check is on record, so Studio can't say if something is wrong." : run.ok === false ? `The last check, ${onDay(run.started_at)}, didn't finish, so Studio can't say if something is wrong.` : `The last check was ${onDay(run.started_at)}.${check.state === "stale" ? " Anything that broke after that is not seen." : ""}`) : tab === "fixed" ? "Issues show here once a check passes again." : "Issues you move here show up in this list."}
          </EmptyState>
        </Card>
      ) : SEVERITIES.map((sv) => {
        const list = rows.filter((x) => x.severity === sv.key).sort((a, b) => String(b.first_seen).localeCompare(String(a.first_seen)));
        if (!list.length) return null;
        return (
          <List key={sv.key} header={`${sv.label} · ${list.length}`} data-testid="issue-group" data-severity={sv.key}>
            {list.map((x) => (
              <IssueRow key={x.id} x={x} busy={busy === x.id} disabled={!!busy} onFix={() => setFixFor(x)} onIgnore={() => setIgnoreFor(x)} onReopen={() => set(x, "open")} />
            ))}
          </List>
        );
      })}
      <p className="mt-2 px-4 text-footnote text-ink-mute">Fixed is set by the website check when the problem is gone. Ask for a fix and Studio prepares a pull request for you to approve.</p>

      <FixSheet issue={fixFor} onClose={() => setFixFor(null)} onSubmit={async (note) => { if (await set(fixFor, "fix_requested", note)) setFixFor(null); }} />
      <IgnoreSheet issue={ignoreFor} onClose={() => setIgnoreFor(null)} onSubmit={async (note) => { if (await set(ignoreFor, "ignored", note)) setIgnoreFor(null); }} />
    </section>
  );
}

function IssueRow({ x, busy, disabled, onFix, onIgnore, onReopen }) {
  const w = checkWords(x.check_key);
  const pr = safeHref(x.fix_pr_url);
  return (
    <div className="relative px-4 py-4 lg:flex lg:items-start lg:gap-8 lg:px-5" data-testid="site-issue" data-status={x.status} data-id={x.id}>
      <span className="row-sep pointer-events-none absolute inset-x-4 top-0 hidden h-px bg-[var(--hairline)] [transform:scaleY(0.5)] [transform-origin:top] lg:inset-x-5" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="text-body font-semibold text-ink" data-testid="issue-title">{w.title}</div>
        <ExtLink href={x.url} className="inline-flex min-h-[44px] max-w-full items-center gap-1 break-all py-1 text-callout lg:min-h-0 lg:py-0.5" label={`${pathOf(x.url)} (opens the page in a new tab)`}>
          <span className="min-w-0">{pathOf(x.url)}</span><ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden />
        </ExtLink>
        {x.detail && <p className="text-callout text-ink-soft lg:mt-1">{x.detail}</p>}
        {w.todo && x.status !== "fixed" && <p className="mt-1 text-footnote text-ink-mute"><span className="font-semibold text-ink-soft">What to do: </span>{w.todo}</p>}
        <p className="tnum mt-1 text-footnote text-ink-mute">
          First seen {formatDate(x.first_seen, { day: "numeric", month: "short" })}
          {x.status === "fixed" && x.resolved_at ? ` · Fixed ${formatDate(x.resolved_at, { day: "numeric", month: "short" })}, the check passed again` : x.last_seen ? ` · Last seen ${relative(x.last_seen)}` : ""}
        </p>
        {x.owner_note && <p className="mt-2 rounded-control bg-fill px-3 py-2 text-callout text-ink" data-testid="issue-note"><span className="font-semibold">{x.status === "ignored" ? "Why ignored: " : "Your note: "}</span>{x.owner_note}</p>}
        {pr && (
          <a href={pr} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-[44px] items-center gap-1.5 text-callout font-semibold text-ink hover:underline" data-testid="issue-pr">
            <GitPullRequest className="h-4 w-4" aria-hidden /> See the pull request <ArrowUpRight className="h-4 w-4" aria-hidden />
          </a>
        )}
        {x.status === "fix_requested" && !pr && <p className="mt-1 text-footnote text-ink-mute">Waiting for Studio to open the pull request.</p>}
      </div>
      {x.status !== "fixed" && (
        <div className="mt-3 flex flex-wrap gap-2 lg:mt-0 lg:shrink-0 lg:justify-end">
          {canSetIssue(x.status, "fix_requested") && <Button size="sm" variant="secondary" icon={Wrench} onClick={onFix} disabled={disabled} data-testid="issue-fix">Ask for a fix</Button>}
          {canSetIssue(x.status, "ignored") && <Button size="sm" variant="secondary" icon={EyeOff} onClick={onIgnore} disabled={disabled} data-testid="issue-ignore">Ignore</Button>}
          {canSetIssue(x.status, "open") && <Button size="sm" variant="secondary" icon={RotateCcw} onClick={onReopen} disabled={disabled} loading={busy} data-testid="issue-reopen">Reopen</Button>}
        </div>
      )}
    </div>
  );
}

function NoteField({ value, onChange, label, placeholder, testid }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="text-footnote font-semibold text-ink-soft">{label}</span>
        <Counter value={value} max={ISSUE_NOTE_MAX} />
      </span>
      <textarea rows={3} value={value} maxLength={ISSUE_NOTE_MAX + 50} onChange={(e) => onChange(e.target.value)} aria-invalid={value.trim().length > ISSUE_NOTE_MAX || undefined} placeholder={placeholder} className="input resize-y" data-testid={testid} />
    </label>
  );
}

function FixSheet({ issue, onClose, onSubmit }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (issue) setText(""); }, [issue]);
  const v = text.trim();
  const ok = v.length <= ISSUE_NOTE_MAX;
  return (
    <Sheet
      open={!!issue}
      onClose={onClose}
      title="Ask for a fix?"
      description={FIX_WORDS}
      width={480}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={Wrench} disabled={!ok || busy} loading={busy} onClick={async () => { setBusy(true); try { await onSubmit(v || null); } finally { setBusy(false); } }} data-testid="fix-submit">Ask for a fix</Button>
        </>
      }
    >
      {issue && (
        <div className="mb-4 rounded-control bg-fill px-4 py-3">
          <div className="text-callout font-semibold text-ink">{checkWords(issue.check_key).title}</div>
          <div className="break-all text-footnote text-ink-mute">{pathOf(issue.url)}</div>
        </div>
      )}
      <NoteField value={text} onChange={setText} label="Anything Studio should know? (optional)" placeholder="For example: keep the old address working." testid="fix-note" />
    </Sheet>
  );
}

function IgnoreSheet({ issue, onClose, onSubmit }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (issue) setText(""); }, [issue]);
  const v = text.trim();
  const ok = v.length >= 2 && v.length <= ISSUE_NOTE_MAX;
  return (
    <Sheet
      open={!!issue}
      onClose={onClose}
      title="Why ignore this?"
      description="Saved with the issue. The check keeps looking, but it stays under Ignored until you reopen it."
      width={480}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ok || busy} loading={busy} onClick={async () => { setBusy(true); try { await onSubmit(v); } finally { setBusy(false); } }} data-testid="ignore-submit">Ignore issue</Button>
        </>
      }
    >
      {issue && (
        <div className="mb-4 rounded-control bg-fill px-4 py-3">
          <div className="text-callout font-semibold text-ink">{checkWords(issue.check_key).title}</div>
          <div className="break-all text-footnote text-ink-mute">{pathOf(issue.url)}</div>
        </div>
      )}
      <NoteField value={text} onChange={setText} label="Reason (needed)" placeholder="For example: this page is going away next month." testid="ignore-note" />
    </Sheet>
  );
}

/* ------------------------------------------------------------------ where visitors come from (GA4, 7 days) */
function VisitorSources({ metrics, run, failed }) {
  const countries = useMemo(() => breakdown(metrics, "country_sessions_7d", 8), [metrics]);
  const channels = useMemo(() => breakdown(metrics, "channel_sessions_7d", 6), [metrics]);
  const landing = useMemo(() => landingPages(metrics, 8), [metrics]);
  const connected = sourceState(run, "ga4").status === "ok";
  // Not connected: "What we cannot measure yet" already says so. A failed load: the trends say so.
  if (failed || (!countries && !channels && !landing && !connected)) return null;
  const any = countries || channels || landing;
  const ref = countries || channels || landing;
  const when = ref ? `${shortDay(ref.start)} – ${shortDay(ref.day)}` : "";
  const old = ref ? ageLine(ref.start, ref.day) : null;
  return (
    <section className={SECTION} data-testid="website-visitors" aria-labelledby="vis-h">
      <SectionHead id="vis-h" title="Where visitors come from" chip={any ? <KindChip kind="measured" /> : null} aside={when || null} />
      {!any ? (
        <div className="card p-4 text-callout text-ink-mute" data-testid="visitors-none">No data. The website check has not recorded countries, channels or landing pages.</div>
      ) : (
        <>
          {old && <p className="mb-3 text-footnote font-medium text-warn" data-testid="visitors-age">{old}</p>}
          {(countries || channels) && (
            <div className={cx("grid gap-3 lg:gap-4", countries && channels && "md:grid-cols-2")}>
              {countries && (
                <div className="card min-w-0 p-3 lg:p-4" data-testid="visitors-countries">
                  <h3 className="mb-2 px-2.5 pt-1 text-callout font-semibold text-ink">Top countries <span className="font-normal text-ink-mute">({when})</span></h3>
                  <BarList share total={countries.total} rows={countries.rows.map((r) => ({ key: r.name, label: r.name, lead: flagOf(r.name) || null, value: r.value }))} unit="visits" label={`Visits by country, ${when}`} />
                </div>
              )}
              {channels && (
                <div className="card min-w-0 p-3 lg:p-4" data-testid="visitors-channels">
                  <h3 className="mb-2 px-2.5 pt-1 text-callout font-semibold text-ink">How people found the site</h3>
                  <BarList share total={channels.total} rows={channels.rows.map((r) => ({ key: r.name, label: r.name, sub: channelWords(r.name) || null, value: r.value }))} unit="visits" label={`Visits by channel, ${when}`} />
                </div>
              )}
            </div>
          )}
          {landing && (
            <List header="Top landing pages" className="!mb-0 mt-8" data-testid="visitors-landing">
              {landing.rows.map((r) => (
                <ListRow
                  key={r.name}
                  title={<span className="break-all">{r.name}</span>}
                  subtitle={[r.engaged != null ? `${formatValue(r.engaged)} engaged` : null, r.key_events ? `${formatValue(r.key_events)} ${r.key_events === 1 ? "key event" : "key events"}` : null].filter(Boolean).join(" · ") || null}
                  accessory={<span className="tnum shrink-0 text-body font-medium text-ink">{`${formatValue(r.sessions)} ${r.sessions === 1 ? "visit" : "visits"}`}</span>}
                  testid="landing-row"
                />
              ))}
            </List>
          )}
          <p className="mt-2 px-4 text-footnote text-ink-mute">From Google Analytics: visits (sessions) in the 7 days to {shortDay(ref.day)}. The page where a visit started counts as its landing page.</p>
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ trends */
const int = (v) => Math.round(v).toLocaleString("en-IN");
function Trends({ metrics, run, failed }) {
  const days = useMemo(() => lastDays(56), []);
  const series = useMemo(() => ({
    clicks: dailySeries(metrics, days, "gsc", "clicks"),
    sessions: dailySeries(metrics, days, "ga4", "sessions"),
    perf: psiSeries(metrics, days, "performance"),
    a11y: psiSeries(metrics, days, "accessibility"),
    bp: psiSeries(metrics, days, "best_practices"),
    seo: psiSeries(metrics, days, "seo"),
  }), [metrics, days]);
  const empty = (src) => {
    const st = sourceState(run, src).status;
    return st === "not_connected" ? `${SOURCE_BY_KEY[src].short} is not connected yet.` : "No data in these 8 weeks.";
  };
  const any = Object.values(series).some(hasData);
  const upTo = newestOf(metrics, "day");
  return (
    <section className={SECTION} data-testid="website-trends" aria-labelledby="tr-h">
      <SectionHead id="tr-h" title="Last 8 weeks, day by day" chip={<KindChip kind={failed || !any ? "unavailable" : "measured"} />} aside={any && upTo ? `Newest numbers: ${dayWords(String(upTo).slice(0, 10))}` : null} />
      {failed ? (
        <div className="card p-4 text-callout text-ink-mute">Couldn't load the daily numbers. Try again later.</div>
      ) : !any ? (
        <Card data-testid="trends-empty"><EmptyState icon={BarChart3} title="No data">Nothing was recorded in the last 8 weeks. The website check records these numbers.</EmptyState></Card>
      ) : (
        <>
          {/* Two counts side by side, then the four PageSpeed scores (all out of 100) as one row of small charts. */}
          <div className="grid gap-3 sm:grid-cols-2 lg:gap-4">
            <TrendChart title="Search clicks" points={series.clicks} fmt={int} empty={empty("gsc")} testid="trend-clicks" footnote="Search Console is about 3 days behind." />
            <TrendChart title="Visits (sessions)" points={series.sessions} fmt={int} empty={empty("ga4")} testid="trend-sessions" />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 lg:mt-4 lg:grid-cols-4 lg:gap-4">
            <TrendChart compact title="Phone speed score" points={series.perf} fmt={int} max={100} empty={empty("psi")} testid="trend-psi" />
            <TrendChart compact title="Accessibility" points={series.a11y} fmt={int} max={100} empty={empty("psi")} />
            <TrendChart compact title="Best practices" points={series.bp} fmt={int} max={100} empty={empty("psi")} />
            <TrendChart compact title="SEO" points={series.seo} fmt={int} max={100} empty={empty("psi")} />
          </div>
          <p className="mt-2 px-4 text-footnote text-ink-mute">Phone scores from PageSpeed, out of 100: the average of the phone pages checked that day. A gap means no number that day.</p>
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ cannot measure */
function CannotMeasure({ report, run }) {
  const items = [];
  const seen = new Set();
  const add = (what, why) => { const k = what.toLowerCase(); if (!seen.has(k)) { seen.add(k); items.push({ what, why }); } };
  for (const x of cannotMeasure(report?.data)) add(x.what, x.why);
  // A source the report already explains (its name is in a reason) is not listed twice.
  const explained = (s) => items.some((x) => mentionsSource(`${x.what} ${x.why}`, s.key));
  for (const s of SOURCES) {
    const st = sourceState(run, s.key);
    if (st.status === "not_connected" && !explained(s)) add(s.what, `${s.short} is not connected yet.`);
    else if (st.status === "error") add(s.what, `${s.short} gave an error on the last check.${st.detail ? ` ${st.detail}` : ""}`);
  }
  return (
    <section data-testid="website-cannot" aria-labelledby="cm-h">
      <SectionHead id="cm-h" title="What we cannot measure yet" />
      <List footer="These numbers are left out, never guessed.">
        {items.length ? items.map((x, i) => (
          <ListRow key={i} icon={EyeOff} tile="gray" title={x.what} subtitle={x.why || null} accessory={<KindChip kind="unavailable" />} />
        )) : <ListRow icon={Check} tile="ok" title={report || run ? "Nothing was marked as missing" : "Nothing to check yet"} subtitle={report || run ? "As of the last report and check." : "No report or website check is on record."} />}
      </List>
    </section>
  );
}
