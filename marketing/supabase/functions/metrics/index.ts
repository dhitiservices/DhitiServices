// Dhiti Marketing: Supabase Edge Function "metrics" (ARCHITECTURE.md v5 D, v5.1 D8). DORMANT by design.
//
// Fills public.blog_metrics with Search Console numbers for every published blog, for the last 7, 30 and 90 days,
// every row labelled kind 'measured' (straight from the Search Console API; nothing is estimated here).
//
// It does nothing until the owner connects Search Console: the Google service-account JSON key must be stored in
// Supabase Vault as `gsc_service_account` (read through public.metrics_gsc_secret(), service role only), and that
// service account must be added as a (restricted, read-only) user of the property sc-domain:dhitiservices.com.
// Until then every call answers {connected: false} and touches nothing. No paid service: the Search Console API is
// free. No cron yet: the owner or a session calls it.
//
// Deployed with verify_jwt = true. On top of the gateway check, only the service role or a signed-in team member
// (is_team() as that user) may call it. The key never leaves this function and is never logged or returned.
//
//   GET                      -> {ok, data: {service, version, connected}}
//   POST {action: "status"}  -> {ok, data: {connected}}
//   POST {action: "refresh"} -> {ok, data: {connected, property, windows: {7|30|90: {start, end, pages}}, written, kind}}

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.49.4";

const VERSION = "1.0.0";
const PROPERTY = "sc-domain:dhitiservices.com";
const WINDOWS = [7, 30, 90] as const;
/** Search Console data settles after about 2 to 3 days; windows end 3 days ago so every number is final. */
const LAG_DAYS = 3;
const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const PUBLISHABLE_KEY = "sb_publishable_eggopcLFltAS1Q3nTmGecQ_dUMTCIhR";

type Obj = Record<string, unknown>;
class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

let client: SupabaseClient | null = null;
function db(): SupabaseClient {
  if (client) return client;
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new ApiError(500, "function misconfigured");
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  return client;
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlText = (s: string) => b64url(new TextEncoder().encode(s));

function jwtClaims(token: string): Obj | null {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    return JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="))) as Obj;
  } catch {
    return null;
  }
}

/** The gateway verified the JWT's signature (verify_jwt = true); here: service role, or a team member. */
async function authorise(req: Request): Promise<string> {
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  const claims = bearer ? jwtClaims(bearer) : null;
  if (!claims) throw new ApiError(401, "Please sign in again.");
  if (claims.role === "service_role") return "service_role";
  if (claims.role !== "authenticated") throw new ApiError(403, "This account cannot do that.");
  const { data, error } = await db().auth.getUser(bearer);
  if (error || !data?.user?.id) throw new ApiError(401, "Please sign in again.");
  const asUser = createClient(Deno.env.get("SUPABASE_URL")!, PUBLISHABLE_KEY, {
    global: { headers: { Authorization: `Bearer ${bearer}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const r = await asUser.rpc("is_team");
  if (r.error || r.data !== true) throw new ApiError(403, "This account cannot do that.");
  return "owner";
}

interface ServiceAccount { client_email: string; private_key: string; token_uri?: string }
async function serviceAccount(): Promise<ServiceAccount | null> {
  const { data, error } = await db().rpc("metrics_gsc_secret");
  if (error) throw new ApiError(500, `could not read the Search Console connection (${error.code ?? "db"})`);
  if (typeof data !== "string" || !data.trim()) return null;
  let sa: Obj;
  try {
    sa = JSON.parse(data) as Obj;
  } catch {
    throw new ApiError(400, "the stored Search Console key is not valid JSON; store the service account JSON key again");
  }
  if (typeof sa.client_email !== "string" || typeof sa.private_key !== "string") {
    throw new ApiError(400, "the stored Search Console key has no client_email or private_key; store the service account JSON key again");
  }
  return sa as unknown as ServiceAccount;
}

/** OAuth access token for the service account (JWT bearer grant, RS256), read-only Search Console scope. */
async function accessToken(sa: ServiceAccount): Promise<string> {
  const pem = sa.private_key.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, "");
  let key: CryptoKey;
  try {
    const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
    key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  } catch {
    throw new ApiError(400, "the stored Search Console private key cannot be read; store the service account JSON key again");
  }
  const tokenUri = sa.token_uri && /^https:\/\/oauth2\.googleapis\.com\/token$/.test(sa.token_uri) ? sa.token_uri : "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64urlText(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64urlText(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: tokenUri, iat: now, exp: now + 3600 }))}`;
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)));
  const r = await fetch(tokenUri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${b64url(sig)}` }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await r.json().catch(() => ({})) as Obj;
  if (r.status !== 200 || typeof body.access_token !== "string") {
    throw new ApiError(502, `Google refused the Search Console service account (HTTP ${r.status}${typeof body.error === "string" ? `, ${body.error}` : ""})`);
  }
  return body.access_token;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
function windowDates(days: number, now = new Date()): { start: string; end: string } {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - LAG_DAYS));
  const start = new Date(end.getTime() - (days - 1) * 86_400_000);
  return { start: ymd(start), end: ymd(end) };
}

/** https://www.dhitiservices.com/blog/x/?a=1 -> dhitiservices.com/blog/x */
function pageKey(u: string): string | null {
  try {
    const url = new URL(u);
    return `${url.hostname.toLowerCase().replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return null;
  }
}

interface Row { keys: string[]; clicks: number; impressions: number; ctr: number; position: number }
async function pageRows(token: string, start: string, end: string): Promise<Row[]> {
  const r = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(PROPERTY)}/searchAnalytics/query`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ startDate: start, endDate: end, dimensions: ["page"], rowLimit: 25000, dataState: "final" }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = await r.json().catch(() => ({})) as Obj;
  if (r.status === 403) throw new ApiError(502, `the service account has no access to ${PROPERTY}; add it as a user of the property in Search Console`);
  if (r.status !== 200) throw new ApiError(502, `Search Console answered HTTP ${r.status}`);
  return Array.isArray(body.rows) ? body.rows as Row[] : [];
}

async function refresh() {
  const sa = await serviceAccount();
  if (!sa) return { connected: false };
  const { data: blogs, error } = await db().from("content_items").select("id, published_url, published_at")
    .eq("type", "blog").eq("status", "published").not("published_url", "is", null);
  if (error) throw new ApiError(500, `could not read the published blogs (${error.code ?? "db"})`);
  const byKey = new Map<string, string>();
  for (const b of blogs ?? []) {
    const k = pageKey(String(b.published_url));
    if (k) byKey.set(k, b.id as string);
  }
  const token = await accessToken(sa);
  const measuredAt = new Date().toISOString();
  const windows: Record<number, { start: string; end: string; pages: number }> = {};
  const out: Obj[] = [];
  for (const w of WINDOWS) {
    const { start, end } = windowDates(w);
    const rows = await pageRows(token, start, end);
    windows[w] = { start, end, pages: rows.length };
    const agg = new Map<string, { clicks: number; impressions: number; posImp: number }>();
    for (const row of rows) {
      const id = byKey.get(pageKey(row.keys?.[0] ?? "") ?? "");
      if (!id) continue;
      const a = agg.get(id) ?? { clicks: 0, impressions: 0, posImp: 0 };
      a.clicks += Number(row.clicks) || 0;
      a.impressions += Number(row.impressions) || 0;
      a.posImp += (Number(row.position) || 0) * (Number(row.impressions) || 0);
      agg.set(id, a);
    }
    // A published blog with no Search Console row had no impressions in the window: a measured zero.
    for (const id of new Set(byKey.values())) {
      const a = agg.get(id) ?? { clicks: 0, impressions: 0, posImp: 0 };
      out.push({
        content_item_id: id, source: "gsc", window_days: w, kind: "measured", measured_at: measuredAt,
        clicks: Math.round(a.clicks), impressions: Math.round(a.impressions),
        ctr: a.impressions ? Math.min(1, a.clicks / a.impressions) : null,
        position: a.impressions ? Math.round((a.posImp / a.impressions) * 100) / 100 : null,
      });
    }
  }
  if (out.length) {
    const { error: e2 } = await db().from("blog_metrics").upsert(out, { onConflict: "content_item_id,source,window_days" });
    if (e2) throw new ApiError(500, `could not save the numbers (${e2.code ?? "db"})`);
  }
  return { connected: true, property: PROPERTY, windows, written: out.length, kind: "measured", measured_at: measuredAt };
}

Deno.serve(async (req: Request) => {
  let status = 200;
  try {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (req.method !== "GET" && req.method !== "POST") throw new ApiError(405, "use POST {action}");
    await authorise(req);
    if (req.method === "GET") {
      return json(200, { ok: true, data: { service: "dhiti-metrics", version: VERSION, connected: !!(await serviceAccount()) } });
    }
    const body = await req.json().catch(() => ({})) as Obj;
    const action = typeof body.action === "string" ? body.action : "refresh";
    if (action === "status") return json(200, { ok: true, data: { connected: !!(await serviceAccount()) } });
    if (action !== "refresh") throw new ApiError(400, 'action must be "status" or "refresh"');
    return json(200, { ok: true, data: await refresh() });
  } catch (err) {
    status = err instanceof ApiError ? err.status : 500;
    const message = err instanceof ApiError ? err.message : "internal error";
    if (!(err instanceof ApiError)) console.error("metrics unexpected error", err instanceof Error ? err.message : "unknown");
    return json(status, { ok: false, error: message });
  } finally {
    console.log(JSON.stringify({ fn: "metrics", method: req.method, status }));
  }
});
