// Demo data for Studio v8: made-up search, visit, channel and follow-up rows. The page list is the site's own public
// article list; every number is invented. Also adds two approved posts whose date passed, to show an overdue decision.
import { ARTICLES } from "../lib/articles.js";
import { addDays, todayIST } from "../lib/format.js";

const SITE = "https://www.example.com";
const hex = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h.toString(16).padStart(8, "0").repeat(8); };
const iso = (daysAgo, h = 0) => new Date(Date.now() - daysAgo * 86400000 - h * 3600e3).toISOString();

export function buildStudio(db) {
  const today = todayIST();
  const metrics = [];
  const put = (day, source, metric, value, dimension) => metrics.push({ day, source, metric, dimension, value });
  const posts = ARTICLES.slice(0, 14);
  // position, impressions, clicks: one low click rate, a few just off the first page, the rest ordinary.
  const P = [[9.4, 412, 2], [11.8, 186, 3], [6.1, 240, 11], [14.2, 133, 1], [5.2, 98, 6], [17.9, 74, 0], [8.7, 64, 2], [23.4, 51, 0], [4.8, 44, 3], [31, 38, 0], [12.5, 35, 1], [7.7, 21, 1]];
  for (const [ago, f] of [[3, 1], [10, 0.82]]) {
    const d = addDays(today, -ago);
    const row = (path, pos, im, cl) => { put(d, "gsc", "page_impressions_7d", Math.round(im * f), SITE + path); put(d, "gsc", "page_clicks_7d", Math.round(cl * f), SITE + path); put(d, "gsc", "page_position_7d", pos + (ago > 3 ? 0.9 : 0), SITE + path); };
    row("/", 4.1, 320, 24);
    P.forEach(([pos, im, cl], i) => posts[i] && row(`/blog/${posts[i].slug}/`, pos, im, cl));
    [["travel back office outsourcing", 9.8, 122, 2], ["bsp reconciliation process", 12.4, 88, 1], ["hotel rate loading checklist", 7.1, 61, 4], ["agency debit memo dispute", 10.6, 47, 1], ["rooming list template", 15.3, 40, 0], ["sample brand name", 1.1, 36, 19]].forEach(([q, pos, im, cl]) => {
      put(d, "gsc", "query_impressions_7d", Math.round(im * f), q); put(d, "gsc", "query_clicks_7d", Math.round(cl * f), q); put(d, "gsc", "query_position_7d", pos, q);
    });
  }
  const g = addDays(today, -1);
  [["/", 88, 41, 3], ...posts.slice(0, 6).map((a, i) => [`/blog/${a.slug}/`, [46, 31, 22, 14, 9, 6][i], [19, 17, 12, 6, 3, 2][i], [0, 1, 0, 0, 1, 0][i]]), ["/contact/", 17, 12, 4]].forEach(([p, s, e, k]) => {
    put(g, "ga4", "landing_sessions_7d", s, p); put(g, "ga4", "landing_engaged_sessions_7d", e, p); put(g, "ga4", "landing_key_events_7d", k, p);
  });
  ["/", ...ARTICLES.map((a) => `/blog/${a.slug}/`)].forEach((p, i) => put(addDays(today, -2), "gsc", "url_indexed", [7, 19, 30].includes(i) ? 0 : 1, SITE + p));

  /* channel posts of the newest article and one older one */
  const A = posts[0]; const B = posts[2] || posts[0];
  const post = (a, channel, status, body, o = {}) => { const sha = hex(JSON.stringify(body)); return { id: `chan-${a.slug}-${channel}`, slug: a.slug, channel, status, body, content_sha256: sha, approved_sha256: ["approved", "posted", "failed"].includes(status) ? sha : null, approved_at: ["approved", "posted"].includes(status) ? iso(2) : null, source_sha256: a.sha256, scheduled_for: null, posted_url: null, posted_at: null, note: null, attempts: 0, last_error: null, version: 1, created_at: iso(3), updated_at: iso(1), ...o }; };
  const linkedin = { text: "Sample post. The evidence was on file, and nobody sent it in time.\n\nThree small habits fix most of it:\n\n1. Save the proof on the day of the sale.\n2. Use one shared inbox for every request.\n3. Check what was already refunded before you reply.\n\nWho sees these requests first in your team?\n\n#TravelOperations", first_comment: "The full routine and the checklist:" };
  const newsletter = { title: "Sample issue: the proof you already had", subtitle: "One small routine for the week", intro: "Say a request lands on a busy Wednesday. Everything needed to answer it exists, spread over three systems.", sections: [{ heading: "Start with one owner", text: "Give one person the inbox, the log and the deadline." }, { heading: "One thing to try this week", text: "Count last month's requests and how many were answered on time." }], closing: "The full guide has the checklist." };
  const carousel = { text: "Sample carousel text. Save this for the next request.", slides: ["You had the proof", "Whose sale was it?", "Save it at the sale", "One inbox, one log", "Get the checklist"].map((heading, i) => ({ heading, text: i === 0 ? "The request went to an inbox nobody owns." : "Sample slide text." })), assets: [{ what: "Article cover on slide 1", source: "article cover" }, { what: "White slides, black type, one red number each", source: "own design" }] };
  const instagram = { caption: "Sample caption. Save this one for later.\n\n#traveloperations", reel: { hook: "You can have all the proof and still lose.", shots: [{ seconds: 5, show: "A printed bill, a finger stops on one line", say: "You can have all the proof and still lose.", screen: "Proof on file" }, { seconds: 9, show: "Six pages go into one folder", say: "Save the proof on the day of the sale.", screen: "Save it at the sale" }, { seconds: 7, show: "Presenter at a desk", say: "The checklist is on our website.", screen: "Get the checklist" }], needs: [{ what: "Presenter and voice from the team", source: "own recording" }] } };
  const packs = [
    post(A, "linkedin", "pending_review", linkedin), post(A, "newsletter", "pending_review", newsletter), post(A, "carousel", "approved", carousel, { scheduled_for: addDays(today, 1) }), post(A, "instagram", "changes_requested", instagram, { note: "Shorter first line, please." }),
    post(B, "linkedin", "posted", { ...linkedin, text: linkedin.text.replace("Sample post.", "Older sample post.") }, { posted_url: "https://www.example.com/posts/sample", posted_at: iso(6) }),
  ];
  const events = packs.map((p, i) => ({ id: i + 1, post_id: p.id, action: "saved", from_status: null, to_status: "pending_review", note: null, created_at: p.created_at }));

  const tests = [{ key: `ctr:/blog/${B.slug}/`, title: `Rewrite the search title of “${B.title}”`, evidence: "Shown 210 times, clicked 1, average position 7.", measure: "Click rate after two full weeks", status: "running", result: null, review_on: addDays(today, 5), created_at: iso(9), updated_at: iso(9) }];
  const leads = db.leads.companies.filter((c) => ["handed_to_sales", "accepted", "reviewed"].includes(c.status));
  const followups = leads.slice(0, 2).map((c, i) => ({ company_id: c.id, owner: i ? "Sales" : "You", next_step: i ? "Share the sample report format" : "Call the operations head back", due_on: addDays(today, i ? 4 : -2), updated_at: iso(4) }));

  /* two approved posts whose date passed: one clear, one written from an older version of the live post */
  const model = db.items.find((i) => i.type === "blog" && i.status === "approved");
  const S = ARTICLES.at(-1);
  if (model && S) {
    const late = (id, title, days, body) => db.items.push({ ...structuredClone(model), id, topic_id: null, title, scheduled_for: iso(days), approved_at: iso(days + 2), updated_at: iso(days + 2), created_at: iso(days + 4), body: { ...structuredClone(model.body), ...body, frontmatter: { ...structuredClone(model.body.frontmatter), title } } });
    late("item-late-new", "Sample: a handover that survives the night shift", 6, { slug: "sample-shift-handover" });
    late("item-late-update", S.title, 4, { slug: S.slug, refresh: { slug: S.slug, live: { sha256: "0".repeat(64) }, reason: "Sample update" } });
  }
  db.settings.search_goal = { month: today.slice(0, 7), impressions: 15000, clicks: 600 }; // a made-up goal, like every number here
  return { metrics, packs, events, tests, followups };
}
