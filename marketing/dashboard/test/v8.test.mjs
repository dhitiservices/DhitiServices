// Studio v8 rules: what counts as late, when an approved post may still go out, the top three, search opportunities and
// the channel links. Pure functions only; the screens read the same ones.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPieces, filterPieces, isOverdue, overdueDecisions, publishCheck, runHealth, stepsOf, topActions } from "../src/lib/lifecycle.js";
import { RULES, articleMetrics, change, goalProgress, headline, opportunities, testHides, topTests, weekPair } from "../src/lib/growth.js";
import { CHANNELS, channelLink, channelText, linkProblem } from "../src/lib/channels.js";
import { buildArticles } from "../scripts/articles.mjs";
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

test("today shows at most three actions, and a late decision is one of them", () => {
  const overdue = overdueDecisions({ items: [blog("x")], articles: [], followups: [{ company_id: "c", name: "Co", next_step: "Call", due_on: "2026-12-30" }] }, NOW);
  assert.equal(overdue.length, 2);
  const a = topActions({ needs: [], overdue, leads: { new: 4, top: null, withSales: 0, meetings: 0 }, tests: [], health: runHealth({ runs: [], siteRuns: [], metrics: [] }, NOW), packs: [{ status: "pending_review", slug: "x" }] });
  assert.ok(a.length > 0 && a.length <= 3);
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
  for (const c of CHANNELS) {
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
  assert.equal(by({ due: true }).publish, "stale");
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
