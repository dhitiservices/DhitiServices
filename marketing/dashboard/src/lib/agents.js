// AI Team (v6.6; UI-SPEC "V6.6 AI Team"): every AI helper working for Dhiti, in one place. The registry is code, not
// data: name, what it does, when it runs, what it reads and its planned status. `agentView` turns the loaded rows into
// what the page shows: a status chip, "Waiting for you: N", the last run, facts (each count MEASURED or UNAVAILABLE),
// recent activity and what it costs (only when a run recorded a cost; else UNAVAILABLE). Nothing here is guessed:
// a helper that has not started shows "Planned" or "Waiting for setup" and no numbers, and one whose newest record is
// older than its rhythm shows "Not running" with the date of that record (lib/truth.js), never a date for the next run.
//
// Reads: the shared load (runs, content_items, social_posts, linkedin_connection, settings, storage_usage) plus
// backend.fetchTeam (companies, lead_activity, site_runs, site_issues, storage_purges, and since v6.10/v6.11
// competitors, opportunities, market_briefs and digests), loaded lazily by useTeam.
import { useCallback, useEffect, useState } from "react";
import { AGENT_STATUS, AGENTS, AGENT_BY_KEY } from "./agents-registry.js";
import { RUN_KIND, TYPE_META, pausedText, PAUSABLE } from "./model.js";
import { storageState, mb } from "./learning.js";
import { sourceState, connectedCount, SOURCES, checkWords, pathOf } from "./site.js";
import { formatDateTime, duration, formatDate } from "./format.js";
import { LEAD_STATUS } from "./leads.js";
import { COMPETITOR_MAX, briefWeekLabel, monthLabel, lastWeekStart } from "./market.js";
import { JOBS, OLD_DAYS, cleanupState, daysAgo, isStuck, jobState, linkedInState, notRunning as late, publishState, whenWords, writingState } from "./truth.js";

export { AGENT_STATUS, AGENTS, AGENT_BY_KEY };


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
  const stuck = isStuck(r);
  const tone = r.status === "failed" ? "danger" : stuck ? "neutral" : r.status === "running" ? "active" : "ok";
  const bits = [stuck ? "No end recorded, it may have stopped" : RUN_WORDS[r.status] || r.status, r.finished_at ? duration(r.started_at, r.finished_at) : null, r.status === "failed" && r.error ? r.error : null];
  return { at: r.started_at, title: RUN_KIND[r.kind] || "Studio run", sub: bits.filter(Boolean).join(" · "), tone };
}

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** The last run of a job as a fact, with its rule under it. */
const lastRun = (label, s, rule = s.rule) => T(label, s.at ? capital(whenWords(s.at)) : s.state === "unknown" ? "Not loaded" : "None on record", rule);
/** What a helper shows when its own rows did not load: nothing is claimed about it. */
const notLoaded = (facts) => ({ state: "unknown", note: "Couldn't load its records, so Studio can't tell if it is working.", last: null, waiting: null, facts, activity: [], cost: NO_COST("Not recorded yet.") });

/* ------------------------------------------------------------------ the view of one agent */
/**
 * ctx: useData() plus { team, teamFailed } from useTeam.
 * Returns { state, note, last, waiting: {count, to, label} | null, facts, activity, cost, loading, onTime }.
 * onTime: its newest record is within its rhythm (the only thing the page counts as working).
 */
export function agentView(agent, ctx) {
  const runs = ctx.runs || [];
  const items = ctx.items || [];
  const team = ctx.team;
  const part = (k) => (team ? team[k] : null);
  const teamLoading = !team && !ctx.teamFailed;
  const partFailed = (k) => ctx.teamFailed || !!part(k)?.failed;
  if (ctx.status === "loading") return loadingView();

  switch (agent.key) {
    case "blog-writer": {
      const mine = runs.filter((r) => r.kind === "weekly" || r.kind === "jobs");
      const last = mine[0] || null;
      const blogs = items.filter((i) => i.type === "blog" && i.status === "pending_review");
      const sentBack = items.filter((i) => i.type === "blog" && i.status === "changes_requested");
      const s = writingState(ctx);
      const state = late(s) ? "stopped" : last?.status === "failed" ? "attention" : blogs.length ? "waiting" : "working";
      return {
        state,
        onTime: s.state === "ok",
        note: late(s) ? s.words : last?.status === "failed" ? `The last run didn't work${last.error ? `: ${last.error}` : "."}` : null,
        last: last ? { at: last.started_at, ok: last.status !== "failed", label: RUN_KIND[last.kind] } : null,
        waiting: { count: blogs.length, to: blogs.length ? `/review/${blogs[0].id}` : "/review", label: blogs.length === 1 ? "blog to read" : "blogs to read" },
        facts: [
          M("Blogs waiting for your review", blogs.length),
          M("Blogs you sent back, not fixed yet", sentBack.length),
          lastRun("Last writing run", s),
        ],
        activity: mine.slice(0, 10).map(runActivity),
        cost: costOf(mine.slice(0, 10)),
      };
    }
    case "publisher": {
      const mine = runs.filter((r) => r.kind === "publish");
      const newestRun = mine[0] || null;
      const s = publishState(ctx);
      const blogs = items.filter((i) => i.type === "blog");
      const lastLive = blogs.filter((i) => i.published_at).sort((a, b) => b.published_at.localeCompare(a.published_at))[0] || null;
      const next = blogs.filter((i) => i.status === "approved" && i.scheduled_for && new Date(i.scheduled_for) > new Date()).sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for))[0] || null;
      const activity = [
        ...blogs.filter((i) => i.published_at).map((i) => ({ at: i.published_at, title: `Put live: ${i.body?.frontmatter?.title || i.title || "a blog"}`, sub: "On the website", tone: "ok", to: `/published/${i.id}` })),
        ...mine.filter((r) => r.status === "failed").map(runActivity),
      ].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 10);
      return {
        state: late(s) ? "stopped" : newestRun?.status === "failed" ? "attention" : s.state === "idle" ? "quiet" : "working",
        onTime: s.state === "ok",
        note: s.state === "ok" ? null : s.words,
        last: newestRun ? { at: newestRun.started_at, ok: newestRun.status !== "failed", label: "Posting run" } : null,
        waiting: null,
        facts: [
          T("Last blog put live", lastLive ? formatDateTime(lastLive.published_at) : "None yet"),
          T("Next blog planned for", next ? formatDateTime(next.scheduled_for) : "Nothing approved with a later date", next && s.state !== "ok" ? s.words : null),
          M("Approved blogs past their time", s.due),
          M("Blogs put live in the last 30 days", blogs.filter((i) => within(i.published_at, 30)).length),
        ],
        activity,
        cost: NO_COST("Not recorded. It runs on GitHub Actions, which do not report a cost per run here."),
      };
    }
    case "lead-researcher": {
      if (teamLoading) return loadingView();
      if (partFailed("companies")) return notLoaded([U("New leads waiting for review"), U("With Sales"), U("Meetings booked")]);
      const cos = part("companies").rows;
      const acts = part("leadActivity")?.rows || [];
      const names = new Map(cos.map((c) => [c.id, c.name]));
      const n = (s) => cos.filter((c) => c.status === s).length;
      const lastBatch = newest(cos, "created_at");
      const fresh = n("new");
      const recent = !!lastBatch && daysAgo(lastBatch) <= OLD_DAYS;
      return {
        state: fresh ? "waiting" : recent ? "working" : "quiet",
        onTime: false, // it has no fixed day, so it is never "on time"
        note: !cos.length ? "No leads on record yet." : recent ? null : `No new batch since ${whenWords(lastBatch)}.`,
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
      if (partFailed("siteRuns")) return notLoaded([U("Open high issues"), U("Sources connected")]);
      const wruns = part("siteRuns").rows;
      const issues = partFailed("siteIssues") ? null : part("siteIssues").rows;
      if (!wruns.length) {
        return {
          state: "setup", note: `No website check is on record. ${JOBS.site.rule}`, last: null, waiting: null,
          facts: [{ label: "Sources connected", value: null, kind: "unavailable", sub: "No check has run yet." }], activity: [], cost: NO_COST("Not recorded."),
        };
      }
      const last = wruns[0];
      const open = issues ? issues.filter((x) => x.status === "open") : [];
      const errSources = SOURCES.filter((s) => sourceState(last, s.key).status === "error");
      const bad = last.ok === false || errSources.length > 0;
      const s = jobState("site", { at: last.started_at, ok: last.ok !== false });
      return {
        state: late(s) ? "stopped" : bad ? "attention" : open.length ? "waiting" : "working",
        onTime: s.state === "ok" && !bad,
        note: late(s) ? s.words : last.ok === false ? "The last website check didn't finish." : errSources.length ? `${errSources.map((s) => s.short).join(" and ")} gave an error on the last check.` : null,
        last: { at: last.finished_at || last.started_at, ok: !bad, label: "Website check" },
        waiting: issues ? { count: open.length, to: "/website", label: open.length === 1 ? "issue to decide on" : "issues to decide on" } : null,
        facts: [
          issues ? M("Open high issues", open.filter((x) => x.severity === "high").length) : U("Open high issues"),
          issues ? M("Open issues in total", open.length) : U("Open issues in total"),
          issues ? M("Fixes you asked for", issues.filter((x) => x.status === "fix_requested").length) : U("Fixes you asked for"),
          M("Sources connected", `${connectedCount(last)} of ${SOURCES.length}`, `At the last check, ${whenWords(last.started_at)}.`),
        ],
        activity: [
          ...wruns.map((r) => ({ at: r.finished_at || r.started_at, title: r.ok === false ? "Website check didn't finish" : "Website check", sub: `${connectedCount(r)} of ${SOURCES.length} sources connected${r.pages_checked ? ` · ${r.pages_checked} pages` : ""}`, tone: r.ok === false ? "danger" : "ok", to: "/website" })),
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
      const s = cleanupState({ rows, status: teamLoading ? "loading" : rows ? "ready" : "failed" });
      return {
        state: waitingCount ? "waiting" : !live ? "paused" : s.state === "ok" ? "working" : "unknown",
        onTime: live && s.state === "ok",
        note: !live ? "Automatic clean-up is off. You can turn it on in Settings, Storage." : s.state === "ok" ? null : s.words,
        last: s.at ? { at: s.at, ok: true, label: "Last clean-up" } : null,
        waiting: { count: waitingCount, to: "/published?files=1", label: "storage is almost full" },
        facts: [
          st ? M("Storage used", `${Math.round(st.pct * 10) / 10}%`, `${st.usedWords} of ${mb(st.limit)}`) : U("Storage used", ctx.storageFailed ? "Couldn't check the storage right now." : "Not measured yet."),
          rows ? lastRun("Last clean-up", s) : teamLoading ? T("Last clean-up", "Loading…") : U("Last clean-up"),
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
      const s = writingState(ctx);
      return {
        state: all ? "paused" : late(s) ? "stopped" : waitingRows.length ? "waiting" : "working",
        onTime: !all && s.state === "ok",
        note: all ? "Switched off in Settings: blogs only for now." : late(s) ? s.words : pausedText(paused) || null,
        last: kids[0] ? { at: kids[0].created_at, ok: kids[0].status !== "failed", label: "Last piece made" } : null,
        waiting: all ? null : { count: waitingRows.length, to: waitingRows[0] ? `/review/${waitingRows[0].id}` : "/review", label: "pieces to check" },
        facts: all ? [T("Formats", "Reels, graphics and carousels are switched off", "Change it in Settings, Each week.")] : [M("Pieces waiting for your check", waitingRows.length)],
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
      const s = linkedInState(ctx);
      const state = s.state === "unknown" ? "unknown" : !connected ? "setup" : li.paused ? "paused" : late(s) ? "stopped" : failed.length ? "attention" : toOk.length ? "waiting" : s.state === "ok" ? "working" : "quiet";
      const lastPost = posts.filter((p) => p.published_at).sort((a, b) => b.published_at.localeCompare(a.published_at))[0] || null;
      return {
        state,
        onTime: s.state === "ok" && !failed.length,
        note: s.state === "unknown" ? s.words : !connected || li.paused || late(s) ? s.words : failed.length ? "A post or its comment didn't go out. Open Live to try again." : s.state === "ok" ? null : s.words,
        noteTo: connected && !li.paused && !late(s) && failed.length ? "/published" : null,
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
        return notLoaded([U("Competitors watched"), U("Suggested competitors waiting for you"), U("New opportunities")]);
      }
      const comps = part("competitors").rows;
      const opps = part("opportunities").rows;
      const briefs = partFailed("marketBriefs") ? null : part("marketBriefs").rows;
      const watched = comps.filter((c) => c.status === "confirmed").length;
      const proposed = comps.filter((c) => c.status === "proposed");
      const fresh = opps.filter((o) => o.status === "new").length;
      const waiting = proposed.length + fresh;
      const lastBrief = briefs?.[0] || null;
      const s = jobState("brief", { at: newest(briefs || [], "created_at"), status: briefs ? "ready" : "failed" });
      const words = waiting === 1 ? (proposed.length ? "suggested competitor to decide on" : "new idea to decide on")
        : !fresh ? "suggested competitors to decide on" : !proposed.length ? "new ideas to decide on" : "competitors and ideas to decide on";
      return {
        state: !comps.length && briefs && !briefs.length ? "setup" : late(s) ? "stopped" : waiting ? "waiting" : s.state === "ok" ? "working" : "unknown",
        onTime: s.state === "ok",
        note: !comps.length && briefs && !briefs.length ? `No brief is on record. ${s.rule}` : s.state === "ok" ? null : s.words,
        last: lastBrief ? { at: lastBrief.created_at, ok: true, label: "Last brief" } : null,
        waiting: { count: waiting, to: "/market", label: words },
        facts: [
          M("Competitors watched", `${watched} of ${COMPETITOR_MAX}`),
          M("Suggested competitors waiting for you", proposed.length),
          M("New opportunities", fresh),
          M("Opportunities queued", opps.filter((o) => o.status === "queued").length),
          briefs ? T("Last brief", lastBrief ? `${briefWeekLabel(lastBrief.week_start)}: ${lastBrief.nothing_material ? "nothing material" : `${lastBrief.item_count} ${lastBrief.item_count === 1 ? "item" : "items"}`}` : "None on record", s.rule) : U("Last brief"),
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
      if (partFailed("digests")) return notLoaded([U("Last week's digest"), U("Digests written")]);
      const rows = part("digests").rows;
      const weekly = rows.filter((x) => x.kind === "weekly").sort((a, b) => String(b.period_start).localeCompare(String(a.period_start)));
      const monthly = rows.filter((x) => x.kind === "monthly").sort((a, b) => String(b.period_start).localeCompare(String(a.period_start)));
      const lw = lastWeekStart();
      const hasLast = weekly.some((x) => String(x.period_start).slice(0, 10) === lw);
      const latest = [...rows].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] || null;
      const s = jobState("digest", { at: newest(weekly, "created_at") });
      return {
        state: !rows.length ? "setup" : late(s) ? "stopped" : "working",
        onTime: s.state === "ok",
        note: !rows.length ? `No digest is on record. ${s.rule}` : late(s) ? s.words : !hasLast ? `Last week's digest (${briefWeekLabel(lw)}) is not written.` : null,
        last: latest ? { at: latest.created_at, ok: true, label: latest.kind === "monthly" ? "Last monthly report" : "Last digest" } : null,
        waiting: null,
        facts: [
          T("Last week's digest", hasLast ? "Written" : "Not written", `Week of ${briefWeekLabel(lw)}.`),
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
  return { state: "unknown", loading: true, note: null, last: null, waiting: null, facts: [], activity: [], cost: NO_COST("Loading…") };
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
