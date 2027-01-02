// What Studio may say about its automatic jobs, old records and zeros. Pure functions over rows the screens already
// hold, tested in test/truth.test.mjs. Three rules:
//   1. A schedule is a rule ("Meant to run every Monday"), never a promise. Beside it stands the newest real record.
//   2. The app sees records, not schedules, so it says "not running", never who stopped it or that it will come back.
//   3. Not loaded and failed to load are said as such. A zero counts as measured only when the source was recording.
import { addDays, dateOnly, formatDate, plural, todayIST } from "./format.js";

const DAY = 86400000;
const HOUR = 3600000;
/** A run that started this long ago without an end did not simply take its time. */
const STUCK_MS = DAY / 4;
/** Research, briefs, digests and market items older than this carry a line with their age. */
export const OLD_DAYS = 14;

/** rule: how it is meant to work. max: days without a record before it counts as not running. */
export const JOBS = {
  writing: { rule: "Meant to run every Monday and Thursday.", verb: "ran", max: 5 },
  fixes: { rule: "Blogs you send back are meant to be fixed the next time blog writing runs.", verb: "ran", max: 5 },
  publish: { rule: "Meant to look for due blogs every 30 minutes.", verb: "ran", max: 4 },
  site: { rule: "Meant to run every Monday.", verb: "ran", max: 8 },
  competitors: { rule: "Meant to run every Sunday.", verb: "checked", max: 8 },
  brief: { rule: "Meant to be written every Monday.", verb: "written", max: 8 },
  digest: { rule: "Meant to be written every Monday.", verb: "written", max: 8 },
  monthly: { rule: "Meant to be written on the 1st of each month.", verb: "written", max: 33 },
  storage: { rule: "Meant to run every night.", verb: "ran", max: 2 },
};

/* ------------------------------------------------------------------ dates in words */
const toTime = (v) => (v == null ? NaN : String(v).length === 10 ? dateOnly(v).getTime() : new Date(v).getTime());
const ymd = (v) => (String(v).length === 10 ? String(v) : todayIST(new Date(v)));
/** Whole calendar days in India between a record and now. */
export const daysAgo = (v, now = Date.now()) => Math.max(0, Math.round((dateOnly(todayIST(new Date(now))) - dateOnly(ymd(v))) / DAY));

/** "7 December", with the year only when it could be read as the wrong one. */
export function dayWords(v, now = Date.now()) {
  if (!Number.isFinite(toTime(v))) return "";
  const far = Math.abs(now - toTime(v)) > 300 * DAY;
  return formatDate(dateOnly(ymd(v)), { day: "numeric", month: "long", ...(far ? { year: "numeric" } : {}) });
}
/** "today", "yesterday" or "7 December". */
export function whenWords(v, now = Date.now()) {
  const n = daysAgo(v, now);
  return n === 0 ? "today" : n === 1 ? "yesterday" : dayWords(v, now);
}
/** "today", "yesterday" or "on 7 December", to close a sentence. */
export const onDay = (v, now) => { const w = whenWords(v, now); return /^(today|yesterday)$/.test(w) ? w : `on ${w}`; };

/** "7 to 13 December" or "30 November to 6 December". */
export function spanWords(start, end, now = Date.now()) {
  const a = dayWords(start, now), b = dayWords(end, now);
  const same = String(start).slice(0, 7) === String(end).slice(0, 7);
  return same ? `${formatDate(dateOnly(start), { day: "numeric" })} to ${b}` : `${a} to ${b}`;
}
/** "From 7 to 13 December, 2 weeks old." once the period ended more than two weeks ago, else null. */
export function ageLine(start, end, now = Date.now()) {
  if (!start || !end) return null;
  const n = daysAgo(String(end).slice(0, 10), now);
  if (toTime(String(end).slice(0, 10)) > now || n <= OLD_DAYS) return null;
  return `From ${spanWords(String(start).slice(0, 10), String(end).slice(0, 10), now)}, ${Math.floor(n / 7)} weeks old.`;
}
/** The same for a Monday-to-Sunday week, given its Monday. */
export const weekAge = (monday, now = Date.now()) => (monday ? ageLine(String(monday).slice(0, 10), addDays(String(monday).slice(0, 10), 6), now) : null);

/** The same for a whole month, given any day in it, but only once the next month's report should exist. */
export function monthAge(month, now = Date.now()) {
  if (!month) return null;
  const first = `${String(month).slice(0, 7)}-01`;
  const end = addDays(`${addDays(first, 31).slice(0, 7)}-01`, -1);
  return daysAgo(end, now) >= JOBS.monthly.max ? ageLine(first, end, now) : null;
}

/* ------------------------------------------------------------------ jobs */
/** The newest value of `key` among the rows that pass `test`, or null. */
export const newestOf = (rows, key, test = () => true) => (rows || []).reduce((best, r) => (r?.[key] && test(r) && (!best || toTime(r[key]) > toTime(best)) ? r[key] : best), null);
/** Newest run of these kinds. `lastRuns` holds kinds that a busy publisher pushed out of the 40 newest (lib/backend.js). */
const newestRun = (d, kinds) => [...(d?.runs || []), ...(d?.lastRuns || [])].filter((r) => kinds.includes(r.kind) && r.started_at).sort((a, b) => toTime(b.started_at) - toTime(a.started_at))[0] || null;

/**
 * What the newest record of a job says. status: "ready" | "loading" | "failed" (how its rows loaded). ok: false when
 * that newest run did not work. state:
 *   ok  ran within its rhythm     failed  ran within its rhythm, and did not work     stale  older than its rhythm
 *   never  no record              unknown  not loaded, so nothing is claimed
 */
export function jobState(key, { at = null, ok = true, status = "ready" } = {}, now = Date.now()) {
  const { rule, verb, max } = JOBS[key];
  const out = (state, words) => ({ key, rule, at, state, words });
  if (status === "loading") return out("unknown", "Loading the last run.");
  if (status === "failed") return out("unknown", "Couldn't load when it last ran.");
  if (!at) return out("never", { ran: "No recent run on record.", checked: "No check on record.", written: "None on record." }[verb]);
  const last = ok ? `Last ${verb} ${whenWords(at, now)}.` : `The last run, ${onDay(at, now)}, didn't work.`;
  if (daysAgo(at, now) > max) return out("stale", `Not running now. ${last}`);
  return out(ok ? "ok" : "failed", last);
}

const loadOf = (d) => (d?.status === "loading" ? "loading" : d?.status === "error" ? "failed" : "ready");
/** Blog writing: the weekly run or a run by hand. Without one in the list, the newest research brief is the record. */
export function writingState(d, now) {
  const r = newestRun(d, ["weekly", "manual"]);
  return jobState("writing", { at: r?.started_at || newestOf(d.briefs, "created_at"), ok: r?.status !== "failed", status: loadOf(d) }, now);
}
/** Blogs sent back are fixed by a fix-up run or by the writing run itself. */
export function fixesState(d, now) {
  const r = newestRun(d, ["jobs", "weekly", "manual"]);
  return jobState("fixes", { at: r?.started_at, ok: r?.status !== "failed", status: loadOf(d) }, now);
}
/**
 * The publisher leaves a record only when a blog is due, so its silence counts only when one is ("idle" otherwise).
 * due: approved blogs whose time has come, or that have no date. They count as missed after two hours without a run.
 * Today, Settings, AI Team, Content and Review all read this one answer.
 */
export function publishState(d, now = Date.now()) {
  const r = newestRun(d, ["publish"]);
  const s = jobState("publish", { at: r?.started_at, ok: r?.status !== "failed", status: loadOf(d) }, now);
  if (s.state === "unknown") return { ...s, due: 0 };
  const from = (i) => toTime(i.scheduled_for || i.approved_at || i.updated_at);
  const blogs = (d.items || []).filter((i) => i.type === "blog" && i.status === "approved" && (!i.scheduled_for || toTime(i.scheduled_for) <= now));
  const due = blogs.length;
  const missed = blogs.some((i) => now - from(i) > 2 * HOUR);
  const last = s.at ? `Last ran ${whenWords(s.at, now)}.` : "No recent run on record.";
  const waits = `${plural(due, "approved blog", "approved blogs")} ${due === 1 ? "is due and has" : "are due and have"} not gone live yet.`;
  if (missed && (!s.at || daysAgo(s.at, now) > 1)) return { ...s, due, state: "stale", words: `Not running now. ${last} ${waits}` };
  if (s.state === "stale" || s.state === "never") return { ...s, due, state: "idle", words: `${last} ${due ? waits : "No blog is due, and it leaves a record only when one is."}` };
  return { ...s, due };
}
/** "Publish now" was pressed and no publisher run took it within two hours, also when the post had a later date (so nothing is due). */
export const publishWaits = (jobs = [], d, now = Date.now()) => {
  const asked = jobs.filter((j) => j.kind === "publish_now" && j.status === "queued").map((j) => toTime(j.created_at));
  return asked.length > 0 && (notRunning(publishState(d, now)) || now - Math.min(...asked) > 2 * HOUR);
};
/** Clean-up writes a record only when it deletes something, so a quiet log proves nothing either way. */
export function cleanupState({ rows = null, status = "ready" } = {}, now) {
  const s = jobState("storage", { at: newestOf(rows, "created_at", (p) => p.actor === "sweep"), status }, now);
  if (s.state === "unknown") return { ...s, words: status === "failed" ? "Couldn't load the clean-up log." : "Loading the clean-up log." };
  if (s.state === "ok") return { ...s, words: `Last clean-up: ${whenWords(s.at, now)}.` };
  return { ...s, state: "unseen", words: `${s.at ? `No clean-up on record since ${whenWords(s.at, now)}.` : "No clean-up on record."} A night with nothing to delete leaves no record, so Studio can't tell if it still runs.` };
}
/** True when the newest record says the job is not running, or there is none. */
export const notRunning = (s) => s.state === "stale" || s.state === "never";

/* What happens after a button, as a rule and never as a date. When the job is not running, that is said too. */
const plus = (rule, s) => (notRunning(s) || s.state === "failed" ? `${rule} ${s.words}` : rule);
export const afterSentBack = (d, now) => plus("It is fixed the next time blog writing runs.", fixesState(d, now));
export const afterWriting = (d, now) => plus("New blogs come to Review after the next writing run.", writingState(d, now));
export const afterVoice = (d, now) => plus("The reel comes back for your OK after the next writing run.", fixesState(d, now));
export const afterDue = (d, now) => plus("It goes live the next time the publisher runs.", publishState(d, now));
/** A date the owner picked: a plan, and the publisher's state when it would not be kept. */
export const afterDate = (d, when, now) => plus(`Planned for ${when}.`, publishState(d, now));
/** The LinkedIn post of a blog, once the blog is live. */
export const afterLive = (d, now) => { const s = linkedInState(d, now); return s.state === "ok" || s.state === "idle" ? "Its LinkedIn post is set to go out after that." : s.words; };

/** Posting on LinkedIn by itself: only when connected, switched on and not leaving approved posts behind. */
export function linkedInState({ linkedin = null, linkedinFailed = false, socialPosts = [], items = [], status } = {}, now = Date.now()) {
  const at = newestOf(socialPosts, "published_at");
  const out = (state, words) => ({ key: "linkedin", at, state, words });
  if (status === "loading") return out("unknown", "Loading the LinkedIn connection.");
  if (linkedinFailed) return out("unknown", "Couldn't load the LinkedIn connection.");
  if (!linkedin) return out("off", "Studio sees no LinkedIn connection, so nothing posts by itself.");
  if (linkedin.status !== "connected") return out("off", "LinkedIn is not connected, so nothing posts by itself.");
  if (linkedin.paused) return out("paused", "LinkedIn posting is switched off in Settings.");
  const live = new Map(items.filter((i) => i.published_at).map((i) => [i.id, i.published_at]));
  const late = socialPosts.filter((p) => p.status === "approved" && live.has(p.blog_item_id) && now - toTime(live.get(p.blog_item_id)) > DAY && !(toTime(p.scheduled_for) > now - DAY)).length;
  const last = at ? `Last post: ${whenWords(at, now)}.` : "No post on record yet.";
  if (late) return out("stale", `Not running now. ${last} ${plural(late, "approved post", "approved posts")} did not go out.`);
  return out(at && daysAgo(at, now) <= OLD_DAYS ? "ok" : "idle", `Approved LinkedIn posts are meant to go out after the blog is live. ${last}`);
}

/** A run that says "running" long after it started never recorded its end. */
export const isStuck = (r, now = Date.now()) => r?.status === "running" && now - toTime(r.started_at) > STUCK_MS;
/** One line on how a run in History ended. A failed publish names the next run only when there is one on record. */
export function runResult(r, runs = [], now = Date.now()) {
  if (isStuck(r, now)) return `It started ${onDay(r.started_at, now)} and no end was recorded. It may have stopped.`;
  if (r.status === "running") return "Still working on it.";
  if (r.status !== "failed") return "Finished without problems.";
  if (r.kind !== "publish") return "This didn't work. Your approved work is safe.";
  const next = (runs || []).filter((x) => x.kind === "publish" && toTime(x.started_at) > toTime(r.started_at)).sort((a, b) => toTime(a.started_at) - toTime(b.started_at))[0];
  return `This didn't work. Your approved blogs are safe. ${next ? `It ran again ${onDay(next.started_at, now)}.` : "No later run is on record."}`;
}

/** What Claude really used in a run, from runs.usage (engine: session-usage). Missing is said, never shown as 0. */
export function claudeUse(r) {
  if (r.kind === "publish") return "This run does not use Claude.";
  const u = r.usage && typeof r.usage === "object" ? r.usage : {};
  const num = (k) => (typeof u[k] === "number" && Number.isFinite(u[k]) ? u[k] : null);
  const bit = (k, one, many) => (num(k) == null ? null : `${num(k).toLocaleString("en-IN")} ${num(k) === 1 ? one : many}`);
  const bits = u.measured === false ? [] : [bit("output_tokens", "token written", "tokens written"), bit("new_input_tokens", "token read", "tokens read"), bit("sub_agents", "helper", "helpers"), bit("minutes", "minute", "minutes")].filter(Boolean);
  const credits = bit("magnific_credits_used", "image credit", "image credits");
  return `${bits.length ? `Claude use: ${bits.join(", ")}.` : "Claude use was not recorded for this run."}${credits ? ` ${credits} used.` : ""}`;
}

/* ------------------------------------------------------------------ zeros */
const CANT_TELL = { competitors: "Nothing recorded. These numbers don't show if the page check ran.", brief: "Nothing recorded. These numbers don't show if the market brief was written." };
/**
 * Why a zero in digest_numbers() is not a measurement, or null when it is one. Counts of our own actions (blogs,
 * leads, runs) are true zeros. Counts that need a job need a sign that it ran in the same dates.
 */
export function zeroReason(key, measured = {}) {
  const m = measured || {};
  if (Number(m[key]) !== 0 || m[key] == null) return null;
  const has = (k) => Number(m[k]) > 0;
  if (/^site_issues_/.test(key)) return has("site_checks") ? null : m.site_checks == null ? "Nothing recorded. These numbers don't show if the website check ran." : "No data, no website check is on record for these dates.";
  if (key === "runs_failed") return has("runs_total") ? null : "No data, no run was recorded.";
  if (key === "competitor_changes") return CANT_TELL.competitors;
  if (key === "market_items") return has("opportunities_new") ? null : CANT_TELL.brief;
  if (key === "opportunities_new") return has("market_items") ? null : CANT_TELL.brief;
  return null;
}
/** True when none of these counts holds anything above zero (and the numbers did load). */
export const allQuiet = (keys, measured) => !!measured && keys.every((k) => !(Number(measured[k]) > 0));
/** The newest Studio run, approval or published blog on record. */
export const lastActivity = ({ runs, items }) => [newestOf(runs, "started_at"), newestOf(items, "approved_at"), newestOf(items, "published_at")].filter(Boolean).sort((a, b) => toTime(b) - toTime(a))[0] || null;

export const LEAD_COUNTS = ["generated", "reviewed", "handed_to_sales", "meetings_booked", "dismissed", "accepted", "rejected"];
/** One sentence for a week without lead activity, or null when something happened. Rows: leads_weekly. */
export function quietLeads(weekly, week, now = Date.now()) {
  const busy = (w) => LEAD_COUNTS.some((k) => Number(w?.[k] || 0) > 0);
  const monday = (w) => String(w.week).slice(0, 10);
  const rows = weekly || [];
  if (busy(rows.find((w) => monday(w) === week))) return null;
  const last = rows.filter((w) => busy(w) && monday(w) < week).map(monday).sort().pop();
  return `No lead activity this week. ${last ? `The last was in the week of ${spanWords(last, addDays(last, 6), now)}.` : "None is on record in the weeks before."}`;
}
