// Growth (Studio v8): the weekly brief on one screen. What changed, from Google Search and from visits (kept apart), what
// enquiries came in, and the three next tests with their evidence. Every figure says its source and dates; a missing week
// says so. The website's technical checks stay on /website ("Website checks").
import { useMemo, useState } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Check, Play, RotateCcw, TrendingUp } from "lucide-react";
import { Link } from "../lib/router.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { Button, Card, Chip, EmptyState, Field, SectionTitle, Segmented, Skeleton, cx } from "../components/ui.jsx";
import { Sheet } from "../components/Sheet.jsx";
import { TrendChart } from "../components/TrendChart.jsx";
import { useDigestNumbers } from "../components/Numbers.jsx";
import { useToast } from "../components/Toast.jsx";
import { useStudio } from "../lib/studio.js";
import { RULES, change, goalProgress, headline, indexing, landings, rangeWords, snapshot } from "../lib/growth.js";
import { ARTICLES, ARTICLES_AT, articleBySlug } from "../lib/articles.js";
import { lastWeekStart } from "../lib/market.js";
import { addDays, dateOnly, formatDate, plural, todayIST, weekRange } from "../lib/format.js";

const day = (v) => (v ? formatDate(String(v).length === 10 ? dateOnly(v) : v, { day: "numeric", month: "short" }) : "");
const lower = (v) => v.replace(/^At /, "at ");
const num = (v) => (v == null ? "–" : Number(v).toLocaleString("en-IN"));
const pct = (v) => (v == null ? "–" : `${(v * 100).toFixed(1)}%`);
const nameOf = (path) => articleBySlug.get(/^\/blog\/([a-z0-9-]+)\/$/.exec(path)?.[1])?.title || (path === "/" ? "Home page" : path);
const age = (d) => (d ? Math.round((Date.parse(todayIST()) - Date.parse(d)) / 86400000) : null);

export default function Growth() {
  const s = useStudio();
  const h = useMemo(() => headline(s.metrics), [s.metrics]);
  const [all, setAll] = useState(false);
  const [track, setTrack] = useState(null);
  const tracked = new Map(s.growthTests.rows.map((t) => [t.key, t]));
  const rest = s.opps.filter((o) => !s.tests.includes(o));
  return (
    <div className="page" data-testid="growth-page">
      <PageHeader title="Growth" subtitle="What changed, why it matters, and the three things to try next." />
      {s.loading ? <div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-44" /><Skeleton className="h-44" /></div>
        : s.error || s.metricsFailed ? <Card><EmptyState icon={TrendingUp} title="Couldn't load the numbers" action={<Button icon={RotateCcw} onClick={s.reload}>Try again</Button>}>Nothing is shown in their place.</EmptyState></Card>
          : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <Group title="Google Search" source="Search Console" items={h.search} late={11} rows={s.metrics} chart={["gsc", "impressions", "Impressions a day"]} />
              <Group title="Visits" source="Google Analytics" items={h.visits} late={9} rows={s.metrics} chart={["ga4", "sessions", "Sessions a day"]} />
              <Enquiries s={s} />
            </div>
          )}

      {!s.loading && !s.error && !s.metricsFailed && s.d.settings?.search_goal && <Goal rows={s.metrics} goal={s.d.settings.search_goal} />}

      <section className="mt-12" data-testid="tests">
        <SectionTitle>Next three to try</SectionTitle>
        {!s.loading && (s.growthTests.failed || s.growthTests.off) && <p className="-mt-2 mb-4 text-footnote text-ink-mute" data-testid="tests-note">{s.growthTests.failed ? "Couldn't load the tests you started, so none can be started now." : "Saving a test is not switched on yet."}</p>}
        {!s.loading && s.issues.failed && <p className="-mt-2 mb-4 text-footnote text-ink-mute" data-testid="issues-note">Couldn't load the website findings, so they are missing here.</p>}
        {s.loading ? <Skeleton className="h-40" /> : !s.tests.length ? <Card className="p-5 text-callout text-ink-mute">Nothing stands out in the data we have.</Card> : (
          <ol className="grid grid-cols-1 gap-4 lg:grid-cols-3">{s.tests.map((o, i) => <TestCard key={o.key} o={o} n={i + 1} t={tracked.get(o.key)} off={s.growthTests.off || s.growthTests.failed} onTrack={() => setTrack({ o, t: tracked.get(o.key) })} />)}</ol>
        )}
        {rest.length > 0 && (
          <div className="mt-4">
            <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="hit text-callout font-semibold text-ink-soft hover:text-ink">{all ? "Show fewer" : `${plural(rest.length, "more finding")}`}</button>
            {all && <Card className="mt-3 divide-y divide-[var(--hairline)]">{rest.map((o) => <Finding key={o.key} o={o} />)}</Card>}
          </div>
        )}
        <details className="mt-3 text-footnote text-ink-mute"><summary className="cursor-pointer font-semibold">How these are chosen</summary>
          <p className="mt-2 max-w-[72ch]">Studio's own working rules, not Google's. Low click rate: shown at least {RULES.lowCtrImpressions} times in 7 days, clicked under {RULES.lowCtr * 100}%, average position {RULES.lowCtrPosition} or better. Close to the top: position {RULES.nearFrom} to {RULES.nearTo} and at least {RULES.nearImpressions} impressions. No next step: at least {RULES.noActionSessions} visits started on the page and none led to a key event. Links come from the website files as of {day(ARTICLES_AT)}. A post changed after the last data is left out until new numbers arrive. Small numbers move a lot, so judge a change after two full weeks.</p></details>
      </section>

      {s.growthTests.rows.length > 0 && (
        <section className="mt-12"><SectionTitle>Tests you started</SectionTitle>
          <Card className="divide-y divide-[var(--hairline)]" data-testid="tracked">{s.growthTests.rows.map((t) => (
            <div key={t.key} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
              <div className="min-w-0 flex-1 basis-60"><div className="text-headline font-medium text-ink">{t.title}</div><div className="text-footnote text-ink-mute">{t.result || `Started ${day(t.created_at)}. ${t.review_on ? `Check on ${day(t.review_on)}. ` : ""}${t.measure}`}</div></div>
              <Chip tone={STATUS[t.status][1]} dot>{STATUS[t.status][0]}</Chip>
              {["planned", "running"].includes(t.status) && <Button size="sm" onClick={() => setTrack({ o: t, t })}>Write the result</Button>}
            </div>))}</Card></section>
      )}

      {!s.loading && !s.metricsFailed && <Tables s={s} />}
      <TrackSheet track={track} onClose={() => setTrack(null)} s={s} />
    </div>
  );
}
const STATUS = { planned: ["Planned", "neutral"], running: ["Running", "active"], worked: ["Worked", "ok"], no_change: ["No change", "neutral"], dropped: ["Dropped", "neutral"] };

function Group({ title, source, items, late, rows, chart }) {
  const end = items[0].p.end;
  const old = age(end);
  const series = useMemo(() => {
    if (!end) return [];
    const m = new Map(rows.filter((r) => r.source === chart[0] && r.metric === chart[1] && !r.dimension && r.value != null).map((r) => [r.day, Number(r.value)]));
    return Array.from({ length: 28 }, (_, i) => { const d = addDays(end, i - 27); return { day: d, value: m.has(d) ? m.get(d) : null }; });
  }, [rows, end]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Card className="flex flex-col p-5" data-testid={`group-${chart[0]}`}>
      <div className="flex items-baseline justify-between gap-2"><h2 className="text-headline font-semibold text-ink">{title}</h2><span className="tnum text-footnote text-ink-mute">{rangeWords(items[0].p)}</span></div>
      {!end ? <p className="mt-3 text-callout text-ink-mute">No data from {source} yet.</p> : (
        <>
          {old > late && <p className="mt-2 rounded-control bg-warn-tint px-3 py-2 text-footnote font-medium text-ink">Last data is {old} days old. Newer weeks are missing, not zero.</p>}
          <dl className="mt-4 grid grid-cols-3 gap-3">
            {items.map(({ key, label, hint, p, pct: isPct }) => {
              const c = change(p); const Arrow = c.pct > 0 ? ArrowUpRight : c.pct < 0 ? ArrowDownRight : null;
              return <div key={key} title={hint} className="min-w-0"><dt className="text-footnote text-ink-mute">{label}</dt><dd><span className="num block text-num-m text-ink">{isPct ? pct(p.value) : num(p.value)}</span><span className={cx("flex items-start gap-0.5 text-caption", c.pct > 0 ? "text-ok" : "text-ink-mute")}>{Arrow && <Arrow className="mt-px h-3 w-3 shrink-0" aria-hidden />}<span>{c.pct != null ? `${c.pct > 0 ? "+" : ""}${c.pct}%` : c.words}</span></span></dd></div>;
            })}
          </dl>
          <div className="mt-5"><TrendChart title={chart[2]} points={series} fmt={num} compact bare /></div>
          <p className="mt-auto pt-3 text-footnote text-ink-mute">{source}, against the 7 days before</p>
        </>
      )}
    </Card>
  );
}

const monthName = (m, o = { month: "long", year: "numeric" }) => formatDate(dateOnly(`${m}-01`), o);
/** The owner's monthly search goal beside what Google measured. A target, never a forecast. */
function Goal({ rows, goal }) {
  const g = useMemo(() => goalProgress(rows, goal), [rows, goal]);
  if (!g) return null;
  const short = monthName(g.month, { month: "long" }); const before = monthName(g.prevMonth, { month: "long" });
  return (
    <section className="mt-12" data-testid="goal">
      <SectionTitle>{short} search goal</SectionTitle>
      <Card className="p-5 lg:p-6">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-10">
          {g.items.map((x) => (
            <div key={x.key} className="min-w-0">
              <div className="flex items-baseline justify-between gap-3"><h3 className="text-headline font-semibold text-ink">{x.label}</h3><span className="tnum text-footnote text-ink-mute">Goal {num(x.goal)}</span></div>
              <div className="mt-1 flex items-baseline gap-2"><span className="num text-num-l text-ink">{x.now.days ? num(x.now.total) : "No data"}</span>{x.now.days > 0 && <span className="text-footnote text-ink-mute">so far in {short}</span>}</div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-fill-strong" role="img" aria-label={x.now.days ? `${Math.round((x.now.total / x.goal) * 100)}% of the goal` : `No ${short} data yet`}><div className="h-full rounded-full bg-ink" style={{ width: `${Math.min(100, (x.now.total / x.goal) * 100)}%` }} /></div>
              <dl className="mt-4 space-y-1.5 text-callout">
                <Line k="Still to go" v={num(x.gap)} />
                {x.need != null && <Line k="Needed each day from here" v={num(x.need)} />}
                <Line k="Last 7 days with data, a day" v={x.pace == null ? "No full week" : num(x.pace)} />
                <Line k={`${before}, ${g.prevDays === g.prevLength ? "full month" : `${g.prevDays} of ${g.prevLength} days measured`}`} v={x.before.days ? num(x.before.total) : "No data"} />
              </dl>
            </div>))}
        </div>
        <p className="mt-5 border-t border-[var(--hairline)] pt-4 text-footnote text-ink-mute">
          {g.lastDay ? (g.items[0].now.days ? `Measured to ${day(g.lastDay)}.${g.items[0].now.days < g.elapsed ? ` ${g.elapsed - g.items[0].now.days} of the ${g.elapsed} days so far are missing, so the real total is higher.` : ""}` : `No ${short} data yet: the last measured day is ${day(g.lastDay)}. That is missing, not zero.`) : "No search data yet."}
          {g.prevDays > 0 && g.prevDays < g.prevLength && ` ${before} was only partly measured, so its total is not a full month.`}
          {g.goalCtr != null && ` Both goals together mean a click rate of ${pct(g.goalCtr)}${g.ctr != null ? `; the last full week was ${pct(g.ctr)}` : ""}.`} Search Console, all searches including the brand name. A goal, not a forecast.
        </p>
      </Card>
    </section>
  );
}
const Line = ({ k, v }) => <div className="flex items-baseline justify-between gap-4"><dt className="text-ink-mute">{k}</dt><dd className="tnum shrink-0 font-medium text-ink">{v}</dd></div>;

function Enquiries({ s }) {
  const start = useMemo(() => lastWeekStart(), []);
  const end = addDays(start, 6);
  const q = useDigestNumbers(s.d.backend, start, end);
  const b = q.data?.blogs;
  const from = (b?.rows || []).filter((r) => r.leads > 0);
  const total = b && b.leads_without_blog != null ? from.reduce((t, r) => t + r.leads, 0) + Number(b.leads_without_blog || 0) : null;
  return (
    <Card className="flex flex-col p-5" data-testid="group-leads">
      <div className="flex items-baseline justify-between gap-2"><h2 className="text-headline font-semibold text-ink">Enquiries and leads</h2><span className="tnum text-footnote text-ink-mute">{weekRange(start)}</span></div>
      <dl className="mt-4 grid grid-cols-3 gap-3">
        <div><dt className="text-footnote text-ink-mute">Enquiries</dt><dd><span className="num block text-num-m text-ink">{q.status === "loading" ? "–" : num(total)}</span><span className="text-caption text-ink-mute">{total == null ? (q.status === "loading" ? "Counting" : "Not available") : "website form"}</span></dd></div>
        <div><dt className="text-footnote text-ink-mute">With Sales</dt><dd><span className="num block text-num-m text-ink">{num(s.leads?.withSales)}</span><span className="text-caption text-ink-mute">now</span></dd></div>
        <div><dt className="text-footnote text-ink-mute">Meetings</dt><dd><span className="num block text-num-m text-ink">{num(s.leads?.meetings)}</span><span className="text-caption text-ink-mute">booked</span></dd></div>
      </dl>
      <div className="mt-5 flex-1 border-t border-[var(--hairline)] pt-3 text-callout text-ink-soft">
        {from.length ? <ul className="space-y-1.5">{from.slice(0, 4).map((r) => <li key={r.slug} className="flex justify-between gap-3"><Link to={`/content/${r.slug}`} className="min-w-0 truncate text-ink hover:underline">{articleBySlug.get(r.slug)?.title || r.slug}</Link><span className="tnum shrink-0">{r.leads}</span></li>)}</ul>
          : <p className="text-ink-mute">{total ? "None of them came from an article." : total === 0 ? "No enquiry came through the website form in this week." : "The count comes from the website form's own record."}</p>}
      </div>
      <Link to="/leads" className="mt-3 inline-flex items-center gap-1 text-callout font-semibold text-ink-soft hover:text-ink">Open Leads <ArrowRight className="h-4 w-4" aria-hidden /></Link>
    </Card>
  );
}

function TestCard({ o, n, t, off, onTrack }) {
  return (
    <li className="card flex flex-col p-5" data-testid="test-card">
      <div className="flex items-center justify-between gap-2"><span className="tnum text-footnote font-semibold text-ink-mute">{n}</span><Chip size="sm" tone={o.impact === "High" ? "warn" : "neutral"}>{o.impact} impact</Chip></div>
      <h3 className="mt-2 text-title-3 font-semibold text-ink">{o.title}</h3>
      <p className="mt-2 text-callout text-ink">{o.evidence}</p>
      <p className="mt-0.5 text-footnote text-ink-mute">{o.source}{o.when ? `, ${lower(o.when)}` : ""}</p>
      <dl className="mt-4 space-y-2 border-t border-[var(--hairline)] pt-3 text-footnote">
        {[["Do", o.action], ["Who", o.owner], ["Check first", o.check], ["Worked if", o.measure]].map(([k, v]) => <div key={k} className="flex gap-3"><dt className="w-20 shrink-0 text-ink-mute">{k}</dt><dd className="text-ink-soft">{v}</dd></div>)}
      </dl>
      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        {!off && <Button size="sm" icon={t ? Check : Play} onClick={onTrack} data-testid="start-test">{t ? "Update" : "Start this test"}</Button>}
        {(o.slug || o.to) && <Link to={o.to || `/content/${o.slug}`} className="inline-flex h-11 items-center px-2 text-footnote font-semibold text-ink-soft hover:text-ink lg:h-8">Open</Link>}
      </div>
      {o.list && <Pages list={o.list} />}
    </li>
  );
}
function Pages({ list }) {
  return <details className="mt-2 text-footnote text-ink-mute"><summary className="cursor-pointer font-semibold">{plural(list.length, "page")}</summary><ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">{list.map((p) => <li key={p}><Link to={p.startsWith("/blog/") && p !== "/blog/" ? `/content/${p.split("/")[2]}` : "/website"} className="text-ink hover:underline">{nameOf(p)}</Link></li>)}</ul></details>;
}
function Finding({ o }) {
  return <div className="px-5 py-3.5"><div className="text-headline font-medium text-ink">{o.title}</div><div className="text-footnote text-ink-mute">{o.evidence} {o.source}{o.when ? `, ${lower(o.when)}` : ""}.</div><div className="mt-1 text-callout text-ink-soft">{o.action}</div>{o.list && <Pages list={o.list} />}</div>;
}

function Tables({ s }) {
  const [view, setView] = useState("queries");
  const [q, setQ] = useState("");
  const [more, setMore] = useState(false);
  const data = useMemo(() => ({ queries: snapshot(s.metrics, "query"), pages: snapshot(s.metrics, "page"), landings: landings(s.metrics), index: indexing(s.metrics) }), [s.metrics]);
  const t = data[view];
  const isLand = view === "landings";
  const words = { queries: "What people typed into Google", pages: "Pages Google showed", landings: "Pages where visits started" }[view];
  const rows = t.rows.filter((r) => `${r.key} ${nameOf(r.key)}`.toLowerCase().includes(q.trim().toLowerCase()));
  const cols = isLand ? [["Sessions", "sessions"], ["Engaged", "engaged"], ["Key events", "key_events"]] : [["Shown", "impressions"], ["Clicks", "clicks"], ["Position", "position"]];
  const indexed = [...data.index.byPath.values()];
  const show = more ? rows : rows.slice(0, 10);
  return (
    <section className="mt-12" data-testid="growth-tables">
      <SectionTitle action={<span className="tnum text-footnote text-ink-mute">{t.day ? `7 days to ${day(t.day)}` : ""}</span>}>Look closer</SectionTitle>
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center">
        <Segmented value={view} onChange={(v) => { setView(v); setMore(false); }} label="Table" layoutId="growth-table" options={[{ value: "queries", label: "Searches" }, { value: "pages", label: "Pages" }, { value: "landings", label: "Visits" }]} />
        <input type="search" aria-label="Filter the table" className="search-field !pl-3 sm:max-w-xs" placeholder="Filter" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Card className="overflow-hidden">
        {!rows.length ? <p className="p-5 text-callout text-ink-mute">{t.rows.length ? "Nothing matches." : "No data yet."}</p> : (
          <table className="w-full table-fixed text-left">
            <caption className="sr-only">{words}</caption>
            <thead className="text-footnote text-ink-mute"><tr><th scope="col" className="px-4 py-2.5 font-medium lg:px-5">{words}</th>{cols.map(([l], i) => <th key={l} scope="col" className={cx("w-[68px] px-2 py-2.5 text-right font-medium sm:w-24 sm:px-4", i === 2 && !isLand && "max-sm:hidden")}>{l}</th>)}</tr></thead>
            <tbody>{show.map((r) => (
              <tr key={r.key} className="border-t border-[var(--hairline)]"><th scope="row" className="px-4 py-2.5 text-callout font-normal text-ink lg:px-5"><span className="line-clamp-2 break-words">{view === "queries" ? r.key : nameOf(r.key)}</span></th>
                {cols.map(([l, k], i) => <td key={l} className={cx("tnum px-2 py-2.5 text-right text-callout text-ink sm:px-4", i === 2 && !isLand && "max-sm:hidden")}>{k === "position" ? r.position?.toFixed(1) ?? "–" : num(r[k])}</td>)}</tr>))}</tbody>
          </table>
        )}
      </Card>
      {rows.length > 10 && <button type="button" onClick={() => setMore(!more)} className="hit mt-3 text-callout font-semibold text-ink-soft hover:text-ink">{more ? "Show fewer" : `Show all ${rows.length}`}</button>}
      <p className="mt-3 text-footnote text-ink-mute">
        {view === "queries" ? "Google hides rare searches, so these do not add up to the totals above." : isLand ? "Google Analytics lists the top landing pages only." : "Search Console, top pages only."}
        {indexed.length > 0 && ` At the last check on ${day(data.index.day)}, ${indexed.filter((v) => v === 1).length} of ${indexed.length} checked pages were in Google.`}
      </p>
      <Link to="/website" className="mt-4 inline-flex items-center gap-1 text-callout font-semibold text-ink-soft hover:text-ink">Website checks: speed, links and page errors <ArrowRight className="h-4 w-4" aria-hidden /></Link>
    </section>
  );
}

function TrackSheet({ track, onClose, s }) {
  const toast = useToast();
  const [status, setStatus] = useState("running");
  const [result, setResult] = useState("");
  const [on, setOn] = useState(addDays(todayIST(), 21));
  const [busy, setBusy] = useState(false);
  const [seen, setSeen] = useState(null);
  if (track && seen !== track) { setSeen(track); setStatus(track.t ? "worked" : "running"); setResult(track.t?.result || ""); }
  const closing = ["worked", "no_change", "dropped"].includes(status);
  const save = async () => {
    setBusy(true);
    try { await s.d.backend.growthTestSet({ key: track.o.key, title: track.o.title.slice(0, 300), evidence: track.o.evidence.slice(0, 600), measure: track.o.measure.slice(0, 300), status, result: closing ? result.trim() : null, review_on: closing ? null : on }); await s.reload(); toast({ tone: "ok", title: closing ? "Result saved" : "Test started", description: closing ? undefined : `Look at the numbers again on ${day(on)}.` }); onClose(); }
    catch (e) { toast({ tone: "danger", title: "Couldn't save that", description: e.message }); } finally { setBusy(false); }
  };
  return (
    <Sheet open={!!track} onClose={onClose} title={track?.t ? "Write the result" : "Start this test"} description={track?.o.title} width={480}
      footer={<Button variant="primary" loading={busy} disabled={busy || (["worked", "no_change"].includes(status) && !result.trim())} onClick={save} data-testid="save-test">Save</Button>}>
      <div className="space-y-5">
        {track?.t && <Segmented value={status} onChange={setStatus} label="Result" layoutId="test-status" className="w-full" options={[{ value: "worked", label: "Worked" }, { value: "no_change", label: "No change" }, { value: "dropped", label: "Drop it" }]} />}
        {closing ? <Field label="What did the numbers show?" hint={track?.o.measure}><textarea className="input min-h-[88px]" maxLength={600} value={result} onChange={(e) => setResult(e.target.value)} /></Field>
          : <><p className="text-callout text-ink-soft">{track?.o.evidence}</p><Field label="Look at the numbers again on" hint={track?.o.measure}><input type="date" className="input" min={addDays(todayIST(), 7)} value={on} onChange={(e) => setOn(e.target.value)} /></Field></>}
      </div>
    </Sheet>
  );
}
