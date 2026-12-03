// leads (v6.1 Module 1, Sales Intelligence). Loads researched leads that already passed the deterministic checks and
// were scored by marketing/engine/src/leads (cli.js `payload`), and lists what exists for deduplication.
// Auth: a session engine token (x-engine-token, sha256 in public.engine_tokens). The owner's status changes go
// through the lead_* RPCs from the dashboard, never through here. Nothing is ever sent to a lead.
//   {"action":"existing"}                       -> {slugs, names, domains}
//   {"action":"load","batch":"...","leads":[..]} -> {loaded:[slug], skipped:[{slug, error}]}
// A lead whose rows fail to insert is removed again, so a lead is either loaded whole or not at all.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const MAX_LEADS = 60;

async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

const COMPANY_COLS = ["slug", "name", "website", "domain", "website_status", "website_source_url", "hq_city", "hq_country",
  "regions_served", "category", "size_band", "size_source_url", "summary", "pain_hypothesis", "pain_label", "pain_evidence_refs",
  "service", "audience", "service_why", "approach_angle", "channel_suggestion", "outreach_draft", "confidence_level",
  "confidence_reason", "score", "score_breakdown", "score_version", "checks"];
const EVIDENCE_COLS = ["idx", "kind", "claim", "quote", "source_url", "source_title", "published_date", "verified_on", "quote_check", "is_hypothesis"];
const CONTACT_COLS = ["name", "title", "source_url", "source_type", "verified_on"];
const pick = (o: Record<string, unknown>, cols: string[]) => Object.fromEntries(cols.map((c) => [c, o?.[c] ?? null]));

Deno.serve(async (req) => {
  try {
    if (req.method !== "POST") return json(405, { error: "POST only" });
    const token = (req.headers.get("x-engine-token") ?? "").trim();
    if (!/^[A-Za-z0-9_-]{16,256}$/.test(token)) return json(401, { error: "missing or invalid engine token" });
    const { data: tok } = await db.from("engine_tokens").select("id, kind").eq("token_hash", await sha256Hex(token))
      .eq("revoked", false).gt("expires_at", new Date().toISOString()).maybeSingle();
    if (!tok || tok.kind !== "session") return json(401, { error: "a valid session token is required" });
    const p = await req.json().catch(() => ({}));

    if (p?.action === "existing") {
      const { data, error } = await db.from("companies").select("slug, name, domain");
      if (error) throw error;
      const { data: del } = await db.from("lead_deletions").select("company_slug, reason").eq("reason", "subject_request");
      return json(200, {
        slugs: (data ?? []).map((r) => r.slug),
        names: (data ?? []).map((r) => r.name),
        domains: (data ?? []).map((r) => r.domain).filter(Boolean),
        // companies deleted on the data subject's request must not be researched again
        do_not_research: (del ?? []).map((r) => r.company_slug),
      });
    }

    if (p?.action === "load") {
      const batch = String(p.batch ?? "").trim();
      if (!/^[A-Za-z0-9._-]{3,60}$/.test(batch)) return json(400, { error: "batch name required (3-60 letters, digits, . _ -)" });
      const leads = Array.isArray(p.leads) ? p.leads : [];
      if (!leads.length || leads.length > MAX_LEADS) return json(400, { error: `send 1 to ${MAX_LEADS} leads` });
      const loaded: string[] = [];
      const skipped: { slug: string; error: string }[] = [];
      for (const l of leads) {
        const slug = String(l?.company?.slug ?? "");
        if (!l?.checks?.ok) { skipped.push({ slug, error: "checks did not pass" }); continue; }
        const { data: co, error: ce } = await db.from("companies").insert({ ...pick(l.company, COMPANY_COLS), checks: l.checks, batch }).select("id").single();
        if (ce || !co) { skipped.push({ slug, error: ce?.message ?? "insert failed" }); continue; }
        const steps = [
          () => db.from("lead_evidence").insert((l.evidence ?? []).map((e: Record<string, unknown>) => ({ ...pick(e, EVIDENCE_COLS), company_id: co.id }))),
          () => (l.contacts ?? []).length
            ? db.from("contacts").insert(l.contacts.map((c: Record<string, unknown>) => ({ ...pick(c, CONTACT_COLS), company_id: co.id })))
            : Promise.resolve({ error: null }),
          () => db.from("lead_activity").insert({ company_id: co.id, actor: "system", action: "loaded", reason: `batch ${batch}, score ${l.company.score}` }),
        ];
        let err: string | null = null;
        for (const s of steps) {
          const { error } = await s();
          if (error) { err = error.message; break; }
        }
        if (err) {
          await db.from("companies").delete().eq("id", co.id);
          skipped.push({ slug, error: err });
        } else loaded.push(slug);
      }
      return json(200, { batch, loaded, skipped });
    }
    return json(400, { error: "unknown action" });
  } catch (e) {
    return json(500, { error: e instanceof Error ? e.message : String(e) });
  }
});
