import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_ANON_KEY, STORAGE_BUCKET } from "./config.js";
import { slugifyFile, uuid } from "./format.js";
import { freshSignIn } from "./session.js";
import { GA4_BREAKDOWN_METRICS } from "./site.js";

/** What an emailed sign-in link put in the URL (implicit flow: `#access_token=...` or `#error=...`). */
function readLanding() {
  const out = { signedIn: false, error: null, dirty: false };
  try {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(window.location.search);
    if (hash.get("access_token")) out.signedIn = out.dirty = true;
    const code = hash.get("error_code") || hash.get("error") || query.get("error_code") || query.get("error");
    if (code) out.error = { code, description: hash.get("error_description") || query.get("error_description") || "" };
    if (code) out.dirty = true;
  } catch { /* no URL access */ }
  return out;
}

function cleanLandingUrl(landing) {
  if (!landing.dirty) return;
  landing.dirty = false;
  try {
    const q = new URLSearchParams(window.location.search);
    ["error", "error_code", "error_description"].forEach((k) => q.delete(k));
    const search = q.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}`);
  } catch { /* ignore */ }
}

/**
 * Supabase backend. Everything the dashboard does goes through RLS as the signed-in team member:
 * reads on all marketing tables; writes limited to the granted columns (v5.1 D6: content_items status, feedback,
 * scheduled_for, approved_*, published_*; settings.data; topics.status; social_posts caption/first_comment/format/
 * scheduled_for/status; lessons.status; playbook_proposals.status), jobs INSERT (queued),
 * library_assets INSERT/DELETE and storage uploads under `library/`.
 * The demo backend (src/demo/backend.js) implements the same interface.
 */
export function createSupabaseBackend() {
  // An emailed sign-in link lands here with the session (or an error) in the URL hash. Read it before the client
  // consumes it: a fresh sign-in resets the idle clock, and a link error is shown on the login screen.
  const landing = readLanding();
  if (landing.signedIn) freshSignIn();

  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    // Implicit flow: the emailed link carries the session in the hash, so it also works when opened on another
    // device (PKCE would need the verifier stored in the browser that asked for the code).
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "implicit" },
    realtime: { params: { eventsPerSecond: 5 } },
  });

  const must = ({ data, error }) => {
    if (error) throw Object.assign(new Error(error.message || "Request failed"), { code: error.code, details: error.details, status: error.status });
    return data;
  };
  const authMust = ({ data, error }) => {
    if (error) throw error; // keep status/code/name for the login screen's error mapping
    return data;
  };

  // LinkedIn tables (migration linkedin_core) may not exist yet: their reads fall back quietly, so the rest of the
  // studio keeps working while LinkedIn is dormant.
  // A read that may fail without stopping the page; it says whether it failed (the storage meter must say "couldn't check", never show 0).
  const attempt = async (q) => {
    try {
      const { data, error } = await q;
      return error ? { data: null, failed: true } : { data: data ?? null, failed: false };
    } catch { return { data: null, failed: true }; }
  };

  const ITEM_COLS = "id,topic_id,parent_id,type,title,status,body,feedback,version,scheduled_for,approved_at,approved_by,published_at,published_url,error,created_at,updated_at,media_removed_at";
  const RUN_COLS = "id,kind,status,started_at,finished_at,usage,error";

  return {
    kind: "supabase",
    client: sb,

    auth: {
      /** Resolves once the client has read any session from the URL; then the hash is removed from the address bar. */
      async getSession() {
        const { data } = await sb.auth.getSession();
        cleanLandingUrl(landing);
        return data.session ?? null;
      },
      /** Error carried by an emailed link (expired, already used), or null. Read once. */
      takeUrlError() {
        const e = landing.error;
        landing.error = null;
        return e;
      },
      onChange(cb) {
        // Never call Supabase from inside this callback synchronously (it holds the auth lock): defer.
        const { data } = sb.auth.onAuthStateChange((event, session) => setTimeout(() => cb(session ?? null, event), 0));
        return () => data.subscription.unsubscribe();
      },
      /** Sends the 6-digit code (and link). shouldCreateUser: the database rejects any address not on the allowlist. */
      async sendCode(email) {
        authMust(await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: window.location.origin } }));
      },
      async verifyCode(email, token) {
        freshSignIn();
        const data = authMust(await sb.auth.verifyOtp({ email, token, type: "email" }));
        return data.session;
      },
      async signInWithPassword(email, password) {
        freshSignIn();
        const data = authMust(await sb.auth.signInWithPassword({ email, password }));
        return data.session;
      },
      async setPassword(password) {
        authMust(await sb.auth.updateUser({ password }));
      },
      /** Sign in with the link copied from the email (works even when the link would open the wrong page). */
      async verifyLink(link) {
        let u;
        try { u = new URL(String(link).trim()); } catch { throw new Error("That does not look like the sign-in link. Copy the whole link from the email."); }
        const expected = new URL(SUPABASE_URL).host;
        const tokenHash = u.searchParams.get("token") || u.searchParams.get("token_hash");
        const type = u.searchParams.get("type") || "magiclink";
        if (u.host !== expected || !tokenHash || !["magiclink", "signup", "email", "invite"].includes(type)) {
          throw new Error("That does not look like the sign-in link. Copy the whole link from the email.");
        }
        freshSignIn();
        const data = authMust(await sb.auth.verifyOtp({ token_hash: tokenHash, type: type === "signup" ? "signup" : "email" }));
        return data.session;
      },
      /** scope: 'local' (this browser) or 'global' (every device: revokes all refresh tokens). */
      async signOut(scope = "local") {
        const { error } = await sb.auth.signOut({ scope });
        // A global sign-out that fails (offline) must still end this browser's session.
        if (error && scope !== "local") await sb.auth.signOut({ scope: "local" });
        if (error && scope === "global") throw error;
      },
      async isAllowlisted() {
        return must(await sb.rpc("is_allowlisted")) === true;
      },
      async accessToken() {
        const { data } = await sb.auth.getSession();
        return data.session?.access_token || null;
      },
    },

    /** Everything the app shows. `withAssets: false` skips the asset rows (polls while realtime keeps them fresh). */
    async fetchAll({ withAssets = true } = {}) {
      const extra = Promise.all([
        attempt(sb.from("social_posts").select("*").order("created_at", { ascending: false }).limit(200)),
        attempt(sb.from("linkedin_connection").select("*").eq("id", 1).maybeSingle()),
        // v5 learning loop and storage (team read only). A failure here never blocks the rest of the studio.
        attempt(sb.from("lessons").select("*").order("confidence", { ascending: false }).order("updated_at", { ascending: false }).limit(200)),
        attempt(sb.from("playbook_proposals").select("*").order("created_at", { ascending: false }).limit(100)),
        attempt(sb.from("scorecards").select("*").order("week_start", { ascending: false }).limit(8)),
        attempt(sb.rpc("storage_usage")),
      ]);
      const [settings, runs, briefs, topics, items, assets, jobs, library] = await Promise.all([
        sb.from("settings").select("data,updated_at").eq("id", 1).maybeSingle().then(must),
        sb.from("runs").select(RUN_COLS).order("started_at", { ascending: false }).limit(40).then(must),
        sb.from("research_briefs").select("*").order("week_start", { ascending: false }).order("created_at", { ascending: false }).limit(12).then(must),
        sb.from("topics").select("*").order("week_start", { ascending: false }).order("priority", { ascending: true }).limit(240).then(must),
        sb.from("content_items").select(ITEM_COLS).order("created_at", { ascending: false }).limit(400).then(must),
        withAssets ? sb.from("assets").select("*").order("created_at", { ascending: false }).limit(5000).then(must) : Promise.resolve(undefined),
        sb.from("jobs").select("*").order("created_at", { ascending: false }).limit(60).then(must),
        sb.from("library_assets").select("*").order("created_at", { ascending: false }).limit(400).then(must),
      ]);
      const [social, li, lessons, proposals, scorecards, storage] = await extra;
      // A busy publisher can fill all 40 rows. Then ask for the newest run of the kinds it pushed out.
      const gone = runs.length < 40 ? [] : [["weekly", "manual"], ["jobs"], ["publish"]].filter((k) => !runs.some((r) => k.includes(r.kind)));
      const lastRuns = (await Promise.all(gone.map((k) => sb.from("runs").select(RUN_COLS).in("kind", k).order("started_at", { ascending: false }).limit(1).then(must)))).flat();
      return {
        settings: settings?.data ?? {}, settingsUpdatedAt: settings?.updated_at ?? null, runs, lastRuns, briefs, topics, items, assets, jobs, library,
        socialPosts: social.failed ? null : social.data || [], linkedin: li.data, linkedinFailed: li.failed || social.failed,
        lessons: lessons.data, proposals: proposals.data, scorecards: scorecards.data,
        storage: storage.data, storageFailed: storage.failed, learningFailed: lessons.failed || proposals.failed || scorecards.failed,
      };
    },

    /** Owner: retire a lesson or use it again (RLS + trigger: only `status` can change). */
    async setLessonStatus(id, status) {
      return must(await sb.from("lessons").update({ status }).eq("id", id).select("*").single());
    },
    /** Owner: approve or reject a pending playbook update (the trigger stamps decided_at / decided_by). */
    async decideProposal(id, status) {
      const { data, error } = await sb.from("playbook_proposals").update({ status }).eq("id", id).eq("status", "pending").select("*");
      if (error) throw Object.assign(new Error(error.message || "Request failed"), { code: error.code });
      if (!data?.length) throw Object.assign(new Error("This update was already decided. The list is up to date now."), { code: "STALE" });
      return data[0];
    },

    /* ---- Leads (v6.1 Module 1, Sales Intelligence). Team read through RLS; every change goes through an RPC that
       checks the move, logs it in lead_activity and never touches contact data it was not asked to. ---- */

    /** Every lead with its contacts and evidence, plus the MEASURED weekly counts (null when the view failed). */
    async fetchLeads() {
      const [companies, contacts, evidence, weekly] = await Promise.all([
        sb.from("companies").select("*").order("score", { ascending: false }).limit(1000).then(must),
        sb.from("contacts").select("id,company_id,name,title,source_url,source_type,verified_on,lawful_basis,created_at").order("created_at", { ascending: true }).limit(5000).then(must),
        sb.from("lead_evidence").select("*").order("idx", { ascending: true }).limit(10000).then(must),
        attempt(sb.from("leads_weekly").select("*").order("week", { ascending: false }).limit(8)),
      ]);
      return { companies, contacts, evidence, weekly: weekly.data, weeklyFailed: weekly.failed };
    },
    /** A lead's history, newest first. */
    async fetchLeadActivity(companyId) {
      return must(await sb.from("lead_activity").select("id,company_id,actor,action,from_status,to_status,reason,created_at").eq("company_id", companyId).order("created_at", { ascending: false }).limit(200));
    },
    /** lead_set_status: the database checks the move and the reason (required for rejected and dismissed). */
    async leadSetStatus(companyId, to, reason = null) {
      return must(await sb.rpc("lead_set_status", { p_company: companyId, p_to: to, p_reason: reason || null }));
    },
    async leadAddNote(companyId, note, actor = "owner") {
      return must(await sb.rpc("lead_add_note", { p_company: companyId, p_note: note, p_actor: actor }));
    },
    /** Deletes a whole company (contacts, evidence and history cascade) or, with contactId, one contact. */
    async leadDelete(companyId, contactId = null, reason = "owner_request") {
      return must(await sb.rpc("lead_delete", { p_company: companyId, p_contact: contactId || null, p_reason: reason }));
    },

    /* ---- Studio v8: what Today, Content, Growth and Calendar need beyond fetchAll. Each part can fail on its own
       (`failed`), and the three tables of v8_0_channels_growth_followups.sql say `off` until the owner applies it. ---- */
    async fetchStudio() {
      const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
      const COLS = "day,source,metric,dimension,value";
      const paged = async (make, max = 6) => {
        const out = [];
        for (let i = 0; i < max; i++) {
          const rows = must(await make().range(i * 1000, i * 1000 + 999)) || [];
          out.push(...rows);
          if (rows.length < 1000) break;
        }
        return out;
      };
      const table = () => sb.from("metrics_daily").select(COLS).in("source", ["gsc", "ga4"]);
      // Breakdowns are read from their own newest day back, so data that stopped weeks ago still shows, with its date.
      const newest = async (source, metric) => must(await sb.from("metrics_daily").select("day").eq("source", source).eq("metric", metric).neq("dimension", "").order("day", { ascending: false }).limit(1))?.[0]?.day || null;
      const back = (ymd, n) => new Date(Date.parse(ymd) - n * 86400000).toISOString().slice(0, 10);
      const metrics = async () => {
        try {
          const [gscDay, gaDay, idxDay] = await Promise.all([newest("gsc", "page_impressions_7d"), newest("ga4", "landing_sessions_7d"), newest("gsc", "url_indexed")]);
          const parts = await Promise.all([
            paged(() => table().eq("dimension", "").in("metric", ["clicks", "impressions", "position", "sessions", "engaged_sessions", "key_events"]).gte("day", day(120)).order("day", { ascending: false }).order("metric")),
            gscDay ? paged(() => table().neq("dimension", "").like("metric", "%_7d").eq("source", "gsc").gte("day", back(gscDay, 8)).order("day", { ascending: false }).order("metric").order("dimension")) : [],
            gaDay ? paged(() => table().neq("dimension", "").like("metric", "landing_%").eq("day", gaDay).order("metric").order("dimension")) : [],
            idxDay ? paged(() => table().eq("metric", "url_indexed").eq("day", idxDay).order("dimension")) : [],
          ]);
          return { rows: parts.flat(), failed: false };
        } catch { return { rows: [], failed: true }; }
      };
      const OFF = new Set(["PGRST205", "PGRST202", "42P01"]); // the table is not there yet
      const extra = async (q) => {
        try {
          const { data, error } = await q;
          return error ? { rows: [], off: OFF.has(error.code), failed: !OFF.has(error.code) } : { rows: data || [], off: false, failed: false };
        } catch { return { rows: [], off: false, failed: true }; }
      };
      const newestRun = (kinds) => extra(sb.from("runs").select(RUN_COLS).in("kind", kinds).order("started_at", { ascending: false }).limit(1)); // the shared list holds 40 runs; a busy publisher can push the writing run out of it
      const [m, siteRuns, issues, leads, packs, packEvents, tests, followups, wrote, published] = await Promise.all([
        metrics(),
        extra(sb.from("site_runs").select("id,started_at,finished_at,ok,pages_checked").order("started_at", { ascending: false }).limit(5)),
        extra(sb.from("site_issues").select("id,check_key,url,severity,detail,status,last_seen").in("status", ["open", "fix_requested"]).order("last_seen", { ascending: false }).limit(300)),
        extra(sb.from("companies").select("id,name,status,score,created_at,updated_at").order("score", { ascending: false }).limit(1000)),
        extra(sb.from("channel_posts").select("*").order("updated_at", { ascending: false }).limit(400)),
        extra(sb.from("channel_post_events").select("id,post_id,action,from_status,to_status,note,created_at").order("created_at", { ascending: false }).limit(400)),
        extra(sb.from("growth_tests").select("*").order("updated_at", { ascending: false }).limit(100)),
        extra(sb.from("lead_followups").select("*").limit(1000)),
        newestRun(["weekly", "manual"]), newestRun(["publish"]),
      ]);
      return { metrics: m.rows, metricsFailed: m.failed, siteRuns, issues, leads, packs, packEvents, tests, followups, lastRuns: { rows: [...wrote.rows, ...published.rows], failed: wrote.failed || published.failed } };
    },
    /** The owner's buttons on one channel post. `sha` is the text on screen: the database refuses a yes for another text. */
    async channelPostAct(id, action, { sha = null, value = null } = {}) {
      return must(await sb.rpc("channel_post_act", { p_id: id, p_action: action, p_sha: sha, p_value: value }));
    },
    async growthTestSet(t) {
      return must(await sb.rpc("growth_test_set", { p_key: t.key, p_title: t.title, p_status: t.status, p_evidence: t.evidence || "", p_measure: t.measure || "", p_result: t.result || null, p_review_on: t.review_on || null }));
    },
    async leadFollowupSet(companyId, { owner = "", next_step = "", due_on = null }) {
      return must(await sb.rpc("lead_followup_set", { p_company: companyId, p_owner: owner, p_next_step: next_step, p_due: due_on || null }));
    },

    /* ---- Website (v6.2 Module 2, Website & SEO weekly report). Team read through RLS (site_runs, metrics_daily,
       site_issues, site_reports); the only write is the site_issue_set RPC. Loaded by the Website page only. ---- */

    /**
     * Runs, issues and reports (must load), plus the last `days` of daily metrics for the trend charts (site totals
     * and PageSpeed scores; a failure there only empties the charts: metricsFailed), and the GA4 7-day breakdowns of
     * the last 10 days (country, channel, landing page: "Where visitors come from"). metrics_daily can hold more rows
     * than one request returns, so it is read in pages of 1000.
     */
    async fetchSite({ days = 63 } = {}) {
      const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
      const recent = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);
      const MCOLS = "day,source,metric,dimension,value,kind";
      const paged = async (make, max = 10) => {
        const out = [];
        for (let i = 0; i < max; i++) {
          const rows = must(await make().range(i * 1000, i * 1000 + 999));
          out.push(...(rows || []));
          if (!rows || rows.length < 1000) break;
        }
        return out;
      };
      const metrics = async () => {
        try {
          const [totals, psi] = await Promise.all([
            paged(() => sb.from("metrics_daily").select(MCOLS).eq("dimension", "").gte("day", since).order("day", { ascending: false })),
            paged(() => sb.from("metrics_daily").select(MCOLS).eq("source", "psi").in("metric", ["performance", "accessibility", "best_practices", "seo"]).gte("day", since).order("day", { ascending: false })),
          ]);
          // GA4 7-day breakdowns (country, channel, landing page) are written once a day for the 7 days to yesterday;
          // the page shows the latest day only, so the last 10 days are plenty. Their own failure only hides them.
          const breakdowns = await paged(() => sb.from("metrics_daily").select(MCOLS).eq("source", "ga4").in("metric", GA4_BREAKDOWN_METRICS).gte("day", recent).order("day", { ascending: false }), 5).catch(() => []);
          return { rows: [...totals, ...psi.filter((r) => r.dimension !== ""), ...breakdowns.filter((r) => r.dimension !== "")], failed: false };
        } catch { return { rows: [], failed: true }; }
      };
      const [runs, issues, reports, m] = await Promise.all([
        sb.from("site_runs").select("id,started_at,finished_at,ok,trigger,sources,pages_checked,notes").order("started_at", { ascending: false }).limit(30).then(must),
        sb.from("site_issues").select("*").order("last_seen", { ascending: false }).limit(2000).then(must),
        attempt(sb.from("site_reports").select("id,week_start,data,run_id,created_at").order("week_start", { ascending: false }).limit(12)),
        metrics(),
      ]);
      return { runs, issues, reports: reports.data || [], reportsFailed: reports.failed, metrics: m.rows, metricsFailed: m.failed };
    },
    /**
     * Live visitors and today's totals from Google Analytics, through the `site-live` Edge Function (UI-SPEC "V6.12
     * Website: Live now"). The function reads GA4 with the service account; nothing here holds a Google key.
     * Returns {status: ok|not_connected|error, detail, fetched_at, cached, realtime, today}. Throws Error with `.code`
     * (the function's code, UNAVAILABLE while the function is not deployed, or NETWORK).
     */
    async siteLive() {
      const token = (await sb.auth.getSession()).data.session?.access_token;
      if (!token) throw Object.assign(new Error("Your sign-in has ended. Sign in again."), { code: "UNAUTHORIZED" });
      let res;
      try {
        res = await fetch(`${SUPABASE_URL}/functions/v1/site-live`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY, "content-type": "application/json" },
          body: "{}",
          cache: "no-store",
          credentials: "omit",
          referrerPolicy: "no-referrer",
        });
      } catch {
        throw Object.assign(new Error("Couldn't reach the live numbers. Check your connection and try again."), { code: "NETWORK" });
      }
      let j = null;
      try { j = await res.json(); } catch { /* not JSON */ }
      if (res.status === 404 && (!j || j.code === "NOT_FOUND" || /function was not found/i.test(j?.message || ""))) {
        throw Object.assign(new Error("Live analytics is not switched on yet on the server."), { code: "UNAVAILABLE", status: 404 });
      }
      if (!res.ok || !j?.ok) throw Object.assign(new Error(j?.error || j?.detail || `Request failed (${res.status})`), { code: j?.code, status: res.status });
      return j.data;
    },
    /** site_issue_set: 'fix_requested' | 'ignored' (reason needed) | 'open'. Fixed is set only by the collector. */
    async siteIssueSet(issueId, status, note = null) {
      return must(await sb.rpc("site_issue_set", { p_issue: issueId, p_status: status, p_note: note || null }));
    },

    /* ---- Market (v6.3 Module 3, Market & Competitor Intelligence; UI-SPEC "V6.10 Market page"). Team read through
       RLS; the owner's only writes are the competitor_set_status and opportunity_act RPCs. competitor_pages grants
       only some columns to the team, so it is never read with "*" (last_text and last_hash stay server-side). ---- */

    /**
     * The weekly briefs (latest 26), the items of the last 12 weeks (and of `week`, when older), every opportunity
     * (latest 300), the competitors with their watched pages, the changes of the last 45 days and the monthly reviews
     * (latest 12). Loaded by the Market page only.
     */
    async fetchMarket(week = null) {
      const since12 = new Date(Date.now() - 84 * 86400000).toISOString().slice(0, 10);
      const since = week && week < since12 ? week : since12;
      const changesSince = new Date(Date.now() - 45 * 86400000).toISOString();
      const [briefs, items, opportunities, competitors, pages, changes, reviews] = await Promise.all([
        sb.from("market_briefs").select("id,week_start,summary,item_count,nothing_material,changes_read,created_at").order("week_start", { ascending: false }).limit(26).then(must),
        sb.from("market_items").select("id,week_start,kind,title,why_it_matters,quote,source_url,source_title,published_date,verified_on,competitor_id,created_at").gte("week_start", since).order("week_start", { ascending: false }).order("created_at", { ascending: true }).limit(200).then(must),
        sb.from("opportunities").select("id,week_start,kind,title,rationale,service,audience,market_item_ids,status,owner_note,used_ref,created_at,updated_at").order("created_at", { ascending: false }).limit(300).then(must),
        sb.from("competitors").select("id,name,website,why,evidence_url,status,owner_note,created_at,updated_at").order("created_at", { ascending: true }).limit(200).then(must),
        sb.from("competitor_pages").select("id,competitor_id,url,label,last_checked,last_changed,last_error").limit(1000).then(must),
        sb.from("competitor_changes").select("id,page_id,competitor_id,detected_at,added,removed,lines_added,lines_removed,reviewed,note").gte("detected_at", changesSince).order("detected_at", { ascending: false }).limit(200).then(must),
        attempt(sb.from("competitor_reviews").select("id,month,data,created_at").order("month", { ascending: false }).limit(12)),
      ]);
      return { briefs, items, opportunities, competitors, pages, changes, reviews: reviews.data || [], reviewsFailed: reviews.failed };
    },
    /** competitor_set_status: 'confirmed' (8 at most) | 'rejected' | 'proposed', with an optional note (500 max). */
    async competitorSetStatus(id, status, note = null) {
      return must(await sb.rpc("competitor_set_status", { p_id: id, p_status: status, p_note: note || null }));
    },
    /** opportunity_act: 'queue' (from new) | 'dismiss' (reason needed) | 'reopen' (from queued or dismissed). */
    async opportunityAct(id, action, note = null) {
      return must(await sb.rpc("opportunity_act", { p_id: id, p_action: action, p_note: note || null }));
    },

    /* ---- Reports (v6.3 Module 4; UI-SPEC "V6.11 Reports page"). digests are written by Strategist through the intel
       function (numbers recomputed there); the dashboard only reads them and asks digest_numbers() for live counts. ---- */

    /** Digests of one kind ('weekly' | 'monthly'), newest first. */
    async fetchReports(kind = "weekly") {
      return must(await sb.from("digests").select("id,kind,period_start,period_end,numbers,english,marathi,created_at").eq("kind", kind).order("period_start", { ascending: false }).limit(60));
    },
    /** digest_numbers(start, end) (YYYY-MM-DD, IST days): counted now from the database, MEASURED or UNAVAILABLE. */
    async fetchDigestNumbers(start, end) {
      return must(await sb.rpc("digest_numbers", { p_start: start, p_end: end }));
    },
    /** results_month(month) (YYYY-MM-01, India time): the monthly results funnel for that month and the month before,
     *  counted now from the database (team only). A figure with no data is null, never 0. */
    async fetchResults(month) {
      if (!/^\d{4}-\d{2}-01$/.test(String(month))) throw new Error("month must be YYYY-MM-01");
      return must(await sb.rpc("results_month", { p_month: month }));
    },

    /**
     * What the AI Team page needs beyond the shared load (runs, items, social posts, LinkedIn, settings and storage are
     * already there): lead counts and recent lead history, website checks and open issues, the storage clean-up log,
     * and (v6.10, v6.11) competitors, opportunities, market briefs and digests. Each read can fail on its own; the page
     * then says UNAVAILABLE for that helper only.
     */
    async fetchTeam() {
      const [companies, leadActivity, siteRuns, siteIssues, purges, competitors, opportunities, marketBriefs, digests] = await Promise.all([
        attempt(sb.from("companies").select("id,name,status,created_at").limit(2000)),
        attempt(sb.from("lead_activity").select("id,company_id,actor,action,from_status,to_status,created_at").order("created_at", { ascending: false }).limit(60)),
        attempt(sb.from("site_runs").select("id,started_at,finished_at,ok,trigger,sources,pages_checked").order("started_at", { ascending: false }).limit(10)),
        attempt(sb.from("site_issues").select("id,check_key,url,severity,status,first_seen,last_seen,resolved_at").order("last_seen", { ascending: false }).limit(2000)),
        attempt(sb.from("storage_purges").select("id,created_at,actor,reason,bytes,content_item_id").order("created_at", { ascending: false }).limit(10)),
        attempt(sb.from("competitors").select("id,name,status,created_at,updated_at").limit(200)),
        attempt(sb.from("opportunities").select("id,kind,title,status,created_at,updated_at").order("created_at", { ascending: false }).limit(300)),
        attempt(sb.from("market_briefs").select("id,week_start,item_count,nothing_material,changes_read,created_at").order("week_start", { ascending: false }).limit(10)),
        attempt(sb.from("digests").select("id,kind,period_start,period_end,created_at").order("created_at", { ascending: false }).limit(20)),
      ]);
      const part = (r) => ({ rows: r.data || [], failed: r.failed });
      return {
        companies: part(companies), leadActivity: part(leadActivity), siteRuns: part(siteRuns), siteIssues: part(siteIssues), purges: part(purges),
        competitors: part(competitors), opportunities: part(opportunities), marketBriefs: part(marketBriefs), digests: part(digests),
      };
    },

    /**
     * Calls the `engine` Edge Function as the signed-in owner: Authorization is the owner's access token (the
     * function checks it with auth.getUser and is_team()), apikey is the publishable key. Only the owner actions
     * (owner_media_list, owner_remove_media, owner_save_blog) are allowed this way. Throws Error with `.status`.
     */
    async engine(action, payload = {}) {
      const token = (await sb.auth.getSession()).data.session?.access_token;
      if (!token) throw Object.assign(new Error("Your sign-in has ended. Sign in again."), { status: 401 });
      let res;
      try {
        res = await fetch(`${SUPABASE_URL}/functions/v1/engine`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY, "content-type": "application/json" },
          body: JSON.stringify({ action, payload }),
          cache: "no-store",
          credentials: "omit",
          referrerPolicy: "no-referrer",
        });
      } catch {
        throw Object.assign(new Error("Couldn't reach the server. Check your connection and try again."), { status: 0 });
      }
      let j = null;
      try { j = await res.json(); } catch { /* not JSON */ }
      if (res.ok && j?.ok) return j.data;
      const msg = res.status === 401 ? "Your sign-in has ended. Sign in again."
        : res.status === 404 && !j?.error ? "This is not switched on yet on the server."
          : res.status === 503 ? "The server is updating. Try again in a few minutes."
            : j?.error || `Something went wrong (${res.status}). Try again.`;
      throw Object.assign(new Error(msg), { status: res.status });
    },

    async fetchItem(id) {
      return must(await sb.from("content_items").select(ITEM_COLS).eq("id", id).maybeSingle());
    },
    async fetchAssets(itemId) {
      return must(await sb.from("assets").select("*").eq("content_item_id", itemId).order("position"));
    },
    /**
     * Measured size of an item's stored files: lists items/<id>/ in the marketing bucket (team read, RLS) and adds
     * up each object's size. Returns {bytes, files}. Read only.
     */
    async itemBytes(itemId) {
      let bytes = 0;
      let files = 0;
      const walk = async (prefix, depth) => {
        const { data, error } = await sb.storage.from("marketing").list(prefix, { limit: 1000 });
        if (error) throw error;
        for (const o of data || []) {
          if (!o.id || !o.metadata) { if (depth < 3) await walk(`${prefix}/${o.name}`, depth + 1); }
          else { bytes += Number(o.metadata.size) || 0; files += 1; }
        }
      };
      await walk(`items/${itemId}`, 0);
      return { bytes, files };
    },
    async fetchRunLog(id) {
      const row = must(await sb.from("runs").select("log").eq("id", id).maybeSingle());
      return row?.log ?? "";
    },

    async updateItem(id, patch) {
      return must(await sb.from("content_items").update(patch).eq("id", id).select(ITEM_COLS).single());
    },
    async updateTopic(id, patch) {
      return must(await sb.from("topics").update(patch).eq("id", id).select("*").single());
    },
    /** The settings data as stored now (saves merge into this, never into an older copy). */
    async fetchSettings() {
      const row = must(await sb.from("settings").select("data").eq("id", 1).maybeSingle());
      return row?.data ?? {};
    },
    async updateSettings(data) {
      return must(await sb.from("settings").update({ data }).eq("id", 1).select("data,updated_at").single());
    },
    async insertJob(kind, payload, requestedBy) {
      return must(await sb.from("jobs").insert({ kind, payload, status: "queued", requested_by: requestedBy }).select("*").single());
    },

    /** RLS update of a social post (columns: caption, first_comment, format, status, scheduled_for; LINKEDIN.md 2.4). */
    async updateSocialPost(id, patch) {
      return must(await sb.from("social_posts").update(patch).eq("id", id).select("*").single());
    },
    /** The owner's kill switch (the only column the team may write on linkedin_connection). */
    async setLinkedinPaused(paused) {
      return must(await sb.from("linkedin_connection").update({ paused }).eq("id", 1).select("*").single());
    },

    /**
     * Calls a route of the `linkedin` Edge Function as the signed-in owner (team JWT). Secrets go only in the POST
     * body of save_app and are never kept, logged or returned. Throws Error with `.code` (the function's code, or
     * UNAVAILABLE while the function is not deployed, or NETWORK).
     */
    async linkedin(route, { method = "POST", body } = {}) {
      const token = (await sb.auth.getSession()).data.session?.access_token;
      if (!token) throw Object.assign(new Error("Your sign-in has ended. Sign in again."), { code: "UNAUTHORIZED" });
      let res;
      try {
        res = await fetch(`${SUPABASE_URL}/functions/v1/linkedin/${route}`, {
          method,
          headers: { authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY, ...(body ? { "content-type": "application/json" } : {}) },
          body: body ? JSON.stringify(body) : undefined,
          cache: "no-store",
          credentials: "omit",
          referrerPolicy: "no-referrer",
        });
      } catch {
        throw Object.assign(new Error("Couldn't reach LinkedIn setup. Check your connection and try again."), { code: "NETWORK" });
      }
      let j = null;
      try { j = await res.json(); } catch { /* not JSON */ }
      if (res.status === 404 && (!j || j.code === "NOT_FOUND" || /function was not found/i.test(j?.message || ""))) {
        throw Object.assign(new Error("LinkedIn posting is not switched on yet on the server."), { code: "UNAVAILABLE", status: 404 });
      }
      if (!res.ok || !j?.ok) throw Object.assign(new Error(j?.error || `Request failed (${res.status})`), { code: j?.code, status: res.status });
      return j.data;
    },

    async signUrls(paths, expiresIn) {
      const data = must(await sb.storage.from(STORAGE_BUCKET).createSignedUrls(paths, expiresIn));
      return data.map((d) => ({ path: d.path, signedUrl: d.signedUrl, error: d.error }));
    },

    /**
     * Upload to `library/<uuid>/<file>` with progress (XHR to the Storage REST API as the signed-in user; RLS allows
     * team inserts under library/ only). onProgress(0..1). Resolves with the storage path.
     */
    async uploadLibraryFile(file, { mime, onProgress, signal } = {}) {
      const path = `library/${uuid()}/${slugifyFile(file.name)}`;
      const token = (await sb.auth.getSession()).data.session?.access_token;
      if (!token) throw new Error("Your session has ended. Sign in again.");
      const url = `${SUPABASE_URL}/storage/v1/object/${STORAGE_BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`;
      await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", url);
        xhr.setRequestHeader("authorization", `Bearer ${token}`);
        xhr.setRequestHeader("apikey", SUPABASE_ANON_KEY);
        xhr.setRequestHeader("content-type", mime || file.type || "application/octet-stream");
        xhr.setRequestHeader("cache-control", "max-age=31536000");
        xhr.setRequestHeader("x-upsert", "false");
        xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) { onProgress?.(1); return resolve(); }
          let m = `Upload failed (${xhr.status})`;
          try { const j = JSON.parse(xhr.responseText); m = j.message || j.error || m; } catch { /* not JSON */ }
          if (xhr.status === 413 || /maximum allowed size|too large/i.test(m)) m = "The file is larger than storage allows.";
          if (xhr.status === 401 || xhr.status === 403) m = "Upload not allowed. Sign in again and retry.";
          reject(new Error(m));
        };
        xhr.onerror = () => reject(new Error("Network error while uploading. Check your connection and retry."));
        xhr.onabort = () => reject(Object.assign(new Error("Upload cancelled"), { name: "AbortError" }));
        signal?.addEventListener("abort", () => xhr.abort(), { once: true });
        xhr.send(file);
      });
      return path;
    },
    async insertLibrary(row) {
      return must(await sb.from("library_assets").insert(row).select("*").single());
    },
    async updateLibrary(id, patch) {
      return must(await sb.from("library_assets").update(patch).eq("id", id).select("*").single());
    },
    /** Row first (so the app never points at a missing file), then the object; both errors surface. */
    async deleteLibrary(row) {
      must(await sb.from("library_assets").delete().eq("id", row.id));
      if (row.storage_path?.startsWith("library/")) must(await sb.storage.from(STORAGE_BUCKET).remove([row.storage_path]));
    },
    async removeLibraryFile(path) {
      if (path?.startsWith("library/")) must(await sb.storage.from(STORAGE_BUCKET).remove([path]));
    },

    /**
     * Realtime row changes (tables are in the supabase_realtime publication; RLS applies per event). Returns an
     * unsubscribe function. `onStatus(true|false)` reports liveness: true only once the server has acknowledged the
     * postgres_changes subscription (SUBSCRIBED), false on CHANNEL_ERROR / TIMED_OUT / CLOSED.
     */
    subscribe(onChange, onStatus) {
      const ch = sb.channel("dashboard-live");
      for (const table of ["content_items", "jobs", "runs", "topics", "library_assets", "assets"]) {
        ch.on("postgres_changes", { event: "*", schema: "public", table }, (p) =>
          onChange({ table, eventType: p.eventType, row: p.new && Object.keys(p.new).length ? p.new : null, old: p.old }));
      }
      ch.subscribe((status, err) => {
        if (err) console.warn("realtime:", status, err.message || err);
        onStatus?.(status === "SUBSCRIBED");
      });
      // LinkedIn tables on their own channel: while they don't exist yet, a failure here must not mark the studio
      // offline. The 30 s poll keeps them fresh either way.
      const li = sb.channel("dashboard-linkedin");
      for (const table of ["social_posts", "linkedin_connection"]) {
        li.on("postgres_changes", { event: "*", schema: "public", table }, (p) =>
          onChange({ table, eventType: p.eventType, row: p.new && Object.keys(p.new).length ? p.new : null, old: p.old }));
      }
      li.subscribe(() => {});
      return () => { sb.removeChannel(ch); sb.removeChannel(li); };
    },
  };
}
