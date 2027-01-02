// One content lifecycle (Studio v8). Every blog, update and idea is one "piece" on one path:
//   idea, research, draft, quality, preview, approve, schedule, publish, verify, measure, improve.
// Pure functions over what is already loaded plus the build-time article index, so Today, Content and Calendar always
// agree. A step without evidence says so; nothing is assumed done.
import { todayIST, formatDate, dateOnly } from "./format.js";
import { CHANNELS } from "./channels.js";
import { isStuck, JOBS, publishState } from "./truth.js";

const DAY = 86400000;
/** The publisher runs once on a go-live day. A post a full day past its time was not picked up. */
export const OVERDUE_MS = DAY;
/** Approved with no date: the publisher reads that as "due now" (engine isDue), so it must never look safe. */
export const isUndated = (item) => item?.status === "approved" && !item.scheduled_for;
/** Something ready to read that has waited this long is an overdue decision. */
export const WAITING_MS = 3 * DAY;
/** A draft takes a run, not a week. Older than this it was started and never finished. */
const STALLED_DAYS = 3;

export const STAGES = [
  { value: "all", label: "All" },
  { value: "idea", label: "Ideas" },
  { value: "making", label: "In progress" },
  { value: "review", label: "For you" },
  { value: "scheduled", label: "Scheduled" },
  { value: "live", label: "Live" },
  { value: "improve", label: "To improve" },
];

export const slugOf = (item) => item?.body?.refresh?.slug || item?.body?.slug || item?.body?.frontmatter?.slug || slugFromUrl(item?.published_url);
export function slugFromUrl(u) {
  const m = /\/blog\/([a-z0-9-]+)\/?/.exec(String(u || ""));
  return m ? m[1] : null;
}
export const isUpdate = (item) => !!item?.body?.refresh;
export const isOverdue = (item, now = Date.now()) => item?.status === "approved" && !!item.scheduled_for && new Date(item.scheduled_for).getTime() < now - OVERDUE_MS;
export const daysSince = (t, now = Date.now()) => Math.max(0, Math.floor((now - new Date(t).getTime()) / DAY));

/**
 * What would happen if an approved post were published now, from the live file's fingerprint:
 *   stale   an update written from an older version of the live post: the publisher refuses it
 *   exists  a new post whose address is already live
 *   clear   nothing in the way    unknown   the index does not hold enough to say
 * `builtAt` is when the article index was made. An update written after that may rest on a newer live post than the
 * index knows, so a different fingerprint proves nothing and the answer is unknown, not stale.
 */
export function publishCheck(item, articles, builtAt = null) {
  const slug = slugOf(item);
  if (!slug) return { state: "unknown", words: "Studio can't tell which page this belongs to." };
  const live = articles.find((a) => a.slug === slug);
  const from = item.body?.refresh?.live?.sha256;
  if (isUpdate(item)) {
    if (!live || !from) return { state: "unknown", words: "Studio can't compare this update with the live post." };
    if (live.sha256 !== from && builtAt && item.created_at && Date.parse(item.created_at) > Date.parse(builtAt)) return { state: "unknown", words: "This update is newer than Studio's copy of the website, so Studio can't compare them. The publisher checks the live post again before it goes out." };
    return live.sha256 === from
      ? { state: "clear", words: "The live post has not changed since this update was written." }
      : { state: "stale", words: "The live post changed after this update was written, so publishing it would undo newer work. The publisher refuses it." };
  }
  return live ? { state: "exists", words: "A post with this address is already live." } : { state: "clear", words: "Not on the website yet." };
}

/** Why this blog must not be approved or put live, in a few words, or null. Only what the index can prove. */
export function publishBlock(item, articles, builtAt = null) {
  if (item?.type !== "blog" || !["pending_review", "approved", "changes_requested"].includes(item.status)) return null;
  const c = publishCheck(item, articles, builtAt);
  return c.state === "stale" ? { short: "Written from an older version of the live post", words: c.words } : c.state === "exists" ? { short: "Already live on the website", words: c.words } : null;
}

function stageOfItem(i) {
  switch (i.status) {
    case "generating": case "failed": case "changes_requested": return "making";
    case "pending_review": case "awaiting_voiceover": return "review";
    case "approved": return "scheduled";
    case "published": return "live";
    default: return null; // rejected
  }
}

/**
 * The two dates of a live post, kept apart: the day it first went live and, when its text was changed later, the day of
 * the newest change. From the post's own file. Without a file, Studio's own record of the first go-live (`items` of that
 * post); an update is never taken for the first time, and a day nobody recorded stays null.
 */
export function liveDates(article, items = []) {
  const first = items.filter((i) => i.status === "published" && i.published_at && !isUpdate(i)).map((i) => istDay(i.published_at)).sort()[0] || null;
  const published = article?.date || first;
  const updated = article?.updated && (!published || article.updated > published) ? article.updated : null;
  return { published, updated };
}

/** All pieces, newest first; a live post stands at the day it first went live, never at the day of an update. `improve` is a flag on live pieces as well as a filter. */
export function buildPieces({ items = [], topics = [], articles = [], plan = [], improve = new Map(), now = Date.now() }) {
  const out = [];
  const bySlug = new Map(articles.map((a) => [a.slug, a]));
  const claimed = new Set();
  const topicsWithBlog = new Set();
  const topicDate = new Map(topics.map((t) => [t.id, t.planned_publish_date]));
  for (const i of items) {
    if (i.type !== "blog") continue;
    if (i.topic_id) topicsWithBlog.add(i.topic_id); // also when it was turned down: a "no" must not come back as an idea
    const stage = stageOfItem(i);
    if (!stage) continue;
    const slug = slugOf(i);
    const article = slug ? bySlug.get(slug) : null;
    if (stage === "live") {
      if (slug && claimed.has(slug)) continue;
      if (slug) claimed.add(slug);
    }
    const dates = stage === "live" ? liveDates(article, slug ? items.filter((x) => x.type === "blog" && slugOf(x) === slug) : [i]) : null;
    out.push({
      key: `item:${i.id}`, id: i.id, slug, stage, update: isUpdate(i), item: i, article: article || null,
      title: i.body?.frontmatter?.title || i.title || article?.title || "Untitled", category: i.body?.frontmatter?.category || article?.category || "",
      date: dates ? dates.published : i.scheduled_for || i.updated_at || i.created_at, updated: dates?.updated || null,
      planned: stage === "live" ? null : i.scheduled_for || topicDate.get(i.topic_id) || null, undated: isUndated(i),
      stalled: i.status === "generating" && daysSince(i.updated_at || i.created_at, now) >= STALLED_DAYS, overdue: isOverdue(i, now), failed: i.status === "failed", improve: stage === "live" ? improve.get(slug) || null : null,
    });
  }
  for (const a of articles) {
    if (claimed.has(a.slug)) continue;
    out.push({ key: `live:${a.slug}`, id: null, slug: a.slug, stage: "live", update: false, item: null, article: a, title: a.title, category: a.category, date: a.date, updated: liveDates(a).updated, overdue: false, failed: false, improve: improve.get(a.slug) || null });
  }
  for (const t of topics) {
    if (!["planned", "producing", "failed"].includes(t.status) || topicsWithBlog.has(t.id)) continue;
    out.push({ key: `topic:${t.id}`, id: t.id, slug: null, stage: t.status === "producing" ? "making" : "idea", update: false, item: null, article: null, topic: t, title: t.title, category: t.category || "", date: t.planned_publish_date || t.created_at, planned: t.planned_publish_date || null, stalled: t.status === "producing" && daysSince(t.created_at, now) >= STALLED_DAYS, overdue: false, failed: t.status === "failed", improve: null });
  }
  // The editorial plan: an idea until Studio holds a topic or a post for it, whatever became of that post.
  const known = new Set([...articles.map((a) => a.slug), ...items.filter((i) => i.type === "blog").map(slugOf)]);
  const words = new Set(topics.map((t) => norm(t.primary_keyword)).filter(Boolean));
  for (const a of plan) {
    if (a.status !== "planned" || known.has(a.slug) || words.has(norm(a.keyword))) continue;
    out.push({ key: `plan:${a.slug}`, id: null, slug: a.slug, stage: "idea", update: false, item: null, article: null, plan: a, title: a.title, category: a.capability_name || "", date: a.date, planned: a.date, overdue: false, failed: false, improve: null });
  }
  return out.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
}

/**
 * What happened on the website, as calendar entries: each post once on the day it first went live, and each known update
 * on its own day as an update. An update that Studio published and the date in the post's file are one event, not two.
 * A re-check that left the text as it was (check_only) is not an update. `filesAt`: when the post files were read; a date in
 * them cannot come from an update that Studio published after that.
 */
export function liveEvents({ pieces = [], items = [], filesAt = null }) {
  const out = [];
  for (const p of pieces) {
    if (p.stage !== "live") continue;
    const id = p.slug || p.id;
    const own = p.slug ? items.filter((i) => i.type === "blog" && slugOf(i) === p.slug) : [p.item].filter(Boolean);
    const { published, updated } = liveDates(p.article, own);
    if (published) out.push({ key: `live:${id}`, day: published, kind: "live", piece: p });
    const ups = own.filter((i) => i.status === "published" && i.published_at && isUpdate(i) && !i.body.refresh.check_only);
    const days = new Set(ups.map((i) => istDay(i.published_at)).filter((d) => d !== published));
    for (const d of days) out.push({ key: `updated:${id}:${d}`, day: d, kind: "updated", piece: p });
    const same = days.has(updated) || ups.some((i) => i.body.frontmatter?.updated === updated && (!filesAt || Date.parse(i.published_at) <= Date.parse(filesAt)));
    if (updated && !same) out.push({ key: `updated:${id}:${updated}`, day: updated, kind: "updated", piece: p });
  }
  return out;
}

/** Posts that went live or were updated after a day, by the dates in their files: older findings may not hold for them. */
export const changedAfter = (articles = [], at = null) => (at ? articles.filter((a) => (liveDates(a).updated || a.date || "") > istDay(at)) : []);

/** Skipped ideas that can come back as an idea. One that already has a blog would not return to any list. */
export const skippedIdeas = (topics = [], items = []) => topics.filter((t) => t.status === "skipped" && !items.some((i) => i.type === "blog" && i.topic_id === t.id));

/** Each kind of work: posts live, posts on the way, and the day of the next one. Shows where the site says too little. */
export function coverage({ capabilities = [], articles = [], pieces = [] }) {
  return capabilities.map((c) => {
    const ahead = pieces.filter((p) => p.stage !== "live" && p.plan?.capability === c.key).sort((a, b) => a.planned.localeCompare(b.planned));
    return { ...c, live: articles.filter((a) => a.map?.capability === c.key).length, ahead: ahead.length, next: ahead[0] || null };
  });
}

/** The topic shown for a piece: the editorial map first, then its own category, in sentence case so both lists match. */
export const topicOf = (p) => { const t = p.article?.map?.topic || p.category || ""; return t ? t[0].toUpperCase() + t.slice(1) : ""; };
const norm = (s) => String(s || "").toLowerCase();
export function filterPieces(pieces, { stage = "all", q = "", topic = "all" } = {}) {
  const words = norm(q).split(/\s+/).filter(Boolean);
  return pieces.filter((p) => {
    if (stage === "improve" ? !p.improve : stage !== "all" && p.stage !== stage) return false;
    if (topic !== "all" && topicOf(p) !== topic) return false;
    if (!words.length) return true;
    const hay = norm([p.title, p.category, p.slug, p.article?.map?.keyword, p.topic?.primary_keyword, p.plan?.keyword, p.article?.map?.topic].join(" "));
    return words.every((w) => hay.includes(w));
  });
}
export const stageCounts = (pieces) => Object.fromEntries(STAGES.map((s) => [s.value, filterPieces(pieces, { stage: s.value }).length]));

/** The day in India: a timestamp is moved to India time first, so 01:30 on 2 January never reads as 1 January. */
export const istDay = (v) => (String(v).length === 10 ? String(v) : new Date(Date.parse(v) + 330 * 60000).toISOString().slice(0, 10));
const day = (v) => (v ? formatDate(dateOnly(istDay(v)), { day: "numeric", month: "short", year: "numeric" }) : null);

/**
 * The eleven steps of one piece with the evidence for each: state is done | now | todo | unknown. `unknown` is for a
 * live post Studio did not make itself: it went live another way, so its early steps were never recorded here.
 */
export function stepsOf(piece, { topic, metrics, packs = [], metricsFailed = false } = {}) {
  const i = piece.item;
  const a = piece.article;
  const b = i?.body || {};
  const live = piece.stage === "live";
  const outside = live && !i;
  const claims = Array.isArray(b.claims) ? b.claims.length : 0;
  const round = b.review?.round;
  const avg = b.review?.average ?? b.review?.avg;
  const s = [];
  const add = (key, label, state, note) => s.push({ key, label, state, note });
  const past = (done) => (done ? "done" : outside ? "unknown" : "todo");
  const rec = outside ? "Published outside Studio, not recorded here" : null;
  add("idea", "Idea", past(!!(i || piece.topic || piece.plan)), topic?.rationale || piece.topic?.rationale || (piece.plan ? "In the editorial plan" : rec || "Planned"));
  add("research", "Research", past(!!(claims || topic?.brief_id || piece.topic?.brief_id)), claims ? `${claims} checked ${claims === 1 ? "fact" : "facts"} with sources` : a ? `${a.sources} outside ${a.sources === 1 ? "source" : "sources"} linked` : piece.plan ? `${n(piece.plan.sources.length, "source", "sources")} found, still to be opened and checked` : rec || "From the weekly research");
  add("draft", "Draft with sources", past(!!i && i.status !== "generating"), i ? `Version ${i.version || 1}` : a ? `${a.words.toLocaleString("en-IN")} words` : "Not written yet");
  add("quality", "Quality review", past(avg != null), avg != null ? `Average ${avg} of 10${round ? `, round ${round}` : ""}` : rec || "No score recorded");
  add("preview", "Preview", past(!!i && !["generating", "failed"].includes(i.status)), i ? "Open it in Review to read the full preview" : rec || "After the draft");
  add("approve", "Your approval", past(!!i?.approved_at), i?.approved_at ? `Approved ${day(i.approved_at)}` : rec || "Waits for you");
  add("schedule", "Scheduled", past(!!i?.scheduled_for && !!i?.approved_at), i?.scheduled_for && i?.approved_at ? `For ${day(i.scheduled_for)}` : rec || "After approval");
  add("publish", "Published", live ? "done" : "todo", live ? (piece.date ? `Live since ${day(piece.date)}` : "Live, the first day is not on record") : i?.error && i.status === "approved" ? `Stopped: ${i.error}` : piece.overdue ? "Its date passed and it did not go out" : "Not yet");
  const seen = metrics?.indexed;
  add("verify", "Verified", live ? (a ? "done" : "unknown") : "todo", live ? (a ? `In the website files${seen === 1 ? ", and Google has indexed it" : seen === 0 ? ", but Google had not indexed it at the last check" : ""}` : "Not found in the website files") : "After it is live");
  const posted = packs.filter((p) => p.status === "posted").length;
  add("measure", "Measured", metrics?.page || metrics?.landing ? "done" : live ? "unknown" : "todo", metrics?.page ? `${metrics.page.impressions} impressions, ${metrics.page.clicks} clicks in the 7 days to ${day(metrics.page.day)}` : live ? "No search data for this post yet" : posted ? "" : "After it is live");
  add("improve", "Improve", piece.improve ? "now" : live ? (metricsFailed ? "unknown" : "done") : "todo", piece.improve?.words || (live ? (metricsFailed ? "Couldn't load the numbers" : "Nothing flagged") : "After it is measured"));
  if (!live) {
    // A gap before a finished step means "not recorded", not "still to do"; the step after the last finished one is now.
    const last = s.reduce((n, x, k) => (x.state === "done" ? k : n), -1);
    s.forEach((x, k) => { if (k < last && x.state !== "done") x.state = "unknown"; });
    if (s[last + 1]) s[last + 1].state = "now";
  }
  return s;
}

/* ------------------------------------------------------------------ run health */
// The rhythm in .github/workflows and the writing schedule. Search and visit numbers arrive with the Monday website check.
const HEALTH = () => [
  { key: "writing", label: "Blog writing", every: "Mondays and Thursdays", max: JOBS.writing.max },
  { key: "publish", label: "Publishing", every: "On publish days", max: 4 },
  { key: "site", label: "Website check", every: "Every Monday", max: JOBS.site.max },
  { key: "search", label: "Google Search data", every: "With the website check, about 3 days late", max: 11 },
  { key: "visits", label: "Visitor data", every: "With the website check, one day late", max: 9 },
];
/**
 * When each automatic job last left a trace, and what that means:
 *   ok      ran on time             failed  the newest run ended in an error
 *   stale   older than its rhythm   idle    the publisher had nothing due, so silence is normal
 *   never   no run on record        unknown not loaded, so nothing is claimed
 * The dashboard cannot see whether a schedule was paused on purpose, so it never says who stopped it.
 * `items`: a quiet publisher is late only when an approved post has passed its time.
 */
export function runHealth({ runs = null, siteRuns = null, metrics = null, items = [] }, now = Date.now()) {
  const newest = (rows) => [...rows].sort((a, b) => String(a.started_at).localeCompare(String(b.started_at))).pop() || null;
  const run = (kinds) => (runs ? newest(runs.filter((r) => kinds.includes(r.kind))) : undefined);
  const lastDay = (source, metric) => { const d = (metrics || []).filter((m) => m.source === source && m.metric === metric && !m.dimension && m.value != null).map((m) => m.day).sort().pop(); return d ? { started_at: d } : null; };
  const last = {
    writing: run(["weekly", "manual"]), publish: run(["publish"]), site: siteRuns ? newest(siteRuns) : undefined,
    search: metrics ? lastDay("gsc", "clicks") : undefined, visits: metrics ? lastDay("ga4", "sessions") : undefined,
  };
  const pub = runs ? publishState({ runs, items }, now) : null; // one answer with Settings, AI Team and Review (lib/truth.js)
  return HEALTH().map((h) => {
    const r = last[h.key];
    if (r === undefined) return { ...h, at: null, state: "unknown", words: "Not loaded" };
    if (!r) return { ...h, at: null, state: h.key === "publish" ? pub.state : "never", words: "No run on record" };
    const t = r.started_at;
    const age = daysSince(String(t).length === 10 ? `${t}T12:00:00+05:30` : t, now);
    const out = { ...h, at: t, age };
    if (r.status === "failed" || r.ok === false) return { ...out, state: "failed", words: `Failed ${day(t)}` };
    if (h.key === "publish" && pub.state === "idle") return { ...out, state: "idle", words: pub.due ? `${pub.due} due now` : `Nothing due since ${day(t)}` };
    if (h.key === "publish" ? pub.state === "ok" : age <= h.max) return { ...out, state: "ok", words: age === 0 ? "Today" : age === 1 ? "Yesterday" : `${age} days ago` };
    return { ...out, state: "stale", words: `Nothing since ${day(t)}` };
  });
}

/* ------------------------------------------------------------------ Today: overdue decisions and the top three */
const channelName = (k) => CHANNELS.find((c) => c.key === k)?.label || k;
export function overdueDecisions({ items = [], articles = [], followups = [], packs = [], builtAt = null, now = Date.now() }) {
  const out = [];
  const today = todayIST(new Date(now));
  const since = (ymd) => Math.max(0, Math.round((Date.parse(today) - Date.parse(ymd)) / DAY)); // calendar days
  for (const i of items) {
    if (i.type !== "blog") continue;
    const title = i.body?.frontmatter?.title || i.title;
    if (isOverdue(i, now) || isUndated(i)) {
      const c = publishCheck(i, articles, builtAt);
      out.push({ key: i.id, kind: "approved", item: i, title, days: daysSince(i.scheduled_for || i.approved_at || i.updated_at, now), undated: isUndated(i), check: i.error ? "stopped" : c.state, why: i.error || c.words, to: `/content/${i.id}`, update: isUpdate(i) });
    } else if (i.status === "pending_review" && new Date(i.updated_at || i.created_at).getTime() < now - WAITING_MS) {
      out.push({ key: i.id, kind: "review", waiting: true, item: i, title, days: daysSince(i.updated_at || i.created_at, now), why: "Ready to read, waiting for your yes or no.", to: `/review/${i.id}`, update: isUpdate(i) });
    }
  }
  for (const p of packs) {
    const title = articles.find((a) => a.slug === p.slug)?.title || p.slug;
    const row = { key: p.id, kind: "channel", title, to: `/content/${p.slug}?channel=${p.channel}` };
    if (p.status === "failed") out.push({ ...row, failed: true, days: daysSince(p.updated_at, now), why: `${channelName(p.channel)}: did not go out` });
    else if (p.status === "approved" && p.scheduled_for && p.scheduled_for <= today) out.push({ ...row, today: p.scheduled_for === today, days: since(p.scheduled_for), why: `${channelName(p.channel)}: ${p.scheduled_for === today ? "post it today" : "its day passed, not marked as posted"}` });
  }
  for (const f of followups) if (f.due_on && f.due_on < today) out.push({ key: `lead:${f.company_id}`, kind: "lead", title: f.name, days: since(f.due_on), why: f.next_step || "Follow-up date passed.", to: `/leads/${f.company_id}` });
  return out.sort((a, b) => b.days - a.days);
}

const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
/** What to do now, each with its reason; Today shows the first three and the rest on request. Order: what is broken, what is late, what earns most. */
export function topActions({ needs, overdue = [], leads = null, tests = [], health = [], packs = [] }) {
  const out = [];
  if (needs?.failed) out.push({ key: "failed", tone: "danger", title: needs.failed.label, why: needs.failed.why || "Open it to see what happened and try again.", cta: needs.failed.action, to: needs.failed.to });
  const late = overdue.filter((o) => o.kind === "approved");
  if (late.length) {
    const by = (k) => late.filter((o) => k.includes(o.check)).length;
    const stale = by(["stale"]); const exists = by(["exists"]); const stopped = by(["stopped"]); const rest = late.length - stale - exists - stopped;
    const why = [stale ? `${n(stale, "was", "were")} written from an older version of a live post and can't be used as is` : "", exists ? `${n(exists, "is", "are")} already live at that address` : "", stopped ? `${n(stopped, "was", "were")} stopped by the publisher's checks` : "", rest ? `${rest} would go live as soon as publishing runs` : ""].filter(Boolean).join("; ");
    out.push({ key: "overdue", tone: "warn", title: `Decide on ${n(late.length, "approved post", "approved posts")} ${late.every((o) => o.undated) ? "with no date" : `past ${late.length === 1 ? "its date" : "their dates"}`}`, why: `${why[0].toUpperCase()}${why.slice(1)}.`, cta: "Decide", to: late.length === 1 ? late[0].to : "/content?stage=scheduled" });
  }
  for (const r of needs?.rows || []) {
    const why = { blogs: "It can only be scheduled after you say yes.", pics: "They go out with the blog.", voice: "The reel waits for your recording.", posts: "It goes out once the blog is live.", guides: "Your answer changes how the next posts are written.", storage: "When it is full, new pictures and files can't be saved." }[r.key];
    out.push({ key: r.key, title: r.label[0].toUpperCase() + r.label.slice(1), why, ...(r.key === "storage" ? { tone: "warn" } : {}), cta: r.key === "storage" ? r.cta : "Open", to: r.to, mins: r.mins });
  }
  const post = overdue.filter((o) => o.kind === "channel");
  if (post.length) out.push({ key: "channels", tone: post.some((o) => o.failed) ? "danger" : "warn", title: post.length === 1 ? `Post it or move it: ${post[0].title}` : `${post.length} channel posts to post or move`, why: post.length === 1 ? `${post[0].why}.` : "Their day has come. Studio does not post them by itself.", cta: "Open", to: post[0].to });
  const waitingPacks = packs.filter((p) => p.status === "pending_review").length;
  if (waitingPacks) out.push({ key: "packs", title: `${n(waitingPacks, "channel post", "channel posts")} to approve`, why: "Each channel has its own preview and its own yes.", cta: "Open", to: "/content?stage=live&pack=review" });
  const due = overdue.filter((o) => o.kind === "lead").length;
  if (due) out.push({ key: "followups", tone: "warn", title: `${n(due, "lead follow-up is", "lead follow-ups are")} late`, why: "A next step was promised and its date has passed.", cta: "Open", to: "/leads?view=followups" });
  const broke = health.filter((h) => h.state === "failed");
  if (broke.length) out.push({ key: "jobs", tone: "danger", title: `${broke[0].label} ended in an error`, why: `${broke[0].words}. The last good result is still in use.`, cta: "See what happened", to: broke[0].key === "site" ? "/website" : "/settings#runs" });
  const stale = health.filter((h) => h.state === "stale");
  if (stale.length) out.push({ key: "stale", tone: "warn", title: stale.length === 1 ? `${stale[0].label} is not running` : `${stale.length} automatic jobs are not running`, why: `${stale.map((h) => h.label).join(", ")}: no new run since ${day(stale.map((h) => h.at).sort().pop())}, so anything from them is old. Restarting needs your OK.`, cta: "See status", to: "/settings#runs" });
  if (leads?.new) out.push({ key: "leads", title: `Review ${n(leads.new, "new company", "new companies")}`, why: leads.top ? `Sales sees a company only after your yes. Start with the best fit, score ${leads.top.score} of 100.` : "Sales sees a company only after your yes.", cta: "Start", to: leads.top ? `/leads/${leads.top.id}` : "/leads" });
  if (tests[0]) out.push({ key: "growth", title: tests[0].title, why: tests[0].evidence, cta: "See why", to: "/growth" });
  return out;
}

/** Requests the owner made with a button that no run has finished yet, oldest first. `stuck`: started, and no end on record. */
export const openJobs = (jobs = [], now = Date.now()) => jobs.filter((j) => ["queued", "running"].includes(j.status)).map((j) => ({ ...j, stuck: isStuck(j, now) })).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
