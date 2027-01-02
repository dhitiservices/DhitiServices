// Leads (v6.4, Module 1 "Sales Intelligence"; UI-SPEC V6.8 Leads page).
//
// /leads: a filterable, sortable list with a MEASURED weekly strip and a CSV export of the rows on screen.
// /leads/:id: everything Studio found about one company, the status flow
//   New -> Reviewed by me -> Handed to Sales -> Sales feedback (accepted / rejected + reason / meeting booked),
//   notes, and "Delete on request" (a company or one contact) behind a confirm sheet.
// Every button calls an RPC (lead_set_status, lead_add_note, lead_delete) and then reloads from the database.
// Nothing is ever sent to a lead from here: the draft is copied by the owner and sent by hand.
// Real lead data comes from Supabase only; demo data (src/demo/fixtures.js) is made up (example.com).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  UsersRound, Search, Download, SlidersHorizontal, X, Check, Send, Undo2, ArrowUpRight, Trash2, ChevronLeft,
  CalendarCheck, ChevronRight, ThumbsUp, ThumbsDown, RotateCcw, AlertTriangle, MessageSquarePlus, Building2, ShieldCheck,
} from "lucide-react";
import { useData } from "../lib/store.jsx";
import { navigate, useLocation } from "../lib/router.jsx";
import { useStudio } from "../lib/studio.js";
import { FollowUpCard, FollowUps } from "../components/FollowUps.jsx";
import { useToast } from "../components/Toast.jsx";
import { PageHeader } from "../components/Shell.jsx";
import { List, ListRow } from "../components/List.jsx";
import { Sheet } from "../components/Sheet.jsx";
import { Button, IconButton, Chip, StatusChip, Segmented, EmptyState, Skeleton, Card, CopyButton, Counter, KindChip, cx } from "../components/ui.jsx";
import { useIsMobile } from "../components/Sheet.jsx";
import { AnimatedNumber } from "../components/Figures.jsx";
import { useSeen } from "../components/BarList.jsx";
import { relative, weekStartIST, plural } from "../lib/format.js";
import { quietLeads } from "../lib/truth.js";
import { safeHref } from "../lib/safe.js";
import {
  LEAD_STATUS, STATUS_TABS, FLOW_STEPS, SCORE_PARTS, SORTS, SERVICES, AUDIENCES, CONFIDENCE, NEEDS_REASON, REASON_MAX, NOTE_MAX,
  canMove, flowStep, newestFact, indexLeads, leadsCsv, csvFilename, downloadText, partDetail, splitRefs, domainOf, leadDate,
} from "../lib/leads.js";

const FILTER_KEY = "dhiti.leads.filters";
const DEFAULT_FILTERS = { tab: "new", q: "", service: "all", audience: "all", country: "all", confidence: "all", sort: "score" };
function loadFilters() {
  try { return { ...DEFAULT_FILTERS, ...JSON.parse(sessionStorage.getItem(FILTER_KEY) || "{}") }; } catch { return DEFAULT_FILTERS; }
}
function saveFilters(f) {
  try { sessionStorage.setItem(FILTER_KEY, JSON.stringify(f)); } catch { /* private mode */ }
}

/* ------------------------------------------------------------------ data */
function useLeads(backend) {
  const [state, setState] = useState({ status: "loading", data: null, error: null });
  const load = useCallback(async () => {
    try {
      const data = await backend.fetchLeads();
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

export default function Leads({ id }) {
  const d = useData();
  const leads = useLeads(d.backend);
  const idx = useMemo(() => indexLeads(leads.data || {}), [leads.data]);

  // Keep the list's scroll position while a lead is open, and start a lead at the top.
  const listY = useRef(0);
  useEffect(() => {
    if (id) { window.scrollTo({ top: 0 }); return undefined; }
    const y = listY.current;
    if (y) requestAnimationFrame(() => window.scrollTo({ top: y }));
    const onScroll = () => { listY.current = window.scrollY; };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [id]);

  if (leads.status === "error") {
    return (
      <div className="page page-read" data-testid="leads-page">
        <PageHeader title="Leads" />
        <Card data-testid="leads-error">
          <EmptyState icon={AlertTriangle} title="Couldn't load leads" action={<Button variant="primary" icon={RotateCcw} onClick={() => leads.load().catch(() => {})}>Try again</Button>}>
            {leads.error?.message ? `Details: ${leads.error.message}` : "Check your internet and try again."}
          </EmptyState>
        </Card>
      </div>
    );
  }
  if (id) return <LeadDetail key={id} id={id} leads={leads} idx={idx} backend={d.backend} />;
  return <LeadList leads={leads} idx={idx} />;
}

/* ------------------------------------------------------------------ small pieces */
const clamp01 = (x) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);

/**
 * The score as a ring (DESIGN-V7 6.11): a 3 px chart-1 arc on a quiet track, static, with the number in the middle.
 * Decorative: the score is said in words next to it.
 */
function ScoreRing({ score, size = 36, stroke = 3, children }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const f = clamp01((Number(score) || 0) / 100);
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} aria-hidden>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0 -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--fill-strong)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--chart-1))" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(c * f).toFixed(2)} ${c.toFixed(2)}`} />
      </svg>
      {children}
    </span>
  );
}

function ScoreLead({ c }) {
  return (
    <span className="flex w-10 items-center justify-center">
      <ScoreRing score={c.score}>
        <span className="tnum relative text-footnote font-bold text-ink">{c.score}</span>
      </ScoreRing>
      <span className="sr-only">Score {c.score} of 100.</span>
    </span>
  );
}

/** The five score parts as horizontal bars that fill once (scaleX) when first seen, with the reason under each. */
function ScoreParts({ breakdown }) {
  const [ref, seen] = useSeen();
  return (
    <ul ref={ref} className="space-y-4">
      {SCORE_PARTS.map((p, i) => {
        const b = breakdown?.[p.key];
        const f = clamp01(b?.max ? b.points / b.max : 0);
        return (
          <li key={p.key} data-testid="score-part">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-footnote font-semibold text-ink-soft">{p.label}</span>
              <span className="tnum shrink-0 text-footnote font-semibold text-ink">{b ? `${b.points}/${b.max}` : "–"}</span>
            </div>
            <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-fill-strong" aria-hidden>
              <span className="live-bar block h-full origin-left rounded-full bg-chart-1" style={{ transform: `scaleX(${seen ? f : 0})`, transitionDelay: `${i * 40}ms` }} />
            </span>
            <p className="mt-1.5 text-footnote text-ink-mute">{b ? partDetail(p.key, b.detail) || "No reason recorded." : "Not available."}</p>
          </li>
        );
      })}
    </ul>
  );
}

// Status chips without red: on Leads the one red is the primary action (DESIGN-V7 8.1). New gets a blue dot, the steps
// in progress a quiet dot; the labels are the shared ones.
const LEAD_CHIP = { ...LEAD_STATUS, new: { ...LEAD_STATUS.new, tone: "info" }, reviewed: { ...LEAD_STATUS.reviewed, tone: "active" } };
const leadChip = (status, size = "sm") => <StatusChip map={LEAD_CHIP} status={status} size={size} />;

const CONF_TONE = { high: "ok", medium: "info", low: "warn" };
const QUOTE_CHECK = {
  match: { tone: "ok", label: "Quote found on the page" },
  no_match: { tone: "warn", label: "Quote not found on the page" },
  not_checked: { tone: "neutral", label: "Quote not checked" },
};

function ExtLink({ href, children, className, label }) {
  const safe = safeHref(href);
  if (!safe) return <span className={className}>{children}</span>;
  return (
    <a href={safe} target="_blank" rel="noopener noreferrer" aria-label={label} className={cx("text-ink underline decoration-ink/30 underline-offset-2 hover:decoration-ink", className)}>
      {children}
    </a>
  );
}

/* ------------------------------------------------------------------ list */
function LeadList({ leads, idx }) {
  const toast = useToast();
  const [f, setF] = useState(loadFilters);
  const set = (patch) => setF((cur) => { const next = { ...cur, ...patch }; saveFilters(next); return next; });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const companies = leads.data?.companies || [];
  const loading = leads.status === "loading";

  const countries = useMemo(() => [...new Set(companies.map((c) => c.hq_country).filter(Boolean))].sort(), [companies]);

  // Everything but the status tab: the tab counts are counts of what each tab would show.
  const filtered = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    return companies.filter((c) => {
      if (f.service !== "all" && c.service !== f.service) return false;
      if (f.audience !== "all" && c.audience !== f.audience) return false;
      if (f.country !== "all" && c.hq_country !== f.country) return false;
      if (f.confidence !== "all" && c.confidence_level !== f.confidence) return false;
      if (!q) return true;
      const people = (idx.contacts.get(c.id) || []).map((p) => `${p.name} ${p.title}`).join(" ");
      return `${c.name} ${c.domain || ""} ${c.category} ${c.hq_city || ""} ${c.hq_country || ""} ${c.service} ${c.audience} ${people}`.toLowerCase().includes(q);
    });
  }, [companies, idx, f.q, f.service, f.audience, f.country, f.confidence]);

  const counts = useMemo(() => Object.fromEntries(STATUS_TABS.map((t) => [t.value, t.statuses ? filtered.filter((c) => t.statuses.includes(c.status)).length : filtered.length])), [filtered]);

  const rows = useMemo(() => {
    const tab = STATUS_TABS.find((t) => t.value === f.tab) || STATUS_TABS[0];
    const list = tab.statuses ? filtered.filter((c) => tab.statuses.includes(c.status)) : [...filtered];
    const newest = new Map(list.map((c) => [c.id, newestFact(c, idx.evidence.get(c.id)) || ""]));
    const byName = (a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });
    if (f.sort === "name") list.sort(byName);
    else if (f.sort === "newest") list.sort((a, b) => newest.get(b.id).localeCompare(newest.get(a.id)) || b.score - a.score || byName(a, b));
    else list.sort((a, b) => b.score - a.score || byName(a, b));
    return list;
  }, [filtered, idx, f.tab, f.sort]);

  const active = [
    f.service !== "all" && { key: "service", label: f.service },
    f.audience !== "all" && { key: "audience", label: f.audience },
    f.country !== "all" && { key: "country", label: f.country },
    f.confidence !== "all" && { key: "confidence", label: `${CONFIDENCE[f.confidence]} confidence` },
  ].filter(Boolean);

  const exportCsv = () => {
    if (!rows.length) return;
    downloadText(leadsCsv(rows, idx), csvFilename());
    toast({ tone: "ok", title: `${plural(rows.length, "lead")} exported`, description: "The file has exactly the rows on screen." });
  };

  const tab = STATUS_TABS.find((t) => t.value === f.tab) || STATUS_TABS[0];
  const phone = useIsMobile();
  const studio = useStudio();
  const { search } = useLocation();
  return (
    <div className="page" data-testid="leads-page">
      <div>
        <PageHeader
          title="Leads"
          subtitle="Companies that may need Dhiti, with the reason why. You decide which ones Sales sees."
          actions={<Button variant="secondary" icon={Download} onClick={exportCsv} disabled={loading || !rows.length} data-testid="leads-export">Export CSV</Button>}
        />

        <FollowUps s={studio} focus={search.get("view") === "followups"} />
        <WeeklyStrip data={leads.data} loading={loading} />

        <div className={cx("edge-fade no-scrollbar -mx-4 overflow-x-auto px-4 py-0.5 md:mx-0 md:px-0", phone ? "mb-3" : "mb-5")}>
          <Segmented
            value={f.tab}
            onChange={(v) => set({ tab: v })}
            label="Lead status"
            layoutId="leads-tab"
            variant={phone ? undefined : "tabs"}
            className={phone ? "min-w-max" : "w-full justify-start [&>button]:flex-none"}
            options={STATUS_TABS.map((t) => ({ value: t.value, label: t.label, count: loading ? null : counts[t.value] }))}
          />
        </div>

        <div className="mb-3 flex flex-col gap-3 lg:mb-4 lg:flex-row lg:items-center lg:gap-4">
          <label className="relative block lg:flex-1">
            <span className="sr-only">Search leads</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink-icon" strokeWidth={2} aria-hidden />
            <input
              type="search"
              value={f.q}
              onChange={(e) => set({ q: e.target.value })}
              placeholder="Search company, person or place"
              className="search-field"
              data-testid="leads-search"
            />
          </label>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button variant="secondary" size="sm" icon={SlidersHorizontal} onClick={() => setFiltersOpen(true)} data-testid="leads-filters">
              Filters{active.length ? ` (${active.length})` : ""}
            </Button>
            <div className="flex items-center gap-2">
              <span className="text-footnote text-ink-mute" aria-hidden>Sort</span>
              <Segmented
                value={f.sort}
                onChange={(v) => set({ sort: v })}
                label="Sort leads by"
                layoutId="leads-sort"
                size="sm"
                options={SORTS.map((s) => ({ value: s.value, label: s.value === "score" ? "Score" : s.value === "newest" ? "Newest fact" : "Name" }))}
              />
            </div>
          </div>
        </div>

        {active.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2" data-testid="leads-active-filters">
            {active.map((a) => (
              <button
                key={a.key}
                type="button"
                onClick={() => set({ [a.key]: "all" })}
                className="inline-flex h-11 max-w-full items-center gap-1.5 rounded-full bg-fill pl-3.5 pr-2.5 text-footnote font-semibold text-ink hover:bg-fill-strong lg:h-8"
                aria-label={`Remove filter: ${a.label}`}
              >
                <span className="truncate">{a.label}</span>
                <X className="h-3.5 w-3.5 shrink-0 text-ink-mute" strokeWidth={2.5} aria-hidden />
              </button>
            ))}
            <Button variant="plain" size="sm" onClick={() => set({ service: "all", audience: "all", country: "all", confidence: "all" })}>Clear all</Button>
          </div>
        )}

        {loading ? (
          <div className="space-y-px overflow-hidden rounded-card">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[68px] rounded-none" />)}</div>
        ) : !companies.length ? (
          <Card data-testid="leads-empty">
            <EmptyState icon={UsersRound} title="No leads yet">
              Leads show up here once Studio finds companies that may need Dhiti. You decide who Sales sees. Nothing is sent to anyone from here.
            </EmptyState>
          </Card>
        ) : !rows.length ? (
          <Card data-testid="leads-none">
            <EmptyState
              icon={Search}
              title={f.q || active.length ? "No leads match" : `Nothing in ${tab.label}`}
              action={(f.q || active.length > 0) && <Button variant="secondary" onClick={() => set({ q: "", service: "all", audience: "all", country: "all", confidence: "all" })}>Clear search and filters</Button>}
            >
              {f.q || active.length ? "Try another word, or clear the filters." : "Try another tab, or All to see every lead."}
            </EmptyState>
          </Card>
        ) : (
          <List
            header={`${plural(rows.length, "lead")} · ${SORTS.find((s) => s.value === f.sort)?.label.toLowerCase()} first`}
            footer="Fit score from 0 to 100, with five parts. Open a lead to see each part and the facts behind it."
            data-testid="leads-list"
          >
            {rows.map((c) => (
              <ListRow
                key={c.id}
                to={`/leads/${c.id}`}
                testid="lead-row"
                data-status={c.status}
                leading={<ScoreLead c={c} />}
                title={<span className="font-semibold lg:text-title-3">{c.name}</span>}
                subtitle={
                  <>
                    <span className="block">{c.service} · {c.hq_country || "Country not known"}</span>
                    <span className="mt-1.5 flex sm:hidden">{leadChip(c.status)}</span>
                  </>
                }
                accessory={<span className="hidden sm:inline-flex">{leadChip(c.status)}</span>}
                chevron
              />
            ))}
          </List>
        )}
      </div>

      <FilterSheet open={filtersOpen} onClose={() => setFiltersOpen(false)} f={f} set={set} countries={countries} />
    </div>
  );
}

/** This week's counts from the activity log (leads_weekly). MEASURED: each number is a logged action. */
function WeeklyStrip({ data, loading }) {
  const week = weekStartIST();
  const row = (data?.weekly || []).find((w) => String(w.week).slice(0, 10) === week);
  const failed = data?.weeklyFailed;
  // The path a lead takes reads left to right with a bar against Found; the side exits sit quieter underneath.
  const steps = [["generated", "Found"], ["reviewed", "Reviewed"], ["handed_to_sales", "To Sales"], ["meetings_booked", "Meetings"]];
  const exits = [["dismissed", "Dismissed"], ["accepted", "Accepted"], ["rejected", "Rejected"]];
  const blank = loading || failed;
  const n = (k) => Number(row?.[k] || 0);
  const top = Math.max(1, n("generated"));
  const [ref, seen] = useSeen();
  // A week without any activity is one sentence with the last active week, not seven zeros.
  const quiet = blank ? null : quietLeads(data?.weekly, week);
  if (quiet) {
    return (
      <section className="mb-8 lg:mb-10" data-testid="leads-weekly" aria-labelledby="leads-weekly-h">
        <h2 id="leads-weekly-h" className="mb-3 text-title-2 font-semibold text-ink lg:mb-4">This week</h2>
        <p className="card p-4 text-callout text-ink-soft lg:p-5" data-testid="leads-quiet">{quiet}</p>
      </section>
    );
  }
  return (
    <section className="mb-8 lg:mb-10" data-testid="leads-weekly" aria-labelledby="leads-weekly-h">
      <div className="mb-3 flex items-center gap-2.5 lg:mb-4">
        <h2 id="leads-weekly-h" className="text-title-2 font-semibold text-ink">This week</h2>
        {!loading && <KindChip kind={failed ? "unavailable" : "measured"} />}
      </div>
      <div ref={ref} className="card overflow-hidden">
        <ol className="grid grid-cols-4">
          {steps.map(([k, label], i) => (
            <li key={k} className="relative min-w-0 px-3 py-3 sm:px-5 sm:py-4 lg:py-5">
              {i > 0 && <ChevronRight className="absolute -left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-icon" aria-hidden />}
              {blank
                ? <div className="num text-num-m text-ink-mute lg:text-num-l">–</div>
                : <AnimatedNumber value={n(k)} className="num text-num-m text-ink lg:text-num-l" />}
              <div className="mt-0.5 truncate text-caption text-ink-mute sm:text-footnote">{label}</div>
              <span className="mt-2 block h-1 overflow-hidden rounded-full bg-fill-strong" aria-hidden>
                <span className="live-bar block h-full origin-left rounded-full bg-chart-1" style={{ transform: `scaleX(${seen && !blank ? Math.min(1, n(k) / top) : 0})`, transitionDelay: `${i * 60}ms` }} />
              </span>
            </li>
          ))}
        </ol>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 border-t border-[var(--hairline)] bg-fill px-3 py-2.5 text-footnote text-ink-mute sm:px-5">
          {exits.map(([k, label]) => (
            <li key={k}>{label} <span className="num font-semibold text-ink-soft">{blank ? "–" : n(k)}</span></li>
          ))}
        </ul>
      </div>
      <p className="mt-2 px-4 text-footnote text-ink-mute">
        {failed ? "Couldn't load this week's counts. The list below loaded on its own." : "Counted from the lead history since Monday. Leads are not sales: no money is shown here."}
      </p>
    </section>
  );
}

function FilterSheet({ open, onClose, f, set, countries }) {
  const group = (key, header, all, options) => (
    <List header={header} key={key}>
      {[{ value: "all", label: all }, ...options].map((o) => (
        <ListRow
          key={o.value}
          title={o.label}
          onClick={() => set({ [key]: o.value })}
          accessory={f[key] === o.value ? <Check className="h-5 w-5 shrink-0 text-ink" strokeWidth={2.5} aria-hidden /> : <span className="w-5" />}
          aria-pressed={f[key] === o.value}
          testid={`filter-${key}-${o.value}`}
        />
      ))}
    </List>
  );
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Filters"
      description="Show only the leads you want. Search and the status tabs still apply."
      grouped
      width={480}
      footer={
        <>
          <Button variant="secondary" onClick={() => set({ service: "all", audience: "all", country: "all", confidence: "all" })}>Clear all</Button>
          <Button variant="primary" onClick={onClose} data-testid="filters-done" data-autofocus>Done</Button>
        </>
      }
    >
      <div className="pt-1">
        {group("service", "Service", "All services", SERVICES.map((s) => ({ value: s, label: s })))}
        {group("audience", "Audience", "All audiences", AUDIENCES.map((s) => ({ value: s, label: s })))}
        {group("country", "Country", "All countries", countries.map((s) => ({ value: s, label: s })))}
        {group("confidence", "Confidence", "Any confidence", Object.entries(CONFIDENCE).map(([value, label]) => ({ value, label })))}
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ detail */
const ACTIONS = {
  new: [
    { to: "reviewed", label: "Mark as reviewed", variant: "primary", icon: Check },
    { to: "dismissed", label: "Dismiss", variant: "secondary", icon: X },
  ],
  reviewed: [
    { to: "handed_to_sales", label: "Hand to Sales", variant: "primary", icon: Send },
    { to: "dismissed", label: "Dismiss", variant: "secondary", icon: X },
    { to: "new", label: "Move back to New", variant: "plain", icon: Undo2 },
  ],
  handed_to_sales: [
    { to: "accepted", label: "Sales accepted", variant: "secondary", icon: ThumbsUp },
    { to: "meeting_booked", label: "Meeting booked", variant: "secondary", icon: CalendarCheck },
    { to: "rejected", label: "Sales rejected", variant: "secondary", icon: ThumbsDown },
    { to: "reviewed", label: "Take back from Sales", variant: "plain", icon: Undo2 },
  ],
  accepted: [
    { to: "meeting_booked", label: "Meeting booked", variant: "primary", icon: CalendarCheck },
    { to: "rejected", label: "Sales rejected", variant: "secondary", icon: ThumbsDown },
  ],
  rejected: [{ to: "reviewed", label: "Look at it again", variant: "secondary", icon: RotateCcw }],
  dismissed: [{ to: "reviewed", label: "Look at it again", variant: "secondary", icon: RotateCcw }],
  meeting_booked: [],
};

const NEXT_WORDS = {
  new: "Read the facts below. If it looks right, mark it as reviewed. If not, dismiss it with a reason.",
  reviewed: "You checked this lead. Hand it to Sales when you want them to follow it up.",
  handed_to_sales: "Sales has it. Record what Sales said when you hear back.",
  accepted: "Sales wants to follow this up. Record it when a meeting is booked.",
  meeting_booked: "A meeting is booked. Nothing more to do here. The lead is kept for 24 months.",
  rejected: "Sales said no. You can look at it again later if something changes.",
  dismissed: "You dismissed this lead. You can look at it again if something changes.",
};

const DONE_WORDS = {
  reviewed: { title: "Marked as reviewed", description: "It's under Reviewed now." },
  handed_to_sales: { title: "Handed to Sales", description: "It's under With Sales. Nothing was sent to the company." },
  accepted: { title: "Saved: Sales accepted" },
  meeting_booked: { title: "Saved: meeting booked" },
  rejected: { title: "Saved: Sales rejected", description: "The reason is kept with the lead." },
  dismissed: { title: "Lead dismissed", description: "It's under All. The reason is kept with the lead." },
  new: { title: "Moved back to New" },
};

const ACTOR = { owner: "You", sales: "Sales", system: "Studio" };
function activityWords(a) {
  const st = (s) => LEAD_STATUS[s]?.label || s || "";
  if (a.action === "status") {
    return {
      icon: a.actor === "sales" ? UsersRound : Check,
      tile: a.actor === "sales" ? "teal" : "blue",
      title: a.actor === "sales" ? `Sales feedback: ${st(a.to_status).replace(/^Sales /, "")}` : st(a.to_status),
      sub: [`${ACTOR[a.actor] || a.actor}${a.from_status ? `, from ${st(a.from_status)}` : ""}`, a.reason].filter(Boolean).join(". "),
    };
  }
  if (a.action === "note") return { icon: MessageSquarePlus, tile: "yellow", title: `Note from ${a.actor === "sales" ? "Sales" : "you"}`, sub: a.reason };
  if (a.action === "followup") return { icon: Check, tile: "blue", title: "Next step set", sub: a.reason };
  if (a.action === "loaded") return { icon: Building2, tile: "purple", title: "Found by Studio", sub: "Added to the list as New." };
  if (a.action === "contact_deleted") return { icon: Trash2, tile: "gray", title: "A contact was deleted", sub: a.reason === "subject_request" ? "They asked us to delete it." : "Deleted on your request." };
  return { icon: Check, tile: "gray", title: a.action, sub: a.reason };
}

function FactRow({ label, children, accessory, testid }) {
  return (
    <div className="relative flex min-h-[52px] items-center gap-3 px-4 py-2.5" data-testid={testid}>
      <span className="row-sep pointer-events-none absolute inset-x-4 top-0 hidden h-px bg-[var(--hairline)] [transform:scaleY(0.5)] [transform-origin:top]" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="text-footnote text-ink-mute">{label}</div>
        <div className="mt-0.5 break-words text-body text-ink">{children}</div>
      </div>
      {accessory}
    </div>
  );
}

/** Text with [n] turned into links to evidence n. */
function WithRefs({ text, evidence }) {
  const have = new Set(evidence.map((e) => e.idx));
  return splitRefs(text).map((p, i) => (p.ref == null ? <span key={i}>{p.text}</span> : have.has(p.ref) ? (
    <a key={i} href={`#ev-${p.ref}`} onClick={(e) => { e.preventDefault(); jumpTo(p.ref); }} className="font-semibold text-ink underline decoration-1 underline-offset-2" aria-label={`Evidence ${p.ref}`}>[{p.ref}]</a>
  ) : <span key={i}>[{p.ref}]</span>));
}
function jumpTo(n) {
  const el = document.getElementById(`ev-${n}`);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "start" });
  el.classList.add("bg-fill");
  setTimeout(() => el.classList.remove("bg-fill"), 1400);
}

function LeadDetail({ id, leads, idx, backend }) {
  const toast = useToast();
  const c = leads.data?.companies.find((x) => x.id === id);
  const evidence = idx.evidence.get(id) || [];
  const contacts = idx.contacts.get(id) || [];
  const [activity, setActivity] = useState(null);
  const [busy, setBusy] = useState(null);
  const [reasonFor, setReasonFor] = useState(null); // 'rejected' | 'dismissed'
  const [noteOpen, setNoteOpen] = useState(false);
  const [del, setDel] = useState(null); // {kind:'company'} | {kind:'contact', contact}

  const loadActivity = useCallback(async () => {
    try { setActivity(await backend.fetchLeadActivity(id)); } catch { setActivity((a) => a || []); }
  }, [backend, id]);
  useEffect(() => { loadActivity(); }, [loadActivity]);

  const refresh = () => Promise.all([leads.load().catch(() => {}), loadActivity()]);

  const move = async (to, reason = null) => {
    if (!c || !canMove(c.status, to)) return false;
    setBusy(to);
    try {
      await backend.leadSetStatus(c.id, to, reason);
      await refresh();
      toast({ tone: "ok", ...(DONE_WORDS[to] || { title: "Saved" }) });
      return true;
    } catch (e) {
      toast({ tone: "danger", title: "Couldn't save that", description: e.message });
      await refresh();
      return false;
    } finally { setBusy(null); }
  };

  if (leads.status === "loading") {
    return (
      <div className="page page-read" data-testid="leads-page" data-lead={id}>
        <Skeleton className="h-11 w-24" /><Skeleton className="mt-3 h-10 w-72" /><Skeleton className="mt-6 h-40 rounded-control" /><Skeleton className="mt-6 h-64 rounded-control" />
      </div>
    );
  }
  if (!c) {
    return (
      <div className="page page-read" data-testid="leads-page" data-lead={id}>
        <BackToLeads />
        <Card data-testid="lead-missing">
          <EmptyState icon={UsersRound} title="This lead isn't here" action={<Button variant="secondary" onClick={() => navigate("/leads")}>Back to Leads</Button>}>
            It may have been deleted on request or after 12 months.
          </EmptyState>
        </Card>
      </div>
    );
  }

  const actions = (ACTIONS[c.status] || []).filter((a) => canMove(c.status, a.to));
  const warnings = (c.checks?.warnings || []).map((w) => (typeof w === "string" ? w : w?.message || JSON.stringify(w)));
  const step = flowStep(c.status);
  const painRefs = (c.pain_evidence_refs || []).filter((n) => evidence.some((e) => e.idx === n));
  const site = c.website_status !== "unavailable" ? safeHref(c.website) : null;
  const sb = c.score_breakdown || {};

  return (
    <div className="page" data-testid="leads-page" data-lead={id}>
      <BackToLeads />

      {/* Desktop: the facts on the left at the reading measure, the next step and the score beside them. Phone: one
          column, the next step and the score straight under the name. */}
      <div className="lg:grid lg:grid-cols-[minmax(0,680px)_minmax(0,1fr)] lg:gap-x-10 xl:gap-x-14">
      <header className="mb-6 lg:col-start-1 lg:row-start-1 lg:mb-8">
        <div className="text-footnote font-semibold text-ink-mute">{c.category}</div>
        <h1 className="mt-1 break-words font-display text-display-m text-ink" data-testid="lead-name">{c.name}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span data-testid="lead-status">{leadChip(c.status, "md")}</span>
          <span className="text-footnote text-ink-mute">Found {relative(c.created_at)}</span>
        </div>
        {c.summary && <p className="mt-4 max-w-[60ch] text-body text-ink-soft">{c.summary}</p>}
      </header>

      <div className="mb-8 space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mb-0 lg:pt-1">
      <FollowUpCard companyId={c.id} onSaved={loadActivity} />
      {/* Next step: only the moves the database allows from here. */}
      <section className="card p-4 lg:p-5" data-testid="lead-actions" aria-labelledby="lead-next-h">
        <h2 id="lead-next-h" className="text-headline font-semibold text-ink">{c.status === "handed_to_sales" ? "What did Sales say?" : "Next step"}</h2>
        {step >= 0 && (
          <ol className="mt-3 grid grid-cols-4 gap-1.5" aria-label="Where this lead is">
            {FLOW_STEPS.map((s, i) => (
              <li key={s.key} className="min-w-0">
                <span className={cx("block h-1 rounded-full", i <= step ? "bg-ink" : "bg-fill-strong")} aria-hidden />
                <span className={cx("mt-1.5 block truncate text-caption", i === step ? "font-semibold text-ink" : "text-ink-mute")}>
                  {s.label}{i === step && <span className="sr-only"> (now)</span>}
                </span>
              </li>
            ))}
          </ol>
        )}
        <p className="mt-3 text-callout text-ink-mute">{NEXT_WORDS[c.status]}</p>
        {c.status_reason && (
          <p className="mt-2 rounded-control bg-fill px-3 py-2.5 text-callout text-ink" data-testid="lead-reason">
            <span className="font-semibold">Reason: </span>{c.status_reason}
          </p>
        )}
        {actions.length > 0 && (
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap lg:flex-col">
            {actions.map((a) => (
              <Button
                key={a.to}
                variant={a.variant}
                icon={a.icon}
                loading={busy === a.to}
                disabled={!!busy}
                onClick={() => (NEEDS_REASON.has(a.to) ? setReasonFor(a.to) : move(a.to))}
                data-testid={`lead-action-${a.to}`}
                className="w-full sm:w-auto lg:w-full"
              >
                {a.label}
              </Button>
            ))}
          </div>
        )}
      </section>

      <section className="card p-4 lg:p-5" data-testid="lead-score" aria-labelledby="lead-score-h">
        <h2 id="lead-score-h" className="text-footnote font-semibold text-ink-mute">Fit score</h2>
        <div className="mt-2 flex items-center justify-between gap-4">
          <div className="flex items-baseline gap-1.5">
            <AnimatedNumber value={c.score} className="num text-num-xl text-ink" />
            <span className="tnum text-title-3 font-medium text-ink-mute">/100</span>
          </div>
        </div>
        <div className="mt-5"><ScoreParts breakdown={sb} /></div>
        <p className="mt-5 border-t border-[var(--hairline)] pt-3 text-footnote text-ink-mute" title={`Score rule: ${c.score_version || "version not recorded"}`}>
          Adds up the five checks above. A rule, not a prediction.
        </p>
      </section>
      </div>

      <div className="min-w-0 lg:col-start-1 lg:row-start-2">
      {warnings.length > 0 && (
        <section className="mb-8 rounded-card bg-warn-tint p-4" data-testid="lead-warnings" aria-labelledby="lead-warn-h">
          <h2 id="lead-warn-h" className="flex items-center gap-2 text-callout font-semibold text-warn">
            <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={2.2} aria-hidden /> Check before you use this
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-callout text-ink">
            {warnings.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
        </section>
      )}

      <LeadHead>About the company</LeadHead>
      <List>
        <FactRow label="Website" testid="lead-website">
          {c.website_status === "unavailable" || !site ? (
            <span className="text-ink-mute">Website not found</span>
          ) : (
            <>
              <ExtLink href={site} className="inline-flex min-h-[44px] items-center gap-1 break-all py-1 lg:min-h-0" label={`${domainOf(site)} (opens in a new tab)`}>
                {c.domain || domainOf(site)} <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden />
              </ExtLink>
              {c.website_status === "search_result" && <span className="block text-footnote text-warn">From search result, not opened</span>}
            </>
          )}
        </FactRow>
        <FactRow label="Head office">{[c.hq_city, c.hq_country].filter(Boolean).join(", ") || "Not available"}</FactRow>
        {c.regions_served?.length > 0 && <FactRow label="Regions served">{c.regions_served.join(", ")}</FactRow>}
        <FactRow label="Category">{c.category}</FactRow>
        <FactRow label="Size">
          {c.size_band && c.size_band !== "unknown" ? (
            <>
              {c.size_band} staff
              {safeHref(c.size_source_url) && <> · <ExtLink href={c.size_source_url} className="underline underline-offset-2" label={`Size source: ${domainOf(c.size_source_url)}`}>source</ExtLink></>}
            </>
          ) : <span className="text-ink-mute">Size: not available</span>}
        </FactRow>
      </List>

      <section className="mb-8" data-testid="lead-pain" aria-labelledby="lead-pain-h">
        <h2 id="lead-pain-h" className="mb-3 text-title-2 font-semibold text-ink">Why they may need Dhiti</h2>
        <div className="card p-4">
          <Chip size="sm" tone={c.pain_label === "EVIDENCED" ? "ok" : "warn"}>{c.pain_label === "EVIDENCED" ? "EVIDENCED" : "Our guess"}</Chip>
          <p className="mt-2 text-body text-ink">{c.pain_hypothesis}</p>
          <p className="mt-2 text-footnote text-ink-mute">
            {c.pain_label === "EVIDENCED" ? "Backed by the facts below. " : "A guess from the facts, not something they said. "}
            {painRefs.length ? <>Based on {painRefs.map((n, i) => <span key={n}>{i ? " " : ""}<WithRefs text={`[${n}]`} evidence={evidence} /></span>)}.</> : "No fact is linked."}
          </p>
        </div>
      </section>

      <section className="mb-8" data-testid="lead-service" aria-labelledby="lead-svc-h">
        <h2 id="lead-svc-h" className="mb-3 text-title-2 font-semibold text-ink">What to offer</h2>
        <div className="card p-4">
          <div className="text-headline font-semibold text-ink">{c.service}</div>
          <div className="mt-0.5 text-footnote text-ink-mute">For {c.audience}</div>
          <p className="mt-3 text-body text-ink"><WithRefs text={c.service_why} evidence={evidence} /></p>
        </div>
      </section>

      <section className="mb-8" data-testid="lead-evidence" aria-labelledby="lead-ev-h">
        <h2 id="lead-ev-h" className="mb-3 text-title-2 font-semibold text-ink">Facts found ({evidence.length})</h2>
        {evidence.length ? (
          <ol className="card overflow-hidden py-1">
            {evidence.map((e, i) => {
              const qc = QUOTE_CHECK[e.quote_check || c.checks?.quote_checks?.[e.idx] || "not_checked"] || QUOTE_CHECK.not_checked;
              const dom = domainOf(e.source_url);
              return (
                <li key={e.id} id={`ev-${e.idx}`} className="relative scroll-mt-24 px-4 py-3.5 transition-colors duration-500 lg:px-5">
                  {/* The rail joins the facts in order; it stops at the first and last badge. */}
                  <span className={cx("absolute left-[27px] w-px bg-[var(--separator)] lg:left-[31px]", i === 0 ? "top-7" : "top-0", i === evidence.length - 1 ? "h-3.5" : "bottom-0")} aria-hidden />
                  <div className="relative flex items-start gap-3.5">
                    <span className="tnum mt-px flex h-6 min-w-[24px] shrink-0 items-center justify-center rounded-full bg-surface px-1.5 text-footnote font-semibold text-ink ring-1 ring-ink/25">{e.idx}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-body text-ink">{e.claim}</p>
                      <blockquote className="mt-2 rounded-r-tag border-l-2 border-[color:var(--separator)] bg-surface-sunken py-2 pl-3 pr-3 text-callout text-ink-soft">“{e.quote}”</blockquote>
                      <ExtLink href={e.source_url} className="mt-1 inline-flex min-h-[44px] max-w-full items-center gap-1 py-1 text-callout" label={`${e.source_title || dom}, ${dom} (opens in a new tab)`}>
                        <span className="min-w-0 break-words">{e.source_title || dom}</span>
                        {e.source_title && <span className="shrink-0 text-ink-mute">· {dom}</span>}
                        <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden />
                      </ExtLink>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-footnote text-ink-mute">
                        <span>{e.published_date ? `Published ${leadDate(e.published_date)}` : "Date not given"}</span>
                        <span>Checked on {leadDate(e.verified_on)}</span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Chip size="sm" tone={qc.tone}>{qc.label}</Chip>
                        {e.is_hypothesis && <Chip size="sm" tone="warn">Our guess</Chip>}
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : <div className="card p-4 text-callout text-ink-mute">No facts were saved for this lead.</div>}
      </section>

      <LeadHead>Who to talk to</LeadHead>
      <List
        footer="No email or phone is stored. Find the right route on their website, and never guess an address."
        data-testid="lead-contacts"
      >
        {contacts.length ? contacts.map((p) => (
          <ListRow
            key={p.id}
            testid="lead-contact"
            title={<span className="font-semibold">{p.name}</span>}
            subtitle={`${p.title} · Checked on ${leadDate(p.verified_on)}`}
            accessory={
              <span className="flex shrink-0 items-center gap-1">
                <ExtLink href={p.source_url} className="inline-flex h-11 items-center gap-0.5 px-1 text-callout" label={`Source for ${p.name}: ${domainOf(p.source_url)} (opens in a new tab)`}>
                  Source <ArrowUpRight className="h-4 w-4" aria-hidden />
                </ExtLink>
                <IconButton icon={Trash2} label={`Delete ${p.name} on request`} onClick={() => setDel({ kind: "contact", contact: p })} className="h-11 w-11 text-ink-mute hover:text-danger" data-testid="contact-delete" />
              </span>
            }
          />
        )) : <ListRow title={<span className="text-ink-mute">No decision-maker found in a public source.</span>} />}
      </List>

      <LeadHead>How to approach</LeadHead>
      <List>
        <FactRow label="Angle">{c.approach_angle}</FactRow>
        <FactRow label="Channel">{c.channel_suggestion || <span className="text-ink-mute">No suggestion</span>}</FactRow>
      </List>

      <section className="mb-8" data-testid="lead-draft" aria-labelledby="lead-draft-h">
        <h2 id="lead-draft-h" className="mb-3 text-title-2 font-semibold text-ink">First message (draft)</h2>
        <div className="card p-4">
          <p className="whitespace-pre-wrap break-words text-body text-ink">{c.outreach_draft}</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <CopyButton text={c.outreach_draft} label="Copy draft" size="md" />
          </div>
        </div>
        <p className="mt-1.5 px-4 text-footnote text-ink-mute">Never sent from here. Copy it, check it, and send it yourself.</p>
      </section>

      <LeadHead>How sure we are</LeadHead>
      <List data-testid="lead-confidence">
        <FactRow label={<Chip size="sm" tone={CONF_TONE[c.confidence_level] || "neutral"}>{CONFIDENCE[c.confidence_level] || "Unknown"} confidence</Chip>}>
          <span className="text-callout text-ink-soft">{c.confidence_reason}</span>
        </FactRow>
      </List>

      <LeadHead>History</LeadHead>
      <List footer="Every change on this page is saved with who made it and when." data-testid="lead-history">
        <ListRow icon={MessageSquarePlus} tile="yellow" title={<span className="font-semibold text-ink">Add a note</span>} onClick={() => setNoteOpen(true)} testid="lead-add-note" chevron={false} />
        {activity === null ? (
          <div className="px-4 py-3"><Skeleton className="h-10" /></div>
        ) : activity.map((a) => {
          const w = activityWords(a);
          return <ListRow key={a.id} icon={w.icon} tile={w.tile} title={w.title} subtitle={w.sub} detail={relative(a.created_at)} testid="lead-activity" />;
        })}
      </List>

      <LeadHead>Delete on request</LeadHead>
      <List footer="For a data-protection request, or if you don't want this company kept. Deleting can't be undone.">
        <ListRow icon={Trash2} tile="gray" title="Delete this company and its data" onClick={() => setDel({ kind: "company" })} testid="lead-delete-company" chevron={false} />
        <ListRow icon={ShieldCheck} tile="gray" title="Kept for 12 months" subtitle={`After that it is meant to be deleted, unless a meeting is booked. Until ${leadDate(c.retain_until)}.`} />
      </List>
      </div>
      </div>

      <ReasonSheet
        to={reasonFor}
        onClose={() => setReasonFor(null)}
        onSubmit={async (reason) => { const ok = await move(reasonFor, reason); if (ok) setReasonFor(null); }}
        busy={!!busy}
      />
      <NoteSheet
        open={noteOpen}
        onClose={() => setNoteOpen(false)}
        onSubmit={async (note, actor) => {
          try {
            await backend.leadAddNote(c.id, note, actor);
            await loadActivity();
            toast({ tone: "ok", title: "Note saved" });
            setNoteOpen(false);
          } catch (e) { toast({ tone: "danger", title: "Couldn't save the note", description: e.message }); }
        }}
      />
      <DeleteSheet
        target={del}
        company={c}
        onClose={() => setDel(null)}
        onConfirm={async (reason) => {
          try {
            if (del.kind === "contact") {
              await backend.leadDelete(c.id, del.contact.id, reason);
              setDel(null);
              await refresh();
              toast({ tone: "ok", title: `${del.contact.name} deleted`, description: "The rest of the lead stays." });
            } else {
              await backend.leadDelete(c.id, null, reason);
              setDel(null);
              navigate("/leads", { replace: true });
              await leads.load().catch(() => {});
              toast({ tone: "ok", title: `${c.name} deleted`, description: "The company, its contacts, facts and history are gone." });
            }
          } catch (e) { toast({ tone: "danger", title: "Couldn't delete", description: e.message }); }
        }}
      />
    </div>
  );
}

function BackToLeads() {
  return (
    <button type="button" onClick={() => navigate("/leads")} className="-ml-2 mb-4 flex h-11 items-center gap-0.5 rounded-control pr-3 text-body font-medium text-ink-soft hover:text-ink active:opacity-60" data-testid="lead-back">
      <ChevronLeft className="h-7 w-7" strokeWidth={2} aria-hidden /> Leads
    </button>
  );
}

/* ------------------------------------------------------------------ sheets */
/**
 * A short single choice as iOS checkmark rows. Used inside sheets instead of Segmented: a Segmented thumb that has
 * just moved (shared layout animation) keeps the sheet's exit animation from finishing, which left a dead overlay.
 */
function Choice({ value, onChange, options, label }) {
  const onKeyDown = (e) => {
    const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = options.findIndex((o) => o.value === value);
    onChange(options[(i + step + options.length) % options.length].value);
    requestAnimationFrame(() => e.currentTarget?.querySelector('[aria-checked="true"]')?.focus());
  };
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className="overflow-hidden rounded-control bg-fill">
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cx("flex min-h-[44px] w-full items-center gap-3 px-4 text-left text-body text-ink hover:bg-fill", i > 0 && "border-t border-[color:var(--hairline)]")}
          >
            <span className="flex-1">{o.label}</span>
            {on && <Check className="h-5 w-5 shrink-0 text-ink" strokeWidth={2.5} aria-hidden />}
          </button>
        );
      })}
    </div>
  );
}

function ReasonSheet({ to, onClose, onSubmit, busy }) {
  const [text, setText] = useState("");
  useEffect(() => { if (to) setText(""); }, [to]);
  const v = text.trim();
  const ok = v.length >= 2 && v.length <= REASON_MAX;
  const rejected = to === "rejected";
  return (
    <Sheet
      open={!!to}
      onClose={onClose}
      title={rejected ? "Why did Sales say no?" : "Why dismiss this lead?"}
      description={rejected ? "Saved as Sales feedback. It helps Studio find better leads." : "Saved with the lead. It helps Studio find better leads."}
      width={480}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ok || busy} loading={busy} onClick={() => onSubmit(v)} data-testid="reason-submit">{rejected ? "Save" : "Dismiss lead"}</Button>
        </>
      }
    >
      <label className="block">
        <span className="mb-1.5 flex items-baseline justify-between gap-2">
          <span className="text-footnote font-semibold text-ink-soft">Reason (needed)</span>
          <Counter value={text} max={REASON_MAX} />
        </span>
        <textarea
          rows={4}
          value={text}
          maxLength={REASON_MAX + 50}
          onChange={(e) => setText(e.target.value)}
          aria-invalid={v.length > REASON_MAX || undefined}
          placeholder={rejected ? "For example: too small for us right now." : "For example: not a travel company."}
          className="input resize-y"
          data-testid="reason-input"
        />
      </label>
    </Sheet>
  );
}

function NoteSheet({ open, onClose, onSubmit }) {
  const [text, setText] = useState("");
  const [actor, setActor] = useState("owner");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setText(""); setActor("owner"); } }, [open]);
  const v = text.trim();
  const ok = v.length >= 2 && v.length <= NOTE_MAX;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Add a note"
      description="Saved in the lead's history. Nothing is sent to anyone."
      width={480}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ok || busy} loading={busy} onClick={async () => { setBusy(true); try { await onSubmit(v, actor); } finally { setBusy(false); } }} data-testid="note-submit">Save note</Button>
        </>
      }
    >
      <div className="mb-4">
        <div className="mb-1.5 text-footnote font-semibold text-ink-soft">Who is it from?</div>
        <Choice value={actor} onChange={setActor} label="Note from" options={[{ value: "owner", label: "Me" }, { value: "sales", label: "Sales" }]} />
      </div>
      <label className="block">
        <span className="mb-1.5 flex items-baseline justify-between gap-2">
          <span className="text-footnote font-semibold text-ink-soft">Note</span>
          <Counter value={text} max={NOTE_MAX} />
        </span>
        <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} className="input resize-y" placeholder="For example: Sales will call on Monday." data-testid="note-input" />
      </label>
    </Sheet>
  );
}

function DeleteSheet({ target, company, onClose, onConfirm }) {
  const [reason, setReason] = useState("owner_request");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (target) setReason("owner_request"); }, [target]);
  const contact = target?.kind === "contact" ? target.contact : null;
  return (
    <Sheet
      open={!!target}
      onClose={onClose}
      tone="danger"
      icon={Trash2}
      title={contact ? `Delete ${contact.name}?` : `Delete ${company?.name}?`}
      description={contact
        ? "This person's name, job title and source are deleted for good. The company stays. If you typed the name in a note or a follow-up, it stays there: delete the company to remove everything."
        : "The company, its contacts, facts and history are deleted for good. Only a note that a deletion happened is kept."}
      width={480}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={busy} loading={busy} onClick={async () => { setBusy(true); try { await onConfirm(reason); } finally { setBusy(false); } }} data-testid="delete-confirm">Delete for good</Button>
        </>
      }
    >
      <div className="mb-1.5 text-footnote font-semibold text-ink-soft">Why?</div>
      <Choice
        value={reason}
        onChange={setReason}
        label="Why delete"
        options={[{ value: "owner_request", label: "My decision" }, { value: "subject_request", label: "They asked us" }]}
      />
      <p className="mt-2 text-footnote text-ink-mute">
        {reason === "subject_request" ? "Use this when the person or company asked us to delete their data." : "Use this when you don't want it kept."}
      </p>
    </Sheet>
  );
}

/** A Lead detail section heading: the one section title (title-2), not a 13 px list label (one heading system). */
function LeadHead({ children }) {
  return <h2 className="mb-3 text-title-2 font-semibold text-ink">{children}</h2>;
}
