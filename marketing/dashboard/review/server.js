// Review copy only (npm run build:review). A made-up server inside the page, so the real release code can be looked at
// without an account: no network, no real key, no real record. Nothing here is part of a normal build.
// Every row comes from the demo data (src/demo), which is invented; the clock is stopped in early December, as in real
// life. Changes are refused. Two states: before the v8_0 database step (default) and after it.
import { buildFixtures } from "../src/demo/fixtures.js";
import { buildStudio } from "../src/demo/studio.js";

const HOST = "https://studio.invalid"; // a name that can never exist (RFC 2606)
const KEY = "sb-studio-auth-token";
const STATE = "review.after";
const OWNER = "owner@example.com";
const CODE = "123456";
const DAY = 864e5;
const keep = (k, v) => { try { v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { /* no storage */ } };
const kept = (k) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const after = kept(STATE) === "1";

/* ---------------------------------------------------------------- rows */
const shiftDay = (d, n) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
const shift = (rows, keys, n) => rows.map((r) => {
  const o = { ...r };
  for (const k of keys) if (o[k]) o[k] = o[k].length === 10 ? shiftDay(o[k], n) : new Date(Date.parse(o[k]) + n * DAY).toISOString();
  return o;
});
function tables() {
  const db = buildFixtures(); const studio = buildStudio(db);
  const LAST = "2026-12-06"; // the last day with data
  const back = Math.round((Date.parse(LAST) - Date.now()) / DAY);
  const all = [...db.site.metrics, ...studio.metrics.map((r) => ({ ...r, kind: "MEASURED" }))];
  const off = Math.round((Date.parse(LAST) - Date.parse(all.map((r) => r.day).sort().pop())) / DAY);
  const t = {
    settings: [{ id: 1, data: { ...db.settings, search_goal: { month: "2027-01", impressions: 15000, clicks: 600 } }, updated_at: new Date().toISOString() }],
    runs: shift(db.runs, ["started_at", "finished_at"], back).map((r) => ({ ...r, log: "sample log" })),
    research_briefs: shift(db.briefs, ["week_start", "created_at"], -28), topics: shift(db.topics, ["week_start", "planned_publish_date"], -28),
    content_items: db.items, assets: db.assets, jobs: db.jobs, library_assets: db.library, social_posts: db.socialPosts, linkedin_connection: [],
    lessons: db.lessons, playbook_proposals: db.proposals, scorecards: db.scorecards,
    companies: db.leads.companies, contacts: db.leads.contacts, lead_evidence: db.leads.evidence, leads_weekly: [], lead_activity: db.leads.activity,
    metrics_daily: all.map((r) => ({ ...r, day: shiftDay(r.day, off) })),
    site_runs: shift(db.site.runs, ["started_at", "finished_at"], back), site_issues: db.site.issues, site_reports: shift(db.site.reports, ["week_start", "created_at"], -28),
    storage_purges: db.purges, competitors: db.market.competitors, competitor_pages: db.market.pages,
    competitor_changes: shift(db.market.changes, ["detected_at"], back), market_items: shift(db.market.items, ["week_start", "created_at"], -28),
    market_briefs: shift(db.market.briefs, ["week_start", "created_at"], -28), opportunities: db.market.opportunities, competitor_reviews: db.market.reviews,
    digests: shift(db.digests, ["period_start", "period_end", "created_at"], -28),
  };
  if (after) Object.assign(t, { channel_posts: studio.packs, channel_post_events: studio.events, growth_tests: studio.tests, lead_followups: studio.followups });
  return t;
}
const rowsOf = tables();

/* ---------------------------------------------------------------- answers */
const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", email: OWNER, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const b64 = (o) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const session = () => {
  const exp = Math.floor(Date.now() / 1000) + 36000;
  return { access_token: `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: user.id, exp, role: "authenticated" })}.review`, token_type: "bearer", expires_in: 36000, expires_at: exp, refresh_token: "review", user };
};
const J = (status, body) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const missing = (what) => J(404, { code: "PGRST205", message: `Could not find ${what} in the schema cache`, details: null, hint: null });
const REFUSED = "This is a review copy. Nothing is saved here.";
const V8_RPC = ["channel_post_act", "growth_test_set", "lead_followup_set"];
const cmp = (a, b) => { const n = Number(a); const m = Number(b); return a !== "" && b !== "" && !Number.isNaN(n) && !Number.isNaN(m) ? n - m : String(a).localeCompare(String(b)); };
const noMonth = (x) => ({
  month: x, month_end: x, content: { tracking_from: "2026-10-01", blogs_published: 0 },
  google: { measured_from: null, measured_to: null, days_measured: 0, impressions: null, clicks: null, blog_clicks: null },
  visits: { measured_from: null, measured_to: null, days_measured: 0, sessions: null, users: null, engaged_sessions: null, key_events: null },
  leads: { tracking_from: null, found: 0, reviewed: 0, handed_to_sales: 0, accepted: 0, meeting_booked: 0, rejected: 0, dismissed: 0, still_new: 0 },
});

function query(name, u, method, accept) {
  if (!rowsOf[name]) return missing(`the table 'public.${name}'`);
  if (method !== "GET" && method !== "HEAD") return J(403, { code: "42501", message: REFUSED, details: null, hint: null });
  let rows = rowsOf[name].slice(); let order = []; let limit = 1000; let offset = 0;
  for (const [k, v] of u.searchParams) {
    if (k === "select" || k === "columns") continue;
    if (k === "order") { order = v.split(",").map((x) => x.split(".")); continue; }
    if (k === "limit") { limit = Math.min(1000, +v); continue; }
    if (k === "offset") { offset = +v; continue; }
    const i = v.indexOf("."); const op = v.slice(0, i); const a = v.slice(i + 1);
    if (op === "in") { const s = a.slice(1, -1).split(",").map((x) => x.replace(/^"|"$/g, "")); rows = rows.filter((r) => s.includes(String(r[k]))); }
    else if (op === "eq") rows = rows.filter((r) => String(r[k] ?? "") === a);
    else if (op === "neq") rows = rows.filter((r) => r[k] != null && String(r[k]) !== a);
    else if (op === "gte") rows = rows.filter((r) => r[k] != null && String(r[k]) >= a);
    else if (op === "like") { const re = new RegExp(`^${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".")}$`); rows = rows.filter((r) => re.test(r[k])); }
    else return J(400, { code: "REVIEW", message: `The review copy does not know the filter ${op}` });
  }
  rows.sort((x, y) => { for (const [c, d] of order) { const z = x[c] == null ? (y[c] == null ? 0 : 1) : y[c] == null ? -1 : cmp(x[c], y[c]); if (z) return d === "desc" ? -z : z; } return 0; });
  rows = rows.slice(offset, offset + limit);
  const cols = u.searchParams.get("select") || "*";
  if (cols !== "*") rows = rows.map((r) => Object.fromEntries(cols.split(",").map((c) => [c, r[c] ?? null])));
  if (/pgrst\.object/.test(accept)) return rows.length === 1 ? J(200, rows[0]) : J(406, { code: "PGRST116", message: "0 rows" });
  return J(200, rows);
}

function answer(u, method, body, accept) {
  const p = u.pathname; const b = () => { try { return JSON.parse(body || "{}"); } catch { return {}; } };
  if (p === "/auth/v1/otp") return b().email === OWNER ? J(200, {}) : J(403, { code: 403, msg: `Only ${OWNER} works in the review copy` });
  if (p === "/auth/v1/verify") return b().token === CODE ? J(200, session()) : J(403, { code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" });
  if (p === "/auth/v1/token") return u.searchParams.get("grant_type") === "refresh_token" ? J(200, session()) : J(400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
  if (p === "/auth/v1/user") return method === "GET" ? J(200, user) : J(403, { code: 403, msg: REFUSED });
  if (p.startsWith("/auth/v1/logout")) return J(204, null);
  if (p.startsWith("/rest/v1/rpc/")) {
    const fn = p.slice(13);
    if (fn === "is_allowlisted") return J(200, true); // only the made-up owner gets this far
    if (V8_RPC.includes(fn)) return after ? J(403, { code: "42501", message: REFUSED }) : missing(`the function public.${fn}`);
    if (fn === "storage_usage") return J(200, { bytes: 1e7, limit: 1e9, pct: 1 });
    if (fn === "digest_numbers") return J(200, { period: {}, measured: { blogs_published: 0 }, search_clicks: { label: "UNAVAILABLE", reason: "no data" }, website_sessions: { label: "UNAVAILABLE", reason: "no data" }, blogs: { label: "MEASURED", rows: [], leads_without_blog: 0 }, estimates: {}, rules: [] });
    if (fn === "results_month") { const m = b().p_month; return J(200, { current: noMonth(m), previous: noMonth(m), this_month: noMonth(m), last_month: noMonth(m), ...noMonth(m) }); }
    return missing(`the function public.${fn}`);
  }
  if (p.startsWith("/rest/v1/")) return query(p.slice(9), u, method, accept);
  if (p.startsWith("/storage/v1/object/sign")) return J(200, (b().paths || []).map((x) => ({ path: x, signedURL: `/object/sign/${x}?token=review`, error: null })));
  if (p.startsWith("/storage/v1/object/list")) return J(200, []);
  return J(404, { code: "NOT_FOUND", message: "Not part of the review copy" });
}

/* ---------------------------------------------------------------- nothing leaves the page */
const real = window.fetch.bind(window);
window.review = { calls: 0, refused: [], outside: [] };
window.fetch = async (input, init = {}) => {
  const q = new Request(input, init); const u = new URL(q.url);
  if (u.origin === HOST) {
    window.review.calls += 1;
    const body = q.method === "GET" || q.method === "HEAD" ? "" : await q.text();
    const r = answer(u, q.method, body, q.headers.get("accept") || "");
    if (r.status === 403) window.review.refused.push(`${q.method} ${u.pathname}`);
    return r;
  }
  if (u.origin === window.location.origin || u.protocol === "data:" || u.protocol === "blob:") return real(input, init);
  window.review.outside.push(u.origin);
  throw new TypeError("The review copy makes no outside call");
};
// Live updates: joined, and then silent.
window.WebSocket = class extends EventTarget {
  static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
  constructor(url) { super(); this.url = url; this.readyState = 0; this.bufferedAmount = 0; this.binaryType = "blob"; setTimeout(() => { this.readyState = 1; this.emit("open", new Event("open")); }); }
  emit(k, e) { this[`on${k}`]?.(e); this.dispatchEvent(e); }
  send(m) {
    let a; try { a = JSON.parse(m); } catch { return; }
    const arr = Array.isArray(a); const [jr, ref, topic, , pl] = arr ? a : [a.join_ref, a.ref, a.topic, a.event, a.payload];
    const payload = { status: "ok", response: { postgres_changes: (pl?.config?.postgres_changes || []).map((c, i) => ({ ...c, id: i + 1 })) } };
    setTimeout(() => this.emit("message", new MessageEvent("message", { data: JSON.stringify(arr ? [jr, ref, topic, "phx_reply", payload] : { join_ref: jr, ref, topic, event: "phx_reply", payload }) })));
  }
  close() { this.readyState = 3; this.emit("close", new CloseEvent("close", { code: 1000 })); }
};
// Pictures live in private storage or at the stock library; here a plain panel stands in for each.
const PANEL = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675"><rect width="1200" height="675" fill="#8a94a6"/><text x="600" y="350" font-family="sans-serif" font-size="44" fill="#fff" text-anchor="middle">Picture not in the review copy</text></svg>')}`;
const swap = (i) => { const s = i.getAttribute?.("src") || ""; if (/^https?:/.test(s) && new URL(s).origin !== window.location.origin) { i.src = PANEL; i.removeAttribute("srcset"); } };
// No password can be typed here, so a real one never is.
const noPassword = (i) => { i.disabled = true; i.placeholder = "Password: not in the review copy"; };
new MutationObserver((l) => l.forEach((m) => { if (m.type === "attributes") swap(m.target); else m.addedNodes.forEach((n) => { if (n.nodeType === 1) { if (n.tagName === "IMG") swap(n); n.querySelectorAll?.("img").forEach(swap); n.querySelectorAll?.("input[type=password]").forEach(noPassword); } }); }))
  .observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });

/* ---------------------------------------------------------------- start signed in, and say what this is */
try {
  if (kept("review.started") !== "1") { localStorage.setItem(KEY, JSON.stringify(session())); localStorage.setItem("dhiti.lastActive", String(Date.now())); keep("review.started", "1"); }
} catch { /* no storage: the sign-in page opens */ }

const bar = document.createElement("div");
bar.id = "review-bar";
bar.innerHTML = `<style>#review-bar{position:relative;z-index:1;display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;padding:8px 16px;background:#1f2430;color:#fff;font:14px/1.45 system-ui,sans-serif}
#review-bar button{min-height:36px;padding:0 12px;border:1px solid #ffffff66;border-radius:8px;background:none;color:#fff;font:inherit;cursor:pointer}#review-bar button[aria-pressed=true]{background:#fff;color:#1f2430}#review-bar button:focus-visible{outline:2px solid #fff;outline-offset:2px}</style>
<span><b>Review copy</b> ${__BUILD__}. Made-up data, nothing is saved. To try the sign-in: ${OWNER}, code ${CODE}.</span>
<span role="group" aria-label="Database step"><button type="button" data-s="0" aria-pressed="${!after}">Before the database step</button> <button type="button" data-s="1" aria-pressed="${after}">After it</button></span>`;
bar.addEventListener("click", (e) => { const s = e.target.closest?.("[data-s]")?.dataset.s; if (s) { keep(STATE, s); window.location.reload(); } });
document.body.prepend(bar);
