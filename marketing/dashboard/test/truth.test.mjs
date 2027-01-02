import { test } from "node:test";
import assert from "node:assert/strict";
import { afterDate, afterDue, afterLive, afterSentBack, claudeUse,
  JOBS, ageLine, allQuiet, cleanupState, fixesState, isStuck, jobState, lastActivity, linkedInState, monthAge, newestOf,
  notRunning, publishState, quietLeads, runResult, spanWords, weekAge, whenWords, writingState, zeroReason,
} from "../src/lib/truth.js";

const NOW = Date.parse("2027-01-02T06:00:00Z"); // Saturday 2 January, 11:30 am in India
const ready = { status: "ready", runs: [], briefs: [], items: [] };
const run = (kind, started_at, status = "succeeded") => ({ id: `${kind}-${started_at}`, kind, started_at, status });

test("dates are said in India time, with the year only when it is far away", () => {
  assert.equal(whenWords("2027-01-01T19:00:00Z", NOW), "today"); // past midnight in India
  assert.equal(whenWords("2027-01-01T06:00:00Z", NOW), "yesterday");
  assert.equal(whenWords("2026-12-07T06:00:00Z", NOW), "7 December");
  assert.equal(whenWords("2026-01-07T06:00:00Z", NOW), "7 January 2026");
  assert.equal(spanWords("2026-11-30", "2026-12-06", NOW), "30 November to 6 December");
});

test("a period carries its age only when it ended more than two weeks ago", () => {
  assert.equal(weekAge("2026-12-07", NOW), "From 7 to 13 December, 2 weeks old.");
  assert.equal(weekAge("2026-12-14", NOW), null); // ended 13 days ago
  assert.equal(ageLine("2026-11-30", "2026-12-06", NOW), "From 30 November to 6 December, 3 weeks old.");
  assert.equal(weekAge("2026-12-28", NOW), null); // still running
  assert.equal(weekAge(null, NOW), null);
  assert.equal(monthAge("2026-11-01", NOW), "From 1 to 30 November, 4 weeks old.");
  assert.equal(monthAge("2026-12-01", NOW), null);
});

test("a job older than its rhythm is not running, and nothing is claimed without records", () => {
  const s = jobState("writing", { at: "2026-12-07T03:00:00Z" }, NOW);
  assert.deepEqual([s.state, s.words, s.rule], ["stale", "Not running now. Last ran 7 December.", "Meant to run every Monday and Thursday."]);
  assert.equal(jobState("writing", { at: "2026-12-31T03:00:00Z" }, NOW).words, "Last ran 31 December.");
  assert.equal(jobState("writing", {}, NOW).words, "No recent run on record.");
  assert.equal(jobState("writing", { status: "loading" }, NOW).state, "unknown");
  assert.equal(jobState("writing", { status: "failed" }, NOW).words, "Couldn't load when it last ran.");
  assert.equal(jobState("site", { at: "2026-12-28T03:00:00Z", ok: false }, NOW).words, "The last run, on 28 December, didn't work.");
  assert.equal(jobState("competitors", { at: "2026-12-13T03:00:00Z" }, NOW).words, "Not running now. Last checked 13 December.");
  assert.deepEqual([notRunning({ state: "never" }), notRunning({ state: "unknown" }), notRunning({ state: "idle" })], [true, false, false]);
});

test("no words name who stopped a job, promise a date or use a long dash", () => {
  const rules = Object.values(JOBS).map((j) => j.rule);
  const states = Object.keys(JOBS).flatMap((k) => [null, "2026-12-07T03:00:00Z", "2027-01-02T03:00:00Z"].map((at) => jobState(k, { at }, NOW).words));
  for (const w of [...rules, ...states]) assert.doesNotMatch(w, /paused|by you|will |tomorrow|\u2014/i);
  for (const r of rules) assert.match(r, /meant to/i);
});

test("writing uses the newest writing run, else the newest brief; fixes also count the fix-up run", () => {
  const runs = [run("jobs", "2027-01-01T03:00:00Z"), run("weekly", "2026-12-07T03:00:00Z"), run("publish", "2027-01-02T03:00:00Z")];
  assert.equal(writingState({ ...ready, runs }, NOW).state, "stale");
  assert.equal(fixesState({ ...ready, runs }, NOW).state, "ok");
  assert.equal(writingState({ ...ready, briefs: [{ created_at: "2026-12-08T03:00:00Z" }] }, NOW).words, "Not running now. Last ran 8 December.");
  assert.equal(writingState({ ...ready, status: "loading", runs }, NOW).state, "unknown");
});

test("the publisher's silence counts only when a blog is due", () => {
  const blog = (scheduled_for) => ({ id: "b", type: "blog", status: "approved", scheduled_for, approved_at: "2026-12-10T03:00:00Z" });
  const old = [run("publish", "2026-12-11T04:30:00Z")];
  const idle = publishState({ ...ready, runs: old }, NOW);
  assert.equal(idle.state, "idle");
  assert.match(idle.words, /^Last ran 11 December\. No blog is due/);
  const late = publishState({ ...ready, runs: old, items: [blog("2026-12-16T04:30:00Z")] }, NOW);
  assert.deepEqual([late.state, late.words], ["stale", "Not running now. Last ran 11 December. 1 approved blog is due and has not gone live yet."]);
  assert.equal(publishState({ ...ready, runs: old, items: [blog("2027-01-06T04:30:00Z")] }, NOW).state, "idle");
  assert.equal(publishState({ ...ready, runs: old, items: [blog(null)] }, NOW).state, "stale"); // no date means due now
  assert.equal(publishState({ ...ready, runs: old, items: [{ ...blog(null), approved_at: "2027-01-02T05:00:00Z" }] }, NOW).state, "idle"); // approved an hour ago
  assert.equal(publishState({ ...ready, runs: [run("publish", "2027-01-01T04:30:00Z")] }, NOW).state, "ok");
});

test("clean-up counts only the automatic one and says what its log cannot show", () => {
  const rows = [{ actor: "owner", created_at: "2027-01-01T03:00:00Z" }, { actor: "sweep", created_at: "2026-12-12T20:40:00Z" }];
  const s = cleanupState({ rows }, NOW);
  assert.equal(s.state, "unseen");
  assert.match(s.words, /^No clean-up on record since 13 December\. .*can't tell if it still runs\.$/);
  assert.equal(cleanupState({ rows: [{ actor: "sweep", created_at: "2027-01-01T20:40:00Z" }] }, NOW).words, "Last clean-up: today.");
  assert.equal(cleanupState({ status: "failed" }, NOW).state, "unknown");
});

test("LinkedIn posts by itself only when it is connected and not leaving posts behind", () => {
  const on = { status: "connected" };
  const items = [{ id: "b", published_at: "2026-12-20T04:30:00Z" }];
  assert.equal(linkedInState({ linkedin: null }, NOW).state, "off");
  assert.equal(linkedInState({ linkedin: { ...on, paused: true } }, NOW).state, "paused");
  const late = linkedInState({ linkedin: on, items, socialPosts: [{ blog_item_id: "b", status: "approved" }] }, NOW);
  assert.match(late.words, /^Not running now\. No post on record yet\. 1 approved post did not go out\.$/);
  assert.equal(linkedInState({ linkedin: on, items, socialPosts: [{ blog_item_id: "b", status: "published", published_at: "2026-12-31T04:30:00Z" }] }, NOW).state, "ok");
  assert.equal(linkedInState({ linkedin: on, items, socialPosts: [{ blog_item_id: "b", status: "approved", scheduled_for: "2027-01-05T04:30:00Z" }] }, NOW).state, "idle");
});

test("a run's result names a later run only when there is one", () => {
  const bad = run("publish", "2026-12-11T04:30:00Z", "failed");
  assert.match(runResult(bad, [bad], NOW), /No later run is on record\.$/);
  assert.match(runResult(bad, [run("publish", "2026-12-12T04:30:00Z"), bad], NOW), /It ran again on 12 December\.$/);
  assert.equal(isStuck(run("weekly", "2026-12-14T03:00:00Z", "running"), NOW), true);
  assert.match(runResult(run("weekly", "2026-12-14T03:00:00Z", "running"), [], NOW), /no end was recorded/);
  assert.equal(runResult(run("weekly", "2027-01-02T05:30:00Z", "running"), [], NOW), "Still working on it.");
});

test("a zero is measured only when its source was recording", () => {
  const m = { site_checks: 0, site_issues_fixed: 0, leads_reviewed: 0, blogs_published: 0, competitor_changes: 0, runs_total: 0, runs_failed: 0, market_items: 0, opportunities_new: 0 };
  assert.match(zeroReason("site_issues_fixed", m), /no website check is on record/);
  assert.equal(zeroReason("site_issues_fixed", { ...m, site_checks: 1 }), null);
  assert.match(zeroReason("site_issues_fixed", { site_issues_fixed: 0 }), /don't show if/);
  assert.ok(zeroReason("competitor_changes", m));
  assert.ok(zeroReason("market_items", m));
  assert.equal(zeroReason("market_items", { ...m, opportunities_new: 2 }), null);
  assert.ok(zeroReason("runs_failed", m));
  for (const k of ["leads_reviewed", "blogs_published", "site_checks", "runs_total"]) assert.equal(zeroReason(k, m), null);
  assert.equal(zeroReason("site_issues_fixed", { ...m, site_issues_fixed: 3 }), null);
  assert.equal(zeroReason("blogs_published", {}), null);
  assert.equal(allQuiet(["leads_reviewed", "blogs_published"], m), true);
  assert.equal(allQuiet(["leads_reviewed"], { leads_reviewed: 1 }), false);
  assert.equal(allQuiet(["leads_reviewed"], null), false);
});

test("a quiet lead week is one sentence with the last active week", () => {
  const weekly = [{ week: "2026-12-28", reviewed: 0 }, { week: "2026-12-07", reviewed: 2 }, { week: "2026-11-30", generated: 1 }];
  assert.equal(quietLeads(weekly, "2026-12-28", NOW), "No lead activity this week. The last was in the week of 7 to 13 December.");
  assert.equal(quietLeads([{ week: "2026-12-28", dismissed: 1 }], "2026-12-28", NOW), null);
  assert.match(quietLeads([], "2026-12-28", NOW), /None is on record/);
});

test("the last activity is the newest run, approval or published blog", () => {
  const items = [{ approved_at: "2026-12-14T03:00:00Z", published_at: null }, { approved_at: null, published_at: "2026-12-16T04:30:00Z" }];
  assert.equal(lastActivity({ runs: [run("weekly", "2026-12-07T03:00:00Z")], items }), "2026-12-16T04:30:00Z");
  assert.equal(lastActivity({ runs: [], items: [] }), null);
  assert.equal(newestOf([{ a: "2026-12-07", ok: false }, { a: "2026-12-06", ok: true }], "a", (r) => r.ok), "2026-12-06");
});

test("Claude use is measured or said to be missing, never a made-up zero", () => {
  assert.equal(claudeUse({ kind: "weekly", usage: { measured: true, output_tokens: 21500, sub_agents: 1, minutes: 14, magnific_credits_used: 150 } }), "Claude use: 21,500 tokens written, 1 helper, 14 minutes. 150 image credits used.");
  assert.equal(claudeUse({ kind: "weekly", usage: { published: 1 } }), "Claude use was not recorded for this run.");
  assert.equal(claudeUse({ kind: "weekly", usage: { measured: false, output_tokens: 0 } }), "Claude use was not recorded for this run.");
  assert.equal(claudeUse({ kind: "publish", usage: null }), "This run does not use Claude.");
});

test("a blog a few hours past its time is due, and the publisher's silence then counts", () => {
  const blog = { id: "b", type: "blog", status: "approved", scheduled_for: new Date(NOW - 5 * 3600000).toISOString() };
  const s = publishState({ ...ready, runs: [run("publish", "2026-12-07T04:30:00Z")], items: [blog] }, NOW);
  assert.deepEqual([s.state, s.due, /No blog is due/.test(s.words)], ["stale", 1, false]);
  const fresh = publishState({ ...ready, runs: [run("publish", "2026-12-07T04:30:00Z")], items: [{ ...blog, scheduled_for: new Date(NOW - 1800000).toISOString() }] }, NOW);
  assert.deepEqual([fresh.state, /1 approved blog is due/.test(fresh.words)], ["idle", true]);
});
test("a busy publisher does not hide the last writing run", () => {
  const runs = Array.from({ length: 40 }, (_, i) => run("publish", new Date(NOW - i * 1800000).toISOString()));
  assert.equal(writingState({ ...ready, runs, lastRuns: [run("weekly", "2026-12-31T04:30:00Z")] }, NOW).state, "ok");
});
test("the message after a button is a rule, and says so when the job is not running", () => {
  const stopped = { ...ready, runs: [run("weekly", "2026-12-07T04:30:00Z")], items: [{ type: "blog", status: "approved", scheduled_for: "2026-12-16T04:30:00Z" }] };
  assert.equal(afterSentBack(stopped, NOW), "It is fixed the next time blog writing runs. Not running now. Last ran 7 December.");
  assert.match(afterDue(stopped, NOW), /Not running now\. No recent run on record/); assert.match(afterDate(stopped, "Mon, 4 Jan", NOW), /^Planned for Mon, 4 Jan\. Not running now/);
  const on = { ...ready, runs: [run("weekly", "2026-12-31T04:30:00Z"), run("publish", "2027-01-01T04:30:00Z")] };
  for (const w of [afterSentBack(on, NOW), afterDue(on, NOW), afterDate(on, "Mon, 4 Jan", NOW), afterLive(stopped, NOW)]) assert.doesNotMatch(w, /tomorrow|minutes|will |hours/);
  assert.equal(linkedInState({ status: "ready", linkedinFailed: true }, NOW).state, "unknown");
});
test("a monthly report is old only when the next one should exist", () => { assert.equal(monthAge("2026-12-01", Date.parse("2027-01-20T06:00:00Z")), null); });
