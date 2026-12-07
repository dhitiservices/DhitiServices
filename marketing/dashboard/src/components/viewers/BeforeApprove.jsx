import { AlertTriangle, ExternalLink } from "lucide-react";
import { beforeApprove } from "../../lib/approval.js";
import { safeHref } from "../../lib/safe.js";
import { cx } from "../ui.jsx";
import { MetaRow } from "./Meta.jsx";

// "Before you approve" (owner step 8): length, search words, market, the same-topic check, what the fact check
// flagged, and every number, date and rule with its source. Red flags (a regulation, money, a claim about Dhiti) come
// first with their count. Information only: Approve is never blocked by it (lib/approval.js).
const FLAG = { regulation: "Regulation", money: "Money", dhiti: "Dhiti claim" };
const line = "border-t border-[color:var(--hairline)] px-4 sm:px-5";
const mute = "text-ink-mute";
// Same topic check (body.topic_check, saved by the engine; none -> "Not run").
const DUP = { clear: ["No other post on it", "text-ok"], close: ["Close to another post", "text-warn"], covered: ["Already covered", "text-warn"], update: ["An update of a live post", mute] };

const Rows = ({ rows }) => (
  <ol className="divide-y divide-[color:var(--hairline)] px-4 sm:px-5">
    {rows.map((r, i) => {
      const href = r.source && safeHref(r.source.url);
      return (
        <li key={i} className="py-3">
          {r.flags.map((f) => <span key={f} className="mb-1 mr-1.5 inline-flex rounded-tag bg-danger-tint px-1.5 py-0.5 text-caption font-semibold text-danger">{FLAG[f]}</span>)}
          <p className="text-callout leading-[22px] text-ink">{r.text}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-footnote text-ink-mute">
            {r.tokens.length > 0 && <span className="tnum text-ink-soft">{r.tokens.map((t) => t.text).join(" · ")}</span>}
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-footnote font-semibold text-ink underline decoration-ink/30 underline-offset-2 hover:decoration-ink">
                {r.source.title} <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
              </a>
            ) : r.note || <span className="font-semibold text-danger">No source</span>}
          </p>
        </li>
      );
    })}
  </ol>
);

// The 10/10 standard: the fresh reviewer's score per line with its reason, the idea competitors miss, the market.
const Quality = ({ r }) => (
  <div className={cx("mt-3 py-3", line)} data-testid="quality">
    <MetaRow label="Quality score">
      {r ? <span className={cx("tnum font-semibold", r.passed ? "text-ok" : "text-danger")}>{r.average} / 10{r.round ? ` · round ${r.round}` : ""}</span> : <span className={mute}>Not scored (written before the 10/10 standard)</span>}
    </MetaRow>
    {r && (
      <>
        <ol className="mt-1.5 space-y-1">
          {r.scores.map((x) => (
            <li key={x.name} className="flex gap-2 text-footnote">
              <span className={cx("tnum w-6 shrink-0 font-semibold", x.score >= 9 ? "text-ok" : "text-danger")}>{x.score}</span>
              <span className="text-ink-soft"><span className="font-semibold text-ink">{x.name}.</span> {x.reason}</span>
            </li>
          ))}
        </ol>
        {r.insight && <p className="mt-2 text-footnote text-ink"><span className="font-semibold">Idea competitors miss: </span>{r.insight}</p>}
        {r.market && <p className="mt-1 text-footnote text-ink-soft"><span className="font-semibold text-ink">Target market: </span>{r.market}</p>}
      </>
    )}
  </div>
);

// The 3 premium cover options (the chosen one first). To use another, the owner asks for it in the note.
const Covers = ({ list }) =>
  list.length > 0 && (
    <div className={cx("py-3", line)} data-testid="cover-options">
      <MetaRow label="Cover options">
        <span className={mute}>{list.length} premium photos · the chosen one is first</span>
      </MetaRow>
      <ul className="mt-2 grid grid-cols-3 gap-2">
        {list.map((o) => (
          <li key={o.id} className="min-w-0">
            <img src={o.url} alt={o.title} loading="lazy" className={cx("aspect-video w-full rounded-control object-cover", o.chosen && "ring-2 ring-ink")} />
            <p className="mt-1 truncate text-caption text-ink-soft" title={o.title}>
              <span className="font-semibold text-ink">{o.letter}{o.chosen ? " · Chosen" : ""}</span>{o.size ? ` · ${o.size}` : ""}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );

export function BeforeApprove({ body, topic }) {
  const s = beforeApprove(body || {}, topic);
  const k = s.red.length;
  const rest = s.rows.filter((r) => !r.flags.length);
  const d = s.dup;
  const by = d?.checks?.find((c) => c.status === d.status)?.by;
  const dup = DUP[d?.status] || ["Not run", mute];
  return (
    <section className="card mb-6 overflow-hidden" aria-label="Before you approve" data-testid="before-approve">
      <div className="px-4 pt-4 sm:px-5">
        <h2 className="text-headline font-semibold text-ink">Before you approve</h2>
        <p className={cx("mt-3 flex items-start gap-2 rounded-control px-3 py-2.5 text-footnote font-semibold", k ? "bg-danger-tint text-danger" : "bg-ok-tint text-ok")} data-testid="red-flags">
          {k > 0 && <AlertTriangle className="mt-px h-4 w-4 shrink-0" aria-hidden />}
          {k ? `${k} red ${k === 1 ? "flag" : "flags"}: a regulation, a money amount or a claim about Dhiti. Read each one against its source.` : "No red flags"}
        </p>
      </div>
      <Quality r={s.review} />
      <Covers list={s.covers} />
      {k > 0 && <Rows rows={s.red} />}
      <div className={cx("mt-3 py-3", line)}>
        <MetaRow label="Length"><span className={cx("tnum", s.length && "text-warn")}>{s.words.toLocaleString("en-IN")} words · {s.minutes} min read</span></MetaRow>
        {s.length && <p className="text-footnote text-warn">{s.length}</p>}
        <MetaRow label="Main search words"><span className={cx(!s.keyword && mute)}>{s.keyword || "Not set"}</span></MetaRow>
        <MetaRow label="Written for"><span className={cx(!s.market && mute)}>{s.market || "Not set"}</span></MetaRow>
        <MetaRow label="Same topic check"><span className={dup[1]}>{dup[0]}</span></MetaRow>
        {by?.title && <p className="text-footnote text-warn">“{by.title}”</p>}
      </div>
      <div className={cx("py-3", line)}>
        <MetaRow label="Flagged by the fact check">{s.flagged.length ? <span className="text-warn">{s.flagged.length}</span> : <span className="text-ok">Nothing</span>}</MetaRow>
        {s.flagged.map((f, i) => (
          <p key={i} className="mt-1.5 text-footnote text-ink-soft"><span className="mr-1.5 inline-flex rounded-tag bg-warn-tint px-1.5 py-0.5 text-caption font-semibold text-warn">{f.why}</span>{f.text}</p>
        ))}
      </div>
      {rest.length > 0 && (
        <>
          <div className={cx("pt-3", line)}><MetaRow label="Other numbers and dates">{rest.length}</MetaRow></div>
          <Rows rows={rest} />
        </>
      )}
    </section>
  );
}
