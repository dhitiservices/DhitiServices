// Studio v8 rules: what counts as late, when an approved post may still go out, the top three, search opportunities and
// the channel links. Pure functions only; the screens read the same ones.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { publishState, publishWaits } from "../src/lib/truth.js";
import { buildPieces, coverage, publishBlock, changedAfter, filterPieces, isOverdue, liveDates, liveEvents, openJobs, overdueDecisions, publishCheck, runHealth, skippedIdeas, stepsOf, topActions } from "../src/lib/lifecycle.js";
import { RULES, articleMetrics, change, goalProgress, headline, opportunities, testHides, topTests, weekPair } from "../src/lib/growth.js";
import { CHANNELS, channelLink, channelText, linkProblem } from "../src/lib/channels.js";
import { buildArticles, buildPlan } from "../scripts/articles.mjs";
import * as engineUtm from "../../engine/src/utm.js";

const NOW = Date.parse("2027-01-02T06:00:00Z");
const article = (slug, o = {}) => ({ slug, title: `Title ${slug}`, category: "Ops", date: "2026-12-01", updated: null, sha256: "a".repeat(64), words: 900, sources: 2, inbound: 1, services: ["data-back-office"], map: { keyword: slug, topic: "finance", service: "data-back-office" }, ...o });
const blog = (id, o = {}) => ({ id, type: "blog", status: "approved", title: id, approved_at: "2026-12-10T05:00:00Z", scheduled_for: "2026-12-14T04:30:00Z", body: { slug: id, frontmatter: { title: id, date: "2026-12-14" }, ...o.body }, ...Object.fromEntries(Object.entries(o).filter(([k]) => k !== "body")) });

test("an approved post past its date is late, never 'done'", () => {
  assert.equal(isOverdue(blog("a"), NOW), true);
  assert.equal(isOverdue(blog("a", { scheduled_for: "2027-01-06T04:30:00Z" }), NOW), false);
  assert.equal(isOverdue(blog("a", { status: "published" }), NOW), false);
});

test("a post whose address is already live can't go out again", () => {
  assert.equal(publishCheck(blog("fresh"), [article("other")]).state, "clear");
  assert.equal(publishCheck(blog("live-one"), [article("live-one")]).state, "exists");
});

test("pieces: one row per post, and posts published outside Studio are there too", () => {
  const p = buildPieces({ items: [blog("x"), blog("live", { status: "published", published_at: "2026-12-02T00:00:00Z" }), blog("no", { status: "rejected" })], topics: [{ id: "t1", title: "Idea", status: "planned" }, { id: "t2", title: "Skipped", status: "skipped" }], articles: [article("live"), article("outside")], now: NOW });
  assert.deepEqual(p.map((r) => r.key).sort(), ["item:live", "item:x", "live:outside", "topic:t1"]);
  assert.equal(p.find((r) => r.key === "item:x").overdue, true);
  assert.deepEqual(filterPieces(p, { q: "outside" }).map((r) => r.slug), ["outside"]);
  assert.deepEqual(filterPieces(p, { topic: "Finance", stage: "live" }).length, 2);
});

test("steps: a missing record before a finished step is 'not recorded', not 'now'", () => {
  const [p] = buildPieces({ items: [blog("x")], articles: [], now: NOW });
  const s = Object.fromEntries(stepsOf(p).map((x) => [x.key, x.state]));
  assert.equal(s.quality, "unknown"); assert.equal(s.approve, "done"); assert.equal(s.publish, "now"); assert.equal(s.measure, "todo");
});

test("a late decision is among the first three actions, and nothing drops off the list", () => {
  const overdue = overdueDecisions({ items: [blog("x")], articles: [], followups: [{ company_id: "c", name: "Co", next_step: "Call", due_on: "2026-12-30" }] }, NOW);
  assert.equal(overdue.length, 2);
  const a = topActions({ needs: [], overdue, leads: { new: 4, top: null, withSales: 0, meetings: 0 }, tests: [], health: runHealth({ runs: [], siteRuns: [], metrics: [] }, NOW), packs: [{ status: "pending_review", slug: "x" }] });
  assert.ok(a.length > 3, "the rest stays reachable");
  assert.ok(a.every((x) => x.title && x.why && x.to && x.cta));
  assert.equal(a[0].key, "overdue"); assert.equal(a[0].to, overdue.find((o) => o.kind === "approved").to);
});

const daily = (source, metric, end, n, value) => Array.from({ length: n }, (_, i) => ({ source, metric, dimension: "", day: new Date(Date.parse(end) - i * 86400000).toISOString().slice(0, 10), value }));
test("a missing week is missing, never zero, and a small base gets no percentage", () => {
  assert.equal(headline([]).search[1].p.value, null);
  const p = weekPair(daily("gsc", "clicks", "2026-12-30", 7, 5), "gsc", "clicks");
  assert.equal(p.value, 35); assert.equal(p.prev, null);
  assert.equal(change(p).pct, null);
  assert.equal(change({ value: 3, prev: 1 }).pct, null);
});

test("search opportunities need enough impressions and carry evidence, owner, check and measure", () => {
  const rows = (imp, clicks) => [["impressions", imp], ["clicks", clicks], ["position", 6], ["ctr", clicks / imp]].map(([m, value]) => ({ source: "gsc", metric: `page_${m}_7d`, dimension: "https://www.dhitiservices.com/blog/one/", day: "2026-12-30", value }));
  const many = opportunities({ rows: rows(RULES.lowCtrImpressions * 4, 1), articles: [article("one")] });
  assert.ok(many.some((o) => o.kind === "snippet"));
  for (const o of many) for (const k of ["title", "evidence", "source", "action", "owner", "check", "measure", "impact"]) assert.ok(o[k], `${o.key} has no ${k}`);
  const few = opportunities({ rows: rows(Math.max(1, RULES.lowCtrImpressions - 1), 0), articles: [article("one")] });
  assert.equal(few.filter((o) => o.kind === "snippet").length, 0);
  assert.ok(topTests(many).length <= 3);
  const rewritten = opportunities({ rows: rows(RULES.lowCtrImpressions * 4, 1), articles: [article("one", { updated: "2026-12-31" })] });
  assert.equal(rewritten.filter((o) => o.kind === "snippet").length, 0, "old numbers can't ask for a rewrite of the new version");
});

test("channel links are the engine's, and the copied text carries the link", () => {
  // Before the v8_0 step the engine knows fewer channels, and then Studio has no channel posts to link either.
  const all = existsSync(new URL("../../supabase/migrations/v8_0_channels_growth_followups.sql", import.meta.url));
  for (const c of CHANNELS) {
    if (!all && !engineUtm.UTM_CHANNELS[c.key === "carousel" ? "linkedin" : c.key]) continue;
    const e = engineUtm.withUtm("https://www.dhitiservices.com/blog/some-post/", c.key === "carousel" ? "linkedin" : c.key, "some-post");
    const link = channelLink(c.key, "some-post");
    assert.equal(link, e);
  }
  assert.ok(channelText({ channel: "linkedin", body: { text: "T", first_comment: "C" } }, "L").includes("L"));
});

test("every live article has an editorial map row, and the map has no row without an article", () => {
  const root = new URL("../../../", import.meta.url).pathname;
  const live = buildArticles(root).articles.map((a) => a.slug).sort();
  const map = Object.keys(JSON.parse(readFileSync(`${root}marketing/content-map.json`, "utf8")).articles).sort();
  assert.deepEqual(map, live);
});

const pack = (o = {}) => ({ id: "p1", slug: "one", channel: "linkedin", status: "approved", scheduled_for: null, updated_at: "2026-12-30T00:00:00Z", ...o });
test("no date, a stopped post and a stale update are never shown as on their way", () => {
  const at = (items, articles = []) => overdueDecisions({ items, articles, now: NOW });
  assert.equal(at([blog("x", { scheduled_for: null })])[0].undated, true, "the publisher reads no date as due now");
  const stopped = at([blog("x", { error: "a number has no source" })])[0];
  assert.equal(stopped.check, "stopped"); assert.match(stopped.why, /no source/);
  assert.match(topActions({ overdue: [stopped], needs: null })[0].why, /stopped by the publisher/);
});
test("an update newer than the article index is 'can't compare', not stale", () => {
  const up = blog("u", { created_at: "2027-01-02T05:00:00Z", body: { slug: "one", refresh: { slug: "one", live: { sha256: "b".repeat(64) } } } });
  assert.equal(publishCheck(up, [article("one")], "2027-01-01T00:00:00Z").state, "unknown");
  assert.equal(publishCheck(up, [article("one")], "2027-01-02T05:30:00Z").state, "stale");
});
test("a rejected post does not come back as an idea, and dates are India dates", () => {
  const topics = [{ id: "t", title: "T", status: "producing", created_at: "2026-12-07T00:00:00Z" }];
  assert.equal(buildPieces({ items: [blog("r", { status: "rejected", topic_id: "t" })], topics, now: NOW }).length, 0);
  assert.equal(buildPieces({ topics, now: NOW })[0].stalled, true, "a draft started four weeks ago is not 'being written'");
  const [p] = buildPieces({ items: [blog("x", { approved_at: "2027-01-01T20:00:00Z" })], now: NOW });
  assert.match(stepsOf(p).find((x) => x.key === "approve").note, /2 Jan 2027/);
});
test("channel posts come back on their day, when late and when they failed", () => {
  const at = (p) => overdueDecisions({ packs: [pack(p)], articles: [article("one")], now: NOW });
  assert.equal(at({ scheduled_for: "2027-01-02" })[0].today, true);
  assert.equal(at({ scheduled_for: "2026-12-28" })[0].days, 5);
  assert.equal(at({ status: "failed" })[0].failed, true);
  assert.equal(at({ scheduled_for: "2027-01-05" }).length, 0);
  assert.equal(linkProblem("linkedin", "https://www.linkedin.com/feed/update/1"), null);
  for (const bad of ["https://www.google.com/", "https://linkedin.com.example.com/", "http://linkedin.com/x", "x"]) assert.ok(linkProblem("linkedin", bad), bad);
});
test("job status: a failed run is failed, a quiet publisher is late only when something was due", () => {
  const runs = [{ kind: "weekly", status: "failed", started_at: "2027-01-01T03:00:00Z" }, { kind: "publish", status: "succeeded", started_at: "2026-12-11T03:00:00Z" }];
  const by = (o) => Object.fromEntries(runHealth({ runs, siteRuns: [{ started_at: "2027-01-01T03:00:00Z", ok: false }], metrics: [], ...o }, NOW).map((h) => [h.key, h.state]));
  assert.deepEqual(by({}), { writing: "failed", publish: "idle", site: "failed", search: "never", visits: "never" });
  const late = [{ type: "blog", status: "approved", scheduled_for: new Date(NOW - 5 * 3600000).toISOString() }];
  assert.equal(by({ items: late }).publish, "stale");
  for (const ago of [0, 1, 2, 3, 20]) { const r = [{ kind: "publish", status: "succeeded", started_at: new Date(NOW - ago * 86400000 - 60000).toISOString() }]; assert.equal(by({ runs: r, items: late }).publish, publishState({ runs: r, items: late }, NOW).state, `${ago} days`); }
  assert.equal(by({ runs: null }).writing, "unknown");
});
test("GA4 pages match ours however GA4 spells them, and '(not set)' is not a page", () => {
  const land = (dimension, value) => ({ source: "ga4", metric: "landing_sessions_7d", day: "2026-12-30", dimension, value });
  const rows = [land("/blog/one", 20), land("/blog/one/index.html", 5), land("(not set)", 90), land("/contact", 50)];
  assert.equal(articleMetrics(rows, "one").landing.sessions, 25);
  assert.deepEqual(opportunities({ rows, articles: [article("one")] }).filter((o) => o.kind === "conversion").map((o) => o.key), ["cta:/blog/one/"]);
});
test("a finished test comes back after four weeks if the problem is still there", () => {
  assert.equal(testHides({ status: "worked", updated_at: "2026-12-20T00:00:00Z" }, NOW), true);
  assert.equal(testHides({ status: "worked", updated_at: "2026-11-20T00:00:00Z" }, NOW), false);
  assert.equal(testHides({ status: "running", updated_at: "2026-11-20T00:00:00Z" }, NOW), true);
});
test("the monthly goal adds up measured days only and says when there are none", () => {
  const goal = { month: "2027-01", impressions: 1000, clicks: 100 };
  const old = [...daily("gsc", "impressions", "2026-12-07", 7, 30), ...daily("gsc", "clicks", "2026-12-07", 7, 3)];
  const a = goalProgress(old, goal);
  assert.equal(a.items[0].now.days, 0); assert.equal(a.prevDays, 7); assert.equal(a.prevLength, 31); assert.equal(a.lastDay, "2026-12-07"); assert.equal(a.goalCtr, 0.1); assert.equal(a.ctr, 0.1);
  const b = goalProgress([...daily("gsc", "impressions", "2027-01-10", 10, 30), ...daily("gsc", "clicks", "2027-01-10", 10, 3)], goal);
  assert.deepEqual([b.items[0].now.total, b.items[0].gap, b.items[0].need, b.items[0].pace], [300, 700, 34, 30]);
  assert.equal(goalProgress([], goal).lastDay, null); assert.equal(goalProgress([], null), null);
});

const plan = buildPlan(); const live = buildArticles().articles;
test("the editorial plan covers every kind of work, in turn, and competes with nothing that is live", () => {
  const caps = plan.capabilities.map((c) => c.key); const list = plan.articles;
  assert.equal(caps.length, 8); for (const a of live) assert.ok(caps.includes(a.map?.capability), `${a.slug} has no kind of work in content-map.json`);
  for (const c of caps) assert.ok(list.some((a) => a.capability === c), `${c} is not planned`);
  list.forEach((a, i) => { if (i) { assert.ok(a.date > list[i - 1].date, a.slug); assert.notEqual(a.capability, list[i - 1].capability, `${a.slug}: same kind of work twice in a row`); } });
  assert.ok(list.filter((a) => a.hotel_specific).length <= list.length / 3);
  const used = new Set(live.map((a) => a.map.keyword.toLowerCase()));
  for (const a of list) {
    assert.ok(!used.has(a.keyword.toLowerCase()), `${a.slug}: phrase already used`); used.add(a.keyword.toLowerCase());
    assert.ok(a.sources.length >= 2 && a.sources.every((u) => u.startsWith("https://")), a.slug); assert.ok(a.check_first && a.new_here && live.some((x) => x.slug === a.nearest.slug), a.slug);
    assert.ok([1, 3, 5].includes(new Date(`${a.date}T00:00:00Z`).getUTCDay()), `${a.slug}: not a publish day`);
  }
  const weeks = new Map(); for (const a of list) { const w = Math.floor((Date.parse(a.date) / 86400000 + 3) / 7); weeks.set(w, (weeks.get(w) || 0) + 1); }
  assert.ok([...weeks.values()].every((n) => n <= 2), "two new posts a week at most");
});
test("a channel idea never runs before its article, and a person's story needs consent first", () => {
  const date = new Map([...plan.articles.map((a) => [a.slug, a.date])]);
  for (const c of plan.campaigns) { if (date.has(c.after)) assert.ok(c.date > date.get(c.after), c.title); if (["instagram", "video"].includes(c.channel)) assert.ok(c.paused, `${c.title}: this format is paused`); if (c.channel === "people") assert.match(c.consent, /^written consent first/); }
});
test("a planned post is an idea until Studio holds it, and the coverage counts add up", () => {
  const [a] = plan.articles;
  const p = buildPieces({ articles: live, plan: plan.articles, now: NOW });
  assert.equal(p.find((x) => x.slug === a.slug).stage, "idea");
  assert.ok(!buildPieces({ items: [blog("n", { status: "rejected", body: { slug: a.slug } })], articles: live, plan: plan.articles, now: NOW }).some((x) => x.plan?.slug === a.slug));
  const c = coverage({ capabilities: plan.capabilities, articles: live, pieces: p });
  assert.equal(c.reduce((n, x) => n + x.live, 0), live.length); assert.equal(c.reduce((n, x) => n + x.ahead, 0), plan.articles.length);
});
test("Review can't approve an old update or a post that is already live", () => {
  const [a] = live; const up = (sha256) => ({ type: "blog", status: "pending_review", body: { slug: a.slug, refresh: { slug: a.slug, live: { sha256 } } } });
  assert.ok(publishBlock(up("0".repeat(64)), live)); assert.equal(publishBlock(up(a.sha256), live), null);
  assert.ok(publishBlock({ type: "blog", status: "approved", body: { slug: a.slug } }, live)); assert.equal(publishBlock({ type: "blog", status: "approved", body: { slug: "not-live-yet" } }, live), null);
});

test("a skipped idea is offered back only when it would really return to the list", () => {
  const topics = [{ id: "a", status: "skipped" }, { id: "b", status: "skipped" }, { id: "c", status: "planned" }];
  assert.deepEqual(skippedIdeas(topics, [{ type: "blog", topic_id: "b", status: "rejected" }]).map((t) => t.id), ["a"]);
  assert.deepEqual(skippedIdeas(), []);
});

test("the day a post went live and the day it was updated are never mixed up", () => {
  const a = article("old", { date: "2026-11-04", updated: "2027-01-02" });
  assert.deepEqual(liveDates(a), { published: "2026-11-04", updated: "2027-01-02" });
  assert.deepEqual(liveDates(article("same", { date: "2026-12-07", updated: "2026-12-07" })), { published: "2026-12-07", updated: null }, "the same day is not an update");
  assert.deepEqual(liveDates(null, [{ status: "published", published_at: "2026-12-03T20:00:00Z" }]), { published: "2026-12-04", updated: null }, "Studio's own record, as an Indian day");
  assert.deepEqual(liveDates(null, [{ status: "published", created_at: "2026-12-01T00:00:00Z" }]), { published: null, updated: null }, "no date is invented");
  const pieces = buildPieces({ articles: [a, article("new", { date: "2027-01-01" })] });
  assert.deepEqual(pieces.map((p) => [p.slug, p.date, p.updated]), [["new", "2027-01-01", null], ["old", "2026-11-04", "2027-01-02"]], "an update does not move a post to the top");
});

test("the calendar counts a post as live once, and shows an update as an update", () => {
  const a = article("old", { date: "2026-11-04", updated: "2026-12-21" });
  const up = (id, at, updated) => blog(id, { status: "published", published_at: at, body: { slug: "old", refresh: { slug: "old" }, frontmatter: { title: "Old", date: "2026-11-04", updated } } });
  const ev = (items) => liveEvents({ pieces: buildPieces({ items, articles: [a] }), items }).map((e) => `${e.day} ${e.kind}`).sort();
  assert.deepEqual(ev([]), ["2026-11-04 live", "2026-12-21 updated"]);
  const i1 = up("u1", "2026-12-21T05:00:00Z", "2026-12-21"); const i2 = up("u2", "2026-12-10T05:00:00Z", "2026-12-10");
  assert.deepEqual(ev([i1, i2]), ["2026-11-04 live", "2026-12-10 updated", "2026-12-21 updated"], "the same update is not shown twice");
});

test("a missing service link names the post and the day the files were read", () => {
  const one = opportunities({ articles: [article("x", { services: [] }), article("y")], filesAt: "2027-01-02T12:00:00Z" }).find((o) => o.key === "service-links");
  assert.equal(one.slug, "x"); assert.match(one.title, /Title x/); assert.match(one.when, /2 Jan/); assert.match(opportunities({ articles: [article("x", { services: [] })], filesAt: "2027-01-01T20:00:00Z" })[0].when, /2 Jan/, "the Indian day, also early in the morning"); assert.match(one.source, /not from a website check/);
  assert.equal(opportunities({ articles: [article("y")] }).some((o) => o.key === "service-links"), false);
});

test("posts newer than a website check are counted, so old findings are not read as today's", () => {
  const all = [article("a", { date: "2026-12-01" }), article("b", { date: "2026-12-20" }), article("c", { date: "2026-11-01", updated: "2027-01-02" })];
  assert.deepEqual(changedAfter(all, "2026-12-09T05:00:00Z").map((x) => x.slug), ["b", "c"]);
  assert.deepEqual(changedAfter(all, null), []);
});

test("today also says when storage is almost full, and when a request still waits", () => {
  const a = topActions({ needs: { rows: [{ key: "storage", label: "Storage is almost full", to: "/published?files=1", cta: "Free up space", mins: 0 }] } });
  assert.deepEqual(a.map((x) => [x.key, x.tone, x.cta, x.to]), [["storage", "warn", "Free up space", "/published?files=1"]]);
  assert.deepEqual(openJobs([{ id: 2, status: "running", created_at: "2026-12-02", started_at: "2026-12-02T00:00:00Z" }, { id: 3, status: "done", created_at: "2026-12-01" }, { id: 1, status: "queued", created_at: "2026-12-01" }]).map((j) => [j.id, j.stuck]), [[1, false], [2, true]]);
  assert.deepEqual(openJobs(), []);
});

test("a re-check without a change is no update, and an update is never taken for the first go-live", () => {
  const up = (id, at, refresh, updated) => blog(id, { status: "published", published_at: at, body: { slug: "old", refresh: { slug: "old", ...refresh }, frontmatter: { title: "Old", updated } } });
  const ev = (items, articles) => { const e = liveEvents({ pieces: buildPieces({ items, articles }), items }); assert.equal(new Set(e.map((x) => x.key)).size, e.length, "every entry has its own key"); return e.map((x) => `${x.day} ${x.kind}`).sort(); };
  const check = up("c", "2026-12-21T05:00:00Z", { check_only: true }, "2026-12-10");
  assert.deepEqual(ev([check], [article("old", { date: "2026-11-04", updated: "2026-12-10" })]), ["2026-11-04 live", "2026-12-10 updated"]);
  const u = up("u", "2026-12-21T05:00:00Z", {}, "2026-12-21");
  assert.deepEqual(ev([u], []), ["2026-12-21 updated"], "no file and no record of the first day");
  assert.equal(buildPieces({ items: [u] })[0].date, null);
  const first = blog("f", { status: "published", published_at: "2026-11-04T05:00:00Z", body: { slug: "old", frontmatter: { title: "Old" } } });
  assert.deepEqual(ev([u, first], []), ["2026-11-04 live", "2026-12-21 updated"]);
  assert.equal(buildPieces({ items: [u, first] }).length, 1, "one post is one piece");
  const a = up("a", "2026-12-21T05:00:00Z", {}, "2026-12-10"); const b = up("b", "2026-12-10T05:00:00Z", {}, "2026-12-09");
  assert.deepEqual(ev([a, b], [article("old", { date: "2026-11-04", updated: "2026-12-10" })]), ["2026-11-04 live", "2026-12-10 updated", "2026-12-21 updated"], "a late one does not hide another");
  // the files were read on 15 Dec, so their 10 Dec is a change made by hand, not the update that went out on the 21st
  const files = [article("old", { date: "2026-11-04", updated: "2026-12-10" })];
  const days = (filesAt) => liveEvents({ pieces: buildPieces({ items: [a], articles: files }), items: [a], filesAt }).map((x) => x.day).sort();
  assert.deepEqual(days("2026-12-15T05:00:00Z"), ["2026-11-04", "2026-12-10", "2026-12-21"]);
  assert.deepEqual(days("2026-12-22T05:00:00Z"), ["2026-11-04", "2026-12-21"], "one update is not shown twice");
});

test("a waiting Publish now says that the publisher is not running, also for a post with a later date", () => {
  const now = Date.parse("2027-01-02T12:00:00Z"); const d = { status: "ready", items: [blog("z", { status: "approved", scheduled_for: "2027-01-20T04:30:00Z" })], runs: [] };
  const job = (hours, more = {}) => ({ kind: "publish_now", status: "queued", created_at: new Date(now - hours * 3600000).toISOString(), ...more });
  assert.equal(publishWaits([job(5)], d, now), true);
  assert.equal(publishWaits([job(0.5)], d, now), false, "just asked");
  assert.equal(publishWaits([job(5, { status: "running" })], d, now), false, "a run took it");
  assert.equal(publishWaits([{ ...job(5), kind: "run_weekly" }], d, now), false);
  assert.equal(publishWaits([], d, now), false);
});
