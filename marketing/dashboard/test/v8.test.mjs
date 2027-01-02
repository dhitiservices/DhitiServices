// Studio v8 rules: what counts as late, when an approved post may still go out, the top three, search opportunities and
// the channel links. Pure functions only; the screens read the same ones.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPieces, filterPieces, isOverdue, overdueDecisions, publishCheck, runHealth, stepsOf, topActions } from "../src/lib/lifecycle.js";
import { RULES, change, headline, opportunities, topTests, weekPair } from "../src/lib/growth.js";
import { CHANNELS, channelLink, channelText } from "../src/lib/channels.js";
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
