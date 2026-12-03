// Digest numbers (v6.11; UI-SPEC "V6.11 Reports page"): the table of digest_numbers() output used by the Reports page
// (each digest and the live card) and the compact tiles on Today. Every value carries MEASURED, ESTIMATE or
// UNAVAILABLE (with the reason). Leads are "found", never pipeline; there is no money anywhere.
import { useCallback, useEffect, useState } from "react";
import { List, ListRow } from "./List.jsx";
import { KindChip, Skeleton, cx } from "./ui.jsx";
import { AnimatedNumber } from "./Figures.jsx";
import { readNumbers, formatNumber, TODAY_KEYS, NUMBER_LABEL } from "../lib/market.js";

/** Calls backend.fetchDigestNumbers(start, end) when the dates change. {status: loading|ready|error, data, error, load}. */
export function useDigestNumbers(backend, start, end) {
  const [state, setState] = useState({ status: "loading", data: null, error: null });
  const load = useCallback(async () => {
    if (!backend?.fetchDigestNumbers) { setState({ status: "error", data: null, error: new Error("Not available") }); return; }
    try { setState({ status: "ready", data: await backend.fetchDigestNumbers(start, end), error: null }); }
    catch (error) { setState({ status: "error", data: null, error }); }
  }, [backend, start, end]);
  useEffect(() => { load(); }, [load]);
  return { ...state, load };
}

function Value({ value, unit, kind }) {
  return (
    <span className="flex shrink-0 items-center gap-2">
      <span className="tnum text-body text-ink-mute">{kind === "unavailable" ? "–" : formatNumber(value, unit)}</span>
      <KindChip kind={kind} />
    </span>
  );
}

/** The whole table: grouped counts, Search clicks and Website visits, estimates (or "Estimates: none"), the rules. */
export function NumbersTable({ numbers, testid = "numbers", footer }) {
  const r = readNumbers(numbers);
  return (
    <div data-testid={testid}>
      {r.groups.map((g) => (
        <List key={g.key} header={g.label} className="!mb-5" data-testid="numbers-group">
          {g.rows.map((row) => (
            <ListRow
              key={row.key}
              title={row.label}
              subtitle={row.now ? "As it was when counted, not for the whole period" : null}
              accessory={<Value value={row.value} unit={row.unit} kind={row.kind} />}
              testid="number-row"
              data-key={row.key}
              data-kind={row.kind}
            />
          ))}
        </List>
      ))}
      <List header="Google and the website" className="!mb-5">
        {r.extra.map((x) => (
          <ListRow
            key={x.key}
            title={x.label}
            subtitle={x.kind !== "measured" ? x.reason : null}
            accessory={<Value value={x.value} kind={x.kind} />}
            testid="number-row"
            data-key={x.key}
            data-kind={x.kind}
          />
        ))}
      </List>
      <List header="Estimates" className="!mb-3" data-testid="numbers-estimates">
        {r.estimates.length ? r.estimates.map((x) => (
          <ListRow key={x.key} title={x.label} subtitle={x.basis} accessory={<Value value={x.value} kind="estimate" />} testid="number-row" data-key={x.key} data-kind="estimate" />
        )) : <ListRow title="Estimates: none" subtitle="Nothing in these numbers is estimated." />}
      </List>
      {r.rules.length > 0 && (
        <ul className="space-y-0.5 px-4 text-caption text-ink-mute" data-testid="numbers-rules">
          {r.rules.map((x, i) => <li key={i}>{x}</li>)}
        </ul>
      )}
      {footer && <p className="mt-1.5 px-4 text-footnote text-ink-mute">{footer}</p>}
    </div>
  );
}

/** A few key counts as tiles (Today and the live card). keys: [[key, label], ...] from TODAY_KEYS. */
export function NumberTiles({ numbers, loading, failed, keys = TODAY_KEYS, className, testid = "number-tiles" }) {
  if (loading) return <div className={cx("grid grid-cols-2 gap-3 sm:grid-cols-3", className)}>{keys.map(([k]) => <Skeleton key={k} className="h-[112px] rounded-card" />)}</div>;
  const m = numbers?.measured && typeof numbers.measured === "object" ? numbers.measured : {};
  return (
    <div className={cx("grid grid-cols-2 gap-3 sm:grid-cols-3", className)} data-testid={testid}>
      {keys.map(([k, label]) => {
        const v = failed ? null : m[k];
        const kind = typeof v === "number" ? "measured" : "unavailable";
        const unit = NUMBER_LABEL[k]?.unit || "count";
        return (
          <div key={k} className="card flex min-w-0 flex-col p-4 lg:p-5" data-testid="number-tile" data-key={k} data-kind={kind}>
            <div className="text-footnote font-medium text-ink-mute">{label}</div>
            {/* Measured figures settle in (3.11: the DOM text is the final value from the first frame). */}
            {kind === "measured"
              ? <div className="mt-1.5"><AnimatedNumber value={formatNumber(v, unit)} format={String} className="num text-num-l text-ink" /></div>
              : <div className="num mt-1.5 text-num-l text-ink-mute">–</div>}
            <div className="mt-auto pt-2.5"><KindChip kind={kind} /></div>
          </div>
        );
      })}
    </div>
  );
}
