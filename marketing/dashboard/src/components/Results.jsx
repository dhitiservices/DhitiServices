// Results (the monthly "nikal" report; owner brief 4 Dec 2026). Reports -> Results: month by month, what the AI team
// produced and what came of it, as a five-step funnel: blogs that went live, Google, visits, key actions on the
// website, leads. Every figure is counted by results_month() (database) and shown with last month and the change;
// a month or source with no data says so in words ("Measured from 17 Nov", "Not measured yet"), never a made-up 0.
// No red on this view (DESIGN-V7 8.1: Reports allows the shell and at most one primary button).
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, AlertTriangle, RotateCcw } from "lucide-react";
import { StatTile } from "./Figures.jsx";
import { List, ListRow } from "./List.jsx";
import { Button, IconButton, Skeleton, Card, EmptyState } from "./ui.jsx";
import { todayIST, plural } from "../lib/format.js";
import { resultsMonths, monthOf, monthEnd, monthLabel, monthShort, dayLabel, coverage, change, notStarted } from "../lib/results.js";

// The five steps. Google and visits are measured on some days (coverage in words); content and leads are Studio
// records, and a month before one started shows "Not started yet". Tiles: [key in the block, label].
const STEPS = [
  { block: "content", title: "Blogs that went live", tiles: [["blogs_published", "Blogs published"]],
    source: "Studio's published blogs, India time." },
  { block: "google", title: "Seen and clicked on Google", tiles: [["impressions", "Times shown on Google"], ["clicks", "Clicks from Google"]],
    source: "Google Search Console, daily totals for the whole site, by Google's day (US Pacific time)." },
  { block: "visits", title: "Visits to the website", tiles: [["sessions", "Visits"], ["users", "Visitors (added up by day)"], ["engaged_sessions", "Engaged visits"]],
    source: "Google Analytics, daily totals, by its own time zone. Visitors are added up by day: someone who came on two days counts twice." },
  { block: "visits", title: "Key actions on the website (Google Analytics key events)", tiles: [["key_events", "Key actions"]],
    source: "Google Analytics key events: actions on the website, not inquiries or deals." },
  { block: "leads", title: "Leads", tiles: [["found", "Companies found"], ["reviewed", "Reviewed by you"], ["handed_to_sales", "Handed to Sales"], ["meeting_booked", "Meetings booked"]],
    source: "The Leads page: companies found, and moves made this month. Found leads are not sales pipeline." },
];

export default function Results({ backend }) {
  const today = useMemo(() => todayIST(), []);
  const months = useMemo(() => resultsMonths(today), [today]);
  const [month, setMonth] = useState(months[0]);
  const [res, setRes] = useState({ month: null });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true; // a slow answer for a month no longer shown is dropped
    setRes({ month: null });
    backend.fetchResults(month).then((data) => live && setRes({ month, data }), (error) => live && setRes({ month, error }));
    return () => { live = false; };
  }, [backend, month, tries]);

  const i = months.indexOf(month);
  const older = months[i + 1], newer = months[i - 1];
  const arrow = (m, icon, testid) => (
    <IconButton icon={icon} size="lg" label={m ? `Show ${monthLabel(m)}` : "No more months"} disabled={!m} data-testid={testid}
      onClick={(e) => {
        // At the first or last month this button turns disabled: keep the keyboard focus in the picker.
        const g = e.currentTarget.parentElement;
        setMonth(m);
        setTimeout(() => g.contains(document.activeElement) || g.querySelector(":enabled")?.focus());
      }} />
  );

  return (
    <section className="mb-10 min-w-0" data-testid="results" data-month={month} aria-labelledby="results-h">
      <div className="mb-5 lg:mb-7">
        <div className="flex items-center justify-between gap-3">
          <h2 id="results-h" className="min-w-0 text-title-1 font-semibold text-ink" data-testid="results-month" aria-live="polite">{monthLabel(month)}</h2>
          <div className="-mr-1 flex shrink-0 items-center gap-1" role="group" aria-label="Choose a month">
            {arrow(older, ChevronLeft, "results-older")}
            {arrow(newer, ChevronRight, "results-newer")}
          </div>
        </div>
        <p className="mt-1 text-footnote text-ink-mute">{res.data?.sample ? "Sample numbers for the demo. " : ""}{i === 0 ? "This month so far, c" : "C"}ounted now from Studio's records.</p>
      </div>

      {res.error ? (
        <Card data-testid="results-error">
          <EmptyState icon={AlertTriangle} title="Couldn't count this month's results" action={<Button variant="secondary" icon={RotateCcw} onClick={() => setTries((t) => t + 1)}>Try again</Button>}>
            {res.error.message ? `Details: ${res.error.message}` : "Check your internet and try again."}
          </EmptyState>
        </Card>
      ) : !res.data ? (
        <Skeleton className="h-[280px] rounded-card" />
      ) : (
        <Funnel data={res.data} today={res.data.today || today} />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ the five steps */
function Funnel({ data, today }) {
  const cur = data.current || {}, prev = data.previous || {};
  const month = cur.month || data.month, pm = prev.month;
  const num = (v) => (v == null ? null : Number(v));
  const bc = cur.google?.blog_clicks;
  const L = cur.leads || {};

  return (
    <div data-testid="results-funnel">
      {STEPS.map((s, k) => {
        const b = cur[s.block] || {}, pb = prev[s.block] || {};
        const cov = s.block === "google" || s.block === "visits", why = cov ? "not measured" : "not started";
        // Studio's own records (blogs, leads) cover a month from the day they started (to today, in this month): the
        // same coverage words, and the same care when comparing, as Google's measured days.
        const span = (x, m) => (cov ? x : notStarted(x.tracking_from, m) ? null
          : { measured_from: x.tracking_from > m ? x.tracking_from : m, measured_to: m === monthOf(today) ? today : monthEnd(m) });
        const c = coverage(span(b, month), month, today, why), p = coverage(span(pb, pm), pm, today, why);
        const off = c.state === "none", prevOff = p.state === "none";
        const careful = !off && !prevOff && (c.state !== "full" || p.state !== "full");
        let note = `${monthShort(month)}: ${c.text}`;
        if (!off) note += ` · ${monthShort(pm)}: ${p.text}`;
        else if (!cov) note = b.tracking_from ? `${s.block === "leads" ? "Lead finding" : "Studio"} started on ${dayLabel(b.tracking_from)}.` : "Not started yet.";
        const val = (key) => (off ? null : num(b[key]));
        return (
          <Step key={k} n={k + 1} title={s.title} note={note} careful={careful} source={s.source} last={k === STEPS.length - 1} testid={`results-step-${k + 1}`}>
            {s.tiles.map(([key, label]) => (
              <StatTile key={key} label={label} value={val(key)} missingText={cov ? "Not measured yet" : "Not started yet"}
                delta={change(val(key), prevOff ? null : num(pb[key]), pm, why, !careful)} testid="results-tile" data-key={key} />
            ))}
            {s.block === "google" && (
              <StatTile label="Clicks on Studio's blogs" value={bc ? num(bc.clicks) : null} missingText="Not measured yet" testid="results-tile" data-key="blog_clicks"
                sub={bc ? `${plural(num(bc.pages_matched), "blog")}, ${bc.window_days} days to ${dayLabel(bc.window_end)}` : null} />
            )}
            {s.block === "content" && data.blogs?.length > 0 && (
              <List header={`Went live in ${monthShort(month)}`} className="col-span-2 sm:col-span-3 lg:col-span-2" data-testid="results-blogs">
                {data.blogs.map((x, j) => (
                  <ListRow key={j} title={x.title} subtitle={`Live on ${dayLabel(x.live_on)}`} testid="results-blog"
                    accessory={x.url && (
                      <a href={x.url} target="_blank" rel="noopener noreferrer" aria-label={`Open "${x.title}" on the website`}
                        className="-mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-ink-soft hover:bg-fill hover:text-ink">
                        <ExternalLink className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
                      </a>
                    )} />
                ))}
              </List>
            )}
            {s.block === "leads" && !off && (
              <p className="col-span-2 text-callout text-ink-soft sm:col-span-3 lg:col-span-4" data-testid="results-leads-more">
                {[["Accepted by Sales", "accepted"], ["Rejected by Sales", "rejected"], ["Dismissed", "dismissed"], ["Still waiting for review now", "still_new"]].map(([t, key], j) => (
                  <span key={key}>{j ? " · " : ""}{t} <b className="tnum font-semibold text-ink">{num(L[key])}</b></span>
                ))}
              </p>
            )}
          </Step>
        );
      })}
    </div>
  );
}

/** One step: a number badge and title, a coverage note, the tiles, then where the numbers come from. A hairline joins
 *  the badges, so the five steps read top to bottom as one funnel. */
function Step({ n, title, note, careful, source, children, testid, last }) {
  return (
    <section className="relative pb-9 pl-11 lg:pb-11 lg:pl-14" data-testid={testid} aria-label={title}>
      <span className="tnum absolute left-0 top-0 grid h-8 w-8 place-items-center rounded-full bg-fill text-footnote font-semibold text-ink-soft lg:h-9 lg:w-9" aria-hidden>{n}</span>
      {!last && <span className="hairline-l absolute bottom-1 left-4 top-10 lg:left-[18px] lg:top-11" aria-hidden />}
      <h3 className="pt-1 text-headline font-semibold text-ink lg:pt-1.5">{title}</h3>
      {note && <p className="mt-0.5 text-footnote text-ink-mute" data-testid="results-coverage">{note}{careful ? ". Not a like-for-like comparison." : ""}</p>}
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 lg:gap-4">{children}</div>
      <p className="mt-2.5 text-footnote text-ink-mute">{source}</p>
    </section>
  );
}
