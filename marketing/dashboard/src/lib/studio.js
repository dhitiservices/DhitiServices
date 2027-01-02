// Studio v8: one shared load of what the shared store does not hold (search and visit numbers, website runs and issues,
// leads, channel posts, growth tests, follow-ups), and one place that turns everything into pieces, opportunities, late
// decisions and the top three. Today, Content, Growth, Calendar and Leads all read from here, so they always agree.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useData } from "./store.jsx";
import { useNeeds } from "./needs.js";
import { ARTICLES, ARTICLES_AT, PLAN } from "./articles.js";
import { buildPieces, overdueDecisions, runHealth, topActions } from "./lifecycle.js";
import { improveMap, opportunities, testHides, topTests } from "./growth.js";

const FRESH_MS = 60_000;
const store = { backend: null, status: "idle", data: null, error: null, at: 0, subs: new Set(), busy: null };
let snap = store;
const publish = (patch) => { Object.assign(store, patch); snap = { ...store }; store.subs.forEach((f) => f()); };
const subscribe = (f) => { store.subs.add(f); return () => store.subs.delete(f); };

export function loadStudio(backend, { force } = {}) {
  if (store.backend !== backend) Object.assign(store, { backend, status: "idle", data: null, error: null, at: 0, busy: null });
  // A load that was already on its way may have read the old state, so a forced load waits for it and then reads again.
  if (store.busy) return force ? store.busy.then(() => loadStudio(backend, { force })) : store.busy;
  if (!force && store.data && Date.now() - store.at < FRESH_MS) return Promise.resolve(store.data);
  if (!store.data) publish({ status: "loading" });
  store.busy = backend.fetchStudio()
    .then((data) => { if (store.backend === backend) publish({ status: "ready", data, error: null, at: Date.now(), busy: null }); return data; })
    .catch((error) => { if (store.backend === backend) publish({ status: store.data ? "ready" : "error", error, busy: null }); return null; });
  return store.busy;
}

const EMPTY = { rows: [], off: false, failed: false };
export function useStudio() {
  const d = useData();
  const s = useSyncExternalStore(subscribe, () => snap);
  useEffect(() => { loadStudio(d.backend); }, [d.backend]);
  const needs = useNeeds(d);
  const mine = s.backend === d.backend;
  const x = mine ? s.data : null;
  const derived = useMemo(() => {
    const metrics = x?.metrics || [];
    const opps = x && !x.metricsFailed ? opportunities({ rows: metrics, articles: ARTICLES, issues: x.issues.rows, filesAt: ARTICLES_AT }) : opportunities({ articles: ARTICLES, filesAt: ARTICLES_AT });
    const pieces = buildPieces({ items: d.items, topics: d.topics, articles: ARTICLES, plan: PLAN.articles, improve: improveMap(opps, ARTICLES) });
    const names = new Map((x?.leads.rows || []).map((l) => [l.id, l]));
    const followups = (x?.followups.rows || []).filter((f) => f.next_step).map((f) => ({ ...f, name: names.get(f.company_id)?.name || "A lead", status: names.get(f.company_id)?.status }));
    const open = opps.filter((o) => !(x?.tests.rows || []).some((t) => t.key === o.key && testHides(t)));
    return { metrics, opps, tests: topTests(open), pieces, followups };
  }, [x, d.items, d.topics]);
  const overdue = useMemo(() => overdueDecisions({ items: d.items, articles: ARTICLES, followups: derived.followups, packs: x?.packs.rows, builtAt: ARTICLES_AT }), [d.items, derived.followups, x]);
  const health = useMemo(() => runHealth({ runs: x?.lastRuns?.failed ? null : [...(d.runs || []), ...(x?.lastRuns?.rows || [])], items: d.items, siteRuns: x && !x.siteRuns.failed ? x.siteRuns.rows : null, metrics: x && !x.metricsFailed ? x.metrics : null }), [x, d.runs, d.items]);
  const leads = useMemo(() => {
    if (!x || x.leads.failed) return null;
    const by = (st) => x.leads.rows.filter((l) => st.includes(l.status));
    return { total: x.leads.rows.length, new: by(["new"]).length, top: by(["new"])[0] || null, withSales: by(["handed_to_sales", "accepted"]).length, meetings: by(["meeting_booked"]).length };
  }, [x]);
  const packs = x?.packs || EMPTY;
  const actions = useMemo(() => (d.status === "ready" ? topActions({ needs, overdue, leads, tests: derived.tests, health, packs: packs.rows }) : []), [d.status, needs, overdue, leads, derived.tests, health, packs]);
  return {
    d, needs, ...derived, health, overdue, leads, packs, packEvents: x?.packEvents || EMPTY, growthTests: x?.tests || EMPTY, followupsPart: x?.followups || EMPTY, issues: x?.issues || EMPTY,
    actions, loading: d.status === "loading" || (!x && (!mine || s.status !== "error")), error: mine && !x ? s.error : null, metricsFailed: !!x?.metricsFailed,
    partial: !x || [x.packs, x.leads, x.followups, x.siteRuns, x.lastRuns, x.issues, x.tests].some((p) => p?.failed), reload: () => loadStudio(d.backend, { force: true }),
  };
}
