// The weekly growth brief and SEO opportunities (Studio v8). Pure functions over metrics_daily rows, the article index,
// website issues and enquiries. Rules: search numbers (Google Search Console) and visit numbers (GA4) are never mixed;
// a missing day is missing, not zero; every figure carries its source and dates; thresholds are our own working rules
// and are shown as such.
import { addDays, formatDate, dateOnly, todayIST } from "./format.js";
import { checkWords } from "./site.js";

export const pathOfUrl = (u) => { const s = String(u || "").replace(/^https?:\/\/[^/]+/, "").replace(/index\.html$/, "").split(/[?#]/)[0]; return !s ? "/" : s.startsWith("/") && !s.endsWith("/") && !/\.[a-z0-9]+$/i.test(s) ? `${s}/` : s; }; // GA4 reports /blog/x and /blog/x/index.html, Search Console /blog/x/: one page
const isNum = (v) => v != null && Number.isFinite(Number(v));
const shortDay = (d) => formatDate(dateOnly(d), { day: "numeric", month: "short" });

/** Daily totals of one metric: Map day -> value. */
function daily(rows, source, metric) {
  const m = new Map();
  for (const r of rows) if (r.source === source && r.metric === metric && !r.dimension && isNum(r.value)) m.set(r.day, Number(r.value));
  return m;
}
/** The last 7 days that have data and the 7 before. Each side: total (null when no day has data) and how many days it holds. */
export function weekPair(rows, source, metric, end) {
  const d = daily(rows, source, metric);
  const last = end || [...d.keys()].sort().pop();
  if (!last) return { start: null, end: null, value: null, days: 0, prev: null, prevDays: 0 };
  const side = (to) => { let t = 0; let k = 0; for (let i = 0; i < 7; i++) { const v = d.get(addDays(to, -i)); if (v !== undefined) { t += v; k += 1; } } return { total: k ? t : null, k }; };
  const a = side(last); const b = side(addDays(last, -7));
  return { start: addDays(last, -6), end: last, value: a.total, days: a.k, prev: b.total, prevDays: b.k };
}
/** Change against the week before, only when both weeks are complete. */
export function change(p) {
  if (p.value == null || p.prev == null) return { pct: null, words: "No earlier week to compare" };
  if (p.days < 7 || p.prevDays < 7) return { pct: null, words: `Not a full week of data (${p.days} of 7 days)` };
  if (p.words) return { pct: null, words: p.words };
  // On a small base a percentage shouts about nothing ("+200%" for 1 to 3), so the plain number is shown.
  if (p.prev < 20) return { pct: null, words: p.value === p.prev ? "Same as the week before" : `${Math.round(p.prev)} the week before` };
  const pct = Math.round(((p.value - p.prev) / p.prev) * 100);
  return { pct, words: pct === 0 ? "Same as the week before" : `${pct > 0 ? "+" : ""}${pct}% on the week before (${Math.round(p.prev).toLocaleString("en-IN")})` };
}
export const rangeWords = (p) => (p.end ? `${shortDay(p.start)} to ${shortDay(p.end)}` : "No data");

export function headline(rows) {
  const clicks = weekPair(rows, "gsc", "clicks");
  const imps = weekPair(rows, "gsc", "impressions", clicks.end);
  const ratio = (a, b) => (a == null || !b ? null : a / b);
  const ctr = { ...clicks, value: ratio(clicks.value, imps.value), prev: ratio(clicks.prev, imps.prev) };
  if (ctr.prev != null) ctr.words = `${(ctr.prev * 100).toFixed(1)}% the week before`;
  const sessions = weekPair(rows, "ga4", "sessions");
  const engaged = weekPair(rows, "ga4", "engaged_sessions", sessions.end);
  const keyEvents = weekPair(rows, "ga4", "key_events", sessions.end);
  return {
    search: [
      { key: "impressions", label: "Impressions", hint: "Times a page showed in Google", p: imps }, { key: "clicks", label: "Clicks", hint: "Visits from Google Search", p: clicks },
      { key: "ctr", label: "Click rate", hint: "Clicks divided by impressions", p: ctr, pct: true },
    ],
    visits: [
      { key: "sessions", label: "Sessions", hint: "All visits, from any source", p: sessions }, { key: "engaged", label: "Engaged sessions", hint: "Stayed over 10 seconds, or did more", p: engaged },
      { key: "key_events", label: "Key events", hint: "Actions marked as important in GA4", p: keyEvents },
    ],
  };
}

/**
 * The owner's goal for one month ({ month: "2027-01", impressions, clicks }, kept in settings) against Search Console.
 * Only measured days are added up, and each total says how many days it holds. `need` and `pace` are plain division,
 * not a prediction: what is left over the days without data yet, and the average of the last full 7 measured days.
 */
export function goalProgress(rows, goal) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(goal?.month || "")) return null;
  const length = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();
  const month = goal.month;
  const prevMonth = addDays(`${month}-01`, -1).slice(0, 7);
  const sum = (d, m) => [...d].filter(([k]) => k.startsWith(m)).reduce((t, [, v]) => ({ total: t.total + v, days: t.days + 1 }), { total: 0, days: 0 });
  const days = { impressions: daily(rows, "gsc", "impressions"), clicks: daily(rows, "gsc", "clicks") };
  const lastDay = [...days.clicks.keys()].sort().pop() || null;
  const items = [["impressions", "Impressions"], ["clicks", "Clicks"]].filter(([k]) => Number(goal[k]) > 0).map(([key, label]) => {
    const now = sum(days[key], month); const target = Number(goal[key]); const gap = Math.max(0, target - now.total);
    const left = length(month) - (lastDay?.startsWith(month) ? Number(lastDay.slice(8)) : lastDay && lastDay > `${month}-31` ? length(month) : 0);
    const w = weekPair(rows, "gsc", key, lastDay);
    return { key, label, goal: target, now, before: sum(days[key], prevMonth), gap, need: gap && left > 0 ? Math.ceil(gap / left) : null, pace: w.days === 7 ? Math.round(w.value / 7) : null };
  });
  if (!items.length) return null;
  const c = weekPair(rows, "gsc", "clicks", lastDay); const i = weekPair(rows, "gsc", "impressions", lastDay);
  return { month, prevMonth, prevLength: length(prevMonth), prevDays: items[0].before.days, lastDay, elapsed: lastDay?.startsWith(month) ? Number(lastDay.slice(8)) : lastDay > `${month}-31` ? length(month) : 0, items,
    goalCtr: Number(goal.impressions) > 0 && Number(goal.clicks) > 0 ? goal.clicks / goal.impressions : null, ctr: c.days === 7 && i.days === 7 && i.value ? c.value / i.value : null };
}

/** The latest 7-day snapshot of a dimension (page | query), with the one about a week earlier beside it. */
export function snapshot(rows, dim) {
  const pre = `${dim}_`;
  const days = new Map();
  for (const r of rows) {
    if (r.source !== "gsc" || !r.dimension || !r.metric.startsWith(pre) || !r.metric.endsWith("_7d")) continue;
    const key = dim === "page" ? pathOfUrl(r.dimension) : r.dimension;
    const m = r.metric.slice(pre.length, -3);
    if (!days.has(r.day)) days.set(r.day, new Map());
    const x = days.get(r.day).get(key) || days.get(r.day).set(key, { key, day: r.day }).get(key);
    x[m] = Number(r.value);
  }
  const all = [...days.keys()].sort();
  const end = all.pop() || null;
  if (!end) return { day: null, prevDay: null, rows: [] };
  const prevDay = all.filter((d) => d <= addDays(end, -6)).pop() || null;
  const before = prevDay ? days.get(prevDay) : new Map();
  return { day: end, prevDay, rows: [...days.get(end).values()].filter((x) => isNum(x.impressions)).map((x) => ({ ...x, prev: before.get(x.key) || null })).sort((a, b) => b.impressions - a.impressions) };
}

/** GA4 landing pages of the latest day: sessions, engaged sessions, key events by path. */
export function landings(rows) {
  const names = { landing_sessions_7d: "sessions", landing_engaged_sessions_7d: "engaged", landing_key_events_7d: "key_events" };
  const own = rows.filter((r) => r.source === "ga4" && names[r.metric] && r.dimension);
  const day = own.map((r) => r.day).sort().pop() || null;
  const m = new Map();
  for (const r of own) {
    if (r.day !== day) continue;
    const key = pathOfUrl(r.dimension);
    const x = m.get(key) || m.set(key, { key, day }).get(key);
    x[names[r.metric]] = (x[names[r.metric]] || 0) + Number(r.value);
  }
  return { day, rows: [...m.values()].sort((a, b) => (b.sessions || 0) - (a.sessions || 0)) };
}

export function indexing(rows) {
  const own = rows.filter((r) => r.source === "gsc" && r.metric === "url_indexed" && r.dimension);
  const day = own.map((r) => r.day).sort().pop() || null;
  return { day, byPath: new Map(own.filter((r) => r.day === day).map((r) => [pathOfUrl(r.dimension), Number(r.value)])) };
}

/** Everything known about one post's performance. */
export function articleMetrics(rows, slug) {
  const path = `/blog/${slug}/`;
  return { page: snapshot(rows, "page").rows.find((x) => x.key === path) || null, landing: landings(rows).rows.find((x) => x.key === path) || null, indexed: indexing(rows).byPath.get(path) };
}

/** How old the evidence from the website files is: they are read when Studio is built. */
const filesAs = (at) => (at ? `as of ${shortDay(todayIST(new Date(at)))}` : "at the last Studio build");

/** Our working thresholds. Shown in the app under "How these are chosen". */
export const RULES = { lowCtrImpressions: 100, lowCtr: 0.01, lowCtrPosition: 15, nearFrom: 8, nearTo: 20, nearImpressions: 50, noActionSessions: 20 };
const pc = (v) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;
/** Pages that are the next step themselves, or are not for buyers. "(not set)" is not a page at all. */
const NO_CTA = new Set(["/careers/", "/contact/", "/connect/"]);
const SEV = { high: 90, medium: 55, low: 15 };

/**
 * Real, evidence-backed things to fix or try, strongest first. Each has: what we saw, the action, who does it, how the
 * change is checked before it goes live, and which number tells if it worked.
 */
export function opportunities({ rows = [], articles = [], issues = [], filesAt = null }) {
  const out = [];
  const title = (path) => articles.find((a) => `/blog/${a.slug}/` === path)?.title || (path === "/" ? "Home page" : path);
  const slug = (path) => /^\/blog\/([a-z0-9-]+)\/$/.exec(path)?.[1] || null;
  const pages = snapshot(rows, "page");
  const when = pages.day ? `7 days to ${shortDay(pages.day)}` : "";
  // A post changed after this data was measured: its numbers describe the old version, so they can't justify a new change.
  const changed = new Set(articles.filter((x) => pages.day && (x.updated || x.date) > pages.day).map((x) => `/blog/${x.slug}/`));
  for (const p of pages.rows) {
    if (changed.has(p.key)) continue;
    const ctr = p.impressions ? (p.clicks || 0) / p.impressions : 0;
    const t = title(p.key);
    if (p.impressions >= RULES.lowCtrImpressions && ctr < RULES.lowCtr && p.position <= RULES.lowCtrPosition) {
      out.push({ key: `ctr:${p.key}`, kind: "snippet", slug: slug(p.key), score: 60 + Math.min(40, p.impressions / 50), impact: p.impressions >= 500 ? "High" : "Medium", title: `Rewrite the search title of “${t}”`,
        evidence: `Shown ${p.impressions.toLocaleString("en-IN")} times, clicked ${p.clicks || 0} (${pc(ctr)}), average position ${p.position.toFixed(1)}.`, source: "Google Search Console", when,
        action: "Write a new search title and description that answer the query plainly. The article itself stays the same.", owner: "Studio drafts, you approve", check: "Site build and blog checks on a branch", measure: "Click rate of this page, two full weeks after the change" });
    } else if (p.position >= RULES.nearFrom && p.position <= RULES.nearTo && p.impressions >= RULES.nearImpressions) {
      out.push({ key: `near:${p.key}`, kind: "near", slug: slug(p.key), score: 45 + Math.min(30, p.impressions / 50), impact: "Medium", title: `Push “${t}” up the first page`,
        evidence: `Average position ${p.position.toFixed(1)} with ${p.impressions.toLocaleString("en-IN")} impressions and ${p.clicks || 0} ${p.clicks === 1 ? "click" : "clicks"}.`, source: "Google Search Console", when,
        action: "Add links to it from two related posts and answer the top query in the first section.", owner: "Studio drafts, you approve", check: "Link check in the site build", measure: "Average position of this page after three weeks" });
    }
  }
  const idx = indexing(rows);
  const notIn = [...idx.byPath].filter(([, v]) => v === 0).map(([k]) => k);
  if (notIn.length) out.push({ key: "index", kind: "index", score: 85, impact: "High", title: `Ask Google to index ${notIn.length} ${notIn.length === 1 ? "page" : "pages"}`, evidence: `${notIn.slice(0, 3).map((p) => `“${title(p)}”`).join(", ")}${notIn.length > 3 ? ` and ${notIn.length - 3} more` : ""} ${notIn.length === 1 ? "was" : "were"} not in Google at the last check.`, source: "Google URL Inspection", when: shortDay(idx.day), action: "Use Request indexing in Search Console. Google offers no way to automate this.", owner: "You", check: "URL Inspection says “URL is on Google”", measure: "Indexed pages at the next check", list: notIn });
  const land = landings(rows);
  for (const l of land.rows) {
    if ((l.sessions || 0) >= RULES.noActionSessions && !(l.key_events > 0) && l.key.startsWith("/") && !NO_CTA.has(l.key)) {
      out.push({ key: `cta:${l.key}`, kind: "conversion", slug: slug(l.key), score: 50 + Math.min(20, l.sessions / 10), impact: "Medium", title: `Give readers of “${title(l.key)}” a next step`, evidence: `${l.sessions} visits started here and none led to a key event.`, source: "GA4", when: `7 days to ${shortDay(land.day)}`, action: "Add one clear link to the matching service page near the end.", owner: "Studio drafts, you approve", check: "Link check in the site build", measure: "Key events from this landing page after two weeks" });
    }
  }
  const noService = articles.filter((a) => !a.services.length && a.map?.service && a.map.service !== "none");
  if (noService.length) out.push({ key: "service-links", kind: "links", score: 70 + Math.min(15, noService.length / 3), impact: noService.length > 10 ? "High" : "Medium", slug: noService.length === 1 ? noService[0].slug : undefined, title: noService.length === 1 ? `Link “${noService[0].title}” to the service it supports` : `Link ${noService.length} posts to the service they support`, evidence: `${noService.length === 1 ? "The other posts that support a service link to one. This one does" : `${noService.length} of ${articles.length} posts do`} not link to a service page, so a reader who is ready has nowhere to go.`, source: "Read from the website files, not from a website check", when: filesAs(filesAt), action: "Link the closing line to the matching service page.", owner: "Studio drafts, you approve", check: "Link check in the site build", measure: "Visits to service pages that came from a post", list: noService.map((a) => `/blog/${a.slug}/`) });
  const orphans = articles.filter((a) => a.inbound === 0);
  if (orphans.length) out.push({ key: "orphans", kind: "links", score: 48 + orphans.length, impact: "Medium", title: `Link to ${orphans.length} ${orphans.length === 1 ? "post" : "posts"} no other post mentions`, evidence: `${orphans.slice(0, 2).map((a) => `“${a.title}”`).join(" and ")}${orphans.length > 2 ? ` and ${orphans.length - 2} more` : ""} can only be reached from the blog list.`, source: "Read from the website files, not from a website check", when: filesAs(filesAt), action: "Add one natural link from a related post to each.", owner: "Studio drafts, you approve", check: "Link check in the site build", measure: "Impressions of these posts after three weeks", list: orphans.map((a) => `/blog/${a.slug}/`) });
  for (const i of issues) {
    if (!["open", "fix_requested"].includes(i.status) || i.severity === "low") continue;
    out.push({ key: `issue:${i.id}`, kind: "issue", score: SEV[i.severity] || 20, impact: i.severity === "high" ? "High" : "Medium", title: checkWords(i.check_key).title, evidence: [pathOfUrl(i.url), i.detail].filter(Boolean).join(": "), source: "Website check", when: shortDay(String(i.last_seen).slice(0, 10)), action: checkWords(i.check_key).todo || "See Website checks for the fix.", owner: i.status === "fix_requested" ? "Studio, asked" : "You decide", check: "The next website check", measure: "The issue closes by itself", to: "/website" });
  }
  // Same evidence, different reader: a post for someone choosing a provider, about a service we sell, goes first.
  for (const o of out) { const m = o.slug && articles.find((a) => a.slug === o.slug)?.map; if (m) o.score += (m.service && m.service !== "none" ? 5 : 0) + (["decision", "consideration"].includes(m.stage) ? 5 : 0); }
  return out.sort((a, b) => b.score - a.score);
}
/** A running test is off the list. A finished one comes back after four weeks if the problem is still there. */
export const testHides = (t, now = Date.now()) => t.status === "running" || (t.status !== "planned" && now - Date.parse(t.updated_at) < 28 * 86400000);
/** Three next tests of different kinds, so one busy rule can't fill the list. */
export function topTests(opps, k = 3) {
  const out = []; const kinds = new Set();
  for (const o of opps) if (!kinds.has(o.kind)) { out.push(o); kinds.add(o.kind); }
  for (const o of opps) if (!out.includes(o)) out.push(o);
  return out.slice(0, k).sort((a, b) => b.score - a.score);
}
/** slug -> the strongest thing to improve, for the Content screen. */
export function improveMap(opps, articles = []) {
  const m = new Map();
  for (const o of opps) if (o.slug && !m.has(o.slug)) m.set(o.slug, { words: o.title, key: o.key });
  for (const a of articles) if (!m.has(a.slug) && a.map?.todo) m.set(a.slug, { words: a.map.todo, key: "editorial" });
  return m;
}
