// Dhiti Marketing: Supabase Edge Function "site-live" (logic). Plain JavaScript on purpose: Deno runs it from
// index.ts and Node runs the same file in marketing/engine/test/site-live.test.mjs. Every runtime thing (env, fetch,
// clock, WebCrypto, the team check, logging) comes in through `deps`, so nothing here touches Deno or Node directly.
//
// What it does: reads the website's live numbers from the GA4 Data API (free) with a service account and returns
// them to the dashboard's Website page. Realtime = runRealtimeReport (last 30 minutes); today = runReport for
// GA4's 'today' in the property time zone. Only MEASURED numbers from Google are returned. When something is missing
// or Google refuses, the answer says so in plain words (status not_connected or error) and carries no numbers.
//
// Never logged or returned: the service-account key, the signed JWT, the access token, the property id, Google's raw
// response bodies and the analytics numbers. Logs carry only a status word, a short error code and timings.

export const VERSION = "1.1.0";
export const SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
export const TOKEN_URI = "https://oauth2.googleapis.com/token";
export const GA4_API = "https://analyticsdata.googleapis.com/v1beta/properties";
export const CACHE_MS = 45_000; // the whole payload, per instance
export const TOKEN_EARLY_MS = 60_000; // refresh the access token 60 s before it expires
export const GOOGLE_TIMEOUT_MS = 10_000; // per Google call
export const LABEL_MAX = 120;
export const MAX_BODY = 10_000;
export const LIMITS = { country: 8, page: 6, device: 5, todayCountry: 8, channel: 6 };
export const OK_DETAIL = "Live from Google Analytics";

const SETUP = "Add it in Supabase: Edge Functions, Secrets.";

// ---------------------------------------------------------------------------------------------------------------
// Small pure helpers
// ---------------------------------------------------------------------------------------------------------------

/** Error with a plain-English message for the owner and a short code for the logs. */
export class LiveError extends Error {
  constructor(code, message, status = 0) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** base64url of bytes (Uint8Array or ArrayBuffer), no padding. */
export function b64url(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(bin).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

/** base64url of a UTF-8 string. */
export function b64urlText(s) {
  return b64url(new TextEncoder().encode(s));
}

/** Number from Google's string values; null when it is not a finite number. */
export function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** A label from Google, as plain text: no control characters, trimmed, at most `max` characters. */
export function label(v, max = LABEL_MAX) {
  // deno-lint-ignore no-control-regex
  return String(v ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/**
 * Removes anything that could be key material, a token, an email address or a property id from a message before it
 * goes into a response, and caps it. Google's error messages are short sentences; this is a second safety net.
 */
export function scrub(s, max = 200) {
  return String(s ?? "")
    .replace(/-----BEGIN[\s\S]*?(-----END[^-]*-----|$)/g, "[key]")
    .replace(/\bya29\.[\w.-]+/g, "[token]")
    .replace(/\beyJ[\w-]+\.[\w-]+(\.[\w-]+)?/g, "[token]")
    .replace(/[A-Za-z0-9+/_=-]{40,}/g, "[redacted]")
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
    .replace(/properties\/\d+/gi, "properties/[id]")
    .replace(/\b\d{6,}\b/g, "[id]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** GA4 date "YYYYMMDD" -> "YYYY-MM-DD"; null for anything else. */
export function ga4Date(v) {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(String(v ?? ""));
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Today's date "YYYY-MM-DD" in an IANA time zone; UTC when the zone is missing or unknown. */
export function dateIn(timeZone, nowMs) {
  const d = new Date(nowMs);
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
      const get = (t) => parts.find((p) => p.type === t)?.value;
      const s = `${get("year")}-${get("month")}-${get("day")}`;
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    } catch {
      // unknown zone name: fall through to UTC
    }
  }
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------------------------------------------
// Service account and OAuth (WebCrypto only)
// ---------------------------------------------------------------------------------------------------------------

/** Parses GOOGLE_SA_JSON. Throws LiveError with a plain message (never any part of the content). */
export function parseServiceAccount(raw) {
  let sa;
  try {
    sa = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    throw new LiveError("SA_JSON", "GOOGLE_SA_JSON is not valid JSON. Paste the whole key file into the secret.");
  }
  const key = typeof sa?.private_key === "string" ? sa.private_key.replace(/\\n/g, "\n") : "";
  if (!sa || typeof sa !== "object" || sa.type !== "service_account" || typeof sa.client_email !== "string" || !sa.client_email.includes("@") || !/PRIVATE KEY/.test(key)) {
    throw new LiveError("SA_SHAPE", "GOOGLE_SA_JSON is not a service account key file. It needs type, client_email and private_key.");
  }
  return { client_email: sa.client_email, private_key: key };
}

/** PEM (PKCS#8 "BEGIN PRIVATE KEY") -> DER bytes. Google service-account keys are always PKCS#8. */
export function pemToDer(pem) {
  const text = String(pem ?? "").replace(/\\n/g, "\n");
  if (/BEGIN RSA PRIVATE KEY/.test(text)) {
    throw new LiveError("SA_KEY", "The private key in GOOGLE_SA_JSON is in the old RSA format. Download a new JSON key from Google Cloud.");
  }
  const m = /-----BEGIN PRIVATE KEY-----([\s\S]*?)-----END PRIVATE KEY-----/.exec(text);
  if (!m) throw new LiveError("SA_KEY", "The private key in GOOGLE_SA_JSON could not be read. Download a new JSON key from Google Cloud.");
  const body = m[1].replace(/[^A-Za-z0-9+/=]/g, "");
  let bin;
  try {
    bin = atob(body);
  } catch {
    throw new LiveError("SA_KEY", "The private key in GOOGLE_SA_JSON could not be read. Download a new JSON key from Google Cloud.");
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** JWT claims for Google's token endpoint (RFC 7523), read-only Analytics scope, valid for one hour. */
export function jwtClaims(clientEmail, nowMs) {
  const iat = Math.floor(nowMs / 1000);
  return { iss: clientEmail, scope: SCOPE, aud: TOKEN_URI, iat, exp: iat + 3600 };
}

/** Builds and RS256-signs the JWT assertion with WebCrypto. */
export async function buildJwt(sa, { subtle, nowMs }) {
  const header = b64urlText(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64urlText(JSON.stringify(jwtClaims(sa.client_email, nowMs)));
  const input = `${header}.${claims}`;
  let key;
  try {
    key = await subtle.importKey("pkcs8", pemToDer(sa.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  } catch (e) {
    if (e instanceof LiveError) throw e;
    throw new LiveError("SA_KEY", "The private key in GOOGLE_SA_JSON could not be read. Download a new JSON key from Google Cloud.");
  }
  const sig = await subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(input));
  return `${input}.${b64url(sig)}`;
}

/** Plain sentence for a refusal from Google's token endpoint (mirrors marketing/engine/src/site/google.js). */
export function explainTokenError(status, body) {
  const code = typeof body?.error === "string" ? body.error : "";
  const desc = typeof body?.error_description === "string" ? body.error_description : "";
  const why = scrub(code && desc ? `${code}: ${desc}` : code || desc || `HTTP ${status}`, 150);
  return `Google refused the service account key (${why}). The key may be deleted or disabled. Create a new key and update GOOGLE_SA_JSON.`;
}

/** Plain sentence for a GA4 Data API error (mirrors explainGoogleError in google.js; never names the property id). */
export function explainGoogleError(status, body) {
  const msg = scrub(body?.error?.message || "", 200);
  const details = Array.isArray(body?.error?.details) ? body.error.details : [];
  if (/has not been used in project|is disabled|SERVICE_DISABLED|API has not been enabled/i.test(msg) || details.some((d) => d?.reason === "SERVICE_DISABLED")) {
    return "The Google Analytics Data API is not enabled in the Google Cloud project. Enable it, then wait a few minutes.";
  }
  if (status === 403) {
    return "The service account has no access to the GA4 property. In GA4, open Admin, Property access management, and add the service account email as a Viewer.";
  }
  if (status === 404) return "The GA4 property was not found. Check GA4_PROPERTY_ID (Admin, Property details, Property ID).";
  if (status === 400) return `Google did not accept the request. Check that GA4_PROPERTY_ID is the numeric Property ID${msg ? ` (${msg})` : ""}.`;
  if (status === 401) return "Google did not accept the access token. Try again in a minute.";
  if (status === 429) return "The Google Analytics Data API quota was used up for now. It resets on its own; try again later.";
  if (status >= 500) return "Google Analytics did not answer properly. Try again in a minute.";
  return `The Google Analytics Data API answered ${status}${msg ? `: ${msg}` : ""}.`;
}

// ---------------------------------------------------------------------------------------------------------------
// Response shaping (Google rows -> the contract)
// ---------------------------------------------------------------------------------------------------------------

function headerIndex(res, name) {
  return (res?.metricHeaders || []).findIndex((h) => h?.name === name);
}

/** Single total from a request with no dimensions. No rows from Google means zero was measured. */
export function totalOf(res, metric) {
  const i = headerIndex(res, metric);
  const rows = Array.isArray(res?.rows) ? res.rows : [];
  if (!rows.length) return 0;
  const v = num(rows[0]?.metricValues?.[i < 0 ? 0 : i]?.value);
  if (v === null) throw new LiveError("BAD_SHAPE", "Google Analytics sent numbers that could not be read. Try again in a minute.");
  return v;
}

/**
 * Rows of a one-dimension report -> [{[key]: label, [valueKey]: number}], sorted by value desc, capped at `limit`.
 * Rows with an empty label or a value that is not a finite number are dropped.
 */
export function breakdown(res, { key, valueKey, metric, limit }) {
  const i = Math.max(0, headerIndex(res, metric));
  const out = [];
  for (const r of Array.isArray(res?.rows) ? res.rows : []) {
    const name = label(r?.dimensionValues?.[0]?.value);
    const v = num(r?.metricValues?.[i]?.value);
    if (!name || v === null || v < 0) continue;
    out.push({ [key]: name, [valueKey]: v });
  }
  out.sort((a, b) => b[valueKey] - a[valueKey]);
  return out.slice(0, limit);
}

/** Device names in lower case (GA4 sends desktop/mobile/tablet; anything else is kept as sent). */
export function deviceRows(res) {
  return breakdown(res, { key: "device", valueKey: "users", metric: "activeUsers", limit: LIMITS.device })
    .map((r) => ({ device: r.device.toLowerCase(), users: r.users }));
}

/** minutesAgo rows -> always 30 entries, minutes_ago 0..29 ascending, zero where Google sent no row. */
export function zeroFillMinutes(res) {
  const i = Math.max(0, headerIndex(res, "activeUsers"));
  const by = new Map();
  for (const r of Array.isArray(res?.rows) ? res.rows : []) {
    const m = Number(r?.dimensionValues?.[0]?.value);
    const v = num(r?.metricValues?.[i]?.value);
    if (!Number.isInteger(m) || m < 0 || m > 29 || v === null || v < 0) continue;
    by.set(m, (by.get(m) || 0) + v);
  }
  return Array.from({ length: 30 }, (_, m) => ({ minutes_ago: m, users: by.get(m) || 0 }));
}

/** Today's totals (dimension 'date' + the four metrics). Missing rows are a measured zero for today. */
export function todayTotals(res, eventMetric, nowMs) {
  const rows = Array.isArray(res?.rows) ? res.rows : [];
  const row = rows[0];
  // The date comes from GA4's own 'today' (property time zone). With no traffic yet there is no row; then use the
  // property time zone from the response metadata, and only when that is missing too, the UTC date.
  const date = ga4Date(row?.dimensionValues?.[0]?.value) || dateIn(res?.metadata?.timeZone, nowMs);
  const pick = (name) => {
    if (!row) return 0;
    const i = headerIndex(res, name);
    if (i < 0) throw new LiveError("BAD_SHAPE", "Google Analytics left out a number that was asked for. Try again in a minute.");
    const v = num(row.metricValues?.[i]?.value);
    if (v === null) throw new LiveError("BAD_SHAPE", "Google Analytics sent numbers that could not be read. Try again in a minute.");
    return v;
  };
  return { date, sessions: pick("sessions"), users: pick("totalUsers"), engaged_sessions: pick("engagedSessions"), key_events: pick(eventMetric) };
}

// ---------------------------------------------------------------------------------------------------------------
// Report bodies (exported so tests can check exactly what is asked of Google)
// ---------------------------------------------------------------------------------------------------------------

const byMetricDesc = (name) => [{ metric: { metricName: name }, desc: true }];

export const REALTIME_BODIES = {
  total: { metrics: [{ name: "activeUsers" }] },
  minutes: { dimensions: [{ name: "minutesAgo" }], metrics: [{ name: "activeUsers" }], limit: 30 },
  country: { dimensions: [{ name: "country" }], metrics: [{ name: "activeUsers" }], orderBys: byMetricDesc("activeUsers"), limit: LIMITS.country },
  page: { dimensions: [{ name: "unifiedScreenName" }], metrics: [{ name: "activeUsers" }], orderBys: byMetricDesc("activeUsers"), limit: LIMITS.page },
  device: { dimensions: [{ name: "deviceCategory" }], metrics: [{ name: "activeUsers" }], orderBys: byMetricDesc("activeUsers"), limit: LIMITS.device },
};

const TODAY = [{ startDate: "today", endDate: "today" }];

export function todayBodies(eventMetric) {
  return {
    totals: { dateRanges: TODAY, dimensions: [{ name: "date" }], metrics: ["sessions", "totalUsers", "engagedSessions", eventMetric].map((name) => ({ name })), limit: 5 },
    country: { dateRanges: TODAY, dimensions: [{ name: "country" }], metrics: [{ name: "sessions" }], orderBys: byMetricDesc("sessions"), limit: LIMITS.todayCountry },
    channel: { dateRanges: TODAY, dimensions: [{ name: "sessionDefaultChannelGroup" }], metrics: [{ name: "sessions" }], orderBys: byMetricDesc("sessions"), limit: LIMITS.channel },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The live reader (caches per instance)
// ---------------------------------------------------------------------------------------------------------------

/**
 * Creates the reader. deps: {env(k), fetch, now(), subtle}. Returns {read()} where read() resolves to the contract's
 * `data` object and never throws. One Google round trip set per CACHE_MS per instance: a fresh payload is cached,
 * and requests that arrive while one is being built wait for it instead of calling Google again.
 */
export function createLiveReader(deps) {
  let cache = null; // {payload, at}
  let inflight = null;
  let tokenCache = null; // {token, until, fingerprint}
  let eventMetric = "keyEvents"; // falls back to "conversions" once, on a 400

  const googleFetch = async (url, init) => {
    let r;
    try {
      r = await deps.fetch(url, { ...init, signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS) });
    } catch (e) {
      const timeout = e?.name === "TimeoutError" || e?.name === "AbortError";
      throw new LiveError(timeout ? "TIMEOUT" : "NETWORK", timeout ? "Google Analytics did not answer within 10 seconds. Try again in a minute." : "Could not reach Google Analytics. Try again in a minute.");
    }
    let body = null;
    try {
      body = await r.json();
    } catch (e) {
      // The 10 s timer also covers reading the body: a cut-off answer is a timeout, never an empty report.
      if (e?.name === "TimeoutError" || e?.name === "AbortError") {
        throw new LiveError("TIMEOUT", "Google Analytics did not answer within 10 seconds. Try again in a minute.");
      }
      body = null;
    }
    const isObject = body !== null && typeof body === "object" && !Array.isArray(body);
    // A success with a body that is not a JSON object was not measured: fail, never treat it as zero.
    if (r.ok && !isObject) throw new LiveError("BAD_BODY", "Google Analytics sent an answer that could not be read. Try again in a minute.");
    return { status: r.status, ok: r.ok, body: isObject ? body : null };
  };

  async function accessToken(sa) {
    const fingerprint = sa.client_email; // a different key file in the secret gets its own token
    if (tokenCache && tokenCache.fingerprint === fingerprint && deps.now() < tokenCache.until) return tokenCache.token;
    const assertion = await buildJwt(sa, { subtle: deps.subtle, nowMs: deps.now() });
    const r = await googleFetch(TOKEN_URI, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
    });
    const token = typeof r.body?.access_token === "string" ? r.body.access_token : "";
    if (!r.ok || !token) throw new LiveError(`TOKEN_${r.status}`, explainTokenError(r.status, r.body), r.status);
    const ttl = Math.max(0, (num(r.body.expires_in) ?? 3600) * 1000);
    tokenCache = { token, until: deps.now() + ttl - TOKEN_EARLY_MS, fingerprint };
    return token;
  }

  function reportCaller(propertyId, token) {
    return async (kind, body) => {
      const url = `${GA4_API}/${propertyId}:${kind === "realtime" ? "runRealtimeReport" : "runReport"}`;
      const r = await googleFetch(url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        if (r.status === 401) tokenCache = null;
        throw new LiveError(`GA4_${r.status}`, explainGoogleError(r.status, r.body), r.status);
      }
      return r.body; // always a JSON object here (googleFetch throws otherwise); no `rows` in it means a measured zero
    };
  }

  async function readRealtime(call) {
    const [total, minutes, country, page, device] = await Promise.all([
      call("realtime", REALTIME_BODIES.total),
      call("realtime", REALTIME_BODIES.minutes),
      call("realtime", REALTIME_BODIES.country),
      call("realtime", REALTIME_BODIES.page),
      call("realtime", REALTIME_BODIES.device),
    ]);
    return {
      // From the request with no dimension: GA4 de-duplicates users there, so it is never a sum of a breakdown.
      active_users: totalOf(total, "activeUsers"),
      by_minute: zeroFillMinutes(minutes),
      by_country: breakdown(country, { key: "country", valueKey: "users", metric: "activeUsers", limit: LIMITS.country }),
      by_page: breakdown(page, { key: "page", valueKey: "users", metric: "activeUsers", limit: LIMITS.page }),
      by_device: deviceRows(device),
    };
  }

  async function readToday(call) {
    const totalsFor = (em) => call("report", todayBodies(em).totals);
    const bodies = todayBodies(eventMetric);
    const totalsP = totalsFor(eventMetric).catch(async (e) => {
      // GA4 renamed "conversions" to "keyEvents" in 2024; a property that rejects one gets the other (as google.js).
      if (!(e instanceof LiveError) || e.status !== 400 || eventMetric !== "keyEvents") throw e;
      const res = await totalsFor("conversions");
      eventMetric = "conversions";
      return res;
    });
    const [totals, country, channel] = await Promise.all([totalsP, call("report", bodies.country), call("report", bodies.channel)]);
    return {
      ...todayTotals(totals, eventMetric, deps.now()),
      by_country: breakdown(country, { key: "country", valueKey: "sessions", metric: "sessions", limit: LIMITS.todayCountry }),
      by_channel: breakdown(channel, { key: "channel", valueKey: "sessions", metric: "sessions", limit: LIMITS.channel }),
    };
  }

  async function build() {
    const fetched_at = new Date(deps.now()).toISOString();
    const base = { fetched_at, cached: false, realtime: null, today: null };
    const raw = String(deps.env("GOOGLE_SA_JSON") ?? "").trim();
    const pid = String(deps.env("GA4_PROPERTY_ID") ?? "").trim().replace(/^properties\//, "");
    const missing = [!raw && "GOOGLE_SA_JSON", !pid && "GA4_PROPERTY_ID"].filter(Boolean);
    if (missing.length) {
      const what = missing.length === 2 ? "The secrets GOOGLE_SA_JSON and GA4_PROPERTY_ID are not set" : `The secret ${missing[0]} is not set`;
      return { status: "not_connected", detail: `Google Analytics is not connected. ${what}. ${SETUP}`, ...base, code: "NOT_CONNECTED" };
    }
    if (!/^\d{4,20}$/.test(pid)) {
      return { status: "error", detail: "GA4_PROPERTY_ID must be the numeric Property ID (GA4 Admin, Property details).", ...base, code: "BAD_PROPERTY_ID" };
    }
    try {
      const sa = parseServiceAccount(raw);
      const token = await accessToken(sa);
      const call = reportCaller(pid, token);
      const [rt, td] = await Promise.allSettled([readRealtime(call), readToday(call)]);
      if (rt.status === "rejected" && td.status === "rejected") throw rt.reason;
      // A partial answer names what is missing first, so it never reads like a full success.
      const parts = [];
      if (rt.status === "rejected") parts.push(`Live visitors could not be read: ${reasonOf(rt.reason)}`);
      if (td.status === "rejected") parts.push(`Today's totals could not be read: ${reasonOf(td.reason)}`);
      const code = rt.status === "rejected" ? codeOf(rt.reason) : td.status === "rejected" ? codeOf(td.reason) : "OK";
      return {
        status: "ok",
        detail: parts.length ? `${parts.join(". ")}.` : OK_DETAIL,
        ...base,
        realtime: rt.status === "fulfilled" ? rt.value : null,
        today: td.status === "fulfilled" ? td.value : null,
        code,
      };
    } catch (e) {
      return { status: "error", detail: reasonOf(e), ...base, code: codeOf(e) };
    }
  }

  async function read() {
    const now = deps.now();
    if (cache && now - cache.at < CACHE_MS) return { payload: { ...cache.payload, cached: true }, code: cache.code };
    if (!inflight) {
      inflight = build()
        .then(({ code, ...payload }) => {
          cache = { payload, code, at: deps.now() };
          return { payload, code };
        })
        .finally(() => {
          inflight = null;
        });
      return await inflight;
    }
    const shared = await inflight;
    return { payload: { ...shared.payload, cached: true }, code: shared.code };
  }

  return { read, _reset: () => { cache = null; tokenCache = null; eventMetric = "keyEvents"; } };
}

function reasonOf(e) {
  if (e instanceof LiveError) return e.message.replace(/\.$/, "");
  return "Something went wrong while reading Google Analytics. Try again in a minute";
}

function codeOf(e) {
  return e instanceof LiveError ? e.code : "INTERNAL";
}

// ---------------------------------------------------------------------------------------------------------------
// HTTP handler
// ---------------------------------------------------------------------------------------------------------------

/** DASHBOARD_ORIGIN -> its https origin, or null (same rule as the linkedin function). */
export function dashboardOrigin(value) {
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
}

export function corsHeaders(req, allowed) {
  const origin = req.headers.get("origin");
  if (!allowed || origin !== allowed) return { Vary: "Origin" };
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

/**
 * deps: {env(k), fetch, now(), subtle, authTeam(jwt) -> "team" | "not_team" | null, authEngine?(token) -> boolean, log(line)}.
 * authTeam must do what the linkedin function does: auth.getUser(jwt), then rpc('is_team') as that user.
 */
export function createHandler(deps) {
  const reader = createLiveReader(deps);
  const allowed = dashboardOrigin(deps.env("DASHBOARD_ORIGIN"));

  const json = (req, status, body) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        ...corsHeaders(req, allowed),
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });

  const handler = async (req) => {
    const started = deps.now();
    const method = req.method.toUpperCase();
    let res;
    let line = { fn: "site-live" };
    try {
      if (method === "OPTIONS") {
        res = new Response(null, { status: 204, headers: corsHeaders(req, allowed) });
      } else if (method === "GET") {
        res = json(req, 200, { ok: true, data: { service: "dhiti-site-live", version: VERSION } });
      } else if (method !== "POST") {
        res = json(req, 405, { ok: false, error: "use POST", code: "METHOD_NOT_ALLOWED" });
      } else {
        const m = /^Bearer\s+([A-Za-z0-9._~+/=-]{20,4096})$/.exec((req.headers.get("authorization") ?? "").trim());
        let who = null;
        if (m) {
          try {
            who = await deps.authTeam(m[1]);
          } catch {
            who = null;
          }
        } else if (deps.authEngine) {
          // Studio's own checks (the daily session) use an engine session token instead of a sign-in.
          const et = (req.headers.get("x-engine-token") ?? "").trim();
          if (/^[A-Za-z0-9_-]{16,256}$/.test(et)) {
            try {
              who = (await deps.authEngine(et)) ? "team" : null;
            } catch {
              who = null;
            }
          }
        }
        if (who !== "team") {
          res = who === "not_team"
            ? json(req, 403, { ok: false, error: "Only the Dhiti team can see live analytics.", code: "FORBIDDEN" })
            : json(req, 401, { ok: false, error: "Sign in required.", code: "UNAUTHORIZED" });
        } else {
          // The body is optional and ignored ({} or {"refresh":true}); it never bypasses the 45 s cache.
          const text = await req.text();
          if (text.length > MAX_BODY) {
            res = json(req, 413, { ok: false, error: "Request body too large.", code: "TOO_LARGE" });
          } else {
            const { payload, code } = await reader.read();
            line = { ...line, result: payload.status, cached: payload.cached, code };
            res = json(req, 200, { ok: true, data: payload });
          }
        }
      }
    } catch {
      line = { ...line, code: "INTERNAL" };
      res = json(req, 500, { ok: false, error: "Internal error.", code: "INTERNAL" });
    }
    // One line per request: status, result word, short code and time. Never numbers, tokens or ids.
    deps.log(JSON.stringify({ ...line, status: res.status, ms: deps.now() - started }));
    return res;
  };
  return handler;
}
