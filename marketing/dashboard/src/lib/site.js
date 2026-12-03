// Website (v6.5, Module 2 "Website & SEO weekly report"; UI-SPEC "V6.5 Website page"). Words, the issue flow and
// defensive readers for the weekly report. Pure helpers, no data.
//
// Tables (supabase/migrations/v6_2_site_report.sql): site_runs, metrics_daily, site_issues, site_reports. Every
// number shown is MEASURED (from metrics_daily / the report), or UNAVAILABLE with the reason. Nothing is estimated
// here and nothing on the website changes from the dashboard: "Ask for a fix" only sets the issue to fix_requested;
// the daily session then opens a pull request for the owner to approve.
//
// site_reports.data is written by the collector (marketing/engine/src/site/report.js, the source of truth). The shape
// read here (any field may be missing; unknown fields are ignored, older or looser shapes are still read):
//   {
//     week_start, week_end, summary: "one line" | "nothing material", nothing_material: bool, material: [],
//     headline: [{ key, label, source, unit: count|percent|position|score|boolean|ms, status: MEASURED|UNAVAILABLE,
//                  value, period: {start, end}, previous, change, change_pct, change_note, reason: "UNAVAILABLE: ..." }],
//     issues: { status, reason, open, high, medium, low, new, fixed },
//     top_issues: [{ check_key, url, severity, detail, what_to_do, new }],
//     psi: { status, reason, mobile: { pages, performance, accessibility, best_practices, seo, lcp_ms, cls }, desktop, by_page },
//     search: { status, reason, period, top_pages: [{ page, clicks, impressions, ctr_pct, position }], top_queries: [...] },
//     sources: { gsc: { status, detail }, ... }, cannot_measure: ["..."], thresholds
//   }
import { formatDate, dateOnly, addDays, todayIST, weekRange } from "./format.js";

export const SOURCES = [
  { key: "gsc", label: "Google Search Console", short: "Search Console", what: "Clicks, times shown and position in Google search", access: true, words: ["search console"] },
  { key: "ga4", label: "Google Analytics (GA4)", short: "Google Analytics", what: "Visits, visitors and key events on the site", access: true, words: ["google analytics", "ga4"] },
  { key: "psi", label: "PageSpeed", short: "PageSpeed", what: "Speed and quality scores for phone and computer", access: false, words: ["pagespeed"] },
  { key: "crawl", label: "Site check", short: "Site check", what: "Broken links, titles, descriptions, sitemap and robots", access: false, words: ["site check", "crawl"] },
  { key: "uptime", label: "Uptime", short: "Uptime", what: "Whether the site answers, and how fast", access: false, words: ["uptime"] },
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
/** True when a sentence names the source (so "what we cannot measure" does not list it twice). */
export const mentionsSource = (text, key) => (SOURCE_BY_KEY[key]?.words || []).some((w) => String(text || "").toLowerCase().includes(w));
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
 * Plain-English title and what to do for each check. The keys and the "what to do" text follow the collector
 * (marketing/engine/src/site/crawl.js CHECKS); a key this list does not know falls back to the key in words.
 * PageSpeed never raises issues: its scores are only in the report (psi) and the headline.
 */
const CHECKS = [
  ["robots_error", "robots.txt gives a server error", "Fix the server error on robots.txt. Google pauses crawling a site whose robots.txt fails."],
  ["robots_missing", "robots.txt is missing", "Publish a robots.txt that allows crawling and lists the sitemap."],
  ["robots_disallow_all", "robots.txt blocks the whole site from Google", "Remove the robots.txt rule that blocks the whole site from search engines."],
  ["robots_no_sitemap", "robots.txt doesn't point to the sitemap", "Add a Sitemap line with the sitemap's address to robots.txt."],
  ["sitemap_missing", "The sitemap is missing", "Publish a valid sitemap.xml that lists every public page."],
  ["sitemap_wrong_host", "The sitemap lists addresses on another domain", "List only addresses on the site's own main domain in the sitemap."],
  ["sitemap_url_not_200", "A page in the sitemap doesn't open", "Fix the page, or remove its address from the sitemap if the page is gone."],
  ["sitemap_url_redirect", "The sitemap lists an address that redirects", "List the final address in the sitemap, not one that redirects."],
  ["robots_blocked", "robots.txt blocks a page that is in the sitemap", "Allow this page in robots.txt, or remove it from the sitemap."],
  ["js_shell", "Google sees an empty page without JavaScript", "Serve the page text in the HTML (prerender it) so search engines see the content without running JavaScript."],
  ["title_missing", "The page has no title", "Add a unique, descriptive title of 30 to 65 characters."],
  ["title_length", "The page title is too long or too short", "Rewrite the title to 30 to 65 characters so Google does not cut it off."],
  ["meta_description_missing", "The page has no description for Google", "Add a meta description of 70 to 160 characters that sums up the page."],
  ["meta_description_length", "The Google description is too long or too short", "Rewrite the meta description to 70 to 160 characters."],
  ["h1_missing", "The page has no main heading", "Give the page one visible main heading (h1)."],
  ["h1_multiple", "The page has more than one main heading", "Keep one main heading (h1) and make the others smaller headings (h2)."],
  ["canonical_missing", "The page doesn't say which address is the main one", "Add a canonical link with the page's full https address."],
  ["canonical_not_absolute", "The main-address link is not a full address", "Use the full https:// address (with the domain) in the canonical link."],
  ["canonical_multiple", "The page names more than one main address", "Leave exactly one canonical link on the page."],
  ["canonical_mismatch", "The page points Google to a different address", "Point the canonical link at the page's own address, or take the page out of the sitemap if it is a duplicate."],
  ["noindex_in_sitemap", "A page in the sitemap tells Google not to list it", "Remove noindex if the page should be in Google; otherwise take it out of the sitemap."],
  ["og_title_missing", "No title for links shared on social media", "Add og:title so links shared on LinkedIn and WhatsApp show a proper title."],
  ["og_image_missing", "No picture for links shared on social media", "Add og:image so shared links show a picture."],
  ["img_missing_alt", "A picture has no description (alt text)", "Add alt text to every image (empty alt for purely decorative ones)."],
  ["lang_missing", "The page doesn't say its language", "Add lang=\"en\" to the page's html tag."],
  ["mixed_content", "The page loads files over insecure http", "Load every image, script and stylesheet over https."],
  ["insecure_link", "A link uses insecure http", "Change http:// links to https:// where the target site supports it."],
  ["broken_internal_link", "A link goes to a missing page", "Fix or remove links that lead to missing pages."],
  ["broken_resource", "A picture, script or style file is missing", "Fix the address of the missing file, or restore the file."],
  ["internal_link_redirect", "A link goes through a redirect", "Link straight to the final address instead of one that redirects."],
  ["redirect_chain", "An old address redirects more than once", "Make the old address redirect to the final page in one step."],
  ["duplicate_title", "Two pages have the same title", "Give each page its own title."],
  ["duplicate_description", "Two pages have the same description", "Give each page its own meta description."],
  ["soft_404", "Missing pages don't return a real \"not found\"", "Make unknown addresses return a real 404 status (remove any rule that serves the homepage for every path)."],
  ["internal_links_noncanonical", "Links use more than one address for the same page", "Link to clean addresses (/services/) instead of /services/index.html, so every page has one address."],
  ["host_redirect_wrong", "Other versions of the domain don't lead to the site", "Redirect every variant of the domain (http, with or without www) to the main https address."],
  ["host_redirect_chain", "Other versions of the domain redirect more than once", "Redirect old domain variants to the main https address in a single step."],
];
const CHECK_MAP = new Map();
for (const [k, title, todo] of CHECKS) CHECK_MAP.set(k, { title, todo });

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
  { key: "psi_mobile_performance", label: "Phone speed score", scope: "Home page", hint: "PageSpeed score out of 100, home page, phone", source: "psi", fmt: "score", aliases: ["psi_mobile_performance", "mobile_performance", "psi_performance_mobile", "performance_mobile", "psi_mobile_performance_score", "mobile_performance_score"] },
  { key: "uptime_pct", label: "Uptime", hint: "Share of the daily checks of key pages that answered", source: "uptime", fmt: "pct", aliases: ["uptime_pct", "uptime", "uptime_percent", "uptime_up", "up_pct"] },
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

/** "UNAVAILABLE: no data for that week" -> "No data for that week" (the chip already says UNAVAILABLE). */
export function cleanReason(t) {
  const s = String(t || "").replace(/^\s*(unavailable|estimate|measured)\s*[:\-–]\s*/i, "").trim();
  return s ? s[0].toUpperCase() + s.slice(1) : "";
}

/** The display format for a collector unit. */
export const fmtOfUnit = (unit) => ({ percent: "pct", "%": "pct", position: "pos", score: "score", boolean: "bool", ms: "ms" }[String(unit || "").toLowerCase()] || null);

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
  // The collector says so when there is no measured week before: then no other report is used to make one up.
  const noPrev = (prevKind && UNAVAILABLE_KINDS.has(prevKind)) || ("change" in raw && raw.change == null) || (typeof raw.change_note === "string" && /^unavailable/i.test(raw.change_note));
  const per = isObj(raw.period) && typeof raw.period.start === "string" ? { start: raw.period.start.slice(0, 10), end: String(raw.period.end || raw.period.start).slice(0, 10) } : null;
  return {
    key, label: raw.label || raw.name || label, value, kind: kindOf(raw, value),
    prev: noPrev ? null : prev, noPrev,
    change: num(raw.change_pct ?? raw.wow_pct ?? raw.change_percent ?? raw.pct_change),
    unit: typeof raw.unit === "string" ? raw.unit : "", of: num(raw.of), period: per,
    note: cleanReason(typeof raw.note === "string" ? raw.note : typeof raw.reason === "string" ? raw.reason : ""),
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

/**
 * When a number is not for the report's own week (Search Console lags about 3 days; PageSpeed and the crawl are one
 * day's test), say which days it covers: "23–29 Nov" or "On 1 Dec". Empty when it is the report week.
 */
export function periodText(period, data) {
  if (!period?.start) return "";
  const ws = isObj(data) && typeof data.week_start === "string" ? data.week_start.slice(0, 10) : null;
  const we = isObj(data) && typeof data.week_end === "string" ? data.week_end.slice(0, 10) : ws ? addDays(ws, 6) : null;
  if (period.start === ws && period.end === we) return "";
  if (period.start === period.end) return `On ${shortDay(period.start)}`;
  return `${shortDay(period.start)} – ${shortDay(period.end)}`;
}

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
    if (prev == null && !it.noPrev && p && p.kind === "measured") prev = p.value;
    if (t.fmt === "score" && prev != null) prev = score100(prev);
    // Week-on-week only when both weeks are measured numbers.
    const both = it.kind === "measured" && value != null && prev != null;
    return { ...t, item: { ...it, value, prev: both ? prev : null, when: periodText(it.period, data) } };
  });
  return { tiles, other: other.map((it) => ({ ...it, when: periodText(it.period, data) })) };
}

export function formatValue(v, fmt, unit = "") {
  if (v == null) return "–";
  if (fmt === "bool") return v ? "Yes" : "No";
  if (fmt === "ms") return `${Math.round(v).toLocaleString("en-IN")} ms`;
  if (fmt === "pos") return v.toLocaleString("en-IN", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
  if (fmt === "pct") return `${v.toLocaleString("en-IN", { maximumFractionDigits: v >= 99 && v < 100 ? 2 : 1 })}%`;
  if (fmt === "score") return String(Math.round(v));
  const s = Math.abs(v) >= 100 || Number.isInteger(v) ? Math.round(v).toLocaleString("en-IN") : v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return unit && !["count", "percent", "position", "score", "boolean", "ms"].includes(unit) ? `${s} ${unit}` : s;
}

/** {dir:'up'|'down'|'same', text:'12%'|'0.4'} or null. Position and scores change in points, counts in percent. */
export function changeOf(tile) {
  const it = tile.item;
  if (!it || it.prev == null || it.value == null) return null;
  const d = it.value - it.prev;
  const dir = Math.abs(d) < 1e-9 ? "same" : d > 0 ? "up" : "down";
  if (tile.fmt === "pos" || tile.fmt === "score" || tile.fmt === "pct") {
    if (dir === "same") return { dir, text: "Same" };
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
  // The collector writes "nothing material" (lower case) when nothing crossed a threshold: the page says it in full.
  const plain = text && !/^nothing material\.?$/i.test(text.trim()) ? text.trim() : null;
  return { text: plain, nothing };
}

/** The collector writes "Thing (why)." in one string: show the reason on its own line. */
function splitWhy(t) {
  const m = String(t).trim().match(/^(.+?)\s*\(([^()]+)\)\.?$/);
  return m ? { what: m[1].trim(), why: cleanReason(m[2].trim()).replace(/([^.!?])$/, "$1.") } : { what: String(t).trim(), why: "" };
}

/** "What we cannot measure yet" items from the report: [{what, why}]. */
export function cannotMeasure(data) {
  if (!isObj(data)) return [];
  const src = data.cannot_measure ?? data.unmeasured ?? data.what_we_cannot_measure ?? data.not_measured ?? data.cannot_measure_yet;
  if (!Array.isArray(src)) return [];
  return src.map((x) => (typeof x === "string" ? splitWhy(x) : isObj(x) ? { what: String(x.what ?? x.item ?? x.label ?? x.title ?? x.metric ?? ""), why: String(x.why ?? x.reason ?? x.detail ?? x.note ?? "") } : null))
    .filter((x) => x && x.what);
}

/** Issue counts from the report ({open, high, medium, low, new, fixed}, numbers only; new/fixed only when compared), or {unavailable, reason}. */
export function reportIssueCounts(data) {
  const src = isObj(data) ? (isObj(data.issues) ? data.issues : isObj(data.issue_counts) ? data.issue_counts : null) : null;
  if (!src) return null;
  if (String(src.status || "").toUpperCase() === "UNAVAILABLE") return { unavailable: true, reason: cleanReason(src.reason) || "The site check did not run that week." };
  const out = {};
  for (const k of ["open", "high", "medium", "low", "new", "fixed", "fix_requested", "ignored"]) { const v = num(src[k]); if (v != null) out[k] = v; }
  return Object.keys(out).length ? out : null;
}

/** Top issues with "what to do": [{title, url, severity, todo, detail, isNew}]. */
export function reportTopIssues(data) {
  if (!isObj(data)) return [];
  const src = data.top_issues ?? data.issues_top ?? data.top ?? (Array.isArray(data.issues) ? data.issues : null);
  if (!Array.isArray(src)) return [];
  return src.filter(isObj).slice(0, 10).map((x) => {
    const w = checkWords(x.check_key ?? x.check ?? x.key);
    return {
      title: x.title || w.title, url: typeof x.url === "string" ? x.url : "", severity: ["high", "medium", "low"].includes(x.severity) ? x.severity : null,
      todo: String(x.what_to_do ?? x.todo ?? x.action ?? x.fix ?? "") || w.todo, detail: typeof x.detail === "string" ? x.detail : "",
      isNew: x.new === true,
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

/** {unavailable, reason} when the report says PageSpeed did not run, else null. */
export function reportPsiStatus(data) {
  const src = isObj(data) ? data.psi : null;
  return isObj(src) && String(src.status || "").toUpperCase() === "UNAVAILABLE" ? { unavailable: true, reason: cleanReason(src.reason) } : null;
}

/**
 * Search Console detail: {status:'measured'|'unavailable', reason, period, pages:[{name, clicks, impressions, ctr_pct,
 * position}], queries:[...]} or null when the report has no search section.
 */
export function reportSearch(data) {
  const src = isObj(data) ? data.search : null;
  if (!isObj(src)) return null;
  if (String(src.status || "").toUpperCase() === "UNAVAILABLE") return { status: "unavailable", reason: cleanReason(src.reason), pages: [], queries: [] };
  const rows = (arr, k) => (Array.isArray(arr) ? arr : []).filter(isObj).slice(0, 10).map((r) => ({
    name: String(r[k] ?? r.name ?? r.key ?? ""), clicks: num(r.clicks), impressions: num(r.impressions), ctr_pct: num(r.ctr_pct), position: num(r.position),
  })).filter((r) => r.name);
  const per = isObj(src.period) && src.period.start ? { start: String(src.period.start).slice(0, 10), end: String(src.period.end || src.period.start).slice(0, 10) } : null;
  return { status: "measured", reason: "", period: per, pages: rows(src.top_pages, "page"), queries: rows(src.top_queries, "query") };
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

/* ------------------------------------------------------------------ where visitors come from (GA4, 7 days) */
// The collector (marketing/engine/src/site/google.js collectGa4) writes these once a day, for the 7 days to yesterday,
// with day = the last of the 7 days and dimension = the country, channel or landing page. MEASURED, never estimated.
export const GA4_BREAKDOWN_METRICS = ["country_sessions_7d", "channel_sessions_7d", "landing_sessions_7d", "landing_engaged_sessions_7d", "landing_key_events_7d"];

/** The latest day's rows of one 7-day breakdown: {day, start, rows: [{name, value}] (largest first, top n)} or null. */
export function breakdown(rows, metric, n = 8, source = "ga4") {
  let day = null;
  for (const r of rows || []) if (r.source === source && r.metric === metric && r.dimension && (!day || String(r.day).slice(0, 10) > day)) day = String(r.day).slice(0, 10);
  if (!day) return null;
  const out = (rows || [])
    .filter((r) => r.source === source && r.metric === metric && r.dimension && String(r.day).slice(0, 10) === day && Number.isFinite(Number(r.value)))
    .map((r) => ({ name: String(r.dimension), value: Number(r.value) }))
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  return out.length ? { day, start: addDays(day, -6), total: out.reduce((t, r) => t + r.value, 0), rows: out.slice(0, n) } : null;
}

/** Top landing pages for the latest day: {day, start, rows: [{name, sessions, engaged, key_events}]} or null. */
export function landingPages(rows, n = 8) {
  const s = breakdown(rows, "landing_sessions_7d", n);
  if (!s) return null;
  const pick = (metric, page) => {
    const r = (rows || []).find((x) => x.source === "ga4" && x.metric === metric && x.dimension === page && String(x.day).slice(0, 10) === s.day);
    return r && Number.isFinite(Number(r.value)) ? Number(r.value) : null;
  };
  return { ...s, rows: s.rows.map((r) => ({ name: r.name, sessions: r.value, engaged: pick("landing_engaged_sessions_7d", r.name), key_events: pick("landing_key_events_7d", r.name) })) };
}

/** GA4's default channel groups in plain words (the GA4 name stays the title; unknown ones show as they are). */
export const CHANNEL_WORDS = {
  "organic search": "Found the site in Google or another search engine",
  direct: "Typed the address, or used a bookmark or a link in an app",
  referral: "Clicked a link on another website",
  "organic social": "Came from LinkedIn, Facebook, Instagram or another social site",
  "paid search": "Clicked a search ad",
  "paid social": "Clicked a social media ad",
  email: "Clicked a link in an email",
  "organic video": "Came from YouTube or another video site",
  "cross-network": "Came from an ad shown on several networks",
  display: "Clicked a display ad",
  affiliates: "Came from a partner link",
  "organic shopping": "Came from a shopping listing",
  sms: "Clicked a link in a text message",
  unassigned: "Google could not tell where they came from",
};
export const channelWords = (name) => CHANNEL_WORDS[String(name || "").toLowerCase()] || "";

/* ------------------------------------------------------------------ countries */
// GA4 country names -> ISO 3166 codes, for the flag. A name not in the list just shows without a flag.
const ISO = {
  india: "IN", "united states": "US", "united kingdom": "GB", "united arab emirates": "AE", australia: "AU", canada: "CA",
  singapore: "SG", germany: "DE", france: "FR", netherlands: "NL", ireland: "IE", "saudi arabia": "SA", qatar: "QA",
  oman: "OM", kuwait: "KW", bahrain: "BH", nepal: "NP", "sri lanka": "LK", bangladesh: "BD", pakistan: "PK",
  japan: "JP", china: "CN", "hong kong": "HK", "south korea": "KR", malaysia: "MY", indonesia: "ID", philippines: "PH",
  thailand: "TH", vietnam: "VN", "new zealand": "NZ", "south africa": "ZA", nigeria: "NG", kenya: "KE", egypt: "EG",
  brazil: "BR", mexico: "MX", spain: "ES", italy: "IT", portugal: "PT", switzerland: "CH", sweden: "SE", norway: "NO",
  denmark: "DK", finland: "FI", poland: "PL", belgium: "BE", austria: "AT", russia: "RU", turkey: "TR", "türkiye": "TR",
  israel: "IL", taiwan: "TW", greece: "GR", "czechia": "CZ", romania: "RO", ukraine: "UA", argentina: "AR", chile: "CL",
  colombia: "CO", mauritius: "MU", maldives: "MV", bhutan: "BT", myanmar: "MM",
};
/** "India" -> the Indian flag emoji, or "" when the country is not known. */
export function flagOf(country) {
  const code = ISO[String(country || "").trim().toLowerCase()];
  if (!code || !/^[A-Z]{2}$/.test(code)) return "";
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

/* ------------------------------------------------------------------ live now (site-live Edge Function) */
const liveRows = (arr, k) => (Array.isArray(arr) ? arr : [])
  .filter((r) => isObj(r) && num(r[k]) != null)
  .map((r) => ({ ...r, [k]: num(r[k]) }));

/**
 * The site-live answer in a safe form: {status: ok|not_connected|error, detail, fetchedAt, realtime|null, today|null}.
 * by_minute always has 30 entries, oldest first (minutes_ago 29 -> 0), a missing minute counted as 0 (GA4 leaves out
 * minutes with nobody on the site).
 */
export function readLive(data) {
  if (!isObj(data)) return { status: "error", detail: "The live numbers came back empty.", fetchedAt: null, realtime: null, today: null };
  const status = ["ok", "not_connected", "error"].includes(data.status) ? data.status : "error";
  const out = { status, detail: typeof data.detail === "string" ? data.detail : "", fetchedAt: typeof data.fetched_at === "string" ? data.fetched_at : null, cached: data.cached === true, realtime: null, today: null };
  const rt = data.realtime;
  if (isObj(rt) && num(rt.active_users) != null) {
    const byMin = new Map();
    for (const r of liveRows(rt.by_minute, "users")) { const m = num(r.minutes_ago); if (m != null && m >= 0 && m < 30) byMin.set(m, r.users); }
    out.realtime = {
      active: num(rt.active_users),
      minutes: Array.from({ length: 30 }, (_, i) => ({ ago: 29 - i, users: byMin.get(29 - i) ?? 0 })),
      countries: liveRows(rt.by_country, "users").filter((r) => r.country).slice(0, 8),
      pages: liveRows(rt.by_page, "users").filter((r) => r.page).slice(0, 6),
      devices: liveRows(rt.by_device, "users").filter((r) => r.device),
    };
  }
  const t = data.today;
  if (isObj(t)) {
    out.today = {
      date: typeof t.date === "string" ? t.date.slice(0, 10) : null,
      sessions: num(t.sessions), users: num(t.users), engaged: num(t.engaged_sessions), keyEvents: num(t.key_events),
      countries: liveRows(t.by_country, "sessions").filter((r) => r.country).slice(0, 8),
      channels: liveRows(t.by_channel, "sessions").filter((r) => r.channel).slice(0, 6),
    };
  }
  return out;
}

/** GA4 devices as Computer / Phone / Tablet, in a fixed order (colour follows the device, never its rank). */
export const DEVICES = [
  { key: "desktop", label: "Computer" },
  { key: "mobile", label: "Phone" },
  { key: "tablet", label: "Tablet" },
];
