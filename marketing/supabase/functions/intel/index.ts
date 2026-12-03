// intel (v6.3 Module 3 Market & Competitor Intelligence, Module 4 digests).
// Auth: an engine token (x-engine-token, sha256 in public.engine_tokens).
//   publisher or session (the read-only GitHub Action uses publisher):
//     {"action":"watch_list"}                                  -> pages of CONFIRMED competitors only
//     {"action":"snapshots","snapshots":[{page_id, text?, error?}]}
//         The server hashes the text itself. First snapshot = baseline (no change row). Later, when the text differs,
//         only the changed lines are stored in competitor_changes; the weekly session reads only those.
//   session only (the daily/weekly Studio session):
//     {"action":"propose_competitors","competitors":[{name, website, why, evidence_url, pages:[{url,label}]}]}
//     {"action":"add_pages","competitor_id","pages":[{url,label}]}
//     {"action":"changes"}                                     -> unreviewed changes
//     {"action":"mark_changes_reviewed","ids":[..],"note"?}
//     {"action":"save_brief","week_start","summary","changes_read","items":[<=5],"opportunities":[..],"replace"?}
//     {"action":"queued_opportunities"} / {"action":"mark_opportunity_used","id","used_ref"}
//     {"action":"save_review","month","data"}
//     {"action":"save_digest","kind","period_start","period_end","english","marathi","replace"?}
//         numbers are always recomputed here with public.digest_numbers(); the caller cannot send them.
// Nothing here changes a competitor's status: only the owner confirms or rejects (competitor_set_status RPC).
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const HTTPS_RE = /^https:\/\/[^\s/]+\.[^\s]+$/;
const KINDS = ["market", "competitor", "regulation", "customer", "technology"];
// the same six services and four audiences as leads (v6_1 companies.service / audience)
const SERVICES = ["Back-office operations", "Accounts and finance support", "Reporting and MIS", "Customer and partner support",
  "Sales and marketing support", "Quality and audit"];
const AUDIENCES = ["Corporate travel and TMCs", "Hotels and hospitality", "OTAs and travel technology", "DMCs, tour operators and agencies"];
const MAX_TEXT = 200000;
const MAX_DIFF = 20000;

class Bad extends Error {}
const bad = (m: string) => { throw new Bad(m); };
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}
const isMonday = (d: string) => new Date(d + "T00:00:00Z").getUTCDay() === 1;

// normalised lines (order-insensitive compare, so reordered menus or footers are not "changes")
export function lines(text: string) {
  return String(text).split(/\n+/).map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l.length >= 3);
}
export function diff(oldText: string, newText: string) {
  const a = new Set(lines(oldText)), b = new Set(lines(newText));
  const added = [...b].filter((l) => !a.has(l)), removed = [...a].filter((l) => !b.has(l));
  const cap = (xs: string[]) => { let out = ""; for (const x of xs) { if (out.length + x.length + 1 > MAX_DIFF) break; out += x + "\n"; } return out.trimEnd(); };
  return { added: cap(added), removed: cap(removed), lines_added: added.length, lines_removed: removed.length };
}

function pagesIn(v: unknown) {
  const pages = Array.isArray(v) ? v : [];
  if (pages.length > 6) bad("at most 6 pages per competitor");
  return pages.map((p: Record<string, unknown>) => {
    const url = str(p?.url), label = str(p?.label) || "page";
    if (!HTTPS_RE.test(url) || url.length > 500) bad(`page url must be https: ${url}`);
    if (/linkedin\.com/i.test(url)) bad("LinkedIn pages are never watched");
    if (label.length > 60) bad("page label too long");
    return { url, label };
  });
}

function checkItem(it: Record<string, unknown>, week: string) {
  const o = {
    kind: str(it?.kind), title: str(it?.title), why_it_matters: str(it?.why_it_matters), quote: str(it?.quote) || null,
    source_url: str(it?.source_url), source_title: str(it?.source_title) || null,
    published_date: str(it?.published_date) || null, verified_on: str(it?.verified_on),
    competitor_id: str(it?.competitor_id) || null,
  };
  if (!KINDS.includes(o.kind)) bad(`item kind must be one of ${KINDS.join(", ")}`);
  if (o.title.length < 5 || o.title.length > 200) bad("item title must be 5-200 characters");
  if (o.why_it_matters.length < 5 || o.why_it_matters.length > 600) bad("why_it_matters must be 5-600 characters");
  if (o.quote && o.quote.length > 300) bad("quote must be 300 characters or less");
  if (!HTTPS_RE.test(o.source_url)) bad("every item needs an https source_url");
  if (/linkedin\.com/i.test(o.source_url)) bad("LinkedIn is not used as a source");
  if (!DAY_RE.test(o.verified_on)) bad("every item needs verified_on (YYYY-MM-DD)");
  if (o.published_date && !DAY_RE.test(o.published_date)) bad("published_date must be YYYY-MM-DD");
  const today = new Date().toISOString().slice(0, 10);
  if (o.verified_on > today || (o.published_date && o.published_date > today)) bad("dates cannot be in the future");
  if (o.verified_on < week) bad("verified_on must be in or after the brief week");
  return { ...o, week_start: week };
}

// leads are never pipeline, and no money figure is reported
export function digestTextProblems(english: string, marathi: string) {
  const out: string[] = [];
  const all = english + "\n" + marathi;
  if (/revenue|₹|\$\s?\d|\bINR\b|\bUSD\b|\brs\.?\s?\d|\blakh|\bcrore/i.test(all)) out.push("no money or revenue figures in a digest");
  const pipe = all.match(/[^.\n]*pipeline[^.\n]*/gi) ?? [];
  if (pipe.some((s) => !/\bnot\b|\bnever\b|\bnahi\b/i.test(s))) out.push("leads are never called pipeline");
  const mLines = marathi.split("\n").map((l) => l.trim()).filter(Boolean);
  if (mLines.length < 1 || mLines.length > 5) out.push("the Marathi summary must be 1 to 5 lines");
  return out;
}

Deno.serve(async (req) => {
  try {
    if (req.method !== "POST") return json(405, { error: "POST only" });
    const token = (req.headers.get("x-engine-token") ?? "").trim();
    if (!/^[A-Za-z0-9_-]{16,256}$/.test(token)) return json(401, { error: "missing or invalid engine token" });
    const { data: tok } = await db.from("engine_tokens").select("id, kind").eq("token_hash", await sha256Hex(token))
      .eq("revoked", false).gt("expires_at", new Date().toISOString()).maybeSingle();
    if (!tok || !["publisher", "session"].includes(tok.kind)) return json(401, { error: "a valid engine token is required" });
    const p = await req.json().catch(() => ({}));
    const action = String(p?.action ?? "");

    // ---- Action or session ----------------------------------------------------------------------------------
    if (action === "watch_list") {
      const { data, error } = await db.from("competitor_pages")
        .select("id, url, label, last_hash, last_checked, competitors!inner(name, status)")
        .eq("competitors.status", "confirmed");
      if (error) throw error;
      return json(200, { pages: (data ?? []).map((r: Record<string, any>) => ({ id: r.id, url: r.url, label: r.label, competitor: r.competitors.name, has_baseline: !!r.last_hash, last_checked: r.last_checked })) });
    }

    if (action === "snapshots") {
      const snaps = Array.isArray(p.snapshots) ? p.snapshots.slice(0, 60) : [];
      const ids = snaps.map((s: Record<string, unknown>) => String(s?.page_id ?? ""));
      const { data: pages, error } = await db.from("competitor_pages")
        .select("id, competitor_id, last_hash, last_text, competitors!inner(status)").in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
      if (error) throw error;
      const byId = new Map((pages ?? []).map((x: Record<string, any>) => [x.id, x]));
      const now = new Date().toISOString();
      const out = { baseline: 0, unchanged: 0, changed: 0, errors: 0, skipped: 0 };
      for (const s of snaps) {
        const pg = byId.get(String(s?.page_id ?? ""));
        if (!pg || pg.competitors.status !== "confirmed") { out.skipped++; continue; }
        if (typeof s.error === "string" && s.error) {
          await db.from("competitor_pages").update({ last_checked: now, last_error: s.error.slice(0, 300) }).eq("id", pg.id);
          out.errors++; continue;
        }
        const text = lines(String(s.text ?? "")).join("\n").slice(0, MAX_TEXT);
        if (text.length < 20) {
          await db.from("competitor_pages").update({ last_checked: now, last_error: "page had almost no text" }).eq("id", pg.id);
          out.errors++; continue;
        }
        const hash = await sha256Hex(text);
        if (hash === pg.last_hash) {
          await db.from("competitor_pages").update({ last_checked: now, last_error: null }).eq("id", pg.id);
          out.unchanged++; continue;
        }
        if (!pg.last_hash) {
          await db.from("competitor_pages").update({ last_hash: hash, last_text: text, last_checked: now, last_error: null }).eq("id", pg.id);
          out.baseline++; continue;
        }
        const d = diff(pg.last_text ?? "", text);
        if (d.lines_added + d.lines_removed > 0) {
          const { error: ce } = await db.from("competitor_changes").insert({ page_id: pg.id, competitor_id: pg.competitor_id, ...d });
          if (ce) throw ce;
          out.changed++;
        } else out.unchanged++;
        await db.from("competitor_pages").update({ last_hash: hash, last_text: text, last_checked: now, last_changed: d.lines_added + d.lines_removed > 0 ? now : undefined, last_error: null }).eq("id", pg.id);
      }
      return json(200, out);
    }

    // ---- session only --------------------------------------------------------------------------------------
    if (tok.kind !== "session") return json(403, { error: "session token required" });

    if (action === "propose_competitors") {
      const list = Array.isArray(p.competitors) ? p.competitors : [];
      if (list.length < 1 || list.length > 8) bad("propose 1 to 8 competitors");
      const done: string[] = [], skipped: string[] = [];
      for (const c of list) {
        const name = str(c?.name), why = str(c?.why), website = str(c?.website) || null, evidence_url = str(c?.evidence_url) || null;
        if (!name || name.length > 200) bad("competitor name required (200 max)");
        if (why.length < 10 || why.length > 600) bad(`${name}: why must be 10-600 characters`);
        if (website && !HTTPS_RE.test(website)) bad(`${name}: website must be https`);
        if (!evidence_url || !HTTPS_RE.test(evidence_url)) bad(`${name}: an https evidence_url is required`);
        const pages = pagesIn(c?.pages);
        const { data: existing } = await db.from("competitors").select("id").ilike("name", name).maybeSingle();
        if (existing) { skipped.push(name); continue; }
        const { data: row, error } = await db.from("competitors").insert({ name, why, website, evidence_url }).select("id").single();
        if (error) throw error;
        if (pages.length) {
          const { error: pe } = await db.from("competitor_pages").upsert(pages.map((x) => ({ ...x, competitor_id: row.id })), { onConflict: "url", ignoreDuplicates: true });
          if (pe) { await db.from("competitors").delete().eq("id", row.id); throw pe; }
        }
        done.push(name);
      }
      return json(200, { proposed: done, skipped_existing: skipped });
    }

    if (action === "add_pages") {
      const pages = pagesIn(p.pages);
      const { data: c } = await db.from("competitors").select("id").eq("id", String(p.competitor_id ?? "")).maybeSingle();
      if (!c) bad("competitor not found");
      const { count } = await db.from("competitor_pages").select("id", { count: "exact", head: true }).eq("competitor_id", c!.id);
      if ((count ?? 0) + pages.length > 6) bad("at most 6 pages per competitor");
      const { error } = await db.from("competitor_pages").upsert(pages.map((x) => ({ ...x, competitor_id: c!.id })), { onConflict: "url", ignoreDuplicates: true });
      if (error) throw error;
      return json(200, { ok: true });
    }

    if (action === "changes") {
      const { data, error } = await db.from("competitor_changes")
        .select("id, detected_at, added, removed, lines_added, lines_removed, competitor_id, competitor_pages(url, label), competitors(name)")
        .eq("reviewed", false).order("detected_at").limit(100);
      if (error) throw error;
      return json(200, { changes: data ?? [] });
    }

    if (action === "mark_changes_reviewed") {
      const ids = (Array.isArray(p.ids) ? p.ids : []).map(String).slice(0, 200);
      if (!ids.length) bad("ids required");
      const note = str(p.note).slice(0, 1000) || null;
      const { error } = await db.from("competitor_changes").update({ reviewed: true, ...(note ? { note } : {}) }).in("id", ids);
      if (error) throw error;
      return json(200, { ok: true, reviewed: ids.length });
    }

    if (action === "save_brief") {
      const week = str(p.week_start);
      if (!DAY_RE.test(week) || !isMonday(week)) bad("week_start must be a Monday (YYYY-MM-DD)");
      const items = Array.isArray(p.items) ? p.items : [];
      if (items.length > 5) bad("a weekly brief holds at most 5 items");
      const summary = str(p.summary);
      if (summary.length < 5 || summary.length > 600) bad("summary must be 5-600 characters");
      if (!items.length && !/nothing material/i.test(summary)) bad('a brief with no items must say "nothing material"');
      const checked = items.map((it: Record<string, unknown>) => checkItem(it, week));
      const opps = (Array.isArray(p.opportunities) ? p.opportunities : []).slice(0, 10).map((o: Record<string, unknown>) => {
        const x = { kind: str(o?.kind), title: str(o?.title), rationale: str(o?.rationale), service: str(o?.service) || null,
          audience: str(o?.audience) || null, refs: Array.isArray(o?.item_refs) ? o.item_refs.map(Number) : [] };
        if (!["blog_topic", "lead_search"].includes(x.kind)) bad("opportunity kind must be blog_topic or lead_search");
        if (x.title.length < 5 || x.title.length > 200) bad("opportunity title must be 5-200 characters");
        if (x.rationale.length < 5 || x.rationale.length > 800) bad("opportunity rationale must be 5-800 characters");
        if (x.service && !SERVICES.includes(x.service)) bad(`service must be one of ${SERVICES.join(", ")}`);
        if (x.audience && !AUDIENCES.includes(x.audience)) bad(`audience must be one of ${AUDIENCES.join(", ")}`);
        if (!x.refs.length || x.refs.some((r: number) => !Number.isInteger(r) || r < 0 || r >= checked.length)) bad("every opportunity must point to brief items (item_refs, 0-based)");
        return x;
      });
      const { data: prev } = await db.from("market_briefs").select("id").eq("week_start", week).maybeSingle();
      if (prev && p.replace !== true) bad("a brief for this week already exists (send replace:true to redo it)");
      if (prev) {
        const { count } = await db.from("opportunities").select("id", { count: "exact", head: true }).eq("week_start", week).neq("status", "new");
        if ((count ?? 0) > 0) bad("the owner already acted on this week's opportunities, so it cannot be replaced");
        await db.from("opportunities").delete().eq("week_start", week);
        await db.from("market_items").delete().eq("week_start", week);
        await db.from("market_briefs").delete().eq("week_start", week);
      }
      let ids: string[] = [];
      if (checked.length) {
        const { data, error } = await db.from("market_items").insert(checked).select("id");
        if (error) throw error;
        ids = (data ?? []).map((r: { id: string }) => r.id);
      }
      if (opps.length) {
        const { error } = await db.from("opportunities").insert(opps.map((o) => ({ week_start: week, kind: o.kind, title: o.title, rationale: o.rationale,
          service: o.service, audience: o.audience, market_item_ids: o.refs.map((r: number) => ids[r]) })));
        if (error) { await db.from("market_items").delete().in("id", ids); throw error; }
      }
      const { error: be } = await db.from("market_briefs").insert({ week_start: week, summary, item_count: checked.length,
        nothing_material: checked.length === 0, changes_read: Math.max(0, Number(p.changes_read) || 0) });
      if (be) throw be;
      return json(200, { ok: true, items: checked.length, opportunities: opps.length });
    }

    if (action === "queued_opportunities") {
      const { data, error } = await db.from("opportunities").select("*").eq("status", "queued").order("updated_at");
      if (error) throw error;
      return json(200, { opportunities: data ?? [] });
    }

    if (action === "mark_opportunity_used") {
      const ref = str(p.used_ref);
      if (!ref || ref.length > 300) bad("used_ref required (what it became: topic id, blog URL or lead batch)");
      const { data, error } = await db.from("opportunities").update({ status: "used", used_ref: ref, updated_at: new Date().toISOString() })
        .eq("id", String(p.id ?? "")).eq("status", "queued").select("id");
      if (error) throw error;
      if (!data?.length) bad("only a queued opportunity can be marked used");
      return json(200, { ok: true });
    }

    if (action === "save_review") {
      const month = str(p.month);
      if (!/^\d{4}-\d{2}-01$/.test(month)) bad("month must be the first day of the month (YYYY-MM-01)");
      const d = p.data;
      if (!d || typeof d !== "object" || !Array.isArray(d.competitors)) bad("data.competitors[] required");
      for (const c of d.competitors) {
        if (!str(c?.name)) bad("each competitor needs a name");
        for (const k of ["strengths", "weaknesses", "gaps_for_dhiti"]) if (!Array.isArray(c?.[k])) bad(`${c.name}: ${k}[] required`);
        const srcs = Array.isArray(c?.sources) ? c.sources : [];
        if (!srcs.length || srcs.some((s: Record<string, unknown>) => !HTTPS_RE.test(str(s?.url)) || !DAY_RE.test(str(s?.verified_on)))) bad(`${c.name}: every source needs an https url and verified_on`);
      }
      if (JSON.stringify(d).length > 60000) bad("review too large");
      const { data: prev } = await db.from("competitor_reviews").select("id").eq("month", month).maybeSingle();
      if (prev && p.replace !== true) bad("a review for this month already exists (send replace:true to redo it)");
      const { error } = await db.from("competitor_reviews").upsert({ month, data: d }, { onConflict: "month" });
      if (error) throw error;
      return json(200, { ok: true });
    }

    if (action === "save_digest") {
      const kind = str(p.kind), start = str(p.period_start), end = str(p.period_end);
      if (!["weekly", "monthly"].includes(kind)) bad("kind must be weekly or monthly");
      if (!DAY_RE.test(start) || !DAY_RE.test(end) || end < start) bad("period_start and period_end must be dates, end >= start");
      if (kind === "weekly" && !isMonday(start)) bad("a weekly digest starts on a Monday");
      if (kind === "monthly" && !start.endsWith("-01")) bad("a monthly report starts on the 1st");
      const english = str(p.english), marathi = str(p.marathi);
      if (english.length < 10 || english.length > 8000) bad("english must be 10-8000 characters");
      if (marathi.length < 10 || marathi.length > 2000) bad("marathi must be 10-2000 characters");
      const problems = digestTextProblems(english, marathi);
      if (problems.length) bad(problems.join("; "));
      const { data: numbers, error: ne } = await db.rpc("digest_numbers", { p_start: start, p_end: end });
      if (ne) throw ne;
      const { data: prev } = await db.from("digests").select("id").eq("kind", kind).eq("period_start", start).maybeSingle();
      if (prev && p.replace !== true) bad("a digest for this period already exists (send replace:true to redo it)");
      const { error } = await db.from("digests").upsert({ kind, period_start: start, period_end: end, numbers, english, marathi }, { onConflict: "kind,period_start" });
      if (error) throw error;
      return json(200, { ok: true, numbers });
    }

    return json(400, { error: "unknown action" });
  } catch (e) {
    if (e instanceof Bad) return json(400, { error: e.message });
    return json(500, { error: e instanceof Error ? e.message : (e as { message?: string })?.message ?? String(e) });
  }
});
