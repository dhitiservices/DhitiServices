// AI Team (v6.6; UI-SPEC "V6.6 AI Team"): every AI helper working for Dhiti, in one place. The registry is code, not
// data: name, what it does, when it runs, what it reads and its planned status. `agentView` turns the loaded rows into
// what the page shows: a status chip, "Waiting for you: N", the last run, facts (each count MEASURED or UNAVAILABLE),
// recent activity and what it costs (only when a run recorded a cost; else UNAVAILABLE). Nothing here is guessed:
// a helper that has not started shows "Planned" or "Waiting for setup" and no numbers.
//
// Reads: the shared load (runs, content_items, social_posts, linkedin_connection, settings, storage_usage) plus
// backend.fetchTeam (companies, lead_activity, site_runs, site_issues, storage_purges, and since v6.10/v6.11
// competitors, opportunities, market_briefs and digests), loaded lazily by useTeam.
import { useCallback, useEffect, useState } from "react";
import { PenLine, Send, UsersRound, Gauge, HardDrive, Clapperboard, Linkedin, Radar, Newspaper } from "lucide-react";
import { RUN_KIND, TYPE_META, pausedText, PAUSABLE } from "./model.js";
import { storageState, mb } from "./learning.js";
import { sourceState, connectedCount, SOURCES, checkWords, pathOf } from "./site.js";
import { formatDateTime, formatDay, duration, weekStartIST, todayIST, addDays, dateOnly, formatDate } from "./format.js";
import { LEAD_STATUS } from "./leads.js";
import { COMPETITOR_MAX, briefWeekLabel, monthLabel, lastWeekStart, isMondayIST } from "./market.js";

export const AGENT_STATUS = {
  working: { label: "Working", tone: "ok" },
  waiting: { label: "Waiting for you", tone: "brand" },
  setup: { label: "Waiting for setup", tone: "warn" },
  paused: { label: "Paused", tone: "neutral" },
  planned: { label: "Planned", tone: "info" },
  attention: { label: "Needs attention", tone: "danger" },
};

/** The registry. `status` is the plan; the page shows the live state (agentView) on top of it. */
export const AGENTS = [
  {
    key: "blog-writer", name: "Blog writer", icon: PenLine, tile: "orange", status: "active",
    does: "Reads the news each week, plans the topics and writes the blogs. Fixes the ones you send back.",
    schedule: "New blogs every Monday. Blogs you send back are fixed every day.",
    reads: ["Studio's work log (weekly and fix-up runs)", "Blogs waiting in Review"],
  },
  {
    key: "publisher", name: "Publisher", icon: Send, tile: "teal", status: "active",
    does: "Puts each blog you approved live on the website at its planned time.",
    schedule: "Checks every 30 minutes for blogs that are due.",
    reads: ["Studio's work log (posting runs)", "Approved and live blogs"],
  },
  {
    key: "lead-researcher", name: "Lead researcher", subtitle: "Sales Intelligence", icon: UsersRound, tile: "purple", status: "active",
    does: "Finds travel companies that may need Dhiti, with dated public facts. You decide who Sales sees.",
    schedule: "In batches. Each batch shows up under Leads as New.",
    reads: ["Leads (companies)", "Lead history"],
  },
  {
    key: "website-monitor", name: "Website & SEO monitor", icon: Gauge, tile: "green", status: "active",
    does: "Checks the website every day (search, speed, broken links, uptime) and writes a report every Monday.",
    schedule: "Every day. The weekly report is built on Monday.",
    reads: ["Daily website checks", "Website issues"],
  },
  {
    key: "storage", name: "Storage clean-up", icon: HardDrive, tile: "gray", status: "active",
    does: "Deletes old copies of files nobody needs, so storage doesn't fill up.",
    schedule: "Every night at about 2:10 am.",
    reads: ["Clean-up log", "Storage used (measured)"],
  },
  {
    key: "media-maker", name: "Video, graphics and carousel maker", icon: Clapperboard, tile: "pink", status: "paused",
    does: "Makes reels, graphics and carousels from each blog.",
    schedule: "With the blogs, every Monday (when switched on).",
    reads: ["Settings (paused formats)", "Reels, graphics and carousels"],
  },
  {
    key: "linkedin", name: "LinkedIn poster", icon: Linkedin, tile: "blue", status: "paused",
    does: "Posts each live blog on the Dhiti Services LinkedIn page, after you OK the post.",
    schedule: "At the time you approve, once LinkedIn is connected.",
    reads: ["LinkedIn connection", "LinkedIn posts"],
  },
  {
    // v6.10 (UI-SPEC "V6.10 Market page"): Module 3, the helper called Scout.
    key: "market-watch", name: "Market & competitor watch", nick: "Scout", subtitle: "Scout · Market & Competitor Intelligence", icon: Radar, tile: "teal", status: "active", module: "Module 3",
    does: "Watches up to 8 competitors you confirm and the travel market. Writes a short brief every Monday, with sources, and suggests blog topics and lead searches.",
    schedule: "Competitor pages are checked every day. The brief is written every Monday.",
    reads: ["Competitors you confirmed or that wait for you", "Weekly market briefs", "Opportunities"],
  },
  {
    // v6.11 (UI-SPEC "V6.11 Reports page"): Module 4, the helper called Strategist.
    key: "digest", name: "Weekly digest & monthly leadership report", nick: "Strategist", subtitle: "Strategist · Reports", icon: Newspaper, tile: "yellow", status: "active", module: "Module 4",
    does: "Writes a weekly digest every Monday and a monthly report for leadership on the 1st, in English with a 5-line Marathi summary. Every number is counted from Studio's own records.",
    schedule: "Weekly digest every Monday. Monthly report on the 1st of the month.",
    reads: ["Digests written so far"],
  },
];
export const AGENT_BY_KEY = Object.fromEntries(AGENTS.map((a) => [a.key, a]));

/* ------------------------------------------------------------------ data */
/** Lazily loads backend.fetchTeam. team: null while loading; each part {rows, failed}. */
export function useTeam(backend) {
  const [team, setTeam] = useState(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    try { setTeam(await backend.fetchTeam()); setFailed(false); } catch { setFailed(true); }
  }, [backend]);
  useEffect(() => { if (backend?.fetchTeam) load(); }, [backend, load]);
  return { team, failed, load };
}

/* ------------------------------------------------------------------ helpers */
const M = (label, value, sub = null) => ({ label, value, kind: "measured", sub });
const U = (label, sub = "Couldn't load this. Try again later.") => ({ label, value: null, kind: "unavailable", sub });
const T = (label, value, sub = null) => ({ label, value, kind: null, sub }); // a time or a plan, not a number
const within = (iso, days) => iso && Date.now() - new Date(iso).getTime() <= days * 86400000;
const newest = (rows, key) => rows.reduce((best, r) => (r[key] && (!best || r[key] > best) ? r[key] : best), null);

/** Cost keys a run may record in runs.usage (numbers only). Anything else in usage is a count, not a cost. */
const COST_KEY = /(cost|usd|inr|price|credit|token)/i;
const COST_WORDS = (k) => k.replace(/_/g, " ").replace(/\busd\b/i, "(US$)").replace(/\binr\b/i, "(₹)").replace(/^./, (c) => c.toUpperCase());
export function costOf(runs) {
  const sums = new Map();
  let n = 0;
  for (const r of runs || []) {
    const u = r.usage && typeof r.usage === "object" ? r.usage : {};
    let any = false;
    for (const [k, v] of Object.entries(u)) {
      if (!COST_KEY.test(k) || typeof v !== "number" || !Number.isFinite(v)) continue;
      sums.set(k, (sums.get(k) || 0) + v);
      any = true;
    }
    if (any) n += 1;
  }
  if (!sums.size) return { kind: "unavailable", rows: [], note: "Not recorded yet. No run of this helper has saved a cost." };
  return {
    kind: "measured",
    rows: [...sums].map(([k, v]) => ({ label: COST_WORDS(k), value: v.toLocaleString("en-IN", { maximumFractionDigits: 2 }) })),
    note: `Added up from the ${n === 1 ? "1 run" : `${n} runs`} below that recorded it.`,
  };
}
const NO_COST = (why) => ({ kind: "unavailable", rows: [], note: why });

const RUN_WORDS = { succeeded: "Finished", failed: "Didn't work", running: "Working now" };
function runActivity(r) {
  const tone = r.status === "failed" ? "danger" : r.status === "running" ? "active" : "ok";
  const bits = [RUN_WORDS[r.status] || r.status, r.finished_at ? duration(r.started_at, r.finished_at) : null, r.status === "failed" && r.error ? r.error : null];
  return { at: r.started_at, title: RUN_KIND[r.kind] || "Studio run", sub: bits.filter(Boolean).join(" · "), tone };
}

/** Next Monday (or today, when it is Monday and the weekly run has not started yet). */
function nextMonday(runs) {
  const mon = weekStartIST();
  const today = todayIST();
  const ranToday = runs.some((r) => r.kind === "weekly" && String(r.started_at || "") >= new Date(`${today}T00:00:00+05:30`).toISOString());
  if (mon === today && !ranToday) return "Today";
  return formatDay(dateOnly(addDays(mon, 7)));
}

/* ------------------------------------------------------------------ the view of one agent */
/**
 * ctx: useData() plus { team, teamFailed } from useTeam.
 * Returns { state, note, last, waiting: {count, to, label} | null, facts, activity, cost, loading }.
 */
export function agentView(agent, ctx) {
  const runs = ctx.runs || [];
  const items = ctx.items || [];
  const team = ctx.team;
  const part = (k) => (team ? team[k] : null);
  const teamLoading = !team && !ctx.teamFailed;
  const partFailed = (k) => ctx.teamFailed || !!part(k)?.failed;

  switch (agent.key) {
    case "blog-writer": {
      const mine = runs.filter((r) => r.kind === "weekly" || r.kind === "jobs");
      const last = mine[0] || null;
      const blogs = items.filter((i) => i.type === "blog" && i.status === "pending_review");
      const sentBack = items.filter((i) => i.type === "blog" && i.status === "changes_requested");
      const state = last?.status === "failed" ? "attention" : blogs.length ? "waiting" : "working";
      return {
        state,
        note: last?.status === "failed" ? `The last run didn't work${last.error ? `: ${last.error}` : "."}` : null,
        last: last ? { at: last.started_at, ok: last.status !== "failed", label: RUN_KIND[last.kind] } : null,
        waiting: { count: blogs.length, to: blogs.length ? `/review/${blogs[0].id}` : "/review", label: blogs.length === 1 ? "blog to read" : "blogs to read" },
        facts: [
          M("Blogs waiting for your review", blogs.length),
          M("Blogs you sent back, being fixed", sentBack.length),
          T("Next new blogs", nextMonday(runs), "Every Monday. Fixes run every day."),
        ],
        activity: mine.slice(0, 10).map(runActivity),
        cost: costOf(mine.slice(0, 10)),
      };
    }
    case "publisher": {
      const mine = runs.filter((r) => r.kind === "publish");
      const lastRun = mine[0] || null;
      const blogs = items.filter((i) => i.type === "blog");
      const lastLive = blogs.filter((i) => i.published_at).sort((a, b) => b.published_at.localeCompare(a.published_at))[0] || null;
      const next = blogs.filter((i) => i.status === "approved" && i.scheduled_for && new Date(i.scheduled_for) > new Date()).sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for))[0] || null;
      const activity = [
        ...blogs.filter((i) => i.published_at).map((i) => ({ at: i.published_at, title: `Put live: ${i.body?.frontmatter?.title || i.title || "a blog"}`, sub: "On the website", tone: "ok", to: `/published/${i.id}` })),
        ...mine.filter((r) => r.status === "failed").map(runActivity),
      ].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 10);
      return {
        state: lastRun?.status === "failed" ? "attention" : "working",
        note: lastRun?.status === "failed" ? "The last posting run didn't work. It tries again on its own in 30 minutes." : null,
        last: lastRun ? { at: lastRun.started_at, ok: lastRun.status !== "failed", label: "Posting run" } : null,
        waiting: null,
        facts: [
          T("Last blog put live", lastLive ? formatDateTime(lastLive.published_at) : "None yet"),
          T("Next blog goes live", next ? formatDateTime(next.scheduled_for) : "Nothing approved and waiting"),
          M("Blogs put live in the last 30 days", blogs.filter((i) => within(i.published_at, 30)).length),
        ],
        activity,
        cost: NO_COST("Not recorded. It runs on GitHub Actions, which do not report a cost per run here."),
      };
    }
    case "lead-researcher": {
      if (teamLoading) return loadingView();
      if (partFailed("companies")) return { state: "working", note: null, last: null, waiting: null, facts: [U("New leads waiting for review"), U("With Sales"), U("Meetings booked")], activity: [], cost: NO_COST("Not recorded yet.") };
      const cos = part("companies").rows;
      const acts = part("leadActivity")?.rows || [];
      const names = new Map(cos.map((c) => [c.id, c.name]));
      const n = (s) => cos.filter((c) => c.status === s).length;
      const lastBatch = newest(cos, "created_at");
      const fresh = n("new");
      return {
        state: fresh ? "waiting" : "working",
        note: cos.length ? null : "No leads yet. The first batch shows up under Leads.",
        last: lastBatch ? { at: lastBatch, ok: true, label: "Last batch" } : null,
        waiting: { count: fresh, to: "/leads", label: fresh === 1 ? "new lead to review" : "new leads to review" },
        facts: [
          M("New leads waiting for your review", fresh),
          M("Handed to Sales, waiting for feedback", n("handed_to_sales")),
          M("Meetings booked", n("meeting_booked")),
          M("Leads kept in total", cos.length),
        ],
        activity: partFailed("leadActivity") ? [] : acts.slice(0, 10).map((a) => ({
          at: a.created_at,
          title: a.action === "loaded" ? `Found: ${names.get(a.company_id) || "a company"}`
            : a.action === "status" ? `${names.get(a.company_id) || "A lead"}: ${LEAD_STATUS[a.to_status]?.label || a.to_status}`
              : a.action === "note" ? `Note on ${names.get(a.company_id) || "a lead"}` : a.action === "contact_deleted" ? "A contact was deleted on request" : a.action,
          sub: a.actor === "sales" ? "Sales" : a.actor === "owner" ? "You" : "Studio",
          tone: "neutral", to: names.has(a.company_id) ? `/leads/${a.company_id}` : null,
        })),
        cost: NO_COST("Not recorded yet."),
      };
    }
    case "website-monitor": {
      if (teamLoading) return loadingView();
      if (partFailed("siteRuns")) return { state: "working", note: null, last: null, waiting: null, facts: [U("Open high issues"), U("Sources connected")], activity: [], cost: NO_COST("Not recorded.") };
      const wruns = part("siteRuns").rows;
      const issues = partFailed("siteIssues") ? null : part("siteIssues").rows;
      if (!wruns.length) {
        return {
          state: "setup", note: "Starts after you merge the pull request that adds the daily check.", last: null, waiting: null,
          facts: [{ label: "Sources connected", value: null, kind: "unavailable", sub: "No check has run yet." }], activity: [], cost: NO_COST("Not recorded."),
        };
      }
      const last = wruns[0];
      const open = issues ? issues.filter((x) => x.status === "open") : [];
      const errSources = SOURCES.filter((s) => sourceState(last, s.key).status === "error");
      const bad = last.ok === false || errSources.length > 0;
      return {
        state: bad ? "attention" : open.length ? "waiting" : "working",
        note: last.ok === false ? "The last daily check didn't finish." : errSources.length ? `${errSources.map((s) => s.short).join(" and ")} gave an error on the last check.` : null,
        last: { at: last.finished_at || last.started_at, ok: !bad, label: "Daily check" },
        waiting: issues ? { count: open.length, to: "/website", label: open.length === 1 ? "issue to decide on" : "issues to decide on" } : null,
        facts: [
          issues ? M("Open high issues", open.filter((x) => x.severity === "high").length) : U("Open high issues"),
          issues ? M("Open issues in total", open.length) : U("Open issues in total"),
          issues ? M("Fixes you asked for", issues.filter((x) => x.status === "fix_requested").length) : U("Fixes you asked for"),
          M("Sources connected", `${connectedCount(last)} of ${SOURCES.length}`),
        ],
        activity: [
          ...wruns.map((r) => ({ at: r.finished_at || r.started_at, title: r.ok === false ? "Daily check didn't finish" : "Daily check", sub: `${connectedCount(r)} of ${SOURCES.length} sources connected${r.pages_checked ? ` · ${r.pages_checked} pages` : ""}`, tone: r.ok === false ? "danger" : "ok", to: "/website" })),
          ...(issues || []).filter((x) => x.status === "fixed" && x.resolved_at).map((x) => ({ at: x.resolved_at, title: `Fixed: ${checkWords(x.check_key).title}`, sub: pathOf(x.url), tone: "ok", to: "/website" })),
        ].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 10),
        cost: NO_COST("Not recorded. It runs on GitHub Actions, which do not report a cost per run here."),
      };
    }
    case "storage": {
      const live = ctx.settings?.storage_sweep_live === true;
      const st = storageState(ctx.storage, live);
      const purges = part("purges");
      const rows = purges && !purges.failed ? purges.rows : null;
      const waitingCount = st?.level === "alert" ? 1 : 0;
      return {
        state: waitingCount ? "waiting" : live ? "working" : "paused",
        note: live ? null : "Automatic clean-up is off. You can turn it on in Settings, Storage.",
        last: rows?.[0] ? { at: rows[0].created_at, ok: true, label: "Last clean-up" } : null,
        waiting: { count: waitingCount, to: "/published?files=1", label: "storage is almost full" },
        facts: [
          st ? M("Storage used", `${Math.round(st.pct * 10) / 10}%`, `${st.usedWords} of ${mb(st.limit)}`) : U("Storage used", ctx.storageFailed ? "Couldn't check the storage right now." : "Not measured yet."),
          rows ? T("Last clean-up", rows[0] ? formatDateTime(rows[0].created_at) : "None yet") : teamLoading ? T("Last clean-up", "Loading…") : U("Last clean-up"),
        ],
        activity: (rows || []).slice(0, 10).map((p) => ({
          at: p.created_at, title: `Freed ${mb(p.bytes)}`, tone: "ok",
          sub: { superseded_version: "Old versions", src_after_final: "Working files after the final version", failed_7d: "Files of pieces that failed a week ago", published_cover_copy: "Spare cover copies", owner_remove_media: "Files you removed from a live post", one_time: "One-time clean-up" }[p.reason] || p.reason,
        })),
        cost: NO_COST("Not recorded. It runs inside the database."),
      };
    }
    case "media-maker": {
      const paused = ctx.paused || new Set();
      const all = PAUSABLE.every((t) => paused.has(t));
      const kids = items.filter((i) => i.type !== "blog").sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const waitingRows = kids.filter((i) => !paused.has(i.type) && i.status === "pending_review");
      return {
        state: all ? "paused" : waitingRows.length ? "waiting" : "working",
        note: all ? "Paused by you: blogs only for now." : pausedText(paused) || null,
        last: kids[0] ? { at: kids[0].created_at, ok: kids[0].status !== "failed", label: "Last piece made" } : null,
        waiting: all ? null : { count: waitingRows.length, to: waitingRows[0] ? `/review/${waitingRows[0].id}` : "/review", label: "pieces to check" },
        facts: all ? [T("Formats", "Reels, graphics and carousels are paused", "Change it in Settings, Each week.")] : [M("Pieces waiting for your check", waitingRows.length)],
        activity: kids.slice(0, 10).map((i) => ({ at: i.created_at, title: `${TYPE_META[i.type]?.label || "Piece"}: ${i.title || "untitled"}`, sub: paused.has(i.type) ? "Paused format" : null, tone: "neutral" })),
        cost: NO_COST("Not recorded yet."),
      };
    }
    case "linkedin": {
      const li = ctx.linkedin;
      const posts = ctx.socialPosts || [];
      const connected = li?.status === "connected";
      const toOk = ctx.postsToOk || [];
      const failed = posts.filter((p) => p.status === "failed" || p.comment_status === "failed");
      const state = !connected ? "setup" : li.paused ? "paused" : failed.length ? "attention" : toOk.length ? "waiting" : "working";
      const lastPost = posts.filter((p) => p.published_at).sort((a, b) => b.published_at.localeCompare(a.published_at))[0] || null;
      return {
        state,
        note: !connected ? "Waiting for LinkedIn approval." : li.paused ? "Paused by you in Settings, LinkedIn." : failed.length ? "A post or its comment didn't go out. Open Live to try again." : null,
        last: lastPost ? { at: lastPost.published_at, ok: true, label: "Last post" } : null,
        waiting: connected && !li.paused ? { count: toOk.length, to: toOk[0] ? `/review/${toOk[0].blog_item_id}?filter=all&focus=linkedin` : "/review", label: toOk.length === 1 ? "post to OK" : "posts to OK" } : null,
        facts: connected
          ? [M("Posts waiting for your OK", toOk.length), M("Posted in the last 30 days", posts.filter((p) => within(p.published_at, 30)).length)]
          : [T("Connection", li ? "Not connected yet" : "Not set up yet", "Studio posts only after LinkedIn approves the app and you connect the page.")],
        activity: posts.filter((p) => p.published_at || p.status === "failed").sort((a, b) => String(b.published_at || b.updated_at).localeCompare(String(a.published_at || a.updated_at))).slice(0, 10)
          .map((p) => ({ at: p.published_at || p.updated_at, title: p.status === "failed" ? "A post didn't go out" : "Posted on LinkedIn", sub: (p.caption || "").slice(0, 80), tone: p.status === "failed" ? "danger" : "ok" })),
        cost: NO_COST("Not recorded. LinkedIn posting has no cost per post."),
      };
    }
    case "market-watch": {
      if (teamLoading) return loadingView();
      if (partFailed("competitors") || partFailed("opportunities")) {
        return { state: "working", note: null, last: null, waiting: null, facts: [U("Competitors watched"), U("Suggested competitors waiting for you"), U("New opportunities")], activity: [], cost: NO_COST("Not recorded yet.") };
      }
      const comps = part("competitors").rows;
      const opps = part("opportunities").rows;
      const briefs = partFailed("marketBriefs") ? null : part("marketBriefs").rows;
      const watched = comps.filter((c) => c.status === "confirmed").length;
      const proposed = comps.filter((c) => c.status === "proposed");
      const fresh = opps.filter((o) => o.status === "new").length;
      const waiting = proposed.length + fresh;
      const lastBrief = briefs?.[0] || null;
      const words = waiting === 1 ? (proposed.length ? "suggested competitor to decide on" : "new idea to decide on")
        : !fresh ? "suggested competitors to decide on" : !proposed.length ? "new ideas to decide on" : "competitors and ideas to decide on";
      return {
        state: waiting ? "waiting" : !comps.length && !briefs?.length ? "setup" : "working",
        note: !comps.length && !briefs?.length ? "Writes its first brief on Monday and suggests competitors for you to confirm." : null,
        last: lastBrief ? { at: lastBrief.created_at, ok: true, label: "Last brief" } : null,
        waiting: { count: waiting, to: "/market", label: words },
        facts: [
          M("Competitors watched", `${watched} of ${COMPETITOR_MAX}`),
          M("Suggested competitors waiting for you", proposed.length),
          M("New opportunities", fresh),
          M("Opportunities queued", opps.filter((o) => o.status === "queued").length),
          briefs ? T("Last brief", lastBrief ? `${briefWeekLabel(lastBrief.week_start)}: ${lastBrief.nothing_material ? "nothing material" : `${lastBrief.item_count} ${lastBrief.item_count === 1 ? "item" : "items"}`}` : "None yet", "Every Monday.") : U("Last brief"),
        ],
        activity: [
          ...(briefs || []).map((b) => ({ at: b.created_at, title: b.nothing_material ? "Weekly brief: nothing material" : `Weekly brief: ${b.item_count} ${b.item_count === 1 ? "item" : "items"}`, sub: `Week of ${briefWeekLabel(b.week_start)} · ${b.changes_read || 0} competitor changes read`, tone: "ok", to: "/market" })),
          ...proposed.map((c) => ({ at: c.created_at, title: `Suggested: ${c.name}`, sub: "Waiting for your yes or no", tone: "neutral", to: "/market#competitors" })),
        ].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 10),
        cost: NO_COST("Not recorded yet."),
      };
    }
    case "digest": {
      if (teamLoading) return loadingView();
      if (partFailed("digests")) return { state: "working", note: null, last: null, waiting: null, facts: [U("Last week's digest"), U("Digests written")], activity: [], cost: NO_COST("Not recorded yet.") };
      const rows = part("digests").rows;
      const weekly = rows.filter((x) => x.kind === "weekly").sort((a, b) => String(b.period_start).localeCompare(String(a.period_start)));
      const monthly = rows.filter((x) => x.kind === "monthly").sort((a, b) => String(b.period_start).localeCompare(String(a.period_start)));
      const lw = lastWeekStart();
      const hasLast = weekly.some((x) => String(x.period_start).slice(0, 10) === lw);
      const latest = [...rows].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] || null;
      // Not written yet: on Monday it is still on its way; from Tuesday it is late.
      const late = !hasLast && rows.length > 0 && !isMondayIST();
      return {
        state: !rows.length ? "setup" : late ? "attention" : "working",
        note: !rows.length ? "Writes the first weekly digest on Monday." : late ? `Not written yet: last week's digest (${briefWeekLabel(lw)}).` : !hasLast ? "Last week's digest is written today." : null,
        last: latest ? { at: latest.created_at, ok: true, label: latest.kind === "monthly" ? "Last monthly report" : "Last digest" } : null,
        waiting: null,
        facts: [
          T("Last week's digest", hasLast ? "Written" : "Not written yet", `Week of ${briefWeekLabel(lw)}.`),
          T("Last monthly report", monthly[0] ? monthLabel(monthly[0].period_start) : "None yet"),
          M("Weekly digests written", weekly.length),
          M("Monthly reports written", monthly.length),
        ],
        activity: rows.slice(0, 10).map((x) => ({
          at: x.created_at,
          title: x.kind === "monthly" ? `Monthly report: ${monthLabel(x.period_start)}` : `Weekly digest: ${briefWeekLabel(x.period_start)}`,
          sub: "English, with a Marathi summary", tone: "ok", to: `/reports?kind=${x.kind}`,
        })),
        cost: NO_COST("Not recorded yet."),
      };
    }
    default:
      return { state: "planned", note: `Coming next${agent.module ? ` (${agent.module})` : ""}. Nothing runs yet, so there are no numbers.`, last: null, waiting: null, facts: [], activity: [], cost: NO_COST("Nothing runs yet.") };
  }
}

function loadingView() {
  return { state: "working", loading: true, note: null, last: null, waiting: null, facts: [], activity: [], cost: NO_COST("Loading…") };
}

/** Summary for Today: total waiting across the team and the helpers that need attention. */
export function teamSummary(ctx) {
  let waiting = 0;
  const attention = [];
  for (const a of AGENTS) {
    const v = agentView(a, ctx);
    if (v.loading) continue;
    waiting += v.waiting?.count || 0;
    if (v.state === "attention") attention.push(a.name);
  }
  return { waiting, attention, loading: !ctx.team && !ctx.teamFailed };
}

export const shortDate = (iso) => formatDate(iso, { day: "numeric", month: "short" });
