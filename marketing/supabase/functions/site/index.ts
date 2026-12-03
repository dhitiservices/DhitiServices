// site (v6.2 Module 2, Website & SEO weekly report). Receives what the read-only GitHub Action
// (.github/workflows/site-report.yml, marketing/engine/src/site/collect.js) measured and writes site_runs,
// metrics_daily, site_issues and (Mondays) site_reports. It never changes the website.
// Auth: an engine token (x-engine-token, sha256 in public.engine_tokens), kind publisher (the Action) or session.
//   {"action":"ingest", run, metrics[], issues[], checked:{check_keys[], urls[]}, report?}
//       -> {run_id, metrics, issues:{new, seen, reopened, fixed}}
//   {"action":"fix_requests"}                      (session) -> issues the owner asked to fix
//   {"action":"set_fix_pr","id":"..","pr_url":".."} (session) -> records the PR opened for that fix
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const SOURCES = ["gsc", "ga4", "psi", "uptime", "crawl"];
const SEVERITIES = ["high", "medium", "low"];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}
const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);
const key = (k: string, u: string) => `${k}\u0000${u}`;
// A real calendar day (DAY_RE alone lets 2026-02-30 through, which Postgres would reject for the whole batch).
const realDay = (v: unknown) => {
  const s = String(v);
  return DAY_RE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
};

type IssueRow = { id: string; check_key: string; url: string; status: string };

Deno.serve(async (req) => {
  // The site_runs row of an ingest in progress: written first as NOT ok (finished_at null) and only marked with the
  // collector's verdict once every write below has succeeded, so a failed ingest never looks like a healthy run.
  let runId: string | null = null;
  let runNotes: string | null = null;
  try {
    if (req.method !== "POST") return json(405, { error: "POST only" });
    const token = (req.headers.get("x-engine-token") ?? "").trim();
    if (!/^[A-Za-z0-9_-]{16,256}$/.test(token)) return json(401, { error: "missing or invalid engine token" });
    const { data: tok } = await db.from("engine_tokens").select("id, kind").eq("token_hash", await sha256Hex(token))
      .eq("revoked", false).gt("expires_at", new Date().toISOString()).maybeSingle();
    if (!tok || !["publisher", "session"].includes(tok.kind)) return json(401, { error: "a valid engine token is required" });
    const p = await req.json().catch(() => ({}));

    if (p?.action === "ingest") {
      const r = p.run ?? {};
      const sources = typeof r.sources === "object" && r.sources ? r.sources : {};
      runNotes = r.notes ? str(r.notes, 2000) : null;
      const { data: run, error: re } = await db.from("site_runs").insert({
        started_at: r.started_at ?? new Date().toISOString(), finished_at: null, ok: false,
        trigger: r.trigger === "manual" ? "manual" : "schedule", sources, pages_checked: Math.max(0, Number(r.pages_checked) || 0),
        notes: runNotes,
      }).select("id").single();
      if (re) throw re;
      runId = run.id;

      // metrics (upsert by day/source/metric/dimension; all MEASURED)
      const rows = (Array.isArray(p.metrics) ? p.metrics : []).filter((m: Record<string, unknown>) =>
        realDay(m?.day) && SOURCES.includes(String(m?.source)) && /^[a-z0-9_]{1,60}$/.test(String(m?.metric)) &&
        Number.isFinite(Number(m?.value)))
        .slice(0, 20000)
        .map((m: Record<string, unknown>) => ({ day: String(m.day), source: String(m.source), metric: String(m.metric), dimension: str(m.dimension, 500), value: Number(m.value), kind: "measured", run_id: run.id }));
      // One row per unique key (the key AFTER str() above), last row wins: two rows with the same key in one upsert
      // fail the whole batch ("ON CONFLICT DO UPDATE command cannot affect row a second time") and nothing after it
      // (issues, the weekly report) would be written.
      const metricByKey = new Map<string, (typeof rows)[number]>();
      for (const m of rows) metricByKey.set(`${m.day}\u0000${m.source}\u0000${m.metric}\u0000${m.dimension}`, m);
      const metrics = [...metricByKey.values()];
      const duplicates = rows.length - metrics.length;
      if (duplicates > 0) console.warn(`site ingest: ${duplicates} duplicate metric rows dropped`);
      for (let i = 0; i < metrics.length; i += 500) {
        const { error } = await db.from("metrics_daily").upsert(metrics.slice(i, i + 500), { onConflict: "day,source,metric,dimension" });
        if (error) throw error;
      }

      // issues
      const found = (Array.isArray(p.issues) ? p.issues : []).filter((x: Record<string, unknown>) =>
        /^[a-z0-9_]{2,60}$/.test(String(x?.check_key)) && x?.url && SEVERITIES.includes(String(x?.severity))).slice(0, 5000);
      const checkedKeys = new Set<string>((p.checked?.check_keys ?? []).map(String));
      const checkedUrls = new Set<string>((p.checked?.urls ?? []).map(String));
      // PostgREST caps every response at the project's max-rows (1000 by default) WITHOUT an error, and site_issues
      // only grows (fixed rows stay), so read ALL of it page by page until a page comes back empty (this also holds
      // if max-rows is set lower than PAGE). A row missing here would be INSERTed again below and break the run on
      // unique (check_key, url), and the fixed-marking loop would silently skip it.
      const PAGE = 1000;
      const existing: IssueRow[] = [];
      for (let from = 0; ; ) {
        const { data, error } = await db.from("site_issues").select("id, check_key, url, status").order("id").range(from, from + PAGE - 1);
        if (error) throw error;
        if (!data || data.length === 0) break;
        existing.push(...(data as IssueRow[]));
        from += data.length;
      }
      const byKey = new Map(existing.map((x) => [key(x.check_key, x.url), x]));
      const now = new Date().toISOString();
      const counts = { new: 0, seen: 0, reopened: 0, fixed: 0 };
      const foundKeys = new Set<string>();
      for (const f of found) {
        const url = str(f.url, 1000);
        const k = key(String(f.check_key), url);
        if (foundKeys.has(k)) continue; // the same issue twice in one payload: the first one counts
        foundKeys.add(k);
        let old: IssueRow | undefined = byKey.get(k);
        if (!old) {
          const { error } = await db.from("site_issues").insert({ check_key: f.check_key, url, severity: f.severity, detail: str(f.detail, 1000) });
          if (!error) { counts.new++; continue; }
          // 23505 unique_violation: the row exists after all (written concurrently, or not read above). Treat it as
          // seen instead of failing the whole ingest.
          if (error.code !== "23505") throw error;
          const { data: row, error: ge } = await db.from("site_issues").select("id, check_key, url, status")
            .eq("check_key", String(f.check_key)).eq("url", url).maybeSingle();
          if (ge) throw ge;
          if (!row) throw error;
          old = row as IssueRow;
        }
        const reopen = old.status === "fixed";
        const { error } = await db.from("site_issues").update({ severity: f.severity, detail: str(f.detail, 1000), last_seen: now,
          ...(reopen ? { status: "open", resolved_at: null } : {}) }).eq("id", old.id);
        if (error) throw error;
        reopen ? counts.reopened++ : counts.seen++;
      }
      // an issue that was checked again this run and not found any more is fixed (the collector decides, not the owner)
      for (const x of existing) {
        if (x.status === "fixed" || foundKeys.has(key(x.check_key, x.url))) continue;
        if (!checkedKeys.has(x.check_key) || !checkedUrls.has(x.url)) continue;
        const { error } = await db.from("site_issues").update({ status: "fixed", resolved_at: now }).eq("id", x.id);
        if (error) throw error;
        counts.fixed++;
      }

      if (p.report && DAY_RE.test(String(p.report.week_start)) && typeof p.report.data === "object") {
        const { error } = await db.from("site_reports").upsert({ week_start: p.report.week_start, data: p.report.data, run_id: run.id }, { onConflict: "week_start" });
        if (error) throw error;
      }
      // every write succeeded: only now record the collector's verdict
      const { error: fe } = await db.from("site_runs").update({ ok: r.ok === true, finished_at: new Date().toISOString() }).eq("id", run.id);
      if (fe) throw fe;
      runId = null;
      return json(200, { run_id: run.id, metrics: metrics.length, metrics_duplicates_dropped: duplicates, issues: counts });
    }

    if (p?.action === "fix_requests" || p?.action === "set_fix_pr") {
      if (tok.kind !== "session") return json(403, { error: "session token required" });
      if (p.action === "fix_requests") {
        const { data, error } = await db.from("site_issues").select("*").eq("status", "fix_requested").order("severity");
        if (error) throw error;
        return json(200, { issues: data ?? [] });
      }
      const pr = String(p.pr_url ?? "");
      if (!/^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+$/.test(pr)) return json(400, { error: "pr_url must be a GitHub pull request URL" });
      const { error } = await db.from("site_issues").update({ fix_pr_url: pr }).eq("id", String(p.id ?? "")).eq("status", "fix_requested");
      if (error) throw error;
      return json(200, { ok: true });
    }
    return json(400, { error: "unknown action" });
  } catch (e) {
    const message = e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e);
    if (runId) {
      // best effort: the run row must not stay looking healthy. Only the error message (no row values or details).
      try {
        await db.from("site_runs").update({ ok: false, finished_at: new Date().toISOString(),
          notes: str(`ingest failed: ${message}${runNotes ? ` | ${runNotes}` : ""}`, 2000) }).eq("id", runId);
      } catch { /* the 500 below still reports the failure */ }
    }
    return json(500, { error: message });
  }
});
