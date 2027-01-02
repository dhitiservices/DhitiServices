// In-memory backend with the same interface as lib/backend.js. Bundled only for demo builds.
import { buildStudio } from "./studio.js";
import { buildFixtures, buildSite, DEMO_COUNTRIES, DEMO_CHANNELS, splitWhole } from "./fixtures.js";
import { uuid, weekStartIST, todayIST } from "../lib/format.js";
import { freshSignIn } from "../lib/session.js";
import { canMove, NEEDS_REASON, SALES_FEEDBACK, REASON_MAX, NOTE_MAX } from "../lib/leads.js";
import { ISSUE_NOTE_MAX } from "../lib/site.js";
import { linkProblem } from "../lib/channels.js";
import { COMPETITOR_MAX, NOTE_MAX as MARKET_NOTE_MAX } from "../lib/market.js";

/** Demo sign-in: any address gets a "code"; the code is always 123456. Addresses starting "outsider" are not on
 *  the allowlist (to show that path). Asking again within 60 s answers like Supabase does. */
export const DEMO_CODE = "123456";
const SESSION_KEY = "dhiti.demo.session";
const authError = (message, status, code) => Object.assign(new Error(message), { name: "AuthApiError", status, code });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (x) => (typeof structuredClone === "function" ? structuredClone(x) : JSON.parse(JSON.stringify(x)));

/* ---------- LinkedIn (demo): the connection lives in sessionStorage so the "Connect" round trip survives the reload.
   Pick a state with ?li=none | app | choose | connected | expiring | expired (kept for this tab). ---------- */
const LI_KEY = "dhiti.demo.li";
const DAY = 86400000;
const iso = (ms) => new Date(Date.now() + ms).toISOString();
const ORG = { org_urn: "urn:li:organization:10293847", org_id: 10293847, org_name: "Dhiti Services", org_vanity: "dhiti-services", org_logo_url: "/brand/dhiti-mark.webp" };
const SCOPES = ["rw_organization_admin", "w_organization_social", "r_organization_social", "w_organization_social_feed", "r_organization_social_feed"];
const BLANK = { id: 1, status: "not_configured", paused: false, client_id: null, app_saved_at: null, member_urn: null, org_urn: null, org_id: null, org_name: null, org_vanity: null, org_logo_url: null, org_candidates: [], scopes: [], access_token_expires_at: null, refresh_token_expires_at: null, has_refresh_token: false, last_refreshed_at: null, last_checked_at: null, last_check_active: null, last_error: null, connected_at: null };
const connected = (o = {}) => ({ ...BLANK, status: "connected", client_id: "86demo4ppl2to", app_saved_at: iso(-12 * DAY), member_urn: "urn:li:person:demo", ...ORG, scopes: SCOPES, access_token_expires_at: iso(52 * DAY + 3600e3), refresh_token_expires_at: iso(300 * DAY), has_refresh_token: false, last_checked_at: iso(-3 * 3600e3), last_check_active: true, connected_at: iso(-8 * DAY), ...o });
const PRESETS = {
  none: () => ({ ...BLANK }),
  app: () => ({ ...BLANK, status: "app_saved", client_id: "86demo4ppl2to", app_saved_at: iso(-2 * 3600e3) }),
  choose: () => ({ ...BLANK, status: "choose_org", client_id: "86demo4ppl2to", app_saved_at: iso(-1 * DAY), org_candidates: [{ org_urn: ORG.org_urn, org_name: "Dhiti Services" }, { org_urn: "urn:li:organization:55501234", org_name: "Dhiti Rural Careers" }] }),
  connected: () => connected(),
  expiring: () => connected({ access_token_expires_at: iso(9 * DAY), refresh_token_expires_at: null }),
  expired: () => connected({ status: "expired", last_check_active: false, access_token_expires_at: iso(-1 * DAY) }),
};
function loadLi() {
  try {
    const q = new URLSearchParams(window.location.search).get("li");
    if (q && PRESETS[q]) { const v = PRESETS[q](); sessionStorage.setItem(LI_KEY, JSON.stringify(v)); return v; }
    const saved = JSON.parse(sessionStorage.getItem(LI_KEY) || "null");
    return saved || PRESETS.connected();
  } catch { return PRESETS.connected(); }
}
/* ---------- Storage (demo): pick the meter state with ?storage=calm | warn | alert | none (kept for this tab). ---------- */
const ST_KEY = "dhiti.demo.storage";
const GB = 1073741824;
const STORAGE = {
  calm: { items_src: 141e6, items_versions: 176e6, sources: 58e6, library: 57e6, code: 0.4e6, other: 0 },
  warn: { items_src: 402e6, items_versions: 238e6, sources: 61e6, library: 92e6, code: 0.4e6, other: 0 },
  alert: { items_src: 538e6, items_versions: 281e6, sources: 64e6, library: 96e6, code: 0.4e6, other: 0 },
};
function storagePreset() {
  try {
    const q = new URLSearchParams(window.location.search).get("storage");
    if (q && (STORAGE[q] || q === "none")) { sessionStorage.setItem(ST_KEY, q); return q; }
    return sessionStorage.getItem(ST_KEY) || "calm";
  } catch { return "calm"; }
}
function usageOf(by, freed = 0) {
  const parts = { ...by, items_versions: Math.max(0, by.items_versions - freed) };
  const used = Object.values(parts).reduce((a, b) => a + b, 0);
  return { used_bytes: Math.round(used), limit_bytes: GB, pct: Math.round((used * 1000) / GB) / 10, files: 1184, by_prefix: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, Math.round(v)])), kind: "measured", measured_at: new Date().toISOString() };
}
/** Demo sizes for a stored file (sample numbers; the real list comes from storage). */
const demoBytes = (a) => ({ blog_cover: 412_318, carousel_slide: 186_204, carousel_pdf: 2_904_113, graphic: 241_872, video: 18_402_911, video_poster: 164_030 }[a.kind] || 120_000);

/* ---------- Website (demo). Pick a state with ?site= (kept for this tab):
     ?site=data    (the default) every source connected, Google Analytics included: the weekly report with GA4
                   measured, "Where visitors come from", and Live now with made-up, gently moving visitors.
     ?site=ga4off  Google Analytics not connected: the GA4 tiles and trend are UNAVAILABLE, no breakdowns, and Live
                   now says "not connected yet" (the path before the owner adds the GA4 access).
     ?site=none    the page before the first daily check (no runs, reports or issues; Live now not connected).
   ?live= picks the Live now answer on its own, for checks (kept for this tab, ?live=auto goes back to following
   ?site): ok | not_connected | error | unavailable (the Edge Function is not deployed) | slow (answers after 4 s). ---------- */
const SITE_KEY = "dhiti.demo.site";
const LIVE_KEY = "dhiti.demo.live";
function sitePreset() {
  try {
    const q = new URLSearchParams(window.location.search).get("site");
    if (q === "none" || q === "data" || q === "ga4off") { sessionStorage.setItem(SITE_KEY, q); return q; }
    return sessionStorage.getItem(SITE_KEY) || "data";
  } catch { return "data"; }
}
function livePreset() {
  try {
    const q = new URLSearchParams(window.location.search).get("live");
    if (q === "auto") { sessionStorage.removeItem(LIVE_KEY); return null; }
    if (["ok", "not_connected", "error", "unavailable", "slow", "partial", "down"].includes(q)) { sessionStorage.setItem(LIVE_KEY, q); return q; }
    return sessionStorage.getItem(LIVE_KEY) || null;
  } catch { return null; }
}

/** A number from 0 to 1 that is the same for the same seed (the demo live numbers are stable within a minute). */
const hash01 = (n) => { const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
/** How busy the made-up site is in a given minute (since 1970): a slow wave plus a little noise, about 6 to 16. */
const busy = (m) => Math.max(6, 11 + 2.8 * Math.sin(m / 41) + 1.6 * Math.sin(m / 13 + 1.3) + (hash01(m) - 0.5) * 1.4);
const DEMO_PAGES = ["Home | Example Services", "Sample guide to back office support | Example", "Sample service | Example Services", "Services | Example Services", "Contact us | Example Services", "About us | Example Services", "Blog | Example Services"];

/**
 * The demo answer of site-live, made up and stable within a minute: the minute series moves on by one minute every
 * real minute, the totals for today grow through the day (IST), and the countries and channels follow the same
 * made-up mix as the daily rows. `dailyAvg` is the average daily sessions of the demo rows, so the numbers agree.
 */
function demoLive(dailyAvg, now = Date.now()) {
  const nowMin = Math.floor(now / 60000);
  const by_minute = Array.from({ length: 30 }, (_, ago) => {
    const m = nowMin - ago;
    // The last three minutes always have someone, so "now" is never an empty bar in the demo.
    return { minutes_ago: ago, users: Math.max(ago <= 2 ? 1 : 0, Math.round((busy(m) / 3.4) * (0.15 + hash01(m * 7) * 1.35))) };
  });
  const peak = Math.max(...by_minute.map((r) => r.users));
  const active_users = Math.min(16, Math.max(6, peak, Math.round(busy(nowMin) + (hash01(nowMin * 3) - 0.5) * 2)));
  const shuffle = (pairs, salt) => pairs.map(([k, w], i) => [k, w * (0.75 + hash01(nowMin * 13 + i * 31 + salt) * 0.5)]);
  const by_country = splitWhole(active_users, shuffle(DEMO_COUNTRIES, 1)).filter(([, n]) => n > 0).map(([country, users]) => ({ country, users })).sort((a, b) => b.users - a.users);
  const by_page = splitWhole(active_users, shuffle(DEMO_PAGES.map((p, i) => [p, [0.3, 0.2, 0.14, 0.12, 0.1, 0.08, 0.06][i]]), 2)).filter(([, n]) => n > 0).map(([page, users]) => ({ page, users })).sort((a, b) => b.users - a.users).slice(0, 6);
  const by_device = splitWhole(active_users, shuffle([["mobile", 0.56], ["desktop", 0.39], ["tablet", 0.05]], 3)).filter(([, n]) => n > 0).map(([device, users]) => ({ device, users })).sort((a, b) => b.users - a.users);
  // Today (IST): the share of the day gone so far, weighted to daytime, times a normal day.
  const ist = new Date(now + 330 * 60000);
  const minOfDay = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const curve = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x - Math.sin(2 * Math.PI * x) / (2 * Math.PI));
  const sessions = Math.max(active_users, Math.round(dailyAvg * 1.05 * curve(minOfDay / 1440)));
  return {
    status: "ok",
    detail: "Sample numbers for the demo (made up)",
    fetched_at: new Date(now).toISOString(),
    cached: false,
    realtime: { active_users, by_minute, by_country, by_page, by_device },
    today: {
      date: todayIST(new Date(now)), sessions, users: Math.round(sessions * 0.83), engaged_sessions: Math.round(sessions * 0.59), key_events: Math.max(sessions > 10 ? 1 : 0, Math.round(sessions * 0.035)),
      by_country: splitWhole(sessions, DEMO_COUNTRIES).filter(([, n]) => n > 0).map(([country, s]) => ({ country, sessions: s })),
      by_channel: splitWhole(sessions, DEMO_CHANNELS).filter(([, n]) => n > 0).map(([channel, s]) => ({ channel, sessions: s })),
    },
  };
}

/* ---------- Market and Reports (demo): ?market=none shows the pages before Scout and Strategist ever ran (no briefs,
   competitors, reviews or digests; kept for this tab), ?market=data brings the data back. &inject=1 adds HTML-looking
   text to a digest and a competitor change, to check that it is shown as text and never run. ---------- */
const MARKET_KEY = "dhiti.demo.market";
function marketPreset() {
  try {
    const q = new URLSearchParams(window.location.search).get("market");
    if (q === "none" || q === "data") { sessionStorage.setItem(MARKET_KEY, q); return q; }
    return sessionStorage.getItem(MARKET_KEY) || "data";
  } catch { return "data"; }
}
const INJECT = '<script>window.__xss=2</script><img src=x onerror="window.__xss=1"> <b>not bold</b>';
function injectRequested() {
  try { return new URLSearchParams(window.location.search).get("inject") === "1"; } catch { return false; }
}

function saveLi(v) { try { sessionStorage.setItem(LI_KEY, JSON.stringify(v)); } catch { /* private */ } }
const liError = (message, code, status = 409) => Object.assign(new Error(message), { code, status });

/** GET /status (LINKEDIN.md 3.5), warnings per 4.4. */
function statusOf(c, posts) {
  const warnings = [];
  const days = (t) => (t ? Math.floor((new Date(t).getTime() - Date.now()) / DAY) : null);
  if (["expired", "revoked", "error"].includes(c.status) || c.last_check_active === false) warnings.push({ level: "red", code: "RECONNECT_REQUIRED" });
  else if (c.status === "connected") {
    const a = days(c.access_token_expires_at);
    const r = days(c.refresh_token_expires_at);
    if (!c.has_refresh_token && a != null && a <= 14) warnings.push({ level: a <= 3 ? "red" : "amber", code: "ACCESS_TOKEN_EXPIRING", days_left: a });
    if (c.has_refresh_token && r != null && r <= 30) warnings.push({ level: r <= 7 ? "red" : "amber", code: "REFRESH_TOKEN_EXPIRING", days_left: r });
  }
  if (c.status === "connected" && posts.some((p) => p.status === "failed")) warnings.push({ level: "red", code: "POST_FAILED" });
  if (c.status === "connected" && posts.some((p) => p.comment_status === "failed")) warnings.push({ level: "red", code: "COMMENT_FAILED" });
  const connectedish = ["connected", "expired", "revoked"].includes(c.status);
  return {
    status: c.status, paused: c.paused, client_id: c.client_id, secret_saved: !!c.client_id, app_saved_at: c.app_saved_at,
    org: connectedish && c.org_urn ? { urn: c.org_urn, name: c.org_name, vanity: c.org_vanity, logo_url: c.org_logo_url } : null,
    org_candidates: c.org_candidates || [], scopes: c.scopes, access_token_expires_at: c.access_token_expires_at, refresh_token_expires_at: c.refresh_token_expires_at,
    has_refresh_token: c.has_refresh_token, last_refreshed_at: c.last_refreshed_at, last_checked_at: c.last_checked_at, last_check_active: c.last_check_active,
    connected_at: c.connected_at, warnings, api_version: "202611", api_version_sunset: "2027-11-16",
    redirect_uri: "https://yexxrcgxhwsopssfyylo.supabase.co/functions/v1/linkedin/oauth/callback",
  };
}

export function createDemoBackend() {
  const db = buildFixtures();
  let li = loadLi();
  const studio = buildStudio(db);
  // ?state=clear: everything already reviewed (shows the "all caught up" home).
  try {
    if (new URLSearchParams(window.location.search).get("state") === "clear") {
      for (const it of db.items) if (["pending_review", "awaiting_voiceover", "changes_requested", "generating"].includes(it.status)) Object.assign(it, { status: "approved", approved_at: new Date().toISOString(), feedback: null });
      for (const p of db.socialPosts) {
        if (["pending_review", "draft"].includes(p.status)) p.status = "approved";
        if (p.comment_status === "failed") Object.assign(p, { comment_status: "posted", last_error: null });
      }
      db.jobs = db.jobs.filter((j) => j.kind !== "regenerate");
    }
  } catch { /* no URL */ }
  // ?formats=all: the pre-v6 state with no format paused (every carousel, graphic and reel flow is reachable again).
  try {
    if (new URLSearchParams(window.location.search).get("formats") === "all") {
      Object.assign(db.settings, { formats_paused: [], carousels_per_blog: 1, graphics_per_blog: 2, videos_per_blog: 1 });
    }
  } catch { /* no URL */ }
  // ?post=video: the first blog's LinkedIn post uses the reel, which still waits for the owner's voice (D7).
  try {
    if (new URLSearchParams(window.location.search).get("post") === "video") {
      const p = db.socialPosts[0];
      const blog = db.items.find((i) => i.id === p.blog_item_id);
      // The blog is approved, so the post waits only for the owner's OK, which needs the voice first.
      Object.assign(blog, { status: "approved", approved_at: new Date().toISOString(), approved_by: "demo-owner@example.com", scheduled_for: new Date(Date.now() + 3 * 86400000).toISOString() });
      Object.assign(p, { format: "video", source_item_id: null, needs_voiceover: true });
    }
  } catch { /* no URL */ }
  const listeners = new Set();
  const emit = (table, eventType, row) => listeners.forEach((l) => l({ table, eventType, row: clone(row), old: { id: row.id } }));
  const sessionListeners = new Set();
  const loadSession = () => { try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null"); } catch { return null; } };
  const saveSession = (v) => { try { v ? sessionStorage.setItem(SESSION_KEY, JSON.stringify(v)) : sessionStorage.removeItem(SESSION_KEY); } catch { /* private */ } };
  // "Server-side" OTP state survives a reload, as it would on Supabase.
  const SENT_KEY = "dhiti.demo.sent";
  const lastSent = {
    all() { try { return JSON.parse(sessionStorage.getItem(SENT_KEY) || "{}"); } catch { return {}; } },
    get(k) { return this.all()[k]; },
    has(k) { return k in this.all(); },
    set(k, v) { const a = this.all(); a[k] = v; try { sessionStorage.setItem(SENT_KEY, JSON.stringify(a)); } catch { /* private */ } },
  };
  const attempts = new Map();
  const blobUrls = new Map();

  const touch = (row) => ({ ...row, updated_at: new Date().toISOString() });
  const storageMode = storagePreset();
  const siteMode = sitePreset();
  const liveMode = livePreset();
  let liveDownCalls = 0;
  if (siteMode === "ga4off") db.site = buildSite({ ga4: false });
  const marketMode = marketPreset();
  if (marketMode === "none") {
    db.market = { competitors: [], pages: [], changes: [], items: [], briefs: [], opportunities: [], reviews: [] };
    db.digests = [];
  }
  if (injectRequested()) {
    if (db.digests[0]) db.digests[0].english += `\n\n## A test line\n${INJECT}\n- ${INJECT}`;
    if (db.market.changes[0]) {
      db.market.changes[0].added += `\n${INJECT}`;
      db.market.changes[0].lines_added += 1;
    }
  }
  let freed = 0;

  /** digest_numbers() in memory: the same keys, counted now from the demo rows (IST days, end inclusive). */
  const digestNumbers = (start, end) => {
    const s = new Date(`${start}T00:00:00+05:30`).getTime();
    const e = new Date(`${end}T00:00:00+05:30`).getTime() + DAY;
    const inR = (t) => { if (!t) return false; const x = new Date(t).getTime(); return x >= s && x < e; };
    const count = (rows, f) => rows.filter(f).length;
    const blogs = db.items.filter((i) => i.type === "blog");
    const acts = db.leads.activity;
    const status = (to) => count(acts, (a) => a.action === "status" && a.to_status === to && inR(a.created_at));
    const issues = siteMode === "none" ? [] : db.site.issues;
    const M = db.market;
    const clicks = (siteMode === "none" ? [] : db.site.metrics).filter((m) => m.source === "gsc" && m.metric === "clicks" && m.dimension === "" && m.day >= start && m.day <= end);
    // Like digest_numbers(): the sum of GA4's daily sessions in the period, MEASURED only when there are rows.
    const sessions = (siteMode === "none" ? [] : db.site.metrics).filter((m) => m.source === "ga4" && m.metric === "sessions" && m.dimension === "" && m.day >= start && m.day <= end);
    const st = STORAGE[storageMode] ? usageOf(STORAGE[storageMode], freed) : null;
    return {
      period: { start, end, timezone: "Asia/Kolkata" },
      measured: {
        blogs_published: count(blogs, (i) => inR(i.published_at)),
        blogs_approved: count(blogs, (i) => inR(i.approved_at)),
        blogs_waiting_review: count(blogs, (i) => i.status === "pending_review"),
        leads_generated: count(acts, (a) => a.action === "loaded" && inR(a.created_at)),
        leads_reviewed: status("reviewed"),
        leads_handed_to_sales: status("handed_to_sales"),
        leads_accepted_by_sales: status("accepted"),
        leads_meetings_booked: status("meeting_booked"),
        leads_rejected_by_sales: status("rejected"),
        leads_waiting_review: count(db.leads.companies, (c) => c.status === "new"),
        site_issues_open_high: count(issues, (x) => ["open", "fix_requested"].includes(x.status) && x.severity === "high"),
        site_issues_open: count(issues, (x) => ["open", "fix_requested"].includes(x.status)),
        site_issues_fixed: count(issues, (x) => inR(x.resolved_at)),
        market_items: count(M.items, (x) => inR(x.created_at)),
        opportunities_new: count(M.opportunities, (x) => inR(x.created_at)),
        opportunities_queued: count(M.opportunities, (x) => ["queued", "used"].includes(x.status) && inR(x.updated_at)),
        competitor_changes: count(M.changes, (x) => inR(x.detected_at)),
        runs_total: count(db.runs, (r) => inR(r.started_at)),
        runs_failed: count(db.runs, (r) => r.status === "failed" && inR(r.started_at)),
        site_checks: count(siteMode === "none" ? [] : db.site.runs, (r) => inR(r.started_at)),
        storage_pct: st ? st.pct : null,
      },
      search_clicks: clicks.length ? { label: "MEASURED", value: clicks.reduce((t, r) => t + r.value, 0) } : { label: "UNAVAILABLE", reason: "Search Console not connected or no data" },
      website_sessions: sessions.length ? { label: "MEASURED", value: sessions.reduce((t, r) => t + r.value, 0) } : { label: "UNAVAILABLE", reason: "GA4 not connected or no data" },
      blogs: { label: "MEASURED", rows: [{ slug: "corporate-hotel-rate-loading", visits: 41, downloads: 1, leads: 1 }, { slug: "bsp-reconciliation-travel-agencies", visits: 22, downloads: 0, leads: 0 }], leads_without_blog: 2 },
      estimates: {},
      rules: ["Generated leads are not pipeline.", "No revenue or potential revenue is reported.", "MEASURED = counted from our own records; UNAVAILABLE = not connected or no data."],
    };
  };

  /** results_month() in memory: the same shape, counted now from the demo rows (SAMPLE data, never real numbers).
   *  Daily site totals only; a source with no rows in a month is null, never 0. */
  const resultsMonth = (month) => {
    const istDay = (t) => new Date(new Date(t).getTime() + 330 * 60000).toISOString().slice(0, 10);
    const monthEndOf = (m) => { const [y, mo] = m.split("-").map(Number); return `${m.slice(0, 8)}${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`; };
    const prevMonthOf = (m) => { const [y, mo] = m.split("-").map(Number); return mo === 1 ? `${y - 1}-12-01` : `${y}-${String(mo - 1).padStart(2, "0")}-01`; };
    const minDay = (rows) => rows.reduce((lo, t) => (t && (!lo || istDay(t) < lo) ? istDay(t) : lo), null);
    const metrics = siteMode === "none" ? [] : db.site.metrics;
    const blogs = db.items.filter((i) => i.type === "blog" && i.status === "published" && i.published_at);
    const acts = db.leads.activity;
    const contentFrom = minDay(db.items.map((i) => i.created_at));
    const leadsFrom = minDay(acts.map((a) => a.created_at));
    const block = (source, names, m, e) => {
      const rows = metrics.filter((r) => r.source === source && r.dimension === "" && names.includes(r.metric) && r.day >= m && r.day <= e);
      const days = [...new Set(rows.map((r) => r.day))].sort();
      const sum = (k) => (rows.some((r) => r.metric === k) ? rows.filter((r) => r.metric === k).reduce((t, r) => t + r.value, 0) : null);
      return { measured_from: days[0] || null, measured_to: days[days.length - 1] || null, days_measured: days.length, sum };
    };
    const figures = (m) => {
      const e = monthEndOf(m);
      const inM = (t) => { if (!t) return false; const d = istDay(t); return d >= m && d <= e; };
      const g = block("gsc", ["impressions", "clicks"], m, e);
      const a = block("ga4", ["sessions", "total_users", "engaged_sessions", "key_events"], m, e);
      const moved = (to, from) => new Set(acts.filter((x) => x.action === "status" && x.to_status === to && (!from || x.from_status === from) && inM(x.created_at)).map((x) => x.company_id)).size;
      const foundIds = new Set(acts.filter((x) => x.action === "loaded" && inM(x.created_at)).map((x) => x.company_id));
      return {
        month: m, month_end: e,
        content: { tracking_from: contentFrom, blogs_published: blogs.filter((b) => inM(b.published_at)).length },
        google: { measured_from: g.measured_from, measured_to: g.measured_to, days_measured: g.days_measured, impressions: g.sum("impressions"), clicks: g.sum("clicks"), blog_clicks: null },
        visits: { measured_from: a.measured_from, measured_to: a.measured_to, days_measured: a.days_measured, sessions: a.sum("sessions"), users: a.sum("total_users"), engaged_sessions: a.sum("engaged_sessions"), key_events: a.sum("key_events") },
        leads: {
          tracking_from: leadsFrom, found: acts.filter((x) => x.action === "loaded" && inM(x.created_at)).length,
          reviewed: moved("reviewed", "new"), handed_to_sales: moved("handed_to_sales"), accepted: moved("accepted"), meeting_booked: moved("meeting_booked"),
          rejected: moved("rejected"), dismissed: moved("dismissed"),
          still_new: db.leads.companies.filter((c) => c.status === "new" && foundIds.has(c.id)).length,
        },
      };
    };
    const cur = figures(month);
    return {
      month, today: todayIST(), timezone: "Asia/Kolkata", sample: true,
      current: cur, previous: figures(prevMonthOf(month)),
      blogs: blogs.filter((b) => { const d = istDay(b.published_at); return d >= month && d <= cur.month_end; })
        .sort((x, y) => x.published_at.localeCompare(y.published_at))
        .map((b) => ({ title: b.title, live_on: istDay(b.published_at), url: b.published_url })),
      rules: ["Sample data for the demo."],
    };
  };

  return {
    kind: "demo",
    auth: {
      getSession: async () => { await wait(250); return loadSession(); },
      takeUrlError: () => null,
      onChange: (cb) => { sessionListeners.add(cb); return () => sessionListeners.delete(cb); },
      async sendCode(email) {
        await wait(700);
        const prev = lastSent.get(email);
        if (prev && Date.now() - prev < 60_000) {
          throw authError(`For security purposes, you can only request this after ${Math.ceil((60_000 - (Date.now() - prev)) / 1000)} seconds.`, 429, "over_email_send_rate_limit");
        }
        lastSent.set(email, Date.now());
        attempts.set(email, 0);
      },
      async verifyCode(email, token) {
        await wait(650);
        const n = (attempts.get(email) || 0) + 1;
        attempts.set(email, n);
        if (n > 5) throw authError("Too many requests", 429, "over_request_rate_limit");
        if (token !== DEMO_CODE || !lastSent.has(email)) throw authError("Token has expired or is invalid", 403, "otp_expired");
        freshSignIn();
        const session = { user: { id: `demo-${email}`, email }, access_token: "demo" };
        saveSession(session);
        sessionListeners.forEach((l) => setTimeout(() => l(session, "SIGNED_IN"), 0));
        return session;
      },
      async signOut() {
        await wait(200);
        saveSession(null);
        sessionListeners.forEach((l) => setTimeout(() => l(null, "SIGNED_OUT"), 0));
      },
      async isAllowlisted() {
        await wait(300);
        return !/^outsider/i.test(loadSession()?.user?.email || "");
      },
    },

    async fetchAll() {
      await wait(450);
      const { settings, runs, briefs, topics, items, assets, jobs, library, socialPosts, lessons, proposals, scorecards } = db;
      const storage = STORAGE[storageMode] ? usageOf(STORAGE[storageMode], freed) : null;
      return clone({ settings, runs, briefs, topics, items, assets, jobs, library, socialPosts, linkedin: li, lessons, proposals, scorecards, storage, storageFailed: !storage, learningFailed: false });
    },
    async fetchItem(id) { return clone(db.items.find((i) => i.id === id)); },
    async fetchAssets(itemId) { return clone(db.assets.filter((a) => a.content_item_id === itemId)); },
    async itemBytes(itemId) {
      await wait(200);
      const it = db.items.find((x) => x.id === itemId);
      if (!it || it.media_removed_at) return { bytes: 0, files: 0 };
      const list = db.assets.filter((a) => a.content_item_id === itemId);
      return { bytes: list.reduce((t, a) => t + demoBytes(a), 0), files: list.length };
    },
    async fetchRunLog(id) { await wait(250); return db.logs[id] || "No log captured for this run."; },

    async updateItem(id, patch) {
      await wait(260);
      const i = db.items.findIndex((r) => r.id === id);
      db.items[i] = touch({ ...db.items[i], ...patch });
      return clone(db.items[i]);
    },
    async updateTopic(id, patch) {
      await wait(200);
      const i = db.topics.findIndex((r) => r.id === id);
      db.topics[i] = { ...db.topics[i], ...patch };
      return clone(db.topics[i]);
    },
    async fetchSettings() { await wait(120); return clone(db.settings); },
    async updateSettings(data) {
      await wait(300);
      // Same guard as the database (settings_guard): owner safety keys stay on. The demo also checks the merge rule:
      // a save that drops a key the row already had (storage_sweep_live, require_email_code) is a bug.
      const dropped = Object.keys(db.settings).filter((k) => !(k in data));
      if (dropped.length) throw new Error(`Settings save dropped ${dropped.join(", ")} (it must merge into the current row)`);
      if ("storage_sweep_live" in data && typeof data.storage_sweep_live !== "boolean") throw new Error("storage_sweep_live must be true or false");
      db.settings = { ...clone(data), stock_only: true, no_ai_generation: true };
      return { data: clone(db.settings), updated_at: new Date().toISOString() };
    },
    async insertJob(kind, payload, requestedBy) {
      await wait(220);
      const row = { id: uuid(), kind, payload, status: "queued", requested_by: requestedBy, error: null, created_at: new Date().toISOString(), started_at: null, finished_at: null };
      db.jobs.unshift(row);
      // Simulate the worker picking it up.
      setTimeout(() => { Object.assign(row, { status: "running", started_at: new Date().toISOString() }); emit("jobs", "UPDATE", row); }, 2500);
      if (kind === "render_video") {
        // The revisions run re-times the reel to the voiceover and puts it back in review.
        setTimeout(() => {
          const it = db.items.find((i) => i.id === payload.content_item_id);
          const vo = db.library.find((l) => l.id === payload.library_asset_id);
          if (/fail/i.test(vo?.title || "")) {
            // Demo of a rejected recording (the playbook fails the job with an owner-readable reason).
            Object.assign(row, { status: "failed", finished_at: new Date().toISOString(), error: "The voiceover is 52 s; the reel allows 15 to 40 s. Please record the script at a brisker pace." });
            emit("jobs", "UPDATE", row);
            return;
          }
          if (it) {
            Object.assign(it, touch({ status: "pending_review", version: (it.version || 1) + 1, body: { ...it.body, voiceover: { library_asset_id: payload.library_asset_id, duration: vo?.duration || 27.4 } } }));
            emit("content_items", "UPDATE", it);
            for (const p of db.socialPosts) if (p.blog_item_id === it.parent_id && p.format === "video" && p.needs_voiceover) { Object.assign(p, touch({ needs_voiceover: false })); emit("social_posts", "UPDATE", p); }
          }
          if (vo) { vo.used_count = (vo.used_count || 0) + 1; emit("library_assets", "UPDATE", vo); }
          Object.assign(row, { status: "done", finished_at: new Date().toISOString() });
          emit("jobs", "UPDATE", row);
        }, 9000);
      } else if (kind !== "run_weekly") setTimeout(() => { Object.assign(row, { status: "done", finished_at: new Date().toISOString() }); emit("jobs", "UPDATE", row); }, 9000);
      return clone(row);
    },

    async updateSocialPost(id, patch) {
      await wait(240);
      const i = db.socialPosts.findIndex((r) => r.id === id);
      const old = db.socialPosts[i];
      const next = { ...old, ...patch };
      // The database trigger's rules (LINKEDIN.md 2.4), so the demo refuses what the real thing refuses.
      const reel = db.items.filter((x) => x.parent_id === old.blog_item_id && x.type === "video").sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      next.needs_voiceover = next.format === "video" && (!reel || reel.status === "awaiting_voiceover" || !reel.body?.voiceover);
      if (["approved", "publishing"].includes(patch.status) && next.needs_voiceover) {
        throw Object.assign(new Error("Record your voice first: this video post needs the reel with your voiceover"), { code: "23514" });
      }
      if (patch.status === "approved") {
        const kid = db.items.filter((x) => x.parent_id === old.blog_item_id && x.type === next.format && ["approved", "published"].includes(x.status)).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
        if (!kid) throw Object.assign(new Error(`approve the ${next.format} first`), { code: "P0001" });
        Object.assign(next, { source_item_id: kid.id, approved_at: new Date().toISOString(), approved_by: "demo-owner@example.com", last_error: null, next_attempt_at: null });
      }
      db.socialPosts[i] = touch(next);
      return clone(db.socialPosts[i]);
    },
    async setLessonStatus(id, status) {
      await wait(220);
      const r = db.lessons.find((x) => x.id === id);
      Object.assign(r, { status, updated_at: new Date().toISOString() });
      return clone(r);
    },
    async decideProposal(id, status) {
      await wait(260);
      const r = db.proposals.find((x) => x.id === id);
      if (!r || r.status !== "pending") throw Object.assign(new Error("This update was already decided. The list is up to date now."), { code: "STALE" });
      Object.assign(r, { status, decided_at: new Date().toISOString(), decided_by: loadSession()?.user?.email || "demo-owner@example.com" });
      return clone(r);
    },

    /** Owner actions of the engine function (owner_media_list, owner_remove_media), with the same rules. */
    async engine(action, payload = {}) {
      await wait(action === "owner_remove_media" ? 900 : 500);
      const it = db.items.find((x) => x.id === payload.content_item_id);
      if (!it) throw Object.assign(new Error("We could not find this post."), { status: 404 });
      if (action === "owner_save_blog") {
        if (it.type !== "blog") throw Object.assign(new Error("We could not find this blog."), { status: 404 });
        if (!["pending_review", "changes_requested"].includes(it.status)) throw Object.assign(new Error(it.status === "approved" ? "Undo the approval first, then edit." : "This blog can't be edited now."), { status: 409 });
        if (payload.expect_updated_at && payload.expect_updated_at !== it.updated_at) throw Object.assign(new Error("This blog changed since you opened it. Reload it and edit again."), { status: 409 });
        const body = it.body || {};
        const now = new Date().toISOString();
        Object.assign(it, touch({ title: payload.title, body: { ...body, markdown: payload.markdown, word_count: payload.word_count, frontmatter: { ...(body.frontmatter || {}), title: payload.title, description: payload.description }, checks: { ...(body.checks || {}), stale: true, edited_at: now }, owner_edited_at: now } }));
        return clone(it);
      }
      const files = db.assets.filter((a) => a.content_item_id === it.id).sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).map((a, i) => {
        const ext = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg", "video/mp4": "mp4", "application/pdf": "pdf" }[a.mime] || "bin";
        const name = { blog_cover: "cover", carousel_slide: `slide-${(a.position ?? i) + 1}`, carousel_pdf: "carousel", graphic: a.meta?.variant || `graphic-${i + 1}`, video: "reel", video_poster: "poster" }[a.kind] || `file-${i + 1}`;
        return { path: `items/${it.id}/v${it.version || 1}/${name}.${ext}`, bytes: demoBytes(a), src: a.storage_path };
      });
      if (action === "owner_media_list") {
        const signed = await this.signUrls(files.map((f) => f.src));
        return files.map((f, i) => ({ path: f.path, bytes: f.bytes, signed_download_url: signed[i].signedUrl }));
      }
      if (action === "owner_remove_media") {
        if (!["approved", "published"].includes(it.status)) throw Object.assign(new Error("You can remove media only after a post is approved or live."), { status: 409 });
        if (it.type === "blog" && it.status !== "published") throw Object.assign(new Error("This blog is not live yet. Its cover is needed to post it."), { status: 409 });
        if (!files.length) throw Object.assign(new Error("There are no files to remove."), { status: 409 });
        const want = files.map((f) => f.path).sort();
        const given = [...(payload.confirm_paths || [])].sort();
        if (want.length !== given.length || want.some((x, i) => x !== given[i])) throw Object.assign(new Error("The file list changed. Open the list again and confirm."), { status: 409 });
        const bytes = files.reduce((a, f) => a + f.bytes, 0);
        freed += bytes;
        db.assets = db.assets.filter((a) => a.content_item_id !== it.id);
        Object.assign(it, touch({ media_removed_at: new Date().toISOString() }));
        emit("content_items", "UPDATE", it);
        return { removed: want, files: want.length, bytes, mb: Math.round((bytes / 1048576) * 100) / 100, media_removed_at: it.media_removed_at };
      }
      throw Object.assign(new Error(`the dashboard may not call ${action}`), { status: 403 });
    },

    /* ---- Leads (demo): the same rules as lead_set_status / lead_add_note / lead_delete, in memory. All names,
       companies and links are fictional (example.com). ---- */
    async fetchLeads() {
      await wait(320);
      const L = db.leads;
      // leads_weekly: counts from the activity log by IST week (Monday), like the view.
      const weeks = new Map();
      for (const a of L.activity) {
        const w = weekStartIST(a.created_at);
        const r = weeks.get(w) || { week: w, reviewed: 0, handed_to_sales: 0, accepted: 0, rejected: 0, meetings_booked: 0, dismissed: 0, generated: 0 };
        if (a.action === "loaded") r.generated += 1;
        if (a.action === "status") {
          const k = a.to_status === "meeting_booked" ? "meetings_booked" : a.to_status;
          if (k in r && k !== "week" && k !== "generated") r[k] += 1;
        }
        weeks.set(w, r);
      }
      const weekly = [...weeks.values()].sort((a, b) => b.week.localeCompare(a.week)).slice(0, 8);
      return clone({ companies: [...L.companies].sort((a, b) => b.score - a.score), contacts: L.contacts, evidence: L.evidence, weekly, weeklyFailed: false });
    },
    async fetchLeadActivity(companyId) {
      await wait(180);
      return clone(db.leads.activity.filter((a) => a.company_id === companyId).sort((a, b) => b.created_at.localeCompare(a.created_at)));
    },
    async leadSetStatus(companyId, to, reason = null) {
      await wait(300);
      const c = db.leads.companies.find((x) => x.id === companyId);
      if (!c) throw new Error("lead not found");
      const why = (reason || "").trim() || null;
      if (why && why.length > REASON_MAX) throw new Error(`reason too long (${REASON_MAX} max)`);
      if (!canMove(c.status, to)) throw new Error(`cannot move a lead from ${c.status} to ${to}`);
      if (NEEDS_REASON.has(to) && !why) throw new Error("a reason is required");
      const from = c.status;
      Object.assign(c, { status: to, status_reason: NEEDS_REASON.has(to) ? why : null, updated_at: new Date().toISOString() });
      db.leads.activity.push({ id: uuid(), company_id: c.id, actor: SALES_FEEDBACK.has(to) ? "sales" : "owner", action: "status", from_status: from, to_status: to, reason: why, created_at: new Date().toISOString() });
      return { ok: true, from, to };
    },
    async leadAddNote(companyId, note, actor = "owner") {
      await wait(250);
      const v = String(note || "").trim();
      if (!["owner", "sales"].includes(actor)) throw new Error("bad actor");
      if (v.length < 2 || v.length > NOTE_MAX) throw new Error(`note must be 2 to ${NOTE_MAX} characters`);
      if (!db.leads.companies.some((x) => x.id === companyId)) throw new Error("lead not found");
      db.leads.activity.push({ id: uuid(), company_id: companyId, actor, action: "note", from_status: null, to_status: null, reason: v, created_at: new Date().toISOString() });
      return { ok: true };
    },
    async leadDelete(companyId, contactId = null, reason = "owner_request") {
      await wait(350);
      if (!["owner_request", "subject_request"].includes(reason)) throw new Error("bad reason");
      const L = db.leads;
      if (!L.companies.some((x) => x.id === companyId)) throw new Error("lead not found");
      if (contactId) {
        const n = L.contacts.length;
        L.contacts = L.contacts.filter((x) => !(x.id === contactId && x.company_id === companyId));
        if (L.contacts.length === n) throw new Error("contact not found");
        L.activity.push({ id: uuid(), company_id: companyId, actor: "owner", action: "contact_deleted", from_status: null, to_status: null, reason, created_at: new Date().toISOString() });
      } else {
        L.companies = L.companies.filter((x) => x.id !== companyId);
        L.contacts = L.contacts.filter((x) => x.company_id !== companyId);
        L.evidence = L.evidence.filter((x) => x.company_id !== companyId);
        L.activity = L.activity.filter((x) => x.company_id !== companyId);
      }
      return { ok: true };
    },

    /* ---- Website (demo): the same rules as site_issue_set, in memory. ?site=none shows the state before the first
       daily check (no runs, no reports, no issues). Everything is made up (example.com). ---- */
    /* ---- Studio v8 (made-up numbers on the site's real page list). ?v8=off shows the "not switched on yet" state. ---- */
    async fetchStudio() {
      await wait(260);
      const S = siteMode === "none" ? { runs: [], issues: [], metrics: [] } : db.site;
      const part = (rows) => ({ rows: clone(rows), off: false, failed: false });
      const off = new URLSearchParams(window.location.search).get("v8") === "off" || sessionStorage.getItem("dhiti.demo.v8") === "off";
      const extra = (rows) => (off ? { rows: [], off: true, failed: false } : part(rows));
      return {
        metrics: siteMode === "none" ? [] : clone([...S.metrics.filter((m) => ["gsc", "ga4"].includes(m.source) && !m.dimension), ...studio.metrics]), metricsFailed: false,
        siteRuns: part(S.runs), issues: part(S.issues.filter((i) => ["open", "fix_requested"].includes(i.status))),
        leads: part(db.leads.companies.map(({ id, name, status, score, created_at, updated_at }) => ({ id, name, status, score, created_at, updated_at }))),
        packs: extra(studio.packs), packEvents: extra(studio.events), tests: extra(studio.tests), followups: extra(studio.followups),
      };
    },
    async channelPostAct(id, action, { sha = null, value = null } = {}) {
      await wait(260);
      const p = studio.packs.find((x) => x.id === id);
      if (!p) throw new Error("post not found");
      const v = String(value || "").trim();
      const from = p.status;
      const need = (ok, msg) => { if (!ok) throw new Error(msg); };
      if (p.claim_key) need(["posted", "not_posted"].includes(action), "the last posting try gave no answer. Look at the channel first, then say if it went out");
      if (action === "approve") { need(["pending_review", "changes_requested"].includes(from), `cannot approve a post that is ${from}`); need(sha === p.content_sha256, "the text changed since you opened it, read it again"); Object.assign(p, { status: "approved", approved_sha256: p.content_sha256, approved_at: new Date().toISOString(), note: null }); }
      else if (action === "undo") { need(["approved", "failed"].includes(from), "nothing to undo"); Object.assign(p, { status: "pending_review", approved_sha256: null, approved_at: null, scheduled_for: null }); }
      else if (action === "changes") { need(["pending_review", "changes_requested"].includes(from), "undo the approval first"); need(v, "say what to change"); Object.assign(p, { status: "changes_requested", note: v }); }
      else if (action === "schedule") { need(from === "approved", "approve it first"); need(v >= todayIST(), "pick today or a later day"); p.scheduled_for = v; }
      else if (action === "posted") { if (from === "posted" && p.posted_url === v) return clone(p); need(["approved", "failed"].includes(from), "approve it first"); need(!linkProblem(p.channel, v), linkProblem(p.channel, v)); Object.assign(p, { status: "posted", posted_url: v, posted_at: new Date().toISOString(), claim_key: null }); }
      else if (action === "fix_link") { need(from === "posted", "it is not posted yet"); need(!linkProblem(p.channel, v), linkProblem(p.channel, v)); p.posted_url = v; }
      else if (action === "not_posted") { need(p.claim_key, "there is no open posting try"); Object.assign(p, { status: "failed", claim_key: null, last_error: "A person looked: it did not go out" }); }
      else if (action === "cancel") { need(from !== "posted", "it is already posted"); p.status = "cancelled"; }
      else throw new Error("unknown action");
      p.updated_at = new Date().toISOString();
      studio.events.unshift({ id: studio.events.length + 1, post_id: id, action, from_status: from, to_status: p.status, note: v || null, created_at: p.updated_at });
      return clone(p);
    },
    async growthTestSet(t) {
      await wait(220);
      if (["worked", "no_change"].includes(t.status) && !String(t.result || "").trim()) throw new Error("write what the numbers showed");
      let row = studio.tests.find((x) => x.key === t.key);
      if (row && t.status === "running") Object.assign(row, { title: t.title, evidence: t.evidence || "", measure: t.measure || "", result: null });
      if (!row) { row = { key: t.key, title: t.title, evidence: t.evidence || "", measure: t.measure || "", result: null, review_on: null, created_at: new Date().toISOString() }; studio.tests.unshift(row); }
      Object.assign(row, { status: t.status, result: t.result || row.result, review_on: t.review_on || row.review_on, updated_at: new Date().toISOString() });
      return clone(row);
    },
    async leadFollowupSet(companyId, { owner = "", next_step = "", due_on = null }) {
      await wait(220);
      if (!next_step.trim() && due_on) throw new Error("write the next step");
      let row = studio.followups.find((x) => x.company_id === companyId);
      if (!row) { row = { company_id: companyId }; studio.followups.push(row); }
      Object.assign(row, { owner: owner.trim(), next_step: next_step.trim(), due_on, updated_at: new Date().toISOString() });
      db.leads.activity.push({ id: uuid(), company_id: companyId, actor: "owner", action: "followup", from_status: null, to_status: null, reason: next_step.trim() ? `${next_step.trim()}${due_on ? ` (by ${due_on})` : ""}` : "Follow-up cleared", created_at: new Date().toISOString() });
      return clone(row);
    },

    async fetchSite() {
      await wait(300);
      const S = siteMode === "none" ? { runs: [], issues: [], reports: [], metrics: [] } : db.site;
      return clone({ runs: S.runs, issues: S.issues, reports: S.reports, reportsFailed: false, metrics: S.metrics, metricsFailed: false });
    },
    /** site-live (demo): ?site=data answers with made-up live numbers; ga4off and none say "not connected". */
    async siteLive() {
      const mode = liveMode || (siteMode === "data" ? "ok" : "not_connected");
      await wait(mode === "slow" ? 4000 : 450);
      const base = { fetched_at: new Date().toISOString(), cached: false, realtime: null, today: null };
      if (mode === "unavailable") throw Object.assign(new Error("Live analytics is not switched on yet on the server."), { code: "UNAVAILABLE", status: 404 });
      if (mode === "not_connected") return { ...base, status: "not_connected", detail: "The GA4_PROPERTY_ID secret is not set in Supabase yet." };
      // down: the first request fails (as a network blip would) and later ones answer; the card keeps trying every minute.
      if (mode === "down" && liveDownCalls++ === 0) throw Object.assign(new Error("Couldn't reach the live numbers. Check your connection and try again."), { code: "NETWORK" });
      if (mode === "error") return { ...base, status: "error", detail: "Google said no (403): the service account is not a Viewer on this Google Analytics property yet. Add it in GA4, Admin, Property access management." };
      const days = db.site.metrics.filter((m) => m.source === "ga4" && m.metric === "sessions" && m.dimension === "").sort((a, b) => b.day.localeCompare(a.day)).slice(0, 7);
      const avg = days.length ? days.reduce((t, r) => t + r.value, 0) / days.length : 60;
      const out = demoLive(avg);
      // partial: Google answered for today but not for the live calls (the function still says ok, with the reason).
      if (mode === "partial") return { ...out, realtime: null, detail: "Live visitors could not be read: Google took too long to answer (sample for the demo, made up)." };
      return out;
    },
    async siteIssueSet(issueId, status, note = null) {
      await wait(280);
      const x = db.site.issues.find((r) => r.id === issueId);
      const v = String(note ?? "").trim() || null;
      if (!["fix_requested", "ignored", "open"].includes(status)) throw new Error("status must be fix_requested, ignored or open");
      if (v && v.length > ISSUE_NOTE_MAX) throw new Error(`note too long (${ISSUE_NOTE_MAX} max)`);
      if (!x) throw new Error("issue not found");
      if (x.status === "fixed") throw new Error("this issue is already fixed");
      if (status === "ignored" && !v) throw new Error("a reason is required");
      const from = x.status;
      Object.assign(x, { status, owner_note: v ?? x.owner_note });
      return { ok: true, from, to: status };
    },
    /* ---- Market (demo): the same rules as competitor_set_status and opportunity_act, in memory. Everything is
       fictional (example.com / .org / .net). ---- */
    async fetchMarket() {
      await wait(300);
      const M = db.market;
      const since = new Date(Date.now() - 45 * DAY).toISOString();
      return clone({
        briefs: [...M.briefs].sort((a, b) => b.week_start.localeCompare(a.week_start)),
        items: M.items,
        opportunities: [...M.opportunities].sort((a, b) => b.created_at.localeCompare(a.created_at)),
        competitors: M.competitors,
        // the same columns the team may read on competitor_pages (never last_text / last_hash)
        pages: M.pages.map(({ id, competitor_id, url, label, last_checked, last_changed, last_error }) => ({ id, competitor_id, url, label, last_checked, last_changed, last_error })),
        changes: M.changes.filter((c) => c.detected_at >= since).sort((a, b) => b.detected_at.localeCompare(a.detected_at)),
        reviews: [...M.reviews].sort((a, b) => b.month.localeCompare(a.month)),
        reviewsFailed: false,
      });
    },
    async competitorSetStatus(compId, status, note = null) {
      await wait(280);
      const v = String(note ?? "").trim() || null;
      if (!["confirmed", "rejected", "proposed"].includes(status)) throw new Error("status must be confirmed, rejected or proposed");
      if (v && v.length > MARKET_NOTE_MAX) throw new Error(`note too long (${MARKET_NOTE_MAX} max)`);
      const c = db.market.competitors.find((x) => x.id === compId);
      if (!c) throw new Error("competitor not found");
      if (status === "confirmed" && db.market.competitors.filter((x) => x.status === "confirmed" && x.id !== compId).length >= COMPETITOR_MAX) {
        throw new Error("at most 8 competitors can be watched");
      }
      const from = c.status;
      Object.assign(c, { status, owner_note: v ?? c.owner_note, updated_at: new Date().toISOString() });
      return { ok: true, from, to: status };
    },
    async opportunityAct(oppId, action, note = null) {
      await wait(280);
      const v = String(note ?? "").trim() || null;
      if (v && v.length > MARKET_NOTE_MAX) throw new Error(`note too long (${MARKET_NOTE_MAX} max)`);
      const o = db.market.opportunities.find((x) => x.id === oppId);
      if (!o) throw new Error("opportunity not found");
      const to = { queue: "queued", dismiss: "dismissed", reopen: "new" }[action];
      if (!to) throw new Error("action must be queue, dismiss or reopen");
      if (o.status === "used") throw new Error("already used");
      if (action === "queue" && o.status !== "new") throw new Error("only a new opportunity can be queued");
      if (action === "dismiss" && !v) throw new Error("a reason is required");
      if (action === "reopen" && !["dismissed", "queued"].includes(o.status)) throw new Error("nothing to reopen");
      const from = o.status;
      Object.assign(o, { status: to, owner_note: v ?? o.owner_note, updated_at: new Date().toISOString() });
      return { ok: true, from, to };
    },

    /* ---- Reports (demo): digests are read only; digest_numbers is counted from the demo rows. ---- */
    async fetchReports(kind = "weekly") {
      await wait(260);
      return clone(db.digests.filter((d) => d.kind === kind).sort((a, b) => b.period_start.localeCompare(a.period_start)));
    },
    async fetchDigestNumbers(start, end) {
      await wait(220);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(start)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(end))) throw new Error("dates must be YYYY-MM-DD");
      return clone(digestNumbers(start, end));
    },
    async fetchResults(month) {
      await wait(240);
      if (!/^\d{4}-\d{2}-01$/.test(String(month))) throw new Error("month must be YYYY-MM-01");
      if (month > `${todayIST().slice(0, 7)}-01`) throw new Error("that month has not started yet");
      return clone(resultsMonth(month));
    },

    async fetchTeam() {
      await wait(260);
      const none = siteMode === "none";
      const L = db.leads;
      const M = db.market;
      const part = (rows) => ({ rows: clone(rows), failed: false });
      return {
        companies: part(L.companies.map(({ id, name, status, created_at }) => ({ id, name, status, created_at }))),
        leadActivity: part([...L.activity].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 60).map(({ reason, ...a }) => a)), // eslint-disable-line no-unused-vars
        siteRuns: part(none ? [] : db.site.runs),
        siteIssues: part(none ? [] : db.site.issues),
        purges: part(db.purges),
        competitors: part(M.competitors.map(({ id, name, status, created_at, updated_at }) => ({ id, name, status, created_at, updated_at }))),
        opportunities: part([...M.opportunities].sort((a, b) => b.created_at.localeCompare(a.created_at)).map(({ id, kind, title, status, created_at, updated_at }) => ({ id, kind, title, status, created_at, updated_at }))),
        marketBriefs: part([...M.briefs].sort((a, b) => b.week_start.localeCompare(a.week_start)).map(({ summary, ...b }) => b)), // eslint-disable-line no-unused-vars
        digests: part([...db.digests].sort((a, b) => b.created_at.localeCompare(a.created_at)).map(({ id, kind, period_start, period_end, created_at }) => ({ id, kind, period_start, period_end, created_at }))),
      };
    },

    async setLinkedinPaused(paused) { await wait(200); li = { ...li, paused }; saveLi(li); return clone(li); },

    async linkedin(route, { body } = {}) {
      await wait(route === "status" ? 380 : 700);
      const emitLi = () => { saveLi(li); emit("linkedin_connection", "UPDATE", li); };
      switch (route) {
        case "status": return statusOf(li, db.socialPosts);
        case "save_app": {
          if (!/^[A-Za-z0-9_-]{6,64}$/.test(body?.client_id || "")) throw liError("That Client ID doesn't look right.", "BAD_REQUEST", 400);
          if (!/^[\x21-\x7E]{8,256}$/.test(body?.client_secret || "")) throw liError("That Client Secret doesn't look right.", "BAD_REQUEST", 400);
          const changed = body.client_id !== li.client_id;
          li = changed ? { ...BLANK, status: "app_saved", client_id: body.client_id, app_saved_at: new Date().toISOString() } : { ...li, app_saved_at: new Date().toISOString(), status: li.status === "not_configured" ? "app_saved" : li.status };
          emitLi();
          return { client_id: li.client_id, secret_saved: true, redirect_uri: statusOf(li, []).redirect_uri, status: li.status };
        }
        case "oauth/start": {
          if (!li.client_id) throw liError("Paste your keys first.", "APP_NOT_SAVED");
          // Demo: pretend LinkedIn said yes, then come back the way the real callback does.
          li = connected({ client_id: li.client_id, app_saved_at: li.app_saved_at, connected_at: new Date().toISOString(), last_checked_at: new Date().toISOString() });
          saveLi(li);
          return { authorize_url: `${window.location.origin}/settings?linkedin=connected`, expires_at: iso(10 * 60e3) };
        }
        case "select_org": {
          const pick = (li.org_candidates || []).find((o) => o.org_urn === body?.org_urn);
          if (li.status !== "choose_org" || !pick) throw liError("Pick one of the pages in the list.", "BAD_REQUEST", 400);
          li = connected({ client_id: li.client_id, app_saved_at: li.app_saved_at, org_urn: pick.org_urn, org_name: pick.org_name, org_logo_url: pick.org_urn === ORG.org_urn ? ORG.org_logo_url : null, connected_at: new Date().toISOString() });
          emitLi();
          return statusOf(li, db.socialPosts);
        }
        case "disconnect": {
          li = body?.forget_app ? { ...BLANK } : { ...BLANK, status: "app_saved", client_id: li.client_id, app_saved_at: li.app_saved_at, paused: li.paused };
          emitLi();
          return { status: li.status };
        }
        case "publish_now": {
          const p = db.socialPosts.find((r) => r.id === body?.social_post_id);
          if (!p || p.status !== "approved") throw liError("Approve the post first.", "NOT_APPROVED");
          const blog = db.items.find((x) => x.id === p.blog_item_id);
          if (blog?.status !== "published") throw liError("The blog is not live yet.", "BLOG_NOT_LIVE");
          Object.assign(p, touch({ status: "publishing", stage: "media_uploading" }));
          emit("social_posts", "UPDATE", p);
          setTimeout(() => { Object.assign(p, touch({ status: "published", stage: "post_created", comment_status: "posted", published_at: new Date().toISOString(), post_urn: "urn:li:share:7264000000000000000", post_url: "https://www.linkedin.com/feed/update/urn:li:share:7264000000000000000/" })); emit("social_posts", "UPDATE", p); }, 2500);
          return { id: p.id, status: p.status, stage: p.stage, comment_status: p.comment_status, post_url: p.post_url, last_error: null };
        }
        case "retry_comment": {
          const p = db.socialPosts.find((r) => r.id === body?.social_post_id);
          if (!p || p.status !== "published" || p.comment_status !== "failed") throw liError("The comment can't be sent again right now.", "COMMENT_NOT_RETRYABLE");
          Object.assign(p, touch({ comment_status: "requested", comment_attempts: 0, last_error: null }));
          emit("social_posts", "UPDATE", p);
          setTimeout(() => { Object.assign(p, touch({ comment_status: "posted" })); emit("social_posts", "UPDATE", p); }, 2200);
          return { id: p.id, status: p.status, stage: p.stage, comment_status: p.comment_status, post_url: p.post_url, last_error: null };
        }
        default: throw liError("Unknown route", "NOT_FOUND", 404);
      }
    },

    async signUrls(paths) {
      await wait(60);
      return paths.map((p) => ({
        path: p,
        signedUrl: p.startsWith("data:") ? p : blobUrls.get(p) || (p.startsWith("demo/") ? `/demo-media/${p.slice(5)}` : `/demo-media/${p.split("/").pop()}`),
      }));
    },

    async uploadLibraryFile(file, { onProgress, signal } = {}) {
      // Simulated progress over ~1.2 s.
      for (let i = 1; i <= 12; i++) {
        if (signal?.aborted) throw Object.assign(new Error("Upload cancelled"), { name: "AbortError" });
        await wait(100);
        onProgress?.(i / 12);
      }
      const path = `library/${uuid()}/${file.name}`;
      blobUrls.set(path, URL.createObjectURL(file));
      return path;
    },
    async removeLibraryFile(path) { blobUrls.delete(path); },
    async insertLibrary(row) {
      await wait(150);
      const full = { id: uuid(), used_count: 0, created_at: new Date().toISOString(), notes: "", tags: [], ...row };
      db.library.unshift(full);
      return clone(full);
    },
    async updateLibrary(id, patch) {
      await wait(200);
      const r = db.library.find((x) => x.id === id);
      Object.assign(r, patch);
      return clone(r);
    },
    async deleteLibrary(row) {
      await wait(250);
      db.library = db.library.filter((r) => r.id !== row.id);
    },

    subscribe(cb, onStatus) {
      listeners.add(cb);
      setTimeout(() => onStatus?.(true), 600);
      return () => listeners.delete(cb);
    },
  };
}
