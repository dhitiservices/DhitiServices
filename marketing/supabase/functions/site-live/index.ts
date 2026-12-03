// Dhiti Marketing: Supabase Edge Function "site-live" (entry point).
//
// The dashboard's Website page calls this to show the website's live Google Analytics numbers:
//   POST /functions/v1/site-live   authorization: Bearer <signed-in user's JWT>, apikey: <publishable key>, body {}
//   -> 200 {ok:true, data:{status:"ok"|"not_connected"|"error", detail, fetched_at, cached, realtime, today}}
//   -> 401 {ok:false, code:"UNAUTHORIZED"} / 403 {ok:false, code:"FORBIDDEN"}
// The logic and the full shape live in core.js (plain JS, also tested with Node in
// marketing/engine/test/site-live.test.mjs). This file wires it to Supabase:
//   - team auth exactly like the linkedin function: admin.auth.getUser(jwt), then rpc('is_team') through a client
//     that carries the user's JWT;
//   - Edge Function secrets (set by the owner, never in git): GOOGLE_SA_JSON (service-account key JSON, read-only
//     Analytics scope) and GA4_PROPERTY_ID (digits). DASHBOARD_ORIGIN is the only origin CORS allows.
//   - Studio's own checks may send x-engine-token (a SESSION engine token) instead of a sign-in.
//
// Deployed with verify_jwt = false: the function authenticates every POST itself (above). GET answers only
// {service, version} and OPTIONS answers CORS, neither carries data.

import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { createHandler } from "./core.js";

// Public by design (ARCHITECTURE.md): used only to call is_team() as the signed-in user.
const PUBLISHABLE_KEY = "sb_publishable_eggopcLFltAS1Q3nTmGecQ_dUMTCIhR";

const supabaseUrl = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, "");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!supabaseUrl) throw new Error("SUPABASE_URL is not set");
if (!serviceKey) throw new Error("SUPABASE_SERVICE_ROLE_KEY is not set");

const noSession = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
const admin = createClient(supabaseUrl, serviceKey, { auth: noSession });

/** "team" for a signed-in team member, "not_team" for a valid user outside the team, null for no valid sign-in. */
async function authTeam(jwt: string): Promise<"team" | "not_team" | null> {
  const { data, error } = await admin.auth.getUser(jwt);
  if (error || !data?.user?.id || !data.user.email) return null;
  const asUser = createClient(supabaseUrl, PUBLISHABLE_KEY, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: noSession,
  });
  const r = await asUser.rpc("is_team");
  if (r.error) return null;
  return r.data === true ? "team" : "not_team";
}

async function sha256Hex(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** true for a valid, unrevoked, unexpired engine SESSION token (sha256 in public.engine_tokens), like intel/site. */
async function authEngine(token: string): Promise<boolean> {
  const { data } = await admin.from("engine_tokens").select("id, kind").eq("token_hash", await sha256Hex(token))
    .eq("revoked", false).gt("expires_at", new Date().toISOString()).maybeSingle();
  return data?.kind === "session";
}

const handler: (req: Request) => Promise<Response> = createHandler({
  env: (k: string) => Deno.env.get(k),
  fetch: (input: string, init: RequestInit) => fetch(input, init),
  now: () => Date.now(),
  subtle: crypto.subtle,
  authTeam,
  authEngine,
  // One JSON line per request: {fn, status, result, cached, code, ms}. No numbers, tokens, ids or keys.
  log: (line: string) => console.log(line),
});

Deno.serve(handler);
