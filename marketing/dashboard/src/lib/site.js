// Website (v6.5, Module 2 "Website & SEO weekly report"; UI-SPEC "V6.5 Website page"). Words, the issue flow and
// defensive readers for the weekly report. Pure helpers, no data.
//
// Tables (supabase/migrations/v6_2_site_report.sql): site_runs, metrics_daily, site_issues, site_reports. Every
// number shown is MEASURED (from metrics_daily / the report), or UNAVAILABLE with the reason. Nothing is estimated
// here and nothing on the website changes from the dashboard: "Ask for a fix" only sets the issue to fix_requested;
// the daily session then opens a pull request for the owner to approve.
//
// site_reports.data is written by a collector that is still being built, so its shape is read loosely. The shape
// this page understands best (any field may be missing; unknown fields are ignored):
//   {
//     week_start: "YYYY-MM-DD", summary: "one line" | null, nothing_material: true | false,
//     headline: { gsc_clicks: { value, prev, kind: "measured" | "unavailable", note }, ... }   (or an array of
//               { key, label, value, prev, kind } , or { gsc: { clicks: ... } })
//     issues: { open, high, medium, low, new, fixed },
//     top_issues: [{ check_key, url, severity, what_to_do }],
//     psi: { mobile: { performance, accessibility, best_practices, seo, lcp_ms, cls }, desktop: { ... } },
//     cannot_measure: ["..."] | [{ what, why }]
//   }
import { formatDate, dateOnly, addDays, todayIST, weekRange } from "./format.js";

export const SOURCES = [
  { key: "gsc", label: "Google Search Console", short: "Search Console", what: "Clicks, times shown and position in Google search", access: true },
  { key: "ga4", label: "Google Analytics (GA4)", short: "Google Analytics", what: "Visits, visitors and key events on the site", access: true },
  { key: "psi", label: "PageSpeed", short: "PageSpeed", what: "Speed and quality scores for phone and computer", access: false },
  { key: "crawl", label: "Site check", short: "Site check", what: "Broken links, titles, descriptions, sitemap and robots", access: false },
  { key: "uptime", label: "Uptime", short: "Uptime", what: "Whether the site answers, and how fast", access: false },
];
export const SOURCE_BY_KEY = Object.fromEntries(SOURCES.map((s) => [s.key, s]));

/** {status:'ok'|'not_connected'|'error'|'unknown', detail} for one source of a run's `sources` jsonb. */
export function sourceState(run, key) {
  const raw = run?.sources && typeof run.sources === "object" ? run.sources[key] : null;
  if (!raw) return { status: "unknown", detail: "" };
  const s = typeof raw === "string" ? raw : raw.status;
  const status = s === "ok" || s === "connected" ? "ok" : s === "not_connected" ? "not_connected" : s === "error" || s === "failed" ? "error" : "unknown";
  return { status, detail: typeof raw === "object" && raw.detail ? String(raw.detail) : "" };
}
export const SOURCE_STATUS = {
  ok: { label: "Connected", tone: "ok" },
  not_connected: { label: "Not connected", tone: "warn" },
  error: { label: "Error", tone: "danger" },
  unknown: { label: "Not checked yet", tone: "neutral" },
};
export const connectedCount = (run) => SOURCES.filter((s) => sourceState(run, s.key).status === "ok").length;

/* ------------------------------------------------------------------ issues */
export const ISSUE_TABS = [
  { value: "open", label: "Open" },
  { value: "fix_requested", label: "Fix requested" },
  { value: "ignored", label: "Ignored" },
  { value: "fixed", label: "Fixed" },
];
export const SEVERITIES = [
  { key: "high", label: "High", tone: "danger" },
  { key: "medium", label: "Medium", tone: "warn" },
  { key: "low", label: "Low", tone: "neutral" },
];
/** Moves the owner can make (site_issue_set). Fixed is set only by the collector when the check passes again. */
export const ISSUE_MOVES = { open: ["fix_requested", "ignored"], fix_requested: ["open"], ignored: ["open"], fixed: [] };
export const canSetIssue = (from, to) => (ISSUE_MOVES[from] || []).includes(to);
export const ISSUE_NOTE_MAX = 500;
export const FIX_WORDS = "Studio will prepare the change on a separate branch and open a pull request for you to approve. Nothing changes on the live site until you approve it.";

/**
 * Plain-English title and what to do for each check. Unknown keys fall back to the key in words. The keys are the
 * collector's (marketing/engine/src/site); several spellings are listed so a renamed check still reads well.
 */
const CHECKS = [
  [["broken_link", "broken_links", "link_broken", "link_404", "internal_link_broken", "external_link_broken"], "A link is broken", "Point the link to a page that exists, or remove it."],
  [["page_404", "not_found", "http_404", "status_404", "page_not_found"], "The page is not found (404)", "Bring the page back, or redirect its address to the closest page."],
  [["page_error", "http_error", "http_5xx", "status_5xx", "server_error", "page_5xx"], "The page shows a server error", "Check the page on the live site. If it keeps failing, it needs a code fix."],
  [["http_4xx", "status_4xx", "client_error"], "The page can't be opened", "Check the address. Bring the page back or redirect it."],
  [["redirect_chain", "redirect_loop", "too_many_redirects"], "The page goes through several redirects", "Point links straight at the final address."],
  [["missing_title", "title_missing", "no_title"], "The page has no title", "Add a short title that says what the page is about."],
  [["title_too_long", "long_title"], "The page title is too long", "Keep the title under about 60 characters so Google shows all of it."],
  [["title_too_short", "short_title"], "The page title is too short", "Make the title say clearly what the page is about."],
  [["duplicate_title", "title_duplicate"], "Two pages have the same title", "Give each page its own title."],
  [["missing_meta_description", "meta_description_missing", "missing_description", "description_missing", "no_meta_description"], "The page has no description for Google", "Add one or two sentences that sum up the page."],
  [["description_too_long", "meta_description_too_long", "long_description"], "The Google description is too long", "Keep it under about 160 characters."],
  [["description_too_short", "meta_description_too_short", "short_description"], "The Google description is too short", "Write one or two full sentences about the page."],
  [["duplicate_description", "meta_description_duplicate", "duplicate_meta_description"], "Two pages have the same description", "Give each page its own description."],
  [["missing_h1", "h1_missing", "no_h1"], "The page has no main heading", "Add one main heading at the top of the page."],
  [["multiple_h1", "h1_multiple", "duplicate_h1"], "The page has more than one main heading", "Keep one main heading and make the others smaller headings."],
  [["missing_canonical", "canonical_missing", "no_canonical"], "The page doesn't say which address is the main one", "Add a canonical link to the page's own address."],
  [["canonical_mismatch", "canonical_wrong", "canonical_other", "bad_canonical", "canonical_points_elsewhere"], "The page points Google to a different address", "Check the canonical link. It should usually be the page's own address."],
  [["noindex", "page_noindex", "blocked_noindex"], "Google is told not to list this page", "Remove the noindex tag if the page should appear in search."],
  [["robots_blocked", "blocked_by_robots", "robots_disallow"], "robots.txt blocks this page", "Allow the page in robots.txt if it should appear in search."],
  [["robots_missing", "robots_txt_missing", "no_robots"], "robots.txt is missing", "Add a robots.txt file that points to the sitemap."],
  [["sitemap_missing", "no_sitemap", "sitemap_not_found"], "The sitemap is missing", "Add a sitemap so Google can find every page."],
  [["sitemap_error", "sitemap_invalid", "sitemap_broken"], "The sitemap has an error", "Fix the sitemap file so Google can read it."],
  [["sitemap_url_error", "sitemap_bad_url", "sitemap_404"], "The sitemap lists a page that doesn't work", "Remove the address from the sitemap, or bring the page back."],
  [["not_in_sitemap", "missing_from_sitemap", "orphan_page"], "The page is not in the sitemap", "Add the page to the sitemap."],
  [["missing_alt", "img_alt_missing", "image_alt_missing", "alt_missing", "images_without_alt"], "A picture has no description", "Add a short alt text that says what the picture shows."],
  [["missing_og", "og_missing", "og_image_missing", "missing_og_image", "social_preview_missing"], "No preview picture for social media", "Add an og:image so links show a picture when shared."],
  [["structured_data_error", "schema_error", "jsonld_error"], "The page's search data has an error", "Fix the structured data on the page."],
  [["mixed_content", "insecure_content"], "The page loads something over http", "Load every file over https."],
  [["lang_missing", "missing_lang", "html_lang_missing"], "The page doesn't say its language", "Add the language to the page."],
  [["slow_page", "psi_low_performance", "low_performance", "psi_performance", "poor_performance", "performance_low"], "The page is slow on phones", "Make pictures smaller and load fewer scripts."],
  [["lcp_slow", "slow_lcp", "lcp_poor", "psi_lcp"], "The main content shows up slowly", "Make the first big picture or heading load sooner."],
  [["cls_high", "layout_shift", "psi_cls", "cls_poor"], "The page jumps while it loads", "Give pictures and boxes a fixed size."],
  [["accessibility_low", "psi_accessibility", "low_accessibility"], "The page is hard to use for some people", "Fix the accessibility items PageSpeed lists for this page."],
  [["seo_low", "psi_seo", "low_seo"], "PageSpeed found search problems", "Fix the SEO items PageSpeed lists for this page."],
  [["site_down", "uptime_down", "down", "uptime_fail", "site_unreachable"], "The site did not answer", "Check the hosting status. The next check runs tomorrow."],
  [["slow_response", "uptime_slow", "response_slow"], "The site answers slowly", "Check the hosting and any slow pages."],
  [["ssl_expiring", "cert_expiring", "tls_expiring", "certificate_expiring"], "The security certificate runs out soon", "Renew the certificate (usually automatic with the host)."],
  [["ssl_error", "cert_invalid", "tls_error", "certificate_error"], "The security certificate has a problem", "Check the certificate with the host."],
];
const CHECK_MAP = new Map();
for (const [keys, title, todo] of CHECKS) for (const k of keys) CHECK_MAP.set(k, { title, todo });

/** "missing_canonical" -> "Missing canonical". */
export const humanize = (key = "") => {
  const s = String(key).replace(/[_-]+/g, " ").trim();
  return s ? s[0].toUpperCase() + s.slice(1) : "Something to check";
};
export function checkWords(key) {
  const k = String(key || "").toLowerCase();
  return CHECK_MAP.get(k) || { title: humanize(k), todo: "" };
}

/** "/blog/some-post/" for a full URL on the site; the whole string when it can't be read as a URL. */
export function pathOf(url) {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}` || "/";
  } catch { return String(url || ""); }
}

/* ------------------------------------------------------------------ weekly report (defensive readers) */
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

/** The headline tiles, in the order the owner asked for. `better`: which way is good (for the screen reader words). */
export const TILES = [
  { key: "gsc_clicks", label: "Search clicks", hint: "People who clicked the site in Google", source: "gsc", fmt: "int", aliases: ["gsc_clicks", "clicks", "search_clicks"] },
  { key: "gsc_impressions", label: "Shown in Google", hint: "Times the site appeared in search results", source: "gsc", fmt: "int", aliases: ["gsc_impressions", "impressions", "search_impressions"] },
  { key: "gsc_position", label: "Average position", hint: "Lower is better. 1 is the top result", source: "gsc", fmt: "pos", aliases: ["gsc_position", "position", "avg_position", "average_position", "gsc_avg_position"] },
  { key: "ga4_sessions", label: "Visits", hint: "Sessions in Google Analytics", source: "ga4", fmt: "int", aliases: ["ga4_sessions", "sessions", "visits"] },
  { key: "ga4_users", label: "Visitors", hint: "Users in Google Analytics", source: "ga4", fmt: "int", aliases: ["ga4_total_users", "ga4_users", "total_users", "users", "visitors"] },
  { key: "ga4_key_events", label: "Key events", hint: "For example a contact form sent", source: "ga4", fmt: "int", aliases: ["ga4_key_events", "key_events", "conversions", "ga4_conversions"] },
  { key: "psi_mobile_performance", label: "Phone speed score", hint: "PageSpeed, out of 100", source: "psi", fmt: "score", aliases: ["psi_mobile_performance", "mobile_performance", "psi_performance_mobile", "performance_mobile", "psi_mobile_performance_score", "mobile_performance_score"] },
  { key: "uptime", label: "Uptime", hint: "Share of checks the site answered", source: "uptime", fmt: "pct", aliases: ["uptime", "uptime_pct", "uptime_percent", "uptime_up", "up_pct"] },
];
const ALIAS = new Map();
for (const t of TILES) for (const a of t.aliases) ALIAS.set(a, t.key);

const UNAVAILABLE_KINDS = new Set(["unavailable", "not_connected", "not connected", "not_measured", "not measured", "missing", "error", "none"]);
function kindOf(raw, value) {
  const k = String(raw?.kind ?? raw?.label_kind ?? raw?.status ?? "").toLowerCase().trim();
  if (value == null || UNAVAILABLE_KINDS.has(k)) return "unavailable";
  if (k === "estimate" || k === "estimated") return "estimate";
  return "measured";
}

/** One headline item in a common form, or null. */
function normItem(key, raw, label) {
  if (raw == null) return { key, label, value: null, kind: "unavailable", raw };
  if (typeof raw === "number" || typeof raw === "string") {
    const value = num(raw);
    return { key, label, value, kind: value == null ? "unavailable" : "measured" };
  }
  if (!isObj(raw)) return null;
  const value = num(raw.value ?? raw.current ?? raw.this_week ?? raw.now);
  const prev = num(raw.prev ?? raw.previous ?? raw.last_week ?? raw.before);
  const prevKind = String(raw.prev_kind ?? raw.previous_kind ?? "").toLowerCase();
  return {
    key, label: raw.label || raw.name || label, value, kind: kindOf(raw, value),
    prev: prevKind && UNAVAILABLE_KINDS.has(prevKind) ? null : prev,
    change: num(raw.change_pct ?? raw.wow_pct ?? raw.change_percent ?? raw.pct_change),
    unit: typeof raw.unit === "string" ? raw.unit : "", note: typeof raw.note === "string" ? raw.note : typeof raw.reason === "string" ? raw.reason : "",
  };
}

const VALUE_KEYS = ["value", "current", "this_week", "now", "kind", "prev", "previous"];
/** Every headline item of a report as [{key, label, value, prev, change, kind, unit, note}]. */
export function headlineItems(data) {
  if (!isObj(data)) return [];
  const src = data.headline ?? data.headlines ?? data.numbers ?? data.metrics ?? data.kpis;
  const out = [];
  if (Array.isArray(src)) {
    for (const it of src) {
      if (!isObj(it)) continue;
      const key = slug(it.key ?? it.metric ?? it.id ?? it.name ?? it.label);
      if (!key) continue;
      const n = normItem(key, it, it.label || it.name || humanize(key));
      if (n) out.push(n);
    }
  } else if (isObj(src)) {
    for (const [k, v] of Object.entries(src)) {
      // { gsc: { clicks: 12, impressions: {...} } } -> gsc_clicks, gsc_impressions
      if (isObj(v) && !VALUE_KEYS.some((x) => x in v)) {
        for (const [k2, v2] of Object.entries(v)) {
          const n = normItem(slug(`${k}_${k2}`), v2, humanize(`${k} ${k2}`));
          if (n) out.push(n);
        }
        continue;
      }
      const n = normItem(slug(k), v, humanize(k));
      if (n) out.push(n);
    }
  }
  return out;
}

/** Score values may be stored as 0..1 (PageSpeed API) or 0..100. */
export const score100 = (v) => (v == null ? null : v <= 1 ? Math.round(v * 100) : Math.round(v));

/** {tiles: [{...tile, item|null}], other: [items that are not tiles]} for a report (and the week before, for change). */
export function reportTiles(data, prevData) {
  const items = headlineItems(data);
  const prevItems = headlineItems(prevData);
  const byTile = new Map();
  const other = [];
  for (const it of items) {
    const t = ALIAS.get(it.key);
    if (t && !byTile.has(t)) byTile.set(t, it);
    else if (!t) other.push(it);
  }
  const prevByTile = new Map();
  for (const it of prevItems) { const t = ALIAS.get(it.key); if (t && !prevByTile.has(t)) prevByTile.set(t, it); }
  const tiles = TILES.map((t) => {
    const it = byTile.get(t.key) || null;
    if (!it) return { ...t, item: null };
    let value = it.value;
    if (t.fmt === "score" && value != null) value = score100(value);
    let prev = it.prev ?? null;
    const p = prevByTile.get(t.key);
    if (prev == null && p && p.kind === "measured") prev = p.value;
    if (t.fmt === "score" && prev != null) prev = score100(prev);
    // Week-on-week only when both weeks are measured numbers.
    const both = it.kind === "measured" && value != null && prev != null;
    return { ...t, item: { ...it, value, prev: both ? prev : null } };
  });
  return { tiles, other };
}

export function formatValue(v, fmt, unit = "") {
  if (v == null) return "–";
  if (fmt === "pos") return v.toLocaleString("en-IN", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  if (fmt === "pct") return `${v.toLocaleString("en-IN", { maximumFractionDigits: v >= 99 && v < 100 ? 2 : 1 })}%`;
  if (fmt === "score") return String(Math.round(v));
  const s = Math.abs(v) >= 100 || Number.isInteger(v) ? Math.round(v).toLocaleString("en-IN") : v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return unit && unit !== "count" ? `${s} ${unit}` : s;
}

/** {dir:'up'|'down'|'same', text:'12%'|'0.4'} or null. Position and scores change in points, counts in percent. */
export function changeOf(tile) {
  const it = tile.item;
  if (!it || it.prev == null || it.value == null) return null;
  const d = it.value - it.prev;
  const dir = Math.abs(d) < 1e-9 ? "same" : d > 0 ? "up" : "down";
  if (tile.fmt === "pos" || tile.fmt === "score" || tile.fmt === "pct") {
    const text = Math.abs(d).toLocaleString("en-IN", { maximumFractionDigits: 1 });
    return { dir, text: `${text} ${tile.fmt === "pos" ? "" : "points"}`.trim() };
  }
  if (!it.prev) return { dir, text: dir === "same" ? "0%" : "new" };
  return { dir, text: `${Math.round((Math.abs(d) / Math.abs(it.prev)) * 100)}%` };
}

/** One line summary, or null with nothingMaterial. */
export function reportSummary(data) {
  if (!isObj(data)) return { text: null, nothing: false };
  const text = [data.summary, data.one_line, data.summary_line].find((x) => typeof x === "string" && x.trim());
  const nothing = data.nothing_material === true || (typeof text === "string" && /^nothing material/i.test(text.trim()));
  return { text: text ? text.trim() : null, nothing };
}

/** "What we cannot measure yet" items from the report: [{what, why}]. */
export function cannotMeasure(data) {
  if (!isObj(data)) return [];
  const src = data.cannot_measure ?? data.unmeasured ?? data.what_we_cannot_measure ?? data.not_measured ?? data.cannot_measure_yet;
  if (!Array.isArray(src)) return [];
  return src.map((x) => (typeof x === "string" ? { what: x, why: "" } : isObj(x) ? { what: String(x.what ?? x.item ?? x.label ?? x.title ?? x.metric ?? ""), why: String(x.why ?? x.reason ?? x.detail ?? x.note ?? "") } : null))
    .filter((x) => x && x.what);
}

/** Issue counts from the report ({open, high, medium, low, new, fixed}, numbers only). */
export function reportIssueCounts(data) {
  const src = isObj(data) ? (isObj(data.issues) ? data.issues : isObj(data.issue_counts) ? data.issue_counts : null) : null;
  if (!src) return null;
  const out = {};
  for (const k of ["open", "high", "medium", "low", "new", "fixed", "fix_requested", "ignored"]) { const v = num(src[k]); if (v != null) out[k] = v; }
  return Object.keys(out).length ? out : null;
}

/** Top issues with "what to do": [{title, url, severity, todo}]. */
export function reportTopIssues(data) {
  if (!isObj(data)) return [];
  const src = data.top_issues ?? data.issues_top ?? data.top ?? (Array.isArray(data.issues) ? data.issues : null);
  if (!Array.isArray(src)) return [];
  return src.filter(isObj).slice(0, 10).map((x) => {
    const w = checkWords(x.check_key ?? x.check ?? x.key);
    return {
      title: x.title || w.title, url: typeof x.url === "string" ? x.url : "", severity: ["high", "medium", "low"].includes(x.severity) ? x.severity : null,
      todo: String(x.what_to_do ?? x.todo ?? x.action ?? x.fix ?? "") || w.todo, detail: typeof x.detail === "string" ? x.detail : "",
    };
  });
}

const PSI_SCORES = [["performance", "Speed"], ["accessibility", "Accessibility"], ["best_practices", "Best practices"], ["seo", "SEO"]];
/** PageSpeed summary rows: [{strategy:'Phone'|'Computer', scores:[{label, value}], lcp_ms, cls}] (MEASURED). */
export function reportPsi(data) {
  const src = isObj(data) ? (data.psi ?? data.pagespeed ?? data.page_speed) : null;
  if (!isObj(src)) return [];
  const out = [];
  for (const [k, label] of [["mobile", "Phone"], ["desktop", "Computer"]]) {
    const s = src[k];
    if (!isObj(s)) continue;
    const scores = PSI_SCORES.map(([m, l]) => ({ label: l, value: score100(num(isObj(s[m]) ? s[m].value : s[m])) })).filter((x) => x.value != null);
    const lcp = num(isObj(s.lcp_ms) ? s.lcp_ms.value : s.lcp_ms);
    const cls = num(isObj(s.cls) ? s.cls.value : s.cls);
    if (scores.length || lcp != null || cls != null) out.push({ strategy: label, scores, lcp_ms: lcp, cls, pages: num(s.pages ?? src.pages) });
  }
  return out;
}

export const weekLabel = (ws) => (ws ? `Week of ${weekRange(ws)}` : "");

/* ------------------------------------------------------------------ trends (metrics_daily) */
/** The last `n` days as YYYY-MM-DD (IST), oldest first. */
export function lastDays(n = 56, now = new Date()) {
  const today = todayIST(now);
  return Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));
}

/** Daily series of a site-total metric: [{day, value|null}]. */
export function dailySeries(rows, days, source, metric) {
  const m = new Map();
  for (const r of rows || []) if (r.source === source && r.metric === metric && (r.dimension ?? "") === "") m.set(String(r.day).slice(0, 10), Number(r.value));
  return days.map((day) => ({ day, value: m.has(day) ? m.get(day) : null }));
}

/** Daily PageSpeed score (0..100) for a strategy, averaged over the pages checked that day: [{day, value, pages}]. */
export function psiSeries(rows, days, metric, strategy = "mobile") {
  const m = new Map();
  for (const r of rows || []) {
    if (r.source !== "psi" || r.metric !== metric || !String(r.dimension || "").startsWith(`${strategy}:`)) continue;
    const d = String(r.day).slice(0, 10);
    const cur = m.get(d) || { sum: 0, n: 0 };
    cur.sum += score100(Number(r.value));
    cur.n += 1;
    m.set(d, cur);
  }
  return days.map((day) => { const c = m.get(day); return { day, value: c ? Math.round(c.sum / c.n) : null, pages: c?.n || 0 }; });
}

export const hasData = (series) => series.some((p) => p.value != null);
export const shortDay = (ymd) => formatDate(dateOnly(ymd), { day: "numeric", month: "short" });
