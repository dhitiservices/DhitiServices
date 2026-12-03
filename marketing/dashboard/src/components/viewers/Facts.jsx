import { useState } from "react";
import { CheckCircle2, XCircle, Lightbulb, ShieldCheck, ShieldAlert, ExternalLink, ChevronDown } from "lucide-react";
import { claimSummary, summaryLine, extrasLine, isExample, isAdvice, isDhiti, isNotFact, isChecked, claimDate } from "../../lib/claims.js";
import { formatDate, hostOf } from "../../lib/format.js";
import { safeHref } from "../../lib/safe.js";
import { cx } from "../ui.jsx";

const dateText = (v) => {
  if (!v) return "";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? new Date(`${v}T12:00:00+05:30`) : new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : formatDate(d, { day: "numeric", month: "short", year: "numeric" });
};

/**
 * UI-SPEC E.4.1 step 1: one collapsed line at the top of a blog waiting for review. Ok tone when every fact has a
 * quote ("8 facts checked against their sources"), warn tone when something needs a look. Opens the fact list.
 */
export function FactsBanner({ body }) {
  const [open, setOpen] = useState(false);
  const s = claimSummary(body);
  if (!s) {
    return (
      <div className="mb-6 flex items-start gap-3 rounded-card bg-warn-tint p-4" role="note" data-testid="facts-banner">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warn" />
        <div className="min-w-0 text-callout text-ink-soft"><span className="font-semibold text-ink">No fact list for this blog. </span>Check the sources at the end before you approve.</div>
      </div>
    );
  }
  const good = s.allChecked;
  const n = s.unchecked.length;
  const title = good ? `${s.facts} ${s.facts === 1 ? "fact" : "facts"} checked against their sources` : `${n} ${n === 1 ? "fact needs" : "facts need"} your eye`;
  return (
    <div className={cx("mb-6 overflow-hidden rounded-card", good ? "bg-ok-tint" : "bg-warn-tint")} data-testid="facts-banner" data-state={good ? "ok" : "warn"}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-h-[56px] w-full items-center gap-3 px-4 py-3 text-left lg:px-5">
        {good ? <ShieldCheck className="h-5 w-5 shrink-0 text-ok" /> : <ShieldAlert className="h-5 w-5 shrink-0 text-warn" />}
        <span className="min-w-0 flex-1">
          <span className={cx("block text-callout font-semibold", good ? "text-ok" : "text-warn")}>{title}</span>
          {!good && <span className="block text-footnote text-ink-soft">{summaryLine(s)}</span>}
        </span>
        <ChevronDown className={cx("h-5 w-5 shrink-0 text-ink-mute transition-transform duration-standard", open && "rotate-180")} aria-hidden />
      </button>
      {open && <div className="bg-surface"><FactsPanel body={body} inline /></div>}
    </div>
  );
}

function Quote({ q }) {
  const href = safeHref(q.source_url);
  return (
    <div className="mt-2 first:mt-0">
      {q.quote ? <blockquote className="border-l-2 border-ok/50 pl-3 text-footnote italic leading-[20px] text-ink-soft">“{q.quote}”</blockquote> : <p className="text-footnote text-warn">No quote from the source yet.</p>}
      {href && (
        <a href={href} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-footnote font-semibold text-ink underline decoration-ink/30 underline-offset-2 hover:decoration-ink">
          Open the source <span className="font-medium text-ink-mute">({hostOf(href)})</span> <ExternalLink className="h-3 w-3" />
        </a>
      )}
    </div>
  );
}

function Claim({ c, i }) {
  const example = isExample(c);
  const advice = isAdvice(c);
  const dhiti = isDhiti(c);
  const ok = !isNotFact(c) && isChecked(c);
  const when = dateText(claimDate(c));
  const extra = Array.isArray(c.extra_quotes) ? c.extra_quotes.filter(Boolean) : [];
  return (
    <li className="flex gap-3 py-3.5" data-testid="fact">
      <span className="mt-0.5 shrink-0" aria-hidden>
        {example || advice ? <Lightbulb className="h-5 w-5 text-ink-mute" /> : ok ? <CheckCircle2 className="h-5 w-5 text-ok" /> : <XCircle className="h-5 w-5 text-warn" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-callout leading-[22px] text-ink">
          <span className="sr-only">{example ? "Example. " : advice ? "Our advice. " : ok ? "Has a quote. " : c.changed ? "Changed after the check. " : "Not checked. "}</span>
          {c.claim_text || <span className="text-ink-mute">No sentence given</span>}
        </p>
        {example || advice ? (
          <p className="mt-1 text-footnote text-ink-mute">
            <span className="mr-1.5 inline-flex rounded-tag bg-fill px-1.5 py-0.5 text-caption font-semibold text-ink-soft">{example ? "Example" : "Our advice"}</span>
            {example ? "Made-up example, labelled as one in the blog. Not a fact." : c.note || "Our own advice, not a fact."}
          </p>
        ) : dhiti ? (
          <p className="mt-1 text-footnote text-ink-mute">
            {!ok && <span className="mr-1.5 inline-flex rounded-tag bg-warn-tint px-1.5 py-0.5 text-caption font-semibold text-warn">{c.changed ? "Changed after the check" : "Not checked"}</span>}
            About Dhiti{c.phrase ? `: matches your approved fact “${c.phrase}”` : ""}
          </p>
        ) : (
          <>
            <p className="mt-1 text-footnote text-ink-mute">
              {c.changed && <span className="mr-1.5 inline-flex rounded-tag bg-warn-tint px-1.5 py-0.5 text-caption font-semibold text-warn">Changed after the check</span>}
              {!ok && !c.changed && <span className="mr-1.5 inline-flex rounded-tag bg-warn-tint px-1.5 py-0.5 text-caption font-semibold text-warn">Not checked</span>}
              {c.source_title || hostOf(c.source_url) || "No source"}{ok && when ? ` · source read ${when}` : ""}
            </p>
            {(c.quote || c.source_url || extra.length > 0) && (
              <details className="group mt-1.5 [&_summary::-webkit-details-marker]:hidden">
                <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-tag text-footnote font-semibold text-ink-soft hover:text-ink">
                  <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" /> {c.quote ? "Show the source's words" : "Show the source"}
                </summary>
                <div className="mt-2 rounded-control bg-surface-sunken p-3">
                  <Quote q={c} />
                  {extra.map((q, k) => <Quote key={k} q={q} />)}
                  {c.derived?.arithmetic && <p className="mt-2 text-footnote text-ink-soft"><span className="font-semibold text-ink">How the number was worked out: </span>{c.derived.arithmetic}</p>}
                </div>
              </details>
            )}
          </>
        )}
      </div>
      <span className="tnum shrink-0 pt-0.5 text-caption text-ink-mute" aria-hidden>{i + 1}</span>
    </li>
  );
}

/** Every claim of the blog with its source and exact quote. Not-checked facts first. */
export function FactsPanel({ body, inline }) {
  const s = claimSummary(body);
  if (!s || !s.total) return null;
  // Not-checked facts first, then checked facts, then examples and advice.
  const order = [...s.unchecked, ...s.list.filter((c) => !isNotFact(c) && !s.unchecked.includes(c)), ...s.list.filter(isNotFact)];
  return (
    <section id="facts" className={cx("scroll-mt-6 overflow-hidden", !inline && "card mt-12")} aria-labelledby="facts-title" data-testid="facts-panel">
      <div className="px-4 pt-4 sm:px-6">
        <h2 id="facts-title" className="text-title-3 font-semibold text-ink">{`${s.checked} of ${s.facts} have a quote from the source`}</h2>
        <p className="mt-1 text-footnote text-ink-mute">Each fact in the blog, its source, and the words we found there. We checked that the words are in the source. Read each quote: does it say the same thing as the blog? {extrasLine(s)}</p>
      </div>
      <ol className="mt-2 divide-y divide-[color:var(--hairline)] px-4 sm:px-6">
        {order.map((c, i) => <Claim key={c.id || i} c={c} i={i} />)}
      </ol>
    </section>
  );
}
