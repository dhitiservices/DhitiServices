// Market (v6.10, Module 3 "Market & Competitor Intelligence") and Reports (v6.11, Module 4 "weekly digest and monthly
// leadership report"): words, rules and readers shared by pages/Market.jsx, pages/Reports.jsx, the Today cards and the
// AI Team (lib/agents.js). UI-SPEC "V6.10 Market page" and "V6.11 Reports page".
//
// The rules mirror the database (marketing/supabase/migrations/v6_3_market_and_digest.sql):
//   competitor_set_status(p_id, 'confirmed' | 'rejected' | 'proposed', p_note): at most 8 confirmed, note 500 max.
//   opportunity_act(p_id, 'queue' | 'dismiss' | 'reopen', p_note): queue only from new; dismiss needs a reason;
//     reopen only from queued or dismissed; used is final (set by Studio when it used the idea).
//   digest_numbers(p_start, p_end): {period, measured{..counts}, search_clicks, website_sessions, estimates, rules}.
// The demo backend (src/demo/backend.js) enforces the same rules. Nothing here is estimated or guessed.
import { addDays, weekStartIST, weekRange, formatDate, dateOnly, hostOf } from "./format.js";
import { safeHref } from "./safe.js";
import { zeroReason } from "./truth.js";

export const COMPETITOR_MAX = 8;
export const NOTE_MAX = 500;

/* ------------------------------------------------------------------ brief items */
export const ITEM_KIND = {
  market: { label: "Market", tone: "info" },
  competitor: { label: "Competitor", tone: "warn" },
  regulation: { label: "Rules", tone: "neutral" },
  customer: { label: "Customers", tone: "ok" },
  technology: { label: "Technology", tone: "neutral" },
};
export const itemKind = (k) => ITEM_KIND[k] || { label: k ? String(k).replace(/_/g, " ") : "Item", tone: "neutral" };

/* ------------------------------------------------------------------ opportunities */
export const OPP_KIND = {
  blog_topic: { label: "Blog topic", tone: "info", use: "Use as blog topic", done: { title: "Queued as a blog topic", description: "Blog writing picks it up the next time it plans blogs." } },
  lead_search: { label: "Lead search", tone: "warn", use: "Use for lead search", done: { title: "Queued for a lead search", description: "The lead researcher picks it up when it makes a new batch." } },
};
export const oppKind = (k) => OPP_KIND[k] || { label: "Idea", tone: "neutral", use: "Use it", done: { title: "Queued", description: "" } };

export const OPP_TABS = [
  { value: "new", label: "New" },
  { value: "queued", label: "Queued" },
  { value: "used", label: "Used" },
  { value: "dismissed", label: "Dismissed" },
];

/** What the owner may do to an opportunity in `status` (the same rules as opportunity_act). */
export function canAct(status, action) {
  if (status === "used") return false;
  if (action === "queue") return status === "new";
  if (action === "dismiss") return status === "new" || status === "queued";
  if (action === "reopen") return status === "queued" || status === "dismissed";
  return false;
}

/* ------------------------------------------------------------------ competitors */
export const COMPETITOR_STATUS = {
  proposed: { label: "Suggested", tone: "brand" },
  confirmed: { label: "Watched", tone: "ok" },
  rejected: { label: "Not watched", tone: "neutral" },
};
/** The moves the page offers (the database allows any move; the page keeps it to these). */
export const COMPETITOR_MOVES = { proposed: ["confirmed", "rejected"], confirmed: ["rejected"], rejected: ["proposed"] };
export const canMoveCompetitor = (from, to) => (COMPETITOR_MOVES[from] || []).includes(to);

/** Server errors in plain words. The database text stays in the details for anything not listed. */
export function friendlyError(e) {
  const m = String(e?.message || e || "");
  if (/at most 8 competitors/i.test(m)) return { title: "You already watch 8 competitors", description: "That is the most Scout watches. Stop watching one first, then confirm this one." };
  if (/a reason is required/i.test(m)) return { title: "Add a reason first", description: "A short reason helps Scout suggest better ideas." };
  if (/already used/i.test(m)) return { title: "Already used", description: "Studio has used this idea, so it can't change any more." };
  if (/only a new opportunity can be queued/i.test(m)) return { title: "It was already queued", description: "The list is up to date now." };
  if (/nothing to reopen/i.test(m)) return { title: "Nothing to bring back", description: "The list is up to date now." };
  if (/not found/i.test(m)) return { title: "It isn't there any more", description: "The list is up to date now." };
  if (/note too long/i.test(m)) return { title: "The note is too long", description: `Keep it under ${NOTE_MAX} characters.` };
  if (/not allowed|42501|permission/i.test(m)) return { title: "Not allowed", description: "Sign in again with a team account." };
  return { title: "Couldn't save that", description: m || "Try again." };
}

/* ------------------------------------------------------------------ dates */
/** This week, Monday to Sunday (IST), as YYYY-MM-DD. */
export function thisWeek(now = new Date()) {
  const start = weekStartIST(now);
  return { start, end: addDays(start, 6) };
}
export const lastWeekStart = (now = new Date()) => addDays(weekStartIST(now), -7);
export const briefWeekLabel = (ws) => (ws ? weekRange(String(ws).slice(0, 10)) : "");
export const monthLabel = (m) => (m ? formatDate(dateOnly(String(m).slice(0, 10)), { month: "long", year: "numeric" }) : "");
export const dayLabel = (d) => (d ? formatDate(dateOnly(String(d).slice(0, 10)), { day: "numeric", month: "short", year: "numeric" }) : "");
export const shortDayLabel = (d) => (d ? formatDate(dateOnly(String(d).slice(0, 10)), { day: "numeric", month: "short" }) : "");
/** "Week of 23–29 Nov" or "November 2026". */
export function periodLabel(d) {
  if (!d) return "";
  return d.kind === "monthly" ? monthLabel(d.period_start) : `Week of ${weekRange(String(d.period_start).slice(0, 10))}`;
}

export const domainLabel = (url) => hostOf(url) || "";
export const linkOf = (url) => safeHref(url);
/** The path of a watched page ("/services/"), or the host for a home page. */
export function pagePath(url) {
  try { const u = new URL(url); return u.pathname && u.pathname !== "/" ? u.pathname : u.hostname.replace(/^www\./, ""); } catch { return String(url || ""); }
}

/* ------------------------------------------------------------------ competitor changes */
/** Lines of a stored diff (text only; never rendered as HTML). */
export const diffLines = (s) => String(s || "").split("\n").map((l) => l.trimEnd()).filter((l) => l.trim().length);
export function recentChanges(changes, days = 30, now = Date.now()) {
  const since = now - days * 86400000;
  return [...(changes || [])].filter((c) => new Date(c.detected_at).getTime() >= since).sort((a, b) => String(b.detected_at).localeCompare(String(a.detected_at)));
}

/* ------------------------------------------------------------------ monthly review */
/**
 * Defensive reader for competitor_reviews.data = {summary, competitors:[{competitor_id?, name, strengths[],
 * weaknesses[], gaps_for_dhiti[], sources:[{url, title, verified_on, quote}]}]}. Each strength, weakness and gap is
 * one sentence citing its source as [n] (1-based into sources). Unknown fields are ignored; any list may be missing.
 */
export function readReview(data) {
  const d = data && typeof data === "object" ? data : {};
  const arr = (v) => (Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean) : []);
  const competitors = (Array.isArray(d.competitors) ? d.competitors : []).map((c) => ({
    name: String(c?.name || "Unnamed"),
    strengths: arr(c?.strengths),
    weaknesses: arr(c?.weaknesses),
    gaps: arr(c?.gaps_for_dhiti),
    // kept in order (never filtered), so [n] still points at source n
    sources: (Array.isArray(c?.sources) ? c.sources : []).map((s, i) => ({
      n: i + 1, url: typeof s?.url === "string" ? s.url : null, title: s?.title ? String(s.title) : null,
      verified_on: s?.verified_on || null, quote: s?.quote ? String(s.quote) : null,
    })),
  }));
  return { summary: typeof d.summary === "string" ? d.summary : "", competitors };
}

/* ------------------------------------------------------------------ digests */
/** Every key digest_numbers() returns in `measured`, in plain English. Counts unless `unit` says otherwise. */
export const NUMBER_GROUPS = [
  { key: "blogs", label: "Blogs", rows: [
    ["blogs_published", "Blogs published"],
    ["blogs_approved", "Blogs approved"],
    ["blogs_waiting_review", "Blogs waiting for review", { now: true }],
  ] },
  { key: "leads", label: "Leads", rows: [
    ["leads_generated", "Leads found"],
    ["leads_reviewed", "Leads you reviewed"],
    ["leads_handed_to_sales", "Leads handed to Sales"],
    ["leads_accepted_by_sales", "Leads Sales accepted"],
    ["leads_meetings_booked", "Meetings booked"],
    ["leads_rejected_by_sales", "Leads Sales said no to"],
    ["leads_waiting_review", "Leads waiting for review", { now: true }],
  ] },
  { key: "website", label: "Website", rows: [
    ["site_issues_open_high", "Open high website issues", { now: true }],
    ["site_issues_open", "Open website issues", { now: true }],
    ["site_issues_fixed", "Website issues fixed"],
    ["site_checks", "Website checks"],
  ] },
  { key: "market", label: "Market", rows: [
    ["market_items", "Market brief items"],
    ["opportunities_new", "New opportunities"],
    ["opportunities_queued", "Opportunities queued or used"],
    ["competitor_changes", "Competitor page changes"],
  ] },
  { key: "studio", label: "Studio", rows: [
    ["runs_total", "Studio runs"],
    ["runs_failed", "Studio runs that didn't work"],
    ["storage_pct", "Storage used", { now: true, unit: "percent" }],
  ] },
];
export const NUMBER_LABEL = Object.fromEntries(NUMBER_GROUPS.flatMap((g) => g.rows.map(([k, label, o]) => [k, { label, ...(o || {}) }])));
/** An unknown key in words: "leads_lost_x" -> "Leads lost x". */
export const keyWords = (k) => String(k).replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

const num = (v) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
export function formatNumber(v, unit) {
  const n = num(v);
  if (n == null) return "–";
  if (unit === "percent") return `${(Math.round(n * 10) / 10).toLocaleString("en-IN")}%`;
  return Math.round(n) === n ? n.toLocaleString("en-IN") : (Math.round(n * 10) / 10).toLocaleString("en-IN");
}

/** A labelled value (search_clicks / website_sessions): {kind: measured | unavailable | estimate, value, reason}. */
function labelled(x) {
  if (!x || typeof x !== "object") return { kind: "unavailable", value: null, reason: "Not in these numbers." };
  const l = String(x.label || x.status || "").toUpperCase();
  if (l === "MEASURED" && num(x.value) != null) return { kind: "measured", value: num(x.value), reason: null };
  if (l === "ESTIMATE") return { kind: "estimate", value: num(x.value), reason: x.reason || x.basis || null };
  return { kind: "unavailable", value: null, reason: String(x.reason || "Not connected or no data.").replace(/^UNAVAILABLE:\s*/i, "") };
}

/**
 * Turns digest numbers (digest_numbers() output, stored in digests.numbers) into rows for the table.
 * A zero whose source was not recording is unavailable, with the reason (lib/truth.js).
 * Returns { period, groups: [{key, label, rows: [{key, label, value, unit, kind, now, reason}]}], extra: [{key,label,kind,value,reason}],
 *           estimates: [{key, label, value, basis}], rules: [] }.
 */
export function readNumbers(numbers) {
  const n = numbers && typeof numbers === "object" ? numbers : {};
  const m = n.measured && typeof n.measured === "object" ? n.measured : {};
  const seen = new Set();
  const groups = NUMBER_GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    rows: g.rows.filter(([k]) => k in m).map(([k, label, o]) => { seen.add(k); const reason = zeroReason(k, m); return { key: k, label, value: num(m[k]), unit: o?.unit || "count", now: !!o?.now, kind: num(m[k]) == null || reason ? "unavailable" : "measured", reason }; }),
  })).filter((g) => g.rows.length);
  const other = Object.keys(m).filter((k) => !seen.has(k)).map((k) => ({ key: k, label: keyWords(k), value: num(m[k]), unit: "count", now: false, kind: num(m[k]) == null ? "unavailable" : "measured" }));
  if (other.length) groups.push({ key: "other", label: "Other", rows: other });
  const extra = [
    { key: "search_clicks", label: "Search clicks (Google)", ...labelled(n.search_clicks) },
    { key: "website_sessions", label: "Website visits (GA4)", ...labelled(n.website_sessions) },
  ];
  const est = n.estimates && typeof n.estimates === "object" ? n.estimates : {};
  const estimates = Object.entries(est).map(([k, v]) => ({ key: k, label: keyWords(k), value: v && typeof v === "object" ? num(v.value) : num(v), basis: v && typeof v === "object" ? v.basis || v.reason || null : null }));
  const rules = Array.isArray(n.rules) ? n.rules.map(String) : [];
  return { period: n.period || null, groups, extra, estimates, rules };
}

/** The few numbers Today shows (all MEASURED counts). Leads are "found", never pipeline. */
export const TODAY_KEYS = [
  ["blogs_published", "Blogs published"],
  ["blogs_approved", "Blogs approved"],
  ["leads_generated", "Leads found"],
  ["leads_handed_to_sales", "Handed to Sales"],
  ["site_issues_fixed", "Website issues fixed"],
  ["competitor_changes", "Competitor changes"],
];

/** The Marathi summary as lines (at most 5 are shown; the database already allows only 1 to 5). */
export function marathiLines(text, max = 5) {
  const all = String(text || "").split("\n").map((l) => l.trim()).filter(Boolean);
  return { lines: all.slice(0, max), hidden: Math.max(0, all.length - max) };
}

/**
 * Markdown-lite for the English report, as plain data (rendered as React text, never as HTML):
 * '# ' / '## ' / '### ' headings, '- ' or '* ' bullets, blank-line paragraphs. Anything else is text.
 */
export function parseReport(text) {
  const blocks = [];
  let para = [];
  let list = null;
  const flushPara = () => { if (para.length) { blocks.push({ type: "p", text: para.join(" ") }); para = []; } };
  const flushList = () => { if (list) { blocks.push({ type: "ul", items: list }); list = null; } };
  for (const raw of String(text || "").replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) { flushPara(); flushList(); continue; }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { flushPara(); flushList(); blocks.push({ type: "h", level: Math.min(h[1].length, 3), text: h[2] }); continue; }
    const b = line.match(/^[-*•]\s+(.*)$/);
    if (b) { flushPara(); (list ||= []).push(b[1]); continue; }
    flushList();
    para.push(line);
  }
  flushPara(); flushList();
  return blocks;
}

/**
 * Inline bits of one line: **bold** and [text](https://link). Returns [{t:'text'|'b'|'a', text, href}]. Links are kept
 * only when safeHref accepts them; anything else stays as its text.
 */
export function inlineParts(s) {
  const out = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m;
  const str = String(s || "");
  while ((m = re.exec(str))) {
    if (m.index > last) out.push({ t: "text", text: str.slice(last, m.index) });
    if (m[1] != null) out.push({ t: "b", text: m[1] });
    else {
      const href = safeHref(m[3]);
      out.push(href ? { t: "a", text: m[2], href } : { t: "text", text: m[0] });
    }
    last = re.lastIndex;
  }
  if (last < str.length) out.push({ t: "text", text: str.slice(last) });
  return out;
}
