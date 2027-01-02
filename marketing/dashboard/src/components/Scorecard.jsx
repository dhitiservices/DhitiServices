// The weekly scorecard (Reports): how Studio's own work went in the newest week on record, next to the week before it.
// Google's numbers are on Growth and live counts are above it, so here are only the ones no other screen has.
import { Card, EmptyState, SectionTitle, Skeleton, cx } from "./ui.jsx";
import { BarChart3 } from "lucide-react";
import { KindLabel, weekWords } from "./Health.jsx";
import { useData } from "../lib/store.jsx";
import { scorecardRows } from "../lib/learning.js";
import { notRunning, writingState } from "../lib/truth.js";

export function Scorecard() {
  const d = useData();
  const cards = d.scorecards;
  const rows = scorecardRows(cards).filter((r) => r.key !== "gsc_clicks_30d");
  const quiet = notRunning(writingState(d));
  return (
    <section className="mb-8" data-testid="scorecard">
      <SectionTitle>How the work went{rows.length ? `, week of ${weekWords(cards)}` : ""}</SectionTitle>
      {d.learningFailed && !cards ? <Card><EmptyState icon={BarChart3} title="Couldn't load the scorecard">Studio tries again by itself.</EmptyState></Card>
        : !cards ? <Skeleton className="h-28 rounded-card" />
        : !rows.length ? <Card><EmptyState icon={BarChart3} title="No scorecard yet">The weekly writing run makes one.</EmptyState></Card> : (
          <>
            <dl className="card grid grid-cols-1 overflow-hidden sm:grid-cols-2 lg:grid-cols-3">{rows.map((r) => (
              <div key={r.key} className="border-b border-[var(--hairline)] px-4 py-3.5 lg:px-5" data-testid="score-row" data-key={r.key}>
                <dt className="text-footnote text-ink-mute">{r.label}{r.window ? `, ${r.window} days` : ""}</dt>
                <dd className="mt-0.5">
                  {r.value === null ? <span className="text-callout text-ink-mute">{r.change}</span> : <>
                    <span className="tnum text-title-3 font-semibold text-ink">{r.value}{r.suffix || ""}</span>
                    <span className={cx("mt-0.5 block text-footnote", r.trend?.good === true ? "text-ok" : r.trend?.good === false ? "text-warn" : "text-ink-mute")}>{r.trend ? `${r.trend.dir === "same" ? "Same as" : r.trend.good ? "Better than" : "Worse than"} the week before (${r.trend.prev})` : "No number for the week before"}</span>
                    {r.kind !== "Measured" && <KindLabel kind={r.kind} className="mt-1.5" />}
                  </>}
                  {r.value !== null && r.note && <span className="mt-1 block text-footnote text-ink-mute">{r.note}</span>}
                </dd>
              </div>))}</dl>
            <p className="mt-2 text-footnote text-ink-mute">{quiet ? "The newest one there is. The writing run makes them, and it is not running now." : "The writing run adds a new one each week."} Google's numbers are on Growth.</p>
          </>
        )}
    </section>
  );
}
