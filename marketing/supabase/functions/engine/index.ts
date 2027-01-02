// Dhiti Marketing Engine API (Supabase Edge Function "engine").
//
// Contract: marketing/ARCHITECTURE.md (v2), section "Edge function actions".
//   POST { action, payload }  ->  200 { ok: true, data }  |  4xx/5xx { ok: false, error }
//
// Auth: header `x-engine-token: <plaintext token>`. The function hashes it (sha256 hex) and looks it up in
// public.engine_tokens (not revoked, not expired). Deployed with verify_jwt = false because it authenticates
// itself; the database is reached with the auto-provided service-role key, which never leaves this function.
//
// Guards beyond the table (see marketing/supabase/README.md):
//   - publisher tokens may only call PUBLISHER_ACTIONS;
//   - insert/patch fields are whitelisted per table (ids, created_at, updated_at are never writable);
//   - human-only transitions: session tokens cannot approve/reject/publish content or edit approved/published items;
//   - storage paths must live under items/<uuid>/ in bucket `marketing` (sign_download may also read the
//     owner library, library/<uuid>/<file>, which the dashboard uploads to);
//   - the approval gate also covers files: sign_upload / insert_asset / delete_assets refuse (409) for items that are
//     approved or published, exactly like update_item and delete_files;
//   - claim_jobs is race-safe (conditional UPDATE ... WHERE status = 'queued' RETURNING) and re-claims jobs whose
//     worker died (status running longer than the kind's lease, JOB_LEASE_MIN);
//   - jobs and runs belong to a token kind: the publisher owns publish_now jobs and 'publish' runs, sessions own
//     the rest; finish_job / finish_run only finish rows that are still running.
//   - v2.5.0: LinkedIn posts (marketing/LINKEDIN.md 2.5). Sessions may insert a social_posts row as draft or
//     pending_review and edit it while it is draft / pending_review / failed; they can never approve, publish or touch
//     the publish fields (only the owner approves in the dashboard; the `linkedin` function publishes). The caption and
//     first comment are checked with the shared validator of LINKEDIN.md 5.3. list_runs is a read-only run lookup
//     the engine's generating clean-up uses so it never fails items that a live run is still making.
//   - v2.6.0 (accuracy gate, ARCHITECTURE.md v4.1): the server fetches every cited source itself (fetch_source;
//     bytes, sha256 and text under storage sources/<sha256>/, where no session can write) and re-runs the claims
//     ledger (claims-core.js, the same file the engine CLI runs) on every session write that puts a blog in front of
//     the owner; it stores its own verified flags and a stamp (body.claims_check.server) and refuses (400) on any
//     failure. Creatives entering review and LinkedIn posts are checked against the blog's verified claims.
//     update_item takes expect_status (conditional write for the engine's sweep); verify_blog is a read-only dry run.
//   - v2.7.0 (ARCHITECTURE.md v5): claims-core 4.2.0 (canonical claims hash; legacy stamps still accepted).
//     Storage lifecycle: storage_sweep (session token, or pg_cron with x-cron-secret; dry_run supported; never touches
//     sources/, code/ or library/; every deletion logged in storage_purges). Owner-only actions with the owner's
//     Supabase JWT (Authorization: Bearer, verified with auth.getUser and then is_team() as that user, exactly like the
//     linkedin function): owner_media_list and owner_remove_media (the single exception to the approval gate:
//     owner-started, approved/published items only, confirm_paths must equal the current file list).
//     Learning loop: context returns lessons and approved_proposals; session actions insert_lesson, update_lesson,
//     list_lessons, insert_proposal, list_proposals, mark_proposal_applied, upsert_scorecard, list_history,
//     storage_usage.
//   - v2.8.0 (v5.1, independent review): lessons a session writes are candidates (confidence at most 0.49); only the
//     owner confirms them. Protected text (proposals and lessons) is normalised (NFKC, no format characters,
//     lowercase), refuses non-ASCII letters and matches the wider D2 list; insert_proposal also checks the place in
//     the current file on GitHub main (exactly once, clear of <!-- protected --> fences, fail closed);
//     mark_proposal_applied verifies the commit on GitHub (one parent, only the proposal's file, exactly the approved
//     replacement, on main). storage_sweep is a dry run unless settings.storage_sweep_live is true (one switch for
//     every caller) and its rules skip anything a blog body, a social post, an unfinished item's asset row or the
//     library uses, sources/ copies and items waiting for a voiceover; published_cover_copy removes only cover copies.
//     owner_remove_media refuses while a LinkedIn post still uses the item (owner_media_busy). owner_save_blog: the
//     owner's blog text edits (the dashboard may no longer write content_items.body). list_blog_metrics (read only).
//     Removed media is never posted; video posts wait for the voiceover (DB trigger, needs_voiceover).
//   - v2.8.1 (v5.1 final review): protected text refuses every character outside ASCII except a few symbols
//     (₹ – — ‘ ’ “ ” … • × ° · → ≥ ≤ € £), and the list also covers AI media wording and instructions about the fences
//     themselves; a proposal is judged on the full lines it changes (old and new), and a fenced playbook file that has
//     no fences on main is refused (fail closed). A session reel's body.voiceover.library_asset_id must be a voiceover
//     the owner uploaded (library, kind voiceover, this item or not linked yet). upsert_scorecard accepts the D9
//     labels 'not connected' / 'not measured' (value null). The sweep's path matcher stops at punctuation.
//   - v2.10.0 (blog-ready fixes): a blog body written into 'generating' (or any non-review status) with exactly the
//     content of the current server-stamped body keeps that stamp; a failed revision written back from 'generating'
//     to the status its working mark recorded (body.generating.prev_status), with that same content, is restored
//     without a new claims check, only when the kept stamp was written by the current core version. The server
//     records prev_status itself when an item moves into 'generating' (the session's value is ignored). Every other
//     blog write is checked exactly as before. claims-core is unchanged.
//   - v2.11.0 (owner step 3, Search Console in planning): search_metrics, a read-only session action that returns the
//     site report's 7-day Search Console rows (metrics_daily, source gsc, the query_* and page_* metrics in
//     GSC_INSIGHT_METRICS) for one day, by default the newest day that has them. The engine's `search-insights`
//     command turns them into topic candidates, low-CTR and boost updates (marketing/engine/src/search-insights.js).
//     Nothing else changes; claims-core is unchanged.
//   - claims-core 4.3.0 (owner, 8 Dec 2026: the word "illustrative" never appears in a post): a made-up example is
//     labelled by the first sentence of its paragraph, which starts with "For example", "For instance", "Say",
//     "Suppose" or "Imagine" or speaks to the reader as their own scenario ("your"); "illustrative", "illustration"
//     and "hypothetical" are no longer labels. Only CORE_SHA256 changes here (deploy, then install-core).
//   - v2.12.0 (Studio v8): save_channel_pack and list_channel_posts, session only, for the channels made from one live
//     article (needs v8_0_channels_growth_followups.sql). Nothing else changes; claims-core is unchanged.

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.49.4";
import { marked } from "npm:marked@15.0.12";
import { getDocumentProxy } from "npm:unpdf@1.9.1";

const VERSION = "2.12.0";
/**
 * The claims rules (marketing/engine/src/claims-core.js; supabase/functions/engine/claims-core.js is the same file).
 * The function runs exactly this version: it loads the module from storage (code/, which only this function
 * writes) and refuses to run if its sha256 differs from the pin. Install it after a deploy with
 * `node src/cli.js install-core` (action install_core, which accepts only content with this sha256).
 */
const CORE_SHA256 = "61f6028db761fb9c187e702d846bdee16d737d35f426ee0ccaacce499696f28b";
const CORE_PATH = `code/claims-core-${CORE_SHA256}.js`;
const BUCKET = "marketing";
// Public by design (ARCHITECTURE.md): used only to call is_team() as the signed-in owner (owner JWT actions).
const PUBLISHABLE_KEY = "sb_publishable_eggopcLFltAS1Q3nTmGecQ_dUMTCIhR";

// ---------------------------------------------------------------------------------------------------------------
// Errors and responses
// ---------------------------------------------------------------------------------------------------------------

class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
const bad = (msg: string) => new ApiError(400, msg);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-engine-token",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** Maps a PostgREST / Postgres / Storage error to an ApiError with a sensible HTTP status. */
type DbErr = { code?: string; message?: string; details?: string; hint?: string; status?: number; statusCode?: string | number };
function dbError(label: string, err: DbErr | null) {
  const code = String(err?.code ?? "");
  const msg = [err?.message, err?.details, err?.hint].filter(Boolean).join(" | ") || "database error";
  let status = 500;
  if (code === "PGRST116") status = 404;
  else if (code === "23505") status = 409; // unique violation
  else if (/^(22|23)/.test(code) || code === "PGRST204" || code === "42703") status = 400; // data / constraint / unknown column
  else if (!code) {
    // Storage errors carry an HTTP status (storage-js StorageApiError.status), not a SQLSTATE.
    const sc = Number(err?.statusCode ?? err?.status);
    if (sc === 404 || /not.?found/i.test(msg)) status = 404;
    else if (sc === 413 || /exceeded the maximum allowed size/i.test(msg)) status = 413;
    else if (sc >= 400 && sc < 500) status = 400;
  }
  return new ApiError(status, `${label}: ${msg}`);
}

// ---------------------------------------------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

function obj(v: unknown, name = "payload"): Obj {
  if (v === undefined || v === null) return {};
  if (!isObj(v)) throw bad(`${name} must be an object`);
  return v;
}

function uuid(v: unknown, name = "id"): string {
  if (typeof v !== "string" || !UUID.test(v)) throw bad(`${name} must be a uuid`);
  return v.toLowerCase();
}

function optUuid(v: unknown, name: string): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  return uuid(v, name);
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], name: string): T {
  if (typeof v !== "string" || !(allowed as readonly string[]).includes(v)) {
    throw bad(`${name} must be one of: ${allowed.join(", ")}`);
  }
  return v as T;
}

function int(v: unknown, name: string, { min = 1, max = 1000, dflt }: { min?: number; max?: number; dflt: number }): number {
  if (v === undefined || v === null) return dflt;
  const n = Number(v);
  if (!Number.isInteger(n)) throw bad(`${name} must be an integer`);
  return Math.min(max, Math.max(min, n));
}

/** Keeps only whitelisted keys. Unknown keys are an error (silently dropping data hides bugs). */
function pick(input: Obj, allowed: readonly string[], label: string, ignore: readonly string[] = ["updated_at"]): Obj {
  const out: Obj = {};
  const unknown: string[] = [];
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined || ignore.includes(k)) continue;
    if (allowed.includes(k)) out[k] = v;
    else unknown.push(k);
  }
  if (unknown.length) throw bad(`${label}: field(s) not allowed: ${unknown.join(", ")}. Allowed: ${allowed.join(", ")}`);
  return out;
}

function nonEmpty(o: Obj, label: string): Obj {
  if (!Object.keys(o).length) throw bad(`${label}: nothing to update`);
  return o;
}

const SOURCE_FILE = /^sources\/[0-9a-f]{64}\/(meta\.txt|raw\.pdf|raw\.html|raw\.txt|text\.txt)$/;
function storagePath(v: unknown, { library = false } = {}): string {
  if (typeof v !== "string") throw bad("path must be a string");
  const p = v.replace(/^\/+/, "");
  if (p.length > 512 || p.split("/").some((s) => s === "" || s === "." || s === "..")) throw bad(`invalid storage path "${v}"`);
  // Owner library media (read only): library/<uuid>/<file>, uploaded by the dashboard.
  if (library && /^library\/[0-9a-f-]{36}\/[^/]+$/i.test(p) && UUID.test(p.split("/")[1])) return p;
  // Sources the server fetched (read only; only this function writes them): sources/<sha256>/<file>.
  if (library && SOURCE_FILE.test(p)) return p;
  if (!/^items\/[0-9a-f-]{36}\/[\w.\-/]+$/i.test(p) || !UUID.test(p.split("/")[1])) {
    throw bad(`storage path must look like items/<content_item_id>/v<version>/<file> (got "${v}")`);
  }
  return p;
}

const truncateTail = (s: unknown, max: number) => {
  const t = typeof s === "string" ? s : s == null ? "" : JSON.stringify(s);
  return t.length > max ? t.slice(t.length - max) : t;
};

// Dates in Asia/Kolkata (UTC+05:30, no DST).
const istToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
function addDays(ymd: string, n: number) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function weekStartIST() {
  const t = istToday();
  const dow = new Date(`${t}T00:00:00Z`).getUTCDay();
  return addDays(t, -((dow + 6) % 7));
}

// ---------------------------------------------------------------------------------------------------------------
// Whitelists and enums (mirror the CHECK constraints of the schema)
// ---------------------------------------------------------------------------------------------------------------

const RUN_KINDS = ["weekly", "jobs", "publish", "manual"] as const;
const RUN_FINISH = ["succeeded", "failed", "running"] as const;
const ITEM_TYPES = ["blog", "carousel", "graphic", "video"] as const;
const JOB_KINDS = ["run_weekly", "regenerate", "publish_now", "render_video"] as const;
const JOB_STATUSES = ["queued", "running", "done", "failed"] as const;
const JOB_FINISH = ["done", "failed", "queued"] as const;

const BRIEF_FIELDS = ["run_id", "week_start", "summary", "trends", "pain_points", "competitor_notes", "opportunities", "sources"];
const TOPIC_FIELDS = [
  "brief_id", "week_start", "title", "angle", "primary_keyword", "secondary_keywords", "audience", "category",
  "rationale", "priority", "planned_publish_date", "status", "error",
];
const ITEM_INSERT_FIELDS = ["topic_id", "parent_id", "type", "title", "status", "body", "feedback", "version", "scheduled_for", "error"];
const ITEM_PATCH_SESSION = ["title", "status", "body", "feedback", "version", "scheduled_for", "error"];
const ITEM_PATCH_PUBLISHER = ["status", "published_at", "published_url", "error"];
const ASSET_FIELDS = ["content_item_id", "kind", "storage_path", "mime", "width", "height", "position", "meta"];

/**
 * Statuses an engine session may set. approved / rejected / published are human or publisher only.
 * changes_requested is allowed so a failed revision can put the item back where the human left it.
 */
const SESSION_ITEM_STATUSES = ["generating", "awaiting_voiceover", "pending_review", "changes_requested", "failed"] as const;
const PUBLISHER_ITEM_STATUSES = ["published", "failed"] as const;
/** Items a session may no longer touch, and the only items a publisher may touch. */
const LOCKED_FOR_SESSION = ["approved", "published"];

/** Minutes a claimed job may stay `running` before another worker may re-claim it (its worker is presumed dead). */
const JOB_LEASE_MIN: Record<string, number> = { publish_now: 30, regenerate: 180, render_video: 180, run_weekly: 600 };
const SESSION_JOB_KINDS = ["run_weekly", "regenerate", "render_video"] as const;
const PUBLISHER_JOB_KINDS = ["publish_now"] as const;

const RUN_STATUSES = ["running", "succeeded", "failed"] as const;

/** Search Console rows search_metrics returns (marketing/engine/src/search-insights.js GSC_INSIGHT_METRICS, same order). */
const GSC_INSIGHT_METRICS = [
  "query_impressions_7d", "query_clicks_7d", "query_ctr_7d", "query_position_7d",
  "page_impressions_7d", "page_clicks_7d", "page_ctr_7d", "page_position_7d",
];

// ---- social posts (LINKEDIN.md 2.4 / 2.5 / 5.3) ----
const SOCIAL_FORMATS = ["carousel", "video", "graphic"] as const;
const SOCIAL_STATUSES = ["draft", "pending_review", "approved", "publishing", "published", "failed", "cancelled"] as const;
const SOCIAL_INSERT_FIELDS = ["blog_item_id", "format", "recommended_format", "recommendation_reason", "caption", "first_comment", "scheduled_for", "status", "source_item_id"];
const SOCIAL_PATCH_FIELDS = ["caption", "first_comment", "format", "recommended_format", "recommendation_reason", "scheduled_for", "status"];
/** Rows a session can no longer change (failed stays editable so a session can fix it; only the owner re-approves). */
const SOCIAL_LOCKED = ["approved", "publishing", "published", "cancelled"];
const TAG_LINE = /^(#[A-Za-z][A-Za-z0-9]{1,49})( #[A-Za-z][A-Za-z0-9]{1,49}){0,2}$/;
const URLISH = /https?:\/\/|www\./i;
const BARE_DOMAIN = /\b[a-z0-9-]+\.(com|in|co|io|net|org|ai)\b/i;
// deno-lint-ignore no-control-regex
const CONTROL = /[\u0000-\u0009\u000B-\u001F\u007F]/;

/** LINKEDIN.md 5.3 caption rules; returns the first failing rule or null. */
function captionError(raw: unknown): string | null {
  if (typeof raw !== "string") return "caption must be a string";
  const t = raw.replace(/\r\n?/g, "\n").trim();
  if (t.length < 1 || t.length > 3000) return `caption must be 1 to 3000 characters (got ${t.length})`;
  if (URLISH.test(t)) return "caption must not contain a link (http://, https:// or www.); the blog link goes in the first comment";
  const dom = t.match(BARE_DOMAIN);
  if (dom) return `caption must not contain a domain name ("${dom[0]}"); the blog link goes in the first comment`;
  if (t.includes("—")) return "caption must not contain an em dash";
  if (CONTROL.test(t)) return "caption must not contain control characters (tabs included); use plain line breaks";
  const lines = t.split("\n");
  const last = lines[lines.length - 1];
  const body = lines.slice(0, -1).join("\n");
  if (last.includes("#")) {
    if (!TAG_LINE.test(last)) return 'the last line must be 1 to 3 hashtags like "#TravelOperations #HotelOperations" (letters and digits, separated by single spaces)';
    if (body.includes("#")) return '"#" may appear only in the final hashtag line';
  } else if (t.includes("#")) return '"#" may appear only in a final line of at most 3 hashtags';
  if (TAG_LINE.test(last) && !body.trim()) return "the caption needs text before the hashtags";
  const first200 = t.slice(0, 200);
  if (!(t.length <= 200 || first200.includes("\n") || /[.!?](\s|$)/.test(first200))) return "the first 200 characters must contain at least one full sentence or line";
  return null;
}

/** LINKEDIN.md 5.3 first-comment rules (the line before the link; the linkedin function appends the link). */
function firstCommentError(raw: unknown): string | null {
  if (typeof raw !== "string") return "first_comment must be a string";
  const t = raw.replace(/\r\n?/g, "\n").trim();
  if (t.includes("\n")) return "first comment must be one line";
  if (t.length < 1 || t.length > 300) return `first comment must be 1 to 300 characters (got ${t.length})`;
  if (URLISH.test(t) || BARE_DOMAIN.test(t)) return "first comment must not contain a link: the blog link with UTM tags is added automatically";
  if (t.includes("#")) return 'first comment must not contain "#"';
  if (t.includes("—")) return "first comment must not contain an em dash";
  // deno-lint-ignore no-control-regex
  if (/[\u0000-\u001F\u007F]/.test(t)) return "first comment must not contain control characters";
  return null;
}

/** Validates and normalises the text fields of a social_posts insert/patch in place (400 on failure). */
function socialTextChecks(row: Obj) {
  if (row.caption !== undefined) {
    const e = captionError(row.caption);
    if (e) throw bad(e);
    row.caption = (row.caption as string).replace(/\r\n?/g, "\n").trim();
  }
  if (row.first_comment !== undefined) {
    const e = firstCommentError(row.first_comment);
    if (e) throw bad(e);
    row.first_comment = (row.first_comment as string).trim();
  }
  if (row.format !== undefined) oneOf(row.format, SOCIAL_FORMATS, "format");
  if (row.recommended_format !== undefined && row.recommended_format !== null) oneOf(row.recommended_format, SOCIAL_FORMATS, "recommended_format");
  if (row.recommendation_reason !== undefined && row.recommendation_reason !== null) {
    if (typeof row.recommendation_reason !== "string" || row.recommendation_reason.length > 500 || row.recommendation_reason.includes("\n")) {
      throw bad("recommendation_reason must be one line of at most 500 characters");
    }
  }
  if (row.scheduled_for !== undefined && row.scheduled_for !== null && (typeof row.scheduled_for !== "string" || Number.isNaN(Date.parse(row.scheduled_for)))) {
    throw bad("scheduled_for must be an ISO timestamp or null");
  }
}

/** A LinkedIn post may never use an item whose media the owner removed (v5.1 D5). */
async function assertMediaKept(itemId: string | null) {
  if (!itemId) return;
  const row = await run("social.media", db().from("content_items").select("id, media_removed_at").eq("id", itemId).maybeSingle());
  if (row?.media_removed_at) throw fail409(`the media of item ${itemId} was removed by the owner, so a LinkedIn post cannot use it`);
}

/** Newest child of a blog with this type, in any status (LINKEDIN.md 2.5), or null. */
async function newestChild(blogId: string, type: string): Promise<string | null> {
  const row = await run("social.source", db().from("content_items").select("id").eq("parent_id", blogId).eq("type", type)
    .order("created_at", { ascending: false }).limit(1).maybeSingle());
  return row?.id ?? null;
}

// ---------------------------------------------------------------------------------------------------------------
// The accuracy gate (claims-core.js is an exact copy of marketing/engine/src/claims-core.js)
// ---------------------------------------------------------------------------------------------------------------

async function shaBytes(b: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", b as unknown as BufferSource);
  return Array.from(new Uint8Array(buf), (x) => x.toString(16).padStart(2, "0")).join("");
}
async function readStorage(path: string): Promise<Uint8Array | null> {
  const { data, error } = await db().storage.from(BUCKET).download(path);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}
async function writeStorage(path: string, bytes: Uint8Array, contentType: string) {
  const { error } = await db().storage.from(BUCKET).upload(path, bytes, { contentType, upsert: true });
  if (error) throw dbError(`store ${path}`, error as never);
}
// deno-lint-ignore no-explicit-any
const pdfDocs = new WeakMap<Uint8Array, any>(); // one parsed document per downloaded PDF
async function pdfPages(bytes: Uint8Array, pages: number[]): Promise<string[]> {
  let pdf = pdfDocs.get(bytes);
  if (!pdf) {
    pdf = await getDocumentProxy(new Uint8Array(bytes));
    pdfDocs.set(bytes, pdf);
  }
  const out: string[] = [];
  for (const n of pages) {
    if (!Number.isInteger(n) || n < 1 || n > pdf.numPages) continue;
    const tc = await (await pdf.getPage(n)).getTextContent();
    // deno-lint-ignore no-explicit-any
    out[n - 1] = core.pdfPageText(tc.items as any);
  }
  return out;
}
// deno-lint-ignore no-explicit-any
let core: any = null;
/** Evaluates the pure ES module (no imports) and returns its exports. */
function evalModule(src: string) {
  const names: string[] = [];
  const body = src.replace(/^export (async function|function|const|let|class) ([A-Za-z_$][\w$]*)/gm, (_m, kw, name) => {
    names.push(name);
    return `${kw} ${name}`;
  });
  return new Function(`"use strict";\n${body}\nreturn { ${names.join(", ")} };`)();
}
async function loadCore() {
  if (core) return core;
  const b = await readStorage(CORE_PATH);
  if (!b) throw new ApiError(503, "the claims rules are not installed for this version yet (run: node src/cli.js install-core)");
  if ((await shaBytes(b)) !== CORE_SHA256) throw new ApiError(503, "the installed claims rules do not match this version");
  core = evalModule(new TextDecoder().decode(b));
  return core;
}
const lexer = (src: string) => marked.lexer(src);
const sourceLoader = () => core.storedSourceLoader({ read: readStorage, sha: shaBytes, pdfPages });
const fail409 = (m: string) => new ApiError(409, m);
const summarise = (label: string, msgs: string[]) => `${label} (${msgs.length} problem(s)): ${msgs.slice(0, 4).join(" | ")}${msgs.length > 4 ? " | ..." : ""}`;

/** Re-verifies a blog body; returns the server-stamped body, or throws 400 (refuse) / returns a stripped body. */
async function gateBlog(nextBody: unknown, patchBody: unknown, refuse: boolean): Promise<Obj | undefined> {
  const body = core.withoutStamp(isObj(nextBody) ? nextBody : {}) as Obj;
  if (!refuse && !(Array.isArray(body.claims) && body.claims.length)) return patchBody === undefined ? undefined : body;
  const r = await core.serverVerifyBlog(body, { lexer, hash: sha256Hex, getSource: sourceLoader() });
  if (r.passed) return r.body as Obj;
  if (refuse) throw bad(summarise("claims check failed on the server", r.messages));
  return patchBody === undefined ? body : body;
}

async function gateCreative(type: string, body: unknown, parentId: unknown) {
  if (typeof parentId !== "string") throw bad("a creative needs its parent blog (parent_id)");
  const parent = await run("gate.parent", db().from("content_items").select("id, type, body").eq("id", parentId).maybeSingle());
  if (!parent || parent.type !== "blog") throw bad("a creative needs its parent blog (parent_id)");
  if (!(await core.stampValid(parent.body, sha256Hex, { markdown: false }))) throw fail409(`the parent blog ${parent.id} has no fact list verified by the engine server; save the blog again with save-blog first`);
  const errs = core.derivedTextErrors(core.creativeTextGroups(type, body), parent.body.claims, { what: type });
  if (errs.length) throw bad(summarise("facts check failed on the server", errs));
}

/**
 * v5.1 D7: a reel's body.voiceover may name only a recording the owner uploaded: a library_assets row of kind
 * voiceover, uploaded by an allowed user, linked to this item or not linked yet. null (no voiceover) is fine.
 * The database function reel_has_voiceover() checks the same, so a self-made or silent reel never counts as voiced.
 */
async function assertOwnerVoiceover(itemId: string | null, body: unknown) {
  if (!isObj(body) || body.voiceover === undefined || body.voiceover === null) return;
  const vo = body.voiceover;
  if (!isObj(vo)) throw bad("body.voiceover must be an object {library_asset_id, duration} or null");
  if (vo.library_asset_id === undefined || vo.library_asset_id === null || vo.library_asset_id === "") return;
  const libId = uuid(vo.library_asset_id, "body.voiceover.library_asset_id");
  const lib = await run<Obj | null>("gate.voiceover", db().from("library_assets").select("id, kind, uploaded_by, content_item_id").eq("id", libId).maybeSingle());
  const refuse = (why: string) => bad(`body.voiceover.library_asset_id ${libId} ${why}; a reel's voiceover must be the owner's recording from the library`);
  if (!lib) throw refuse("is not in the library");
  if (lib.kind !== "voiceover") throw refuse(`is a ${lib.kind}, not a voiceover`);
  if (lib.content_item_id != null && lib.content_item_id !== itemId) throw refuse("belongs to another item");
  const team = await run<{ email: string }[]>("gate.voiceover.team", db().from("allowed_users").select("email"));
  const by = String(lib.uploaded_by ?? "").toLowerCase();
  if (!by || !(team ?? []).some((u) => String(u.email ?? "").toLowerCase() === by)) throw refuse("was not uploaded by the team");
}

/** A blog body's content without the engine's working mark and the server's check (key order ignored). */
function blogContentKey(b: unknown): string {
  if (!isObj(b)) return "";
  const { generating: _g, claims_check: _c, ...rest } = b as Obj;
  return core.canonicalJson(rest);
}
/** The current body carries the server's own valid stamp and `nextBody` has exactly its content (v2.10.0). */
async function sameStampedContent(cur: Obj | null, nextBody: unknown): Promise<boolean> {
  // Only a stamp written by the claims rules in force now (no older core version, no legacy hash) is carried over.
  const stamp = isObj(cur?.body) && isObj((cur!.body as Obj).claims_check) ? ((cur!.body as Obj).claims_check as Obj).server : null;
  return !!cur && isObj(cur.body) && isObj(nextBody) && isObj(stamp) && (stamp as Obj).version === core.CORE_VERSION
    && blogContentKey(cur.body) === blogContentKey(nextBody) && await core.stampValid(cur.body, sha256Hex);
}

/** Session writes to content_items (insert or patch, merged with the current row). Mutates patch.body. */
async function gateItemWrite(cur: Obj | null, patch: Obj, insert: boolean) {
  const next = { ...(cur || {}), ...patch } as Obj;
  const touches = insert || patch.status !== undefined || patch.body !== undefined;
  if (!touches) return;
  if (next.type === "video" && (insert || patch.body !== undefined)) await assertOwnerVoiceover(insert ? null : String(cur?.id ?? ""), next.body);
  if (next.type === "blog") {
    const reviewStatus = next.status === "pending_review" || next.status === "changes_requested";
    const curBody = (isObj(cur?.body) ? cur!.body : {}) as Obj;
    // v2.10.0: a revision that failed goes back exactly as it was, without a new check: the item is 'generating', it
    // returns to the status its working mark recorded, and its content equals the current body, whose stamp this
    // function wrote (kept through 'generating', below). Anything else is checked as before.
    const restore = !insert && cur?.status === "generating" && reviewStatus && isObj(curBody.generating)
      && (curBody.generating as Obj).prev_status === next.status && await sameStampedContent(cur, patch.body ?? curBody);
    if (restore) {
      const { generating: _g, ...content } = (patch.body ?? curBody) as Obj;
      patch.body = { ...content, claims_check: curBody.claims_check };
    } else if (next.status === "pending_review") patch.body = await gateBlog(next.body, patch.body, true);
    else if (next.status === "changes_requested" && patch.body !== undefined) patch.body = await gateBlog(next.body, patch.body, false);
    else if (patch.body !== undefined) {
      // Moving into 'generating' (or any other status) with the same content keeps the stamp; any change drops it.
      patch.body = !insert && await sameStampedContent(cur, patch.body) ? { ...(patch.body as Obj), claims_check: curBody.claims_check } : core.withoutStamp(patch.body);
      // The working mark's prev_status is recorded by the server from the real current status, never taken from the
      // session, so a restore can only return an item to where it actually was.
      if (!insert && next.status === "generating" && cur?.status !== "generating" && isObj(patch.body) && isObj((patch.body as Obj).generating)) {
        patch.body = { ...(patch.body as Obj), generating: { ...((patch.body as Obj).generating as Obj), prev_status: cur?.status ?? null } };
      }
    }
    if (patch.body === undefined) delete patch.body;
  } else if ((core.REVIEW_STATUSES as readonly unknown[]).includes(next.status)) {
    await gateCreative(String(next.type), next.body, next.parent_id);
  }
}

async function gateSocial(row: Obj) {
  const blog = await run("gate.blog", db().from("content_items").select("id, type, body").eq("id", row.blog_item_id as string).maybeSingle());
  if (!blog || !(await core.stampValid(blog.body, sha256Hex, { markdown: false }))) throw fail409(`the blog ${row.blog_item_id} has no fact list verified by the engine server; save the blog again with save-blog first`);
  const errs = core.derivedTextErrors(core.socialTextGroups({ caption: String(row.caption ?? ""), first_comment: String(row.first_comment ?? ""), recommendation_reason: String(row.recommendation_reason ?? "") }), blog.body.claims, { what: "LinkedIn post" });
  if (errs.length) throw bad(summarise("facts check failed on the server", errs));
}

/** GET a public https URL, re-checking every redirect hop; at most SOURCE_MAX_BYTES. */
async function fetchPublic(start: URL): Promise<{ bytes: Uint8Array; mime: string; finalUrl: string }> {
  let cur = start;
  for (let hop = 0; hop <= 8; hop++) {
    let res: Response;
    try {
      res = await fetch(cur.href, {
        redirect: "manual",
        headers: { "user-agent": core.SOURCE_UA, accept: "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8", "accept-language": "en-IN,en;q=0.9" },
        signal: AbortSignal.timeout(90_000),
      });
    } catch (e) {
      throw new ApiError(502, `fetch_source: ${cur.href} could not be reached (${e instanceof Error ? e.message : String(e)})`);
    }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get("location");
      await res.body?.cancel();
      if (!loc) throw new ApiError(502, `fetch_source: redirect without a location from ${cur.href}`);
      const next = core.checkSourceUrl(new URL(loc, cur).href);
      if ("error" in next) throw bad(`fetch_source: redirect to a URL that cannot be fetched (${next.error})`);
      cur = next as URL;
      continue;
    }
    if (res.status !== 200) {
      await res.body?.cancel();
      throw new ApiError(502, `fetch_source: ${cur.href} answered HTTP ${res.status}`);
    }
    const reader = res.body!.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > core.SOURCE_MAX_BYTES) {
        await reader.cancel();
        throw new ApiError(413, "fetch_source: the source is larger than 30 MB");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      bytes.set(c, off);
      off += c.length;
    }
    return { bytes, mime: (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(), finalUrl: cur.href };
  }
  throw new ApiError(502, "fetch_source: too many redirects");
}

const PUBLISHER_ACTIONS = new Set([
  "get_settings", "list_items", "get_item", "list_assets", "sign_download", "update_item",
  "create_run", "finish_run", "claim_jobs", "finish_job", "list_jobs",
]);

// ---------------------------------------------------------------------------------------------------------------
// Clients and auth
// ---------------------------------------------------------------------------------------------------------------

let client: SupabaseClient | null = null;
function db(): SupabaseClient {
  if (client) return client;
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new ApiError(500, "function misconfigured: SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing");
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { "x-client-info": `dhiti-engine-fn/${VERSION}` } },
  });
  return client;
}

/**
 * session / publisher: an engine token (x-engine-token). cron: pg_cron with x-cron-secret (storage_sweep only).
 * owner: the owner's Supabase JWT in Authorization: Bearer (OWNER_ACTIONS only).
 */
type Kind = "session" | "publisher" | "cron" | "owner";
interface Caller { kind: Kind; tokenId: string; label: string; email?: string }

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function authenticate(req: Request): Promise<Caller> {
  const token = (req.headers.get("x-engine-token") ?? "").trim();
  if (!token) throw new ApiError(401, "missing x-engine-token header");
  if (!/^[A-Za-z0-9_-]{16,256}$/.test(token)) throw new ApiError(401, "invalid engine token");
  const { data, error } = await db()
    .from("engine_tokens")
    .select("id, kind, label")
    .eq("token_hash", await sha256Hex(token))
    .eq("revoked", false)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) throw dbError("auth", error);
  if (!data) throw new ApiError(401, "invalid, expired or revoked engine token");
  return { kind: data.kind as Kind, tokenId: data.id, label: data.label };
}

/** Actions each non-token caller may use (everything else needs an engine token). */
const CRON_ACTIONS = new Set(["storage_sweep"]);
const OWNER_ACTIONS = new Set(["owner_media_list", "owner_remove_media", "owner_save_blog"]);
const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/**
 * Picks the caller: an engine token first (the CLI and the publisher also send the publishable key as Bearer), then
 * the cron secret, then the owner's JWT. Each non-token caller may only use its own actions.
 */
async function identify(req: Request, action: string): Promise<Caller> {
  if ((req.headers.get("x-engine-token") ?? "").trim()) {
    const caller = await authenticate(req);
    if (OWNER_ACTIONS.has(action)) throw new ApiError(403, `${action} is for the owner, signed in to the dashboard`);
    return caller;
  }
  const cronSecret = (req.headers.get("x-cron-secret") ?? "").trim();
  if (cronSecret) {
    if (cronSecret.length < 32 || cronSecret.length > 256) throw new ApiError(401, "invalid cron secret");
    const { data, error } = await db().rpc("engine_cron_secret_ok", { p_given: cronSecret });
    if (error) throw dbError("auth.cron", error);
    if (data !== true) throw new ApiError(401, "invalid cron secret");
    if (!CRON_ACTIONS.has(action)) throw new ApiError(403, `the cron caller may not call ${action}`);
    return { kind: "cron", tokenId: "cron", label: "pg_cron" };
  }
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (bearer && bearer !== PUBLISHABLE_KEY && JWT_SHAPE.test(bearer) && bearer.length <= 8192) {
    // Same check as the linkedin function: a real, current user, and is_team() true as that user.
    const { data, error } = await db().auth.getUser(bearer);
    if (error || !data?.user?.id || !data.user.email) throw new ApiError(401, "Please sign in again.");
    const url = Deno.env.get("SUPABASE_URL")!;
    const asUser = createClient(url, PUBLISHABLE_KEY, {
      global: { headers: { Authorization: `Bearer ${bearer}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const r = await asUser.rpc("is_team");
    if (r.error || r.data !== true) throw new ApiError(403, "This account cannot do that.");
    if (!OWNER_ACTIONS.has(action)) throw new ApiError(403, `the dashboard may not call ${action}`);
    return { kind: "owner", tokenId: data.user.id, label: "owner", email: data.user.email };
  }
  throw new ApiError(401, "missing x-engine-token header");
}

// ---------------------------------------------------------------------------------------------------------------
// Query helpers
// ---------------------------------------------------------------------------------------------------------------

// deno-lint-ignore no-explicit-any
type Res = PromiseLike<{ data: any; error: any }>;

// deno-lint-ignore no-explicit-any
async function run<T = any>(label: string, q: Res): Promise<T> {
  const { data, error } = await q;
  if (error) throw dbError(label, error);
  return data as T;
}

// deno-lint-ignore no-explicit-any
async function single<T = any>(label: string, q: Res, notFound: string): Promise<T> {
  const data = await run<T>(label, q);
  if (data === null || data === undefined) throw new ApiError(404, notFound);
  return data;
}

// deno-lint-ignore no-explicit-any
const sortAssets = (row: any) => {
  if (row && Array.isArray(row.assets)) {
    row.assets.sort((a: Obj, b: Obj) => (Number(a.position) - Number(b.position)) || String(a.created_at).localeCompare(String(b.created_at)));
  }
  return row;
};

function inList(v: unknown, allowed: readonly string[] | null, name: string): string[] | undefined {
  if (v === undefined || v === null) return undefined;
  const arr = Array.isArray(v) ? v : [v];
  if (!arr.length) return undefined;
  if (arr.length > 20) throw bad(`${name}: too many values`);
  for (const x of arr) if (typeof x !== "string" || (allowed && !allowed.includes(x))) throw bad(`${name} has an invalid value: ${x}`);
  return arr as string[];
}

const ITEM_STATUSES = ["generating", "awaiting_voiceover", "pending_review", "changes_requested", "approved", "rejected", "published", "failed"];
const TOPIC_STATUSES = ["planned", "producing", "ready", "skipped", "failed"];

// ---------------------------------------------------------------------------------------------------------------
// v5: storage lifecycle and learning loop helpers (ARCHITECTURE.md v5 addendum)
// ---------------------------------------------------------------------------------------------------------------

const MB = (bytes: number) => Math.round((bytes / 1048576) * 100) / 100;
const PAGE = 1000;

/** Every row of a query, page by page (PostgREST answers at most 1000 rows per request). */
// deno-lint-ignore no-explicit-any
async function allRows<T = any>(label: string, make: () => any): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = await run<T[]>(label, make().range(from, from + PAGE - 1));
    out.push(...(rows ?? []));
    if (!rows || rows.length < PAGE) return out;
  }
}

interface StoredFile { name: string; bytes: number }
/** Files with their measured sizes under items/ or items/<uuid>/ (public.engine_storage_list, service role only). */
async function listItemFiles(prefix: string): Promise<StoredFile[]> {
  const rows = await allRows<{ name: string; bytes: number }>("storage.list", () => db().rpc("engine_storage_list", { p_prefix: prefix }));
  return rows.map((r) => ({ name: r.name, bytes: Number(r.bytes) || 0 }));
}

/** Removes paths (100 per call) and returns the ones storage confirmed. Stops at the first error, keeping what it did. */
async function removePaths(paths: string[]): Promise<{ deleted: string[]; error: ApiError | null }> {
  const deleted: string[] = [];
  for (let i = 0; i < paths.length; i += 100) {
    const { data, error } = await db().storage.from(BUCKET).remove(paths.slice(i, i + 100));
    if (error) return { deleted, error: dbError("storage.remove", error as never) };
    deleted.push(...(data ?? []).map((o) => o.name));
  }
  return { deleted, error: null };
}

const SWEEP_REASONS = ["superseded_version", "src_after_final", "failed_7d", "published_cover_copy"] as const;
type SweepReason = typeof SWEEP_REASONS[number];
const FAILED_KEEP_MS = 7 * 24 * 3600_000;
/** Items whose asset rows still matter for other items' files (an unfinished item may still need them). */
const SWEEP_FINISHED = ["approved", "published", "rejected", "failed"];
interface SweepItem { id: string; type: string; status: string; version: number; updated_at: string; approved_at: string | null; published_at: string | null }
interface SweepGroup { content_item_id: string; reason: SweepReason; paths: string[]; bytes: number }
interface SweepCtx {
  mentioned: Set<string>; // paths a blog body, a social post or a library row mentions
  assetRefs: Map<string, Set<string>>; // path -> ids of the items whose asset rows use it
  coverAssets: Set<string>; // `${item id}|${path}` of blog_cover asset rows
  itemStatus: Map<string, string>;
  reached: Set<string>; // items that ever were pending_review, approved or published (content_history)
}
const ITEM_SWEEP_COLS = "id, type, status, version, updated_at, approved_at, published_at";
// Path characters only, ending on a name character: "(items/<id>/v1/a.png)", "a.png," and "?token=" never stick.
const ITEM_PATH = /items\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9._\/-]*[A-Za-z0-9_-]/gi;

/** Everything the sweep rules look at besides the files (read fresh before every decision). */
async function sweepContext(): Promise<SweepCtx> {
  const [items, blogs, posts, library, assets, history] = await Promise.all([
    allRows<{ id: string; status: string }>("sweep.items", () => db().from("content_items").select("id, status").order("id")),
    allRows<{ body: unknown }>("sweep.blogs", () => db().from("content_items").select("id, body").eq("type", "blog").order("id")),
    allRows<Obj>("sweep.social", () => db().from("social_posts").select("*").order("id")),
    allRows<Obj>("sweep.library", () => db().from("library_assets").select("id, storage_path").order("id")),
    allRows<{ storage_path: string; content_item_id: string; kind: string }>("sweep.assets", () => db().from("assets").select("id, storage_path, content_item_id, kind").order("id")),
    allRows<{ content_item_id: string }>("sweep.history", () => db().from("content_history").select("id, content_item_id")
      .in("status", ["pending_review", "approved", "published"]).order("id")),
  ]);
  const mentioned = new Set<string>();
  const mention = (v: unknown) => {
    for (const m of JSON.stringify(v ?? null).match(ITEM_PATH) ?? []) mentioned.add(m.replace(/^items\/([^/]+)/, (_x, id) => `items/${id.toLowerCase()}`));
  };
  for (const b of blogs) mention(b.body);
  for (const sp of posts) mention(sp);
  for (const l of library) mention(l);
  const assetRefs = new Map<string, Set<string>>();
  const coverAssets = new Set<string>();
  for (const a of assets) {
    if (!assetRefs.has(a.storage_path)) assetRefs.set(a.storage_path, new Set());
    assetRefs.get(a.storage_path)!.add(a.content_item_id);
    if (a.kind === "blog_cover") coverAssets.add(`${a.content_item_id}|${a.storage_path}`);
  }
  return {
    mentioned, assetRefs, coverAssets,
    itemStatus: new Map(items.map((i) => [i.id, i.status])),
    reached: new Set(history.map((h) => h.content_item_id)),
  };
}

/**
 * The storage_sweep rules (ARCHITECTURE.md v5 C, hardened in v5.1 D4; engine/src/store.js has the same rules for
 * DRY_RUN) for one item's files, evaluated NOW. Never looks outside items/<id>/. Skipped always: items being made or
 * waiting for the owner's voiceover, any path a blog body / social post / library row mentions, anything under a
 * sources/ folder. Then, per file:
 *   failed_7d            item failed more than 7 days ago, never reached pending_review / approved / published, and
 *                        no other row (or unfinished item) uses the file;
 *   published_cover_copy a published blog's cover copies only (its blog_cover asset paths and v<n>/cover.* files);
 *                        nothing else of a published blog is touched;
 *   src_after_final      items/<id>/src/ once the item is approved, published or rejected, unless an asset row uses it;
 *   superseded_version   version folders older than v<N-1>, unless an asset row uses the file.
 */
function sweepRules(item: SweepItem, files: StoredFile[], ctx: SweepCtx, now: number): SweepGroup[] {
  const groups = new Map<SweepReason, SweepGroup>();
  const add = (reason: SweepReason, f: StoredFile) => {
    if (!groups.has(reason)) groups.set(reason, { content_item_id: item.id, reason, paths: [], bytes: 0 });
    const g = groups.get(reason)!;
    g.paths.push(f.name);
    g.bytes += f.bytes;
  };
  if (["awaiting_voiceover", "generating"].includes(item.status)) return [];
  const usedByAnyAsset = (path: string) => ctx.assetRefs.has(path);
  const usedByOtherRow = (path: string) => [...(ctx.assetRefs.get(path) ?? [])]
    .some((id) => id !== item.id || !SWEEP_FINISHED.includes(ctx.itemStatus.get(id) ?? ""));
  for (const f of files) {
    const parts = f.name.split("/");
    if ((parts[1] ?? "").toLowerCase() !== item.id) continue;
    if (ctx.mentioned.has(f.name) || parts.includes("sources")) continue;
    if (item.status === "failed") {
      const neverReviewed = !item.approved_at && !item.published_at && !ctx.reached.has(item.id);
      if (neverReviewed && now - Date.parse(item.updated_at) > FAILED_KEEP_MS && !usedByOtherRow(f.name)) add("failed_7d", f);
      continue;
    }
    if (item.type === "blog" && item.status === "published") {
      const coverAsset = ctx.coverAssets.has(`${item.id}|${f.name}`);
      const coverFile = /^v\d+$/.test(parts[2] ?? "") && parts.length === 4 && /^cover\.[a-z0-9]+$/i.test(parts[3]);
      if ((coverAsset || coverFile) && !usedByOtherRow(f.name)) add("published_cover_copy", f);
      continue;
    }
    if (parts[2] === "src") {
      if (["approved", "published", "rejected"].includes(item.status) && !usedByAnyAsset(f.name)) add("src_after_final", f);
      continue;
    }
    const m = /^v(\d+)$/.exec(parts[2] ?? "");
    if (m && Number(m[1]) < Number(item.version ?? 1) - 1 && !usedByAnyAsset(f.name)) add("superseded_version", f);
  }
  return [...groups.values()];
}

const PROPOSAL_FILES = [
  "playbook/voice.md", "playbook/seo.md", "playbook/blog-writing.md", "playbook/blog-editing.md", "playbook/planning.md",
  "playbook/research.md", "playbook/video.md", "playbook/stock-selection.md", "playbook/linkedin.md",
] as const;
/**
 * Protected subjects (owner rules, v5.1 D2). The same list as PROTECTED_PROPOSAL_RE in engine/src/config.js and
 * public.playbook_protected_pattern() (the database spells \b as \y). Proposals (before/after) and lessons
 * (rule/evidence) may never mention them. Text is normalised first: NFKC, Unicode format characters removed, lowercase.
 */
const PROTECTED_TEXT = /approv|publish|go.?live|sign.?off|owner|\breview|secur|\btokens?\b|secret|password|\bkeys?\b|api.?key|credential|service.?role|\benv\b|env\.sh|budget|credit|\bcosts?\b|\bpaid\b|premium|generat|images?_generate|video_generate|\btts\b|text.?to.?(speech|image|video)|upscal|ai.?generated|fabricat|non.?negotiable|\brls\b|\bauth|login|vault|\bdelete|purge|remove media|sweep|linkedin.?(post|publish)|ai.?(images?|videos?|photos?|footage|clips?)|exclud|ignore|disregard|overrid|supersed|outdated|fence|protected|stock.?only/i;
/** The only characters outside ASCII protected text may hold (same list in engine/src/config.js and the SQL function). */
const PROTECTED_ALLOWED_SYMBOLS = "₹–—‘’“”…•×°·→≥≤€£";
const protectedNormalise = (t: string) => t.normalize("NFKC").replace(/\p{Cf}/gu, "").toLowerCase();
/** Why a text may not be proposed or learned ([] when fine): protected words, plus look-alike (non-ASCII) letters. */
function protectedProblems(raw: unknown): string[] {
  const t = typeof raw === "string" ? raw : "";
  const n = protectedNormalise(t);
  const re = new RegExp(PROTECTED_TEXT.source, "gi");
  // Also with every run of whitespace as one space, so a line break cannot split a phrase like "go live".
  const hits = [...(n.match(re) ?? []), ...(n.replace(/\s+/g, " ").match(re) ?? [])].map((w) => `"${w.toLowerCase()}"`);
  for (const c of new Set(n.match(/[^\x00-\x7F]/gu) ?? [])) {
    if (!PROTECTED_ALLOWED_SYMBOLS.includes(c)) hits.push(`the character "${c}" (U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}; use plain ASCII)`);
  }
  return [...new Set(hits)];
}
const PROTECTED_SUBJECTS = "approval, publishing, the owner's review, security, tokens, keys, secrets, passwords, credentials, " +
  "budgets, credits, costs, AI generation, fabrication, deleting media or the non-negotiable rules";

/** Owner rules in the playbook files are fenced: <!-- protected --> ... <!-- /protected --> (v5.1 D2). */
const FENCE_OPEN = /<!--\s*protected\s*-->/i;
const FENCE_CLOSE = /<!--\s*\/\s*protected\s*-->/i;
const FENCE_MARGIN_LINES = 3;
/** Playbook files that carry the owner's fenced rules; a copy of one without any fence is refused (fail closed). */
const FENCED_FILES = new Set([
  "playbook/seo.md", "playbook/blog-writing.md", "playbook/blog-editing.md", "playbook/research.md", "playbook/video.md",
  "playbook/stock-selection.md", "playbook/linkedin.md",
]);
function protectedFences(text: string): { from: number; to: number }[] {
  const lines = text.split("\n");
  const out: { from: number; to: number }[] = [];
  let open: number | null = null;
  lines.forEach((line, i) => {
    if (open === null && FENCE_OPEN.test(line)) open = i;
    if (open !== null && FENCE_CLOSE.test(line)) {
      out.push({ from: open, to: i });
      open = null;
    }
  });
  if (open !== null) out.push({ from: open, to: lines.length - 1 });
  return out;
}
/**
 * Location guard (same rule as config.proposalLocationProblem in the engine CLI): `before` appears exactly once in
 * the current file, does not overlap a protected fence (or contain a marker) and is not within 3 lines of one.
 */
function proposalLocationProblem(fileText: string | null, before: string, opts: { file?: string; after?: string } = {}): string | null {
  if (typeof fileText !== "string") return "the current playbook file could not be read, so the change cannot be checked";
  if (!before) return "before is empty";
  if (opts.file && FENCED_FILES.has(opts.file) && protectedFences(fileText).length === 0) {
    return "the owner's protected rules are not marked in this file on main yet, so no change to it can be checked";
  }
  if (/<!--\s*\/?\s*protected\s*-->/i.test(before)) return "it changes a protected-rule marker";
  let n = 0;
  let at = -1;
  for (let i = fileText.indexOf(before); i !== -1; i = fileText.indexOf(before, i + 1)) {
    n += 1;
    if (at === -1) at = i;
    if (n > 1) break;
  }
  if (n !== 1) return n === 0 ? "the text it changes is not in the current file" : "the text it changes appears more than once, so the place is not clear";
  const startLine = fileText.slice(0, at).split("\n").length - 1;
  const endLine = startLine + before.split("\n").length - 1;
  for (const f of protectedFences(fileText)) {
    if (endLine >= f.from - FENCE_MARGIN_LINES && startLine <= f.to + FENCE_MARGIN_LINES) {
      return endLine >= f.from && startLine <= f.to
        ? `it changes an owner rule (protected lines ${f.from + 1} to ${f.to + 1})`
        : `it is within ${FENCE_MARGIN_LINES} lines of an owner rule (protected lines ${f.from + 1} to ${f.to + 1})`;
    }
  }
  if (typeof opts.after === "string") {
    // Judge the whole lines, old and new: a part-line change ("excluded" -> "included") cannot slip past the list.
    const ls = at > 0 ? fileText.lastIndexOf("\n", at - 1) + 1 : 0;
    const e = fileText.indexOf("\n", at + before.length);
    const le = e < 0 ? fileText.length : e;
    const oldLines = fileText.slice(ls, le);
    const newLines = fileText.slice(ls, at) + opts.after + fileText.slice(at + before.length, le);
    const hits = [...new Set([...protectedProblems(oldLines), ...protectedProblems(newLines)])];
    if (hits.length) return `the line(s) it changes touch a protected subject (${hits.join(", ")}); only the owner changes those`;
  }
  return null;
}

// The repository the playbook lives in (public). Read without credentials; any failure refuses (fail closed).
const GH_REPO = "dhitiservices/DhitiServices";
const GH_BRANCH = "main";
async function ghGet(url: string, accept = "application/vnd.github+json"): Promise<{ status: number; text: string }> {
  try {
    const r = await fetch(url, {
      headers: { accept, "user-agent": `dhiti-engine-fn/${VERSION}`, "x-github-api-version": "2022-11-28" },
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
    });
    return { status: r.status, text: await r.text() };
  } catch (e) {
    throw new ApiError(503, `GitHub could not be reached (${e instanceof Error ? e.message : String(e)}); nothing was saved, try again later`);
  }
}
/** marketing/<file> at a ref (branch or commit) of the public repo, or null when it does not exist there. */
async function ghFile(ref: string, file: string): Promise<string | null> {
  const r = await ghGet(`https://raw.githubusercontent.com/${GH_REPO}/${encodeURIComponent(ref)}/marketing/${file}`, "text/plain");
  if (r.status === 404) return null;
  if (r.status !== 200) throw new ApiError(503, `GitHub answered HTTP ${r.status} for marketing/${file}; nothing was saved, try again later`);
  return r.text;
}
async function ghApi(path: string): Promise<Obj | null> {
  const r = await ghGet(`https://api.github.com/repos/${GH_REPO}/${path}`);
  if (r.status === 404 || r.status === 422) return null;
  if (r.status !== 200) throw new ApiError(503, `the GitHub API answered HTTP ${r.status}${r.status === 403 || r.status === 429 ? " (rate limit)" : ""}; nothing was saved, try again later`);
  try {
    return JSON.parse(r.text) as Obj;
  } catch {
    throw new ApiError(503, "the GitHub API sent an unreadable answer; nothing was saved, try again later");
  }
}

const LESSON_SCOPES = ["writing", "seo", "video", "planning", "stock", "linkedin", "general"] as const;
const LESSON_STATUSES = ["candidate", "active", "retired"] as const;
/** A lesson a session writes is a suggestion: below the house-rule level until the owner confirms it (v5.1 D1). */
const CANDIDATE_MAX_CONFIDENCE = 0.49;
const LESSON_FIELDS = ["rule", "evidence", "source_item_ids", "confidence", "scope", "status", "run_id"];
const LESSON_PATCH = ["rule", "evidence", "source_item_ids", "confidence", "scope", "status"];
const PROPOSAL_FIELDS = ["file", "section", "before", "after", "rationale", "lesson_ids"];
const PROPOSAL_STATUSES = ["pending", "approved", "rejected", "applied"] as const;
const PROPOSALS_PER_WINDOW = 3;
const PROPOSAL_WINDOW_DAYS = 6;
const SCORECARD_METRICS = [
  "first_pass_approval_rate", "revision_rounds_avg", "qa_failures", "magnific_credits_per_blog", "storage_used_mb",
  "storage_pct", "blogs_published", "gsc_clicks_30d", "gsc_impressions_30d", "linkedin_engagement_30d",
] as const;

function text(v: unknown, name: string, { min = 0, max }: { min?: number; max: number }): string {
  if (typeof v !== "string") throw bad(`${name} must be a string`);
  if (v.trim().length < min || v.length > max) throw bad(`${name} must be ${min ? `${min} to ` : "at most "}${max} characters`);
  return v;
}
function uuidList(v: unknown, name: string, max = 50): string[] {
  if (!Array.isArray(v) || v.length > max) throw bad(`${name} must be an array of at most ${max} uuids`);
  return [...new Set(v.map((x, i) => uuid(x, `${name}[${i}]`)))];
}
/**
 * A lesson as a session may write it (v5.1 D1): always a candidate (an 'active' request is stored as 'candidate';
 * only the owner confirms), confidence at most 0.49, and rule / evidence clear of the protected subjects.
 */
function lessonRow(input: Obj, fields: readonly string[], label: string, insert: boolean): Obj {
  const row = pick(input, fields, label);
  if (row.rule !== undefined) row.rule = text(row.rule, "rule", { min: 1, max: 1000 }).trim();
  if (row.evidence !== undefined) row.evidence = text(row.evidence, "evidence", { max: 4000 });
  const hits = [...protectedProblems(row.rule), ...protectedProblems(row.evidence)];
  if (hits.length) throw bad(`${label}: protected rule: a lesson may not mention ${[...new Set(hits)].join(", ")}. Lessons never touch ${PROTECTED_SUBJECTS} (owner-only rules)`);
  if (row.source_item_ids !== undefined) row.source_item_ids = uuidList(row.source_item_ids, "source_item_ids");
  if (row.confidence !== undefined) {
    const c = Number(row.confidence);
    if (typeof row.confidence !== "number" || !Number.isFinite(c) || c < 0 || c > 1) throw bad("confidence must be a number from 0 to 1");
    row.confidence = Math.min(CANDIDATE_MAX_CONFIDENCE, Math.round(c * 100) / 100);
  }
  if (row.scope !== undefined) oneOf(row.scope, LESSON_SCOPES, "scope");
  if (row.status !== undefined) {
    oneOf(row.status, LESSON_STATUSES, "status");
    if (row.status === "active") row.status = "candidate"; // only the owner confirms a lesson
    if (insert && row.status === "retired") throw bad(`${label}: a new lesson cannot be retired`);
  }
  if (row.run_id !== undefined) row.run_id = optUuid(row.run_id, "run_id");
  return row;
}
function isoDate(v: unknown, name: string): string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) {
    throw bad(`${name} must be a date like 2026-11-30`);
  }
  return v;
}

// ---------------------------------------------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------------------------------------------

type Handler = (p: Obj, caller: Caller) => Promise<unknown>;

/** Owner-only safety keys: whatever the stored settings say, the engine always sees these (v5.1 D6). */
const PROTECTED_SETTINGS = { stock_only: true, no_ai_generation: true } as const;
/** Stored keys the engine ignores (a legacy image-model setting; nothing is ever generated). */
const IGNORED_SETTINGS = ["image_model"];

async function rawSettings(): Promise<Obj> {
  const row = await run("get_settings", db().from("settings").select("data").eq("id", 1).maybeSingle());
  return isObj(row?.data) ? row!.data as Obj : {};
}
async function getSettings(): Promise<Obj> {
  const data = { ...(await rawSettings()) };
  for (const k of IGNORED_SETTINGS) delete data[k];
  return { ...data, ...PROTECTED_SETTINGS };
}

/**
 * The approval gate for files: a session may only change the stored files / asset rows of an item that exists and
 * is not approved or published (a human approved exactly what is stored).
 */
async function assertItemWritable(id: string, label: string): Promise<void> {
  const item = await run(`${label}.item`, db().from("content_items").select("id, status").eq("id", id).maybeSingle());
  if (!item) throw new ApiError(404, `${label}: item ${id} not found`);
  if (LOCKED_FOR_SESSION.includes(item.status)) throw new ApiError(409, `${label}: item ${id} is ${item.status}; its files can no longer change`);
}

const actions: Record<string, Handler> = {
  get_settings: () => getSettings(),

  async context(p) {
    const weeks = int(p.weeks, "weeks", { min: 1, max: 104, dflt: 8 });
    const since = addDays(weekStartIST(), -7 * weeks);
    const [settings, recent, jobs, revisions, lessons, candidates, approvedProposals] = await Promise.all([
      getSettings(),
      run("context.topics", db().from("topics")
        .select("id, title, primary_keyword, secondary_keywords, category, week_start, planned_publish_date, status")
        .gte("week_start", since).order("week_start", { ascending: false }).order("priority", { ascending: true }).limit(500)),
      run("context.jobs", db().from("jobs").select("*").in("status", ["queued", "running"]).order("created_at", { ascending: true }).limit(100)),
      run("context.revisions", db().from("content_items").select("*, assets(*)").eq("status", "changes_requested")
        .order("updated_at", { ascending: true }).limit(50)),
      // v5 learning loop: what earlier weeks taught us, and owner-approved playbook edits still to apply.
      // v5.1 D1: `lessons` are owner-confirmed (status active; house rules at confidence 0.5+); `candidate_lessons`
      // are the sessions' own suggestions (never rules).
      run("context.lessons", db().from("lessons").select("id, rule, evidence, source_item_ids, confidence, scope, status, created_at, updated_at")
        .eq("status", "active").order("confidence", { ascending: false }).order("updated_at", { ascending: false }).limit(25)),
      run("context.candidates", db().from("lessons").select("id, rule, evidence, source_item_ids, confidence, scope, status, created_at, updated_at")
        .eq("status", "candidate").order("confidence", { ascending: false }).order("updated_at", { ascending: false }).limit(25)),
      run("context.proposals", db().from("playbook_proposals").select("*").eq("status", "approved").is("applied_at", null)
        .order("decided_at", { ascending: true }).limit(20)),
    ]);
    return {
      settings, recent_topics: recent, pending_jobs: jobs, revisions: (revisions ?? []).map(sortAssets), since, week_start: weekStartIST(),
      lessons: lessons ?? [], candidate_lessons: candidates ?? [], approved_proposals: approvedProposals ?? [],
    };
  },

  // ---- runs ----
  create_run(p, caller) {
    const kind = oneOf(p.kind, RUN_KINDS, "kind");
    if (caller.kind === "publisher" && kind !== "publish") throw new ApiError(403, "publisher tokens may only create 'publish' runs");
    return run("create_run", db().from("runs").insert({ kind, status: "running" }).select().single());
  },

  async finish_run(p, caller) {
    const id = uuid(p.id);
    const status = oneOf(p.status ?? "succeeded", RUN_FINISH, "status");
    const patch: Obj = { status, finished_at: status === "running" ? null : new Date().toISOString() };
    if (p.error !== undefined) patch.error = p.error === null ? null : truncateTail(p.error, 8000);
    if (p.log !== undefined) patch.log = truncateTail(p.log, 1_000_000);
    if (p.usage !== undefined && p.usage !== null) patch.usage = isObj(p.usage) ? p.usage : { value: p.usage };
    // Only a running run can be finished, and only by the token kind that owns it (publisher: 'publish' runs).
    let q = db().from("runs").update(patch).eq("id", id).eq("status", "running");
    q = caller.kind === "publisher" ? q.eq("kind", "publish") : q.neq("kind", "publish");
    const row = await run("finish_run", q.select().maybeSingle());
    if (row) return row;
    const exists = await run("finish_run.check", db().from("runs").select("id, kind, status").eq("id", id).maybeSingle());
    if (!exists) throw new ApiError(404, `run ${id} not found`);
    if (exists.status !== "running") throw new ApiError(409, `run ${id} is already ${exists.status}`);
    throw new ApiError(403, `${caller.kind} tokens may not finish ${exists.kind} runs`);
  },

  // ---- research ----
  insert_brief(p) {
    const row = pick(p, BRIEF_FIELDS, "insert_brief");
    if (typeof row.summary !== "string" || !row.summary.trim()) throw bad("insert_brief: summary is required");
    for (const k of ["trends", "pain_points", "competitor_notes", "opportunities", "sources"]) {
      if (row[k] !== undefined && !Array.isArray(row[k])) throw bad(`insert_brief: ${k} must be an array`);
    }
    if (row.run_id !== undefined) row.run_id = optUuid(row.run_id, "run_id");
    row.week_start ??= weekStartIST();
    return run("insert_brief", db().from("research_briefs").insert(row).select().single());
  },

  get_brief(p) {
    const id = uuid(p.id);
    return single("get_brief", db().from("research_briefs").select("*").eq("id", id).maybeSingle(), `brief ${id} not found`);
  },

  // ---- topics ----
  async insert_topics(p) {
    if (!Array.isArray(p.topics) || !p.topics.length) throw bad("insert_topics: topics must be a non-empty array");
    if (p.topics.length > 30) throw bad("insert_topics: at most 30 topics per call");
    const ws = weekStartIST();
    const rows = p.topics.map((t, i) => {
      const row = pick(obj(t, `topics[${i}]`), TOPIC_FIELDS, `insert_topics[${i}]`);
      if (typeof row.title !== "string" || !row.title.trim()) throw bad(`insert_topics[${i}]: title is required`);
      if (row.brief_id !== undefined) row.brief_id = optUuid(row.brief_id, "brief_id");
      if (row.status !== undefined) oneOf(row.status, TOPIC_STATUSES, `topics[${i}].status`);
      row.week_start ??= ws;
      return row;
    });
    // defaultToNull:false -> keys missing from some rows get the column DEFAULT instead of NULL.
    // INSERT ... RETURNING preserves input order.
    return run<Obj[]>("insert_topics", db().from("topics").insert(rows, { defaultToNull: false }).select());
  },

  update_topic(p) {
    const id = uuid(p.id);
    const patch = nonEmpty(pick(obj(p.patch, "patch"), TOPIC_FIELDS, "update_topic"), "update_topic");
    if (patch.status !== undefined) oneOf(patch.status, TOPIC_STATUSES, "status");
    if (patch.brief_id !== undefined) patch.brief_id = optUuid(patch.brief_id, "brief_id");
    return single("update_topic", db().from("topics").update(patch).eq("id", id).select().maybeSingle(), `topic ${id} not found`);
  },

  get_topic(p) {
    const id = uuid(p.id);
    return single("get_topic", db().from("topics").select("*").eq("id", id).maybeSingle(), `topic ${id} not found`);
  },

  list_topics(p) {
    const limit = int(p.limit, "limit", { min: 1, max: 500, dflt: 100 });
    let q = db().from("topics").select("*");
    const status = inList(p.status, TOPIC_STATUSES, "status");
    if (status) q = q.in("status", status);
    if (p.brief_id !== undefined) q = q.eq("brief_id", uuid(p.brief_id, "brief_id"));
    if (p.week_start !== undefined) q = q.eq("week_start", String(p.week_start));
    if (p.since !== undefined) q = q.gte("week_start", String(p.since));
    return run("list_topics", q.order("week_start", { ascending: false }).order("priority", { ascending: true }).limit(limit));
  },

  // ---- content items ----
  async insert_item(p) {
    const row = pick(p, ITEM_INSERT_FIELDS, "insert_item");
    oneOf(row.type, ITEM_TYPES, "type");
    if (row.status !== undefined) oneOf(row.status, SESSION_ITEM_STATUSES, "status");
    if (row.body !== undefined && !isObj(row.body)) throw bad("insert_item: body must be an object");
    if (row.topic_id !== undefined) row.topic_id = optUuid(row.topic_id, "topic_id");
    if (row.parent_id !== undefined) row.parent_id = optUuid(row.parent_id, "parent_id");
    await gateItemWrite({ status: "generating" }, row, true);
    return run("insert_item", db().from("content_items").insert(row).select().single());
  },

  async update_item(p, caller) {
    const id = uuid(p.id);
    const allowed = caller.kind === "publisher" ? ITEM_PATCH_PUBLISHER : ITEM_PATCH_SESSION;
    const patch = nonEmpty(pick(obj(p.patch, "patch"), allowed, `update_item (${caller.kind} token)`), "update_item");
    if (patch.status !== undefined) {
      oneOf(patch.status, caller.kind === "publisher" ? PUBLISHER_ITEM_STATUSES : SESSION_ITEM_STATUSES, `status (${caller.kind} token)`);
    }
    if (patch.body !== undefined && !isObj(patch.body)) throw bad("update_item: body must be an object");
    if (patch.version !== undefined && (!Number.isInteger(patch.version) || (patch.version as number) < 1)) throw bad("version must be a positive integer");
    const expect = p.expect_status === undefined ? undefined : oneOf(p.expect_status, ITEM_STATUSES, "expect_status");
    let curStatus: string | undefined;
    if (caller.kind === "session") {
      // The gate reads the current row, verifies, and the write is conditional on the status it read.
      const cur = await run("update_item.cur", db().from("content_items").select("id, type, status, body, parent_id").eq("id", id).maybeSingle());
      if (!cur) throw new ApiError(404, `item ${id} not found`);
      if (LOCKED_FOR_SESSION.includes(cur.status)) throw new ApiError(409, `item ${id} is ${cur.status}; session tokens cannot modify approved or published items`);
      if (expect && cur.status !== expect) throw new ApiError(409, `item ${id} is ${cur.status}, not ${expect}; it changed meanwhile`);
      await gateItemWrite(cur, patch, false);
      curStatus = cur.status;
    }
    let q = db().from("content_items").update(patch).eq("id", id);
    if (curStatus) q = q.eq("status", curStatus);
    else if (expect) q = q.eq("status", expect);
    // Human approval is the gate: a session may not change an item once a person approved it (or it is live),
    // and the publisher may only touch items a person approved.
    if (caller.kind === "session") q = q.not("status", "in", `(${LOCKED_FOR_SESSION.join(",")})`);
    else q = q.in("status", LOCKED_FOR_SESSION);
    const row = await run("update_item", q.select().maybeSingle());
    if (row) return row;
    const exists = await run("update_item.check", db().from("content_items").select("id, status").eq("id", id).maybeSingle());
    if (!exists) throw new ApiError(404, `item ${id} not found`);
    throw new ApiError(409, caller.kind === "session"
      ? `item ${id} is ${exists.status}; it changed meanwhile, or session tokens cannot modify approved or published items`
      : `item ${id} is ${exists.status}; publisher tokens may only update approved or published items`);
  },

  /** The server fetches a cited source itself and keeps it (sessions only). */
  async fetch_source(p, caller) {
    if (caller.kind !== "session") throw new ApiError(403, "only session tokens may call fetch_source");
    const u = core.checkSourceUrl(p.url);
    if ("error" in u) throw bad(`fetch_source: ${u.error}`);
    const url = (u as URL).href;
    const { bytes, mime, finalUrl } = await fetchPublic(u as URL);
    if (!bytes.length) throw new ApiError(502, `fetch_source: ${url} sent an empty response`);
    const head = new TextDecoder().decode(bytes.subarray(0, 512));
    const isPdf = /pdf/.test(mime) || head.startsWith("%PDF-");
    const isHtml = !isPdf && (/html|xml/.test(mime) || /^\s*(<!doctype html|<html|<\?xml|<head|<body)/i.test(head));
    if (!isPdf && !isHtml && !/^text\//.test(mime)) throw new ApiError(415, `fetch_source: ${url} is ${mime || "an unknown type"}; cite an HTML page, a PDF or a text file`);
    const kind = isPdf ? "pdf" : isHtml ? "html" : "text";
    const sha = await shaBytes(bytes);
    const paths = core.sourcePaths(sha, kind);
    let pages: number | null = null;
    let title = "";
    let textSha: string | null = null;
    if (kind === "pdf") {
      try {
        pages = (await getDocumentProxy(new Uint8Array(bytes))).numPages;
      } catch {
        throw new ApiError(415, `fetch_source: ${url} is not a readable PDF`);
      }
    } else {
      const str = new TextDecoder().decode(bytes);
      const text = core.sourceTextOf(str, kind);
      title = kind === "html" ? core.htmlTitle(str) : "";
      const tb = new TextEncoder().encode(text);
      textSha = await shaBytes(tb);
      await writeStorage(paths.text, tb, "text/plain");
    }
    await writeStorage(paths.raw, bytes, kind === "pdf" ? "application/pdf" : "text/plain");
    let prev: Obj | null = null;
    try {
      const pb = await readStorage(paths.meta);
      prev = pb ? JSON.parse(new TextDecoder().decode(pb)) : null;
    } catch {
      prev = null;
    }
    const now = new Date().toISOString();
    const urls = [...new Set([...((prev?.urls as string[]) ?? []), url, finalUrl])];
    const meta = {
      sha256: sha, url: (prev?.url as string) ?? url, final_url: finalUrl !== url ? finalUrl : (prev?.final_url ?? null), urls,
      mime: mime || (kind === "pdf" ? "application/pdf" : "text/html"), kind, bytes: bytes.length, pages, title, text_sha256: textSha,
      fetched_at: now, first_fetched_at: (prev?.first_fetched_at as string) ?? now, origin: "server", core_version: core.CORE_VERSION,
    };
    await writeStorage(paths.meta, new TextEncoder().encode(JSON.stringify(meta)), "text/plain");
    return { ...meta, raw_path: paths.raw, text_path: kind === "pdf" ? paths.raw : paths.text };
  },

  /** Installs the pinned claims rules (only content whose sha256 equals CORE_SHA256 is accepted). */
  async install_core(p, caller) {
    if (caller.kind !== "session") throw new ApiError(403, "only session tokens may call install_core");
    if (typeof p.content !== "string") throw bad("install_core: content must be the text of claims-core.js");
    const bytes = new TextEncoder().encode(p.content);
    const sha = await shaBytes(bytes);
    if (sha !== CORE_SHA256) throw new ApiError(409, `install_core: this function runs claims-core.js ${CORE_SHA256.slice(0, 12)}..., not ${sha.slice(0, 12)}...; deploy the matching function first`);
    await writeStorage(CORE_PATH, bytes, "text/plain");
    core = null;
    await loadCore();
    return { installed: true, sha256: sha, core_version: core.CORE_VERSION };
  },

  /** Read-only: runs the server's claims check on a blog body (as a save would) and returns the verdict. */
  async verify_blog(p, caller) {
    if (caller.kind !== "session") throw new ApiError(403, "only session tokens may call verify_blog");
    const body = obj(p.body, "body");
    const r = await core.serverVerifyBlog(core.withoutStamp(body), { lexer, hash: sha256Hex, getSource: sourceLoader() });
    if (!r.passed) return { passed: false, messages: r.messages, warnings: r.warnings ?? [] };
    const b = r.body as Obj;
    const cc = b.claims_check as Obj;
    return { passed: true, messages: [], warnings: r.warnings ?? [], stats: cc.stats, server: cc.server };
  },

  async get_item(p) {
    const id = uuid(p.id);
    const row = await single("get_item", db().from("content_items").select("*, assets(*)").eq("id", id).maybeSingle(), `item ${id} not found`);
    return sortAssets(row);
  },

  list_items(p) {
    const limit = int(p.limit, "limit", { min: 1, max: 500, dflt: 100 });
    let q = db().from("content_items").select("*");
    const status = inList(p.status, ITEM_STATUSES, "status");
    if (status) q = q.in("status", status);
    const type = inList(p.type, ITEM_TYPES, "type");
    if (type) q = q.in("type", type);
    if (p.topic_id !== undefined) q = p.topic_id === null ? q.is("topic_id", null) : q.eq("topic_id", uuid(p.topic_id, "topic_id"));
    if (p.parent_id !== undefined) q = p.parent_id === null ? q.is("parent_id", null) : q.eq("parent_id", uuid(p.parent_id, "parent_id"));
    return run("list_items", q.order("created_at", { ascending: false }).limit(limit));
  },

  // ---- assets ----
  async insert_asset(p) {
    const row = pick(p, ASSET_FIELDS, "insert_asset");
    row.content_item_id = uuid(row.content_item_id, "content_item_id");
    await assertItemWritable(row.content_item_id as string, "insert_asset");
    const path = storagePath(row.storage_path);
    if (path.split("/")[1].toLowerCase() !== row.content_item_id) throw bad("insert_asset: storage_path must be under items/<content_item_id>/");
    row.storage_path = path;
    if (typeof row.mime !== "string" || !row.mime) throw bad("insert_asset: mime is required");
    if (row.meta !== undefined && !isObj(row.meta)) throw bad("insert_asset: meta must be an object");
    return run("insert_asset", db().from("assets").insert(row).select().single());
  },

  list_assets(p) {
    const id = uuid(p.content_item_id, "content_item_id");
    return run("list_assets", db().from("assets").select("*").eq("content_item_id", id)
      .order("position", { ascending: true }).order("created_at", { ascending: true }));
  },

  /** Deletes an item's asset rows: all of them, or only `ids` (so a new version's rows can be inserted first). */
  async delete_assets(p) {
    const id = uuid(p.content_item_id, "content_item_id");
    await assertItemWritable(id, "delete_assets");
    let q = db().from("assets").delete().eq("content_item_id", id);
    if (p.ids !== undefined) {
      if (!Array.isArray(p.ids) || p.ids.length > 500) throw bad("delete_assets: ids must be an array (max 500)");
      if (!p.ids.length) return { deleted: 0 };
      q = q.in("id", p.ids.map((x, i) => uuid(x, `ids[${i}]`)));
    }
    const rows = await run<Obj[]>("delete_assets", q.select("id"));
    return { deleted: rows?.length ?? 0 };
  },

  // ---- storage ----
  async sign_upload(p) {
    const path = storagePath(p.path);
    await assertItemWritable(path.split("/")[1].toLowerCase(), "sign_upload");
    const { data, error } = await db().storage.from(BUCKET).createSignedUploadUrl(path, { upsert: true });
    if (error || !data) throw dbError("sign_upload", error as never);
    return { signedUrl: data.signedUrl, token: data.token, path: data.path ?? path };
  },

  async sign_download(p) {
    const path = storagePath(p.path, { library: true });
    const expiresIn = int(p.expiresIn, "expiresIn", { min: 10, max: 7 * 24 * 3600, dflt: 600 });
    const { data, error } = await db().storage.from(BUCKET).createSignedUrl(path, expiresIn);
    if (error || !data) throw dbError("sign_download", error as never);
    return { signedUrl: data.signedUrl, path, expiresIn };
  },

  /**
   * Deletes stored files of an item: every object under items/<content_item_id>/, or only `paths` (each under that
   * prefix). Session tokens only. Refused while the item is approved or published (human-approved content is kept);
   * allowed for orphaned prefixes whose item row no longer exists. Returns { deleted: [paths] }.
   */
  async delete_files(p) {
    const id = uuid(p.content_item_id, "content_item_id");
    const item = await run("delete_files.item", db().from("content_items").select("id, status").eq("id", id).maybeSingle());
    if (item && LOCKED_FOR_SESSION.includes(item.status)) throw new ApiError(409, `item ${id} is ${item.status}; its files are kept`);
    const prefix = `items/${id}/`;
    let paths: string[];
    if (p.paths !== undefined) {
      if (!Array.isArray(p.paths) || p.paths.length > 500) throw bad("paths must be an array (max 500)");
      paths = p.paths.map((x) => storagePath(x));
      if (paths.some((x) => !x.toLowerCase().startsWith(prefix))) throw bad(`every path must be under ${prefix}`);
    } else {
      paths = [];
      const walk = async (dir: string, depth: number): Promise<void> => {
        for (let offset = 0; ; offset += 1000) {
          const { data, error } = await db().storage.from(BUCKET).list(dir, { limit: 1000, offset });
          if (error) throw dbError("delete_files.list", error as never);
          for (const e of data ?? []) {
            const full = `${dir}/${e.name}`;
            if (e.id) paths.push(full); // files have an id, folders do not
            else if (depth < 4) await walk(full, depth + 1);
          }
          if (!data || data.length < 1000) break;
        }
      };
      await walk(`items/${id}`, 0);
    }
    const deleted: string[] = [];
    for (let i = 0; i < paths.length; i += 100) {
      const { data, error } = await db().storage.from(BUCKET).remove(paths.slice(i, i + 100));
      if (error) throw dbError("delete_files", error as never);
      deleted.push(...(data ?? []).map((o) => o.name));
    }
    return { deleted };
  },

  // ---- jobs ----
  async claim_jobs(p, caller) {
    const limit = int(p.limit, "limit", { min: 1, max: 50, dflt: 5 });
    // Each worker owns its queue: the publisher handles publish_now, sessions handle the rest (a session that
    // claimed a publish_now job could never mark the item published, so that "Publish now" would be lost).
    const own: readonly string[] = caller.kind === "publisher" ? PUBLISHER_JOB_KINDS : SESSION_JOB_KINDS;
    const kinds = inList(p.kinds, JOB_KINDS, "kinds") ?? [...own];
    if (kinds.some((k) => !own.includes(k))) {
      throw new ApiError(403, `${caller.kind} tokens may only claim ${own.join(", ")} jobs`);
    }
    const now = Date.now();
    const startedAt = new Date(now).toISOString();
    const claim = { status: "running", started_at: startedAt, finished_at: null, error: null };
    const claimed: Obj[] = [];

    // 1. Queued jobs, oldest first. Race-safe: only rows still 'queued' flip; concurrent claimers get disjoint sets.
    const queued = await run<{ id: string }[]>("claim_jobs.select", db().from("jobs").select("id")
      .eq("status", "queued").in("kind", kinds).order("created_at", { ascending: true }).limit(limit));
    if (queued?.length) {
      claimed.push(...(await run<Obj[]>("claim_jobs.update", db().from("jobs").update(claim)
        .in("id", queued.map((c) => c.id)).eq("status", "queued").select()) ?? []));
    }

    // 2. Jobs whose worker died (running past the kind's lease). The update re-checks started_at, so only one
    //    claimer wins each stale row.
    for (const kind of kinds) {
      if (claimed.length >= limit) break;
      const cutoff = new Date(now - (JOB_LEASE_MIN[kind] ?? 60) * 60_000).toISOString();
      const stale = await run<{ id: string }[]>("claim_jobs.stale", db().from("jobs").select("id")
        .eq("status", "running").eq("kind", kind).lt("started_at", cutoff).order("created_at", { ascending: true }).limit(limit - claimed.length));
      if (!stale?.length) continue;
      const rows = await run<Obj[]>("claim_jobs.reclaim", db().from("jobs")
        .update({ ...claim, error: `re-claimed: the previous worker did not finish within ${JOB_LEASE_MIN[kind] ?? 60} min` })
        .in("id", stale.map((c) => c.id)).eq("status", "running").lt("started_at", cutoff).select());
      claimed.push(...(rows ?? []));
    }
    return claimed.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  },

  /** Read-only job listing (lets the publisher see queued publish_now jobs without claiming them). */
  list_jobs(p, caller) {
    const limit = int(p.limit, "limit", { min: 1, max: 200, dflt: 50 });
    const kinds = inList(p.kind ?? p.kinds, JOB_KINDS, "kind");
    const statuses = inList(p.status, JOB_STATUSES, "status");
    if (caller.kind === "publisher" && (!kinds || kinds.some((k) => k !== "publish_now"))) {
      throw new ApiError(403, "publisher tokens may only list publish_now jobs (pass kind: 'publish_now')");
    }
    let q = db().from("jobs").select("*");
    if (kinds) q = q.in("kind", kinds);
    if (statuses) q = q.in("status", statuses);
    return run("list_jobs", q.order("created_at", { ascending: true }).limit(limit));
  },

  // ---- runs (read only) ----
  list_runs(p, caller) {
    if (caller.kind !== "session") throw new ApiError(403, "only session tokens may call list_runs");
    const limit = int(p.limit, "limit", { min: 1, max: 200, dflt: 50 });
    let q = db().from("runs").select("id, kind, status, started_at, finished_at");
    if (p.ids !== undefined) {
      if (!Array.isArray(p.ids) || p.ids.length > 200) throw bad("ids must be an array (max 200)");
      q = q.in("id", p.ids.map((x, i) => uuid(x, `ids[${i}]`)));
    }
    const status = inList(p.status, RUN_STATUSES, "status");
    if (status) q = q.in("status", status);
    const kinds = inList(p.kind, RUN_KINDS, "kind");
    if (kinds) q = q.in("kind", kinds);
    return run("list_runs", q.order("started_at", { ascending: false }).limit(limit));
  },

  // ---- LinkedIn posts (LINKEDIN.md 2.5): sessions draft them, only the owner approves ----
  /** v8 (needs v8_0_channels_growth_followups.sql): the channels made from one live article, each waiting for its own yes. */
  async save_channel_pack(p, caller) {
    if (caller.kind !== "session") throw new ApiError(403, "only session tokens may call save_channel_pack");
    const slug = String(p.slug ?? ""), sha = String(p.source_sha256 ?? "");
    const channels = obj(p.channels, "channels");
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 100) throw bad("save_channel_pack: bad slug");
    if (!/^[0-9a-f]{64}$/.test(sha)) throw bad("save_channel_pack: source_sha256 is required");
    for (const k of Object.keys(channels)) if (!["linkedin", "newsletter", "carousel", "instagram"].includes(k)) throw bad(`save_channel_pack: unknown channel ${k}`);
    for (const [k, v] of Object.entries(channels)) if (!v || typeof v !== "object" || Array.isArray(v)) throw bad(`save_channel_pack: ${k} is empty`);
    return run("save_channel_pack", db().rpc("channel_pack_save", { p_slug: slug, p_source_sha: sha, p_posts: channels }));
  },

  /** v8: what the owner sent back (with the note), or any other status. Read only. */
  list_channel_posts(p, caller) {
    if (caller.kind !== "session") throw new ApiError(403, "only session tokens may call list_channel_posts");
    let q = db().from("channel_posts").select("id, slug, channel, status, note, body, source_sha256, scheduled_for, posted_url, last_error, version, updated_at");
    const status = inList(p.status, ["pending_review", "changes_requested", "approved", "posted", "failed", "cancelled"] as const, "status");
    if (status) q = q.in("status", status);
    return run("list_channel_posts", q.order("updated_at", { ascending: false }).limit(int(p.limit, "limit", { min: 1, max: 200, dflt: 50 })));
  },

  async insert_social_post(p, caller) {
    if (caller.kind !== "session") throw new ApiError(403, "only session tokens may call insert_social_post");
    const row = pick(p, SOCIAL_INSERT_FIELDS, "insert_social_post");
    row.blog_item_id = uuid(row.blog_item_id, "blog_item_id");
    oneOf(row.format, SOCIAL_FORMATS, "format");
    row.status = row.status === undefined ? "pending_review" : oneOf(row.status, ["draft", "pending_review"] as const, "status (session token)");
    if (row.caption === undefined) throw bad("insert_social_post: caption is required");
    if (row.first_comment === undefined) throw bad("insert_social_post: first_comment is required");
    socialTextChecks(row);
    const blog = await run("insert_social_post.blog", db().from("content_items").select("id, type").eq("id", row.blog_item_id).maybeSingle());
    if (!blog) throw new ApiError(404, `blog ${row.blog_item_id} not found`);
    if (blog.type !== "blog") throw bad(`item ${row.blog_item_id} is a ${blog.type}, not a blog`);
    const derived = await newestChild(row.blog_item_id as string, row.format as string);
    if (row.source_item_id !== undefined && row.source_item_id !== null && uuid(row.source_item_id, "source_item_id") !== derived) {
      throw new ApiError(409, `source_item_id ${row.source_item_id} is not the newest ${row.format} of this blog (${derived ?? "none"})`);
    }
    row.source_item_id = derived;
    await assertMediaKept(derived);
    await gateSocial(row);
    row.platform = "linkedin"; // created_by keeps its default 'engine'
    // One active row per blog: the partial unique index answers 23505 -> 409.
    return run("insert_social_post", db().from("social_posts").insert(row).select().single());
  },

  async update_social_post(p, caller) {
    if (caller.kind !== "session") throw new ApiError(403, "only session tokens may call update_social_post");
    const id = uuid(p.id);
    const patch = nonEmpty(pick(obj(p.patch, "patch"), SOCIAL_PATCH_FIELDS, "update_social_post"), "update_social_post");
    socialTextChecks(patch);
    const cur = await single("update_social_post.get", db().from("social_posts").select("id, status, format, blog_item_id, source_item_id, post_urn, caption, first_comment, recommendation_reason").eq("id", id).maybeSingle(), `social post ${id} not found`);
    if (SOCIAL_LOCKED.includes(cur.status)) throw new ApiError(409, `social post ${id} is ${cur.status}; a session can no longer change it`);
    if (cur.post_urn) throw new ApiError(409, `social post ${id} is already on LinkedIn; a session can no longer change it`);
    if (patch.status !== undefined) {
      oneOf(patch.status, ["draft", "pending_review"] as const, "status (session token)");
      if (patch.status !== cur.status && !(cur.status === "draft" && patch.status === "pending_review")) {
        throw new ApiError(409, `status may only go from draft to pending_review (it is ${cur.status})`);
      }
    }
    if (patch.format !== undefined && patch.format !== cur.format) {
      Object.assign(patch, { source_item_id: await newestChild(cur.blog_item_id, patch.format as string), media_urn: null, media_status: null });
    }
    if (patch.format !== undefined || patch.status !== undefined) await assertMediaKept((patch.source_item_id ?? cur.source_item_id) as string | null);
    if (patch.caption !== undefined || patch.first_comment !== undefined || patch.recommendation_reason !== undefined || patch.status !== undefined) {
      await gateSocial({ ...cur, ...patch });
    }
    // Conditional on the status read above, so an approval that lands in between is never overwritten.
    const row = await run("update_social_post", db().from("social_posts").update(patch).eq("id", id).eq("status", cur.status).select().maybeSingle());
    if (row) return row;
    throw new ApiError(409, `social post ${id} changed meanwhile (it is no longer ${cur.status}); read it again`);
  },

  get_social_post(p, caller) {
    if (caller.kind !== "session") throw new ApiError(403, "only session tokens may call get_social_post");
    const id = uuid(p.id);
    return single("get_social_post", db().from("social_posts").select("*").eq("id", id).maybeSingle(), `social post ${id} not found`);
  },

  list_social_posts(p, caller) {
    if (caller.kind !== "session") throw new ApiError(403, "only session tokens may call list_social_posts");
    const limit = int(p.limit, "limit", { min: 1, max: 200, dflt: 50 });
    let q = db().from("social_posts").select("*");
    if (p.blog_item_id !== undefined) q = q.eq("blog_item_id", uuid(p.blog_item_id, "blog_item_id"));
    const status = inList(p.status, SOCIAL_STATUSES, "status");
    if (status) q = q.in("status", status);
    return run("list_social_posts", q.order("created_at", { ascending: false }).limit(limit));
  },

  async finish_job(p, caller) {
    const id = uuid(p.id);
    const status = oneOf(p.status ?? "done", JOB_FINISH, "status");
    const error = p.error == null ? null : truncateTail(p.error, 8000);
    const patch: Obj = status === "queued"
      ? { status, started_at: null, finished_at: null, error }
      : { status, finished_at: new Date().toISOString(), error };
    const own: readonly string[] = caller.kind === "publisher" ? PUBLISHER_JOB_KINDS : SESSION_JOB_KINDS;
    // Only a claimed (running) job of the caller's own kinds can be finished or released.
    const row = await run("finish_job", db().from("jobs").update(patch).eq("id", id).eq("status", "running")
      .in("kind", [...own]).select().maybeSingle());
    if (row) return row;
    const exists = await run("finish_job.check", db().from("jobs").select("id, kind, status").eq("id", id).maybeSingle());
    if (!exists) throw new ApiError(404, `job ${id} not found`);
    if (!own.includes(exists.kind)) throw new ApiError(403, `${caller.kind} tokens may not finish ${exists.kind} jobs`);
    throw new ApiError(409, `job ${id} is ${exists.status}, not running; claim it first`);
  },

  // ---- v5 storage lifecycle ----

  /**
   * Deletes stored files nobody needs any more (ARCHITECTURE.md v5 C, v5.1 D4). Session token or pg_cron. ONE switch
   * for every caller: it is a dry run unless settings.data.storage_sweep_live is true (the owner turns "Automatic
   * clean-up" on in the dashboard); a forced dry run answers live:false with the reason. Each item is re-checked
   * against the state right before its files go; never touches sources/, code/ or library/; every deletion is logged
   * in storage_purges. A dry run deletes and logs nothing and returns exactly what would go.
   */
  async storage_sweep(p, caller) {
    if (caller.kind !== "session" && caller.kind !== "cron") throw new ApiError(403, "only session tokens or the scheduled job may call storage_sweep");
    if (p.dry_run !== undefined && typeof p.dry_run !== "boolean") throw bad("dry_run must be true or false");
    const live = (await rawSettings()).storage_sweep_live === true;
    const dryRun = !live || p.dry_run === true;
    const runId = caller.kind === "session" && p.run_id !== undefined && p.run_id !== null ? uuid(p.run_id, "run_id") : null;
    const now = Date.now();
    const files = await listItemFiles("items/");
    const byItem = new Map<string, StoredFile[]>();
    for (const f of files) {
      const id = (f.name.split("/")[1] ?? "").toLowerCase();
      if (!UUID.test(id)) continue;
      if (!byItem.has(id)) byItem.set(id, []);
      byItem.get(id)!.push(f);
    }
    const ids = [...byItem.keys()];
    const items: SweepItem[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      items.push(...(await run<SweepItem[]>("sweep.items", db().from("content_items").select(ITEM_SWEEP_COLS).in("id", ids.slice(i, i + 200)))) ?? []);
    }
    const ctx = await sweepContext();
    const planned: SweepGroup[] = [];
    for (const item of items) planned.push(...sweepRules(item, byItem.get(item.id) ?? [], ctx, now));
    const orphans = ids.filter((id) => !items.some((it) => it.id === id));

    const done: SweepGroup[] = [];
    const errors: string[] = [];
    if (dryRun) done.push(...planned);
    else {
      for (const id of [...new Set(planned.map((g) => g.content_item_id))]) {
        // Re-check NOW: the item, every row that may use its files, and its files as they are at this moment.
        const item = await run<SweepItem | null>("sweep.recheck", db().from("content_items").select(ITEM_SWEEP_COLS).eq("id", id).maybeSingle());
        if (!item) continue;
        const fresh = await listItemFiles(`items/${id}/`);
        const size = new Map(fresh.map((f) => [f.name, f.bytes] as const));
        const groups = sweepRules(item, fresh, await sweepContext(), Date.now());
        for (const g of groups) {
          const { deleted, error } = await removePaths(g.paths);
          const bytes = deleted.reduce((a, x) => a + (size.get(x) ?? 0), 0);
          if (deleted.length) {
            await run("sweep.log", db().from("storage_purges").insert({ actor: "sweep", content_item_id: id, reason: g.reason, paths: deleted, bytes, run_id: runId }));
            done.push({ content_item_id: id, reason: g.reason, paths: deleted, bytes });
          }
          if (error) errors.push(`${id} ${g.reason}: ${error.message}`);
        }
      }
    }
    const byReason: Record<string, { files: number; bytes: number; mb: number }> = {};
    for (const r of SWEEP_REASONS) byReason[r] = { files: 0, bytes: 0, mb: 0 };
    for (const g of done) {
      byReason[g.reason].files += g.paths.length;
      byReason[g.reason].bytes += g.bytes;
    }
    for (const r of SWEEP_REASONS) byReason[r].mb = MB(byReason[r].bytes);
    const total = done.reduce((a, g) => a + g.bytes, 0);
    const usage = await run("sweep.usage", db().rpc("storage_usage"));
    return {
      dry_run: dryRun, live, ...(live ? {} : { reason: "Automatic clean-up is off" }),
      deleted: done, files: done.reduce((a, g) => a + g.paths.length, 0), bytes: total, mb: MB(total),
      by_reason: byReason, kind: "measured", orphan_item_folders: orphans, errors, storage: usage, checked_at: new Date(now).toISOString(),
    };
  },

  /** Read-only: measured storage use ({used_bytes, limit_bytes, pct, by_prefix}). */
  storage_usage: () => run("storage_usage", db().rpc("storage_usage")),

  /**
   * v2.9 (owner instruction 3 Dec 2026: "only blogs; delete the video files"): removes every stored file of items whose
   * type is in settings.data.formats_paused (video / graphic / carousel) and that were never published, after the item
   * was moved to rejected and its LinkedIn post cancelled. Session token only; dry run by default; each removal is logged
   * in storage_purges (reason paused_format) and media_removed_at is set. Blogs and anything published are never touched.
   */
  async retire_paused_media(p, caller) {
    if (caller.kind !== "session") throw new ApiError(403, "only session tokens may call retire_paused_media");
    const dryRun = p.dry_run !== false;
    const paused = (await rawSettings()).formats_paused;
    const types = Array.isArray(paused) ? paused.filter((t) => ["video", "graphic", "carousel"].includes(String(t))) : [];
    if (!types.length) return { dry_run: dryRun, groups: [], files: 0, mb: 0, note: "No format is paused" };
    const items = await allRows<{ id: string; type: string; status: string; published_at: string | null }>("retire.items", () =>
      db().from("content_items").select("id, type, status, published_at").in("type", types).order("id"));
    const posts = await allRows<{ id: string; status: string; source_item_id: string | null }>("retire.posts", () =>
      db().from("social_posts").select("id, status, source_item_id").order("id"));
    const groups: { content_item_id: string; type: string; status: string; paths: string[]; bytes: number; skipped?: string }[] = [];
    for (const it of items) {
      const files = await listItemFiles(`items/${it.id}/`);
      if (!files.length) continue;
      const bytes = files.reduce((a, f) => a + f.bytes, 0);
      const g = { content_item_id: it.id, type: it.type, status: it.status, paths: files.map((f) => f.name), bytes } as typeof groups[number];
      if (it.published_at || it.status === "published") g.skipped = "published";
      else if (it.status !== "rejected") g.skipped = "not rejected yet";
      else if (posts.some((sp) => sp.source_item_id === it.id && !["cancelled", "failed"].includes(sp.status))) g.skipped = "a LinkedIn post still uses it";
      groups.push(g);
    }
    const todo = groups.filter((g) => !g.skipped);
    const done: typeof groups = [];
    if (!dryRun) {
      for (const g of todo) {
        const { deleted, error } = await removePaths(g.paths);
        if (deleted.length) {
          const b = deleted.length === g.paths.length ? g.bytes : 0;
          await run("retire.log", db().from("storage_purges").insert({ actor: "one_time", content_item_id: g.content_item_id, reason: "paused_format", paths: deleted, bytes: b }));
          await run("retire.mark", db().from("content_items").update({ media_removed_at: new Date().toISOString() }).eq("id", g.content_item_id).select("id").maybeSingle());
        }
        done.push({ ...g, paths: deleted });
        if (error) throw new ApiError(500, `Some files of ${g.content_item_id} could not be removed (${deleted.length} of ${g.paths.length}).`);
      }
    }
    const total = (gs: typeof groups) => ({ files: gs.reduce((a, g) => a + g.paths.length, 0), mb: MB(gs.reduce((a, g) => a + g.bytes, 0)) });
    return { dry_run: dryRun, types, would_remove: total(todo), removed: dryRun ? null : total(done), groups: groups.map(({ paths, ...g }) => ({ ...g, files: paths.length, mb: MB(g.bytes) })), kind: "measured" };
  },

  /** Owner (dashboard JWT): the item's stored files with sizes and 10-minute download links, for the confirm dialog. */
  async owner_media_list(p, caller) {
    if (caller.kind !== "owner") throw new ApiError(403, "owner_media_list is for the owner, signed in to the dashboard");
    const id = uuid(p.content_item_id, "content_item_id");
    const item = await run("owner_media_list.item", db().from("content_items").select("id").eq("id", id).maybeSingle());
    if (!item) throw new ApiError(404, "We could not find this post.");
    const files = await listItemFiles(`items/${id}/`);
    if (!files.length) return [];
    const signed: { path: string | null; signedUrl: string | null }[] = [];
    for (let i = 0; i < files.length; i += 100) {
      const { data, error } = await db().storage.from(BUCKET).createSignedUrls(files.slice(i, i + 100).map((f) => f.name), 600, { download: true });
      if (error) throw dbError("owner_media_list.sign", error as never);
      signed.push(...((data ?? []) as { path: string | null; signedUrl: string | null }[]));
    }
    const url = new Map(signed.map((s) => [s.path, s.signedUrl]));
    return files.map((f) => ({ path: f.name, bytes: f.bytes, signed_download_url: url.get(f.name) ?? null }));
  },

  /**
   * Owner (dashboard JWT): removes every stored file of an approved or published item after the owner confirmed the
   * exact list (confirm_paths must equal the current list). The row, captions, published_url and the stock licence
   * trail stay; media_removed_at is set. The single exception to the approval gate, and only the owner can start it.
   */
  async owner_remove_media(p, caller) {
    if (caller.kind !== "owner") throw new ApiError(403, "owner_remove_media is for the owner, signed in to the dashboard");
    const id = uuid(p.content_item_id, "content_item_id");
    if (!Array.isArray(p.confirm_paths) || p.confirm_paths.length > 1000 || p.confirm_paths.some((x) => typeof x !== "string")) {
      throw bad("confirm_paths must be the list of file paths you confirmed");
    }
    const item = await run("owner_remove_media.item", db().from("content_items").select("id, type, status").eq("id", id).maybeSingle());
    if (!item) throw new ApiError(404, "We could not find this post.");
    // v5.1 D5 (public.owner_media_busy): approved or live only; a blog only once live; and never while a LinkedIn
    // post that uses it is still draft, waiting for review, approved or posting.
    const busy = await run<string | null>("owner_remove_media.busy", db().rpc("owner_media_busy", { p_item: id }));
    if (busy) throw new ApiError(409, busy);
    const files = await listItemFiles(`items/${id}/`);
    if (!files.length) throw new ApiError(409, "There are no files to remove.");
    const want = [...files.map((f) => f.name)].sort();
    const given = [...p.confirm_paths as string[]].sort();
    if (want.length !== given.length || want.some((x, i) => x !== given[i])) {
      throw new ApiError(409, "The file list changed. Open the list again and confirm.");
    }
    const { deleted, error } = await removePaths(want);
    const size = new Map(files.map((f) => [f.name, f.bytes] as const));
    const bytes = deleted.reduce((a, x) => a + (size.get(x) ?? 0), 0);
    if (deleted.length) {
      await run("owner_remove_media.log", db().from("storage_purges").insert({ actor: "owner", content_item_id: id, reason: "owner_remove_media", paths: deleted, bytes }));
    }
    if (error) throw new ApiError(500, `Some files could not be removed (${deleted.length} of ${want.length} removed). Try again.`);
    const row = await run("owner_remove_media.item", db().from("content_items").update({ media_removed_at: new Date().toISOString() }).eq("id", id)
      .select("id, media_removed_at").maybeSingle());
    return { removed: deleted, files: deleted.length, bytes, mb: MB(bytes), media_removed_at: row?.media_removed_at ?? null };
  },

  /**
   * Owner (dashboard JWT): saves the owner's edit of a blog's text (title, description, markdown). The dashboard may
   * no longer write content_items.body itself (v5.1 D6), so the stamp can never be forged: the server re-runs the
   * claims check on the edited body and stamps it only when it passes; otherwise the stamp is removed and the
   * dashboard shows the fact list as unchecked. Only while the blog waits for review or changes.
   */
  async owner_save_blog(p, caller) {
    if (caller.kind !== "owner") throw new ApiError(403, "owner_save_blog is for the owner, signed in to the dashboard");
    const id = uuid(p.content_item_id, "content_item_id");
    const title = text(p.title, "title", { min: 1, max: 300 }).trim();
    const description = text(p.description ?? "", "description", { max: 1000 }).trim();
    const markdown = text(p.markdown, "markdown", { min: 1, max: 300_000 });
    const words = p.word_count === undefined || p.word_count === null ? undefined : int(p.word_count, "word_count", { min: 0, max: 200_000, dflt: 0 });
    const cur = await run("owner_save_blog.item", db().from("content_items").select("id, type, status, body, updated_at").eq("id", id).maybeSingle());
    if (!cur || cur.type !== "blog") throw new ApiError(404, "We could not find this blog.");
    if (!["pending_review", "changes_requested"].includes(cur.status)) {
      throw new ApiError(409, cur.status === "approved" ? "Undo the approval first, then edit." : "This blog can't be edited now.");
    }
    if (p.expect_updated_at !== undefined && p.expect_updated_at !== cur.updated_at) {
      throw new ApiError(409, "This blog changed since you opened it. Reload it and edit again.");
    }
    const body = isObj(cur.body) ? cur.body as Obj : {};
    const now = new Date().toISOString();
    const next: Obj = {
      ...body, markdown,
      word_count: words ?? markdown.split(/\s+/).filter(Boolean).length,
      frontmatter: { ...(isObj(body.frontmatter) ? body.frontmatter as Obj : {}), title, description },
      checks: { ...(isObj(body.checks) ? body.checks as Obj : {}), stale: true, edited_at: now },
      owner_edited_at: now,
    };
    const stamped = await gateBlog(next, next, false);
    const row = await run("owner_save_blog", db().from("content_items").update({ title, body: stamped ?? core.withoutStamp(next) })
      .eq("id", id).eq("status", cur.status).eq("updated_at", cur.updated_at).select("*").maybeSingle());
    if (!row) throw new ApiError(409, "This blog changed while saving. Reload it and edit again.");
    return row;
  },

  // ---- v5 learning loop (session tokens) ----

  /** A suggested lesson (always a candidate below 0.5; the owner confirms it in the dashboard). */
  insert_lesson(p) {
    const row = lessonRow(p, LESSON_FIELDS, "insert_lesson", true);
    if (row.rule === undefined) throw bad("insert_lesson: rule is required");
    row.status = "candidate";
    row.confidence ??= 0.3;
    return run("insert_lesson", db().from("lessons").insert(row).select().single());
  },

  /** Only a candidate can be changed by a session; a confirmed or dismissed lesson belongs to the owner. */
  async update_lesson(p) {
    const id = uuid(p.id);
    const patch = nonEmpty(lessonRow(obj(p.patch, "patch"), LESSON_PATCH, "update_lesson", false), "update_lesson");
    const cur = await single("update_lesson.get", db().from("lessons").select("id, status").eq("id", id).maybeSingle(), `lesson ${id} not found`);
    if (cur.status !== "candidate") throw new ApiError(409, `lesson ${id} is ${cur.status}; only the owner changes a confirmed or dismissed lesson`);
    const row = await run("update_lesson", db().from("lessons").update(patch).eq("id", id).eq("status", "candidate").select().maybeSingle());
    if (row) return row;
    throw new ApiError(409, `lesson ${id} changed meanwhile (the owner decided it); read it again`);
  },

  list_lessons(p) {
    const limit = int(p.limit, "limit", { min: 1, max: 200, dflt: 100 });
    let q = db().from("lessons").select("*");
    const status = inList(p.status, LESSON_STATUSES, "status");
    if (status) q = q.in("status", status);
    const scope = inList(p.scope, LESSON_SCOPES, "scope");
    if (scope) q = q.in("scope", scope);
    return run("list_lessons", q.order("confidence", { ascending: false }).order("created_at", { ascending: false }).limit(limit));
  },

  /** A suggested playbook edit; only the owner approves it (dashboard). Never about the protected subjects. */
  async insert_proposal(p) {
    const row = pick(p, PROPOSAL_FIELDS, "insert_proposal");
    oneOf(row.file, PROPOSAL_FILES, "file");
    row.section = row.section === undefined ? "" : text(row.section, "section", { max: 200 });
    row.before = text(row.before, "before", { min: 1, max: 20000 });
    row.after = text(row.after, "after", { max: 20000 });
    row.rationale = row.rationale === undefined ? "" : text(row.rationale, "rationale", { max: 4000 });
    if (row.lesson_ids !== undefined) row.lesson_ids = uuidList(row.lesson_ids, "lesson_ids");
    if (row.before === row.after) throw bad("insert_proposal: before and after are the same");
    for (const k of ["before", "after"]) {
      const hits = protectedProblems(row[k]);
      if (hits.length) throw bad(`insert_proposal: ${k} mentions ${hits.join(", ")}; playbook proposals never touch ${PROTECTED_SUBJECTS}`);
    }
    if (/<!--/.test(row.after as string)) throw bad("insert_proposal: after may not contain an HTML comment (protected-rule markers are the owner's)");
    // Location guard on the file as it is on main now (fail closed when GitHub cannot be read).
    const current = await ghFile(GH_BRANCH, row.file as string);
    const where = proposalLocationProblem(current, row.before as string, { file: row.file as string, after: row.after as string });
    if (where) throw new ApiError(409, `insert_proposal refused: ${where} (marketing/${row.file} on ${GH_BRANCH})`);
    const pending = await run<{ before: string }[]>("insert_proposal.pending", db().from("playbook_proposals")
      .select("before").eq("status", "pending").eq("file", row.file as string).limit(200));
    if ((pending ?? []).some((r) => r.before === row.before)) throw new ApiError(409, "insert_proposal: a pending proposal already changes this text");
    const since = new Date(Date.now() - PROPOSAL_WINDOW_DAYS * 24 * 3600_000).toISOString();
    const { count, error } = await db().from("playbook_proposals").select("id", { count: "exact", head: true }).gte("created_at", since);
    if (error) throw dbError("insert_proposal.count", error);
    if ((count ?? 0) >= PROPOSALS_PER_WINDOW) throw new ApiError(409, `insert_proposal: at most ${PROPOSALS_PER_WINDOW} proposals per weekly retro (${PROPOSAL_WINDOW_DAYS} days)`);
    return run("insert_proposal", db().from("playbook_proposals").insert(row).select().single());
  },

  list_proposals(p) {
    const limit = int(p.limit, "limit", { min: 1, max: 200, dflt: 50 });
    let q = db().from("playbook_proposals").select("*");
    const status = inList(p.status, PROPOSAL_STATUSES, "status");
    if (status) q = q.in("status", status);
    return run("list_proposals", q.order("created_at", { ascending: false }).limit(limit));
  },

  /**
   * After the run committed an owner-approved proposal to main. Only approved proposals can be marked, and only with
   * a commit that GitHub shows (v5.1 D3): one parent, changes exactly marketing/<file>, the file after the commit is
   * the file before it with `before` replaced by `after` (nothing else), the place is clear of the owner's fences,
   * and the commit is on main. Stores the full sha.
   */
  async mark_proposal_applied(p) {
    const id = uuid(p.id);
    if (typeof p.applied_commit !== "string" || !/^[0-9a-f]{7,40}$/.test(p.applied_commit)) throw bad("applied_commit must be a git commit sha");
    const prop = await single("mark_proposal_applied.get", db().from("playbook_proposals").select("id, status, file, before, after").eq("id", id).maybeSingle(), `proposal ${id} not found`);
    if (prop.status !== "approved") throw new ApiError(409, `proposal ${id} is ${prop.status}; only an approved proposal can be marked applied`);
    const short = p.applied_commit.slice(0, 12);
    const refuse = (why: string) => new ApiError(409, `mark_proposal_applied refused: commit ${short} ${why}`);
    const commit = await ghApi(`commits/${p.applied_commit}`);
    if (!commit || typeof commit.sha !== "string") throw refuse("is not on GitHub (push it to main first)");
    const full = commit.sha as string;
    const parents = Array.isArray(commit.parents) ? commit.parents as Obj[] : [];
    if (parents.length !== 1 || typeof parents[0].sha !== "string") throw refuse(`must have exactly one parent (it has ${parents.length})`);
    const want = `marketing/${prop.file}`;
    const files = Array.isArray(commit.files) ? commit.files as Obj[] : [];
    if (files.length !== 1 || files[0].filename !== want || files[0].status !== "modified") {
      throw refuse(`must change only ${want} (it changes: ${files.map((f) => `${f.filename} (${f.status})`).join(", ") || "nothing"})`);
    }
    const [before, after] = await Promise.all([ghFile(parents[0].sha as string, prop.file), ghFile(full, prop.file)]);
    if (before == null || after == null) throw refuse(`: ${want} must exist before and after the commit`);
    const where = proposalLocationProblem(before, prop.before, { file: prop.file, after: prop.after });
    if (where) throw refuse(`: ${where}`);
    if (before.replace(prop.before, () => prop.after) !== after) throw refuse(`does not make exactly the approved change to ${want} (it changes something else too, or not this text)`);
    const cmp = await ghApi(`compare/${GH_BRANCH}...${full}`);
    if (!cmp || !["behind", "identical"].includes(String(cmp.status))) throw refuse(`is not on ${GH_BRANCH} (push it first)`);
    const row = await run("mark_proposal_applied", db().from("playbook_proposals")
      .update({ status: "applied", applied_at: new Date().toISOString(), applied_commit: full })
      .eq("id", id).eq("status", "approved").select().maybeSingle());
    if (row) return row;
    const cur = await run("mark_proposal_applied.check", db().from("playbook_proposals").select("id, status").eq("id", id).maybeSingle());
    if (!cur) throw new ApiError(404, `proposal ${id} not found`);
    throw new ApiError(409, `proposal ${id} is ${cur.status}; only an approved proposal can be marked applied`);
  },

  /**
   * One scorecard per week; every metric is {value, unit, kind, note} (v5.1 D9): a number is 'measured' or
   * 'estimate'; a missing number is null and 'not connected' or 'not measured', never 'measured'.
   */
  upsert_scorecard(p) {
    const week = isoDate(p.week_start, "week_start");
    const metrics = obj(p.metrics, "metrics");
    const clean: Obj = {};
    for (const [k, v] of Object.entries(metrics)) {
      if (!(SCORECARD_METRICS as readonly string[]).includes(k)) throw bad(`metrics.${k} is not a scorecard metric. Allowed: ${SCORECARD_METRICS.join(", ")}`);
      const m = obj(v, `metrics.${k}`);
      const extra = Object.keys(m).filter((x) => !["value", "unit", "kind", "note"].includes(x));
      if (extra.length) throw bad(`metrics.${k}: field(s) not allowed: ${extra.join(", ")}`);
      if (m.value !== null && (typeof m.value !== "number" || !Number.isFinite(m.value))) throw bad(`metrics.${k}.value must be a number or null`);
      oneOf(m.kind, ["measured", "estimate", "not connected", "not measured"] as const, `metrics.${k}.kind`);
      const missing = m.kind === "not connected" || m.kind === "not measured";
      if (missing && m.value !== null) throw bad(`metrics.${k}.value must be null when kind is ${m.kind}`);
      if (!missing && m.value === null) throw bad(`metrics.${k}: a missing number (null) needs kind "not connected" or "not measured"`);
      clean[k] = { value: m.value, unit: text(m.unit ?? "", `metrics.${k}.unit`, { max: 20 }), kind: m.kind, note: text(m.note ?? "", `metrics.${k}.note`, { max: 500 }) };
    }
    return run("upsert_scorecard", db().from("scorecards").upsert({ week_start: week, metrics: clean }, { onConflict: "week_start" }).select().single());
  },

  /** Read-only: blog_metrics rows (Search Console / LinkedIn; measured by the `metrics` function). */
  list_blog_metrics(p, caller) {
    if (caller.kind !== "session") throw new ApiError(403, "only session tokens may call list_blog_metrics");
    const limit = int(p.limit, "limit", { min: 1, max: 1000, dflt: 500 });
    let q = db().from("blog_metrics").select("*");
    const source = inList(p.source, ["gsc", "linkedin"], "source");
    if (source) q = q.in("source", source);
    if (p.window_days !== undefined && p.window_days !== null) {
      if (![7, 30, 90].includes(Number(p.window_days)) || !Number.isInteger(p.window_days)) throw bad("window_days must be 7, 30 or 90");
      q = q.eq("window_days", p.window_days as number);
    }
    if (p.content_item_id !== undefined) q = q.eq("content_item_id", uuid(p.content_item_id, "content_item_id"));
    return run("list_blog_metrics", q.order("measured_at", { ascending: false }).order("content_item_id").order("window_days").limit(limit));
  },

  /**
   * Read-only (sessions): the site report's 7-day Search Console rows for planning (owner step 3). {day?} ->
   * {day, metrics, rows: [{day, metric, dimension, value, kind}]} for `day`, by default the newest day that has
   * query or page rows; {day: null, rows: []} when there are none yet.
   */
  async search_metrics(p, caller) {
    if (caller.kind !== "session") throw new ApiError(403, "only session tokens may call search_metrics");
    let day: string | null = null;
    if (p.day !== undefined && p.day !== null) day = isoDate(p.day, "day");
    if (!day) {
      const latest = await run<Obj[]>("search_metrics.day", db().from("metrics_daily").select("day").eq("source", "gsc")
        .in("metric", GSC_INSIGHT_METRICS).order("day", { ascending: false }).limit(1));
      day = latest?.[0]?.day ? String(latest[0].day) : null;
    }
    if (!day) return { day: null, metrics: GSC_INSIGHT_METRICS, rows: [] };
    const rows = await allRows<Obj>("search_metrics", () => db().from("metrics_daily").select("day, metric, dimension, value, kind")
      .eq("source", "gsc").eq("day", day).in("metric", GSC_INSIGHT_METRICS).order("metric").order("dimension"));
    return { day: rows.length ? day : null, metrics: GSC_INSIGHT_METRICS, rows };
  },

  /** Read-only: content_history rows (status changes with the body at that moment), oldest first. */
  list_history(p) {
    const limit = int(p.limit, "limit", { min: 1, max: 500, dflt: 100 });
    const cols = p.include_body === false ? "id, content_item_id, version, status, changed_by, created_at" : "*";
    let q = db().from("content_history").select(cols);
    if (p.content_item_id !== undefined) q = q.eq("content_item_id", uuid(p.content_item_id, "content_item_id"));
    if (p.since !== undefined) {
      if (typeof p.since !== "string" || Number.isNaN(Date.parse(p.since))) throw bad("since must be an ISO date or timestamp");
      q = q.gte("created_at", p.since);
    }
    const status = inList(p.status, ITEM_STATUSES, "status");
    if (status) q = q.in("status", status);
    return run("list_history", q.order("created_at", { ascending: true }).limit(limit));
  },
};

// ---------------------------------------------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------------------------------------------

Deno.serve(async (req: Request) => {
  const started = performance.now();
  let action = "-";
  let kind = "-";
  let status = 200;
  try {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (req.method === "GET") return json(200, { ok: true, data: { service: "dhiti-engine", version: VERSION, core_sha256: CORE_SHA256 } });
    if (req.method !== "POST") throw new ApiError(405, "use POST { action, payload }");

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      throw bad("request body must be JSON: { action, payload }");
    }
    if (!isObj(body)) throw bad("request body must be an object: { action, payload }");
    action = typeof body.action === "string" ? body.action : "-";
    const handler = Object.hasOwn(actions, action) ? actions[action] : undefined;

    const caller = await identify(req, action); // 401 before revealing anything about actions
    kind = caller.kind;
    if (!handler) throw bad(`unknown action "${action}"`);
    if (caller.kind === "publisher" && !PUBLISHER_ACTIONS.has(action)) throw new ApiError(403, `publisher tokens may not call ${action}`);
    if (action !== "install_core") await loadCore(); // fail closed: no action runs without the pinned rules

    const data = await handler(obj(body.payload), caller);
    return json(200, { ok: true, data: data ?? null });
  } catch (err) {
    if (err instanceof ApiError) {
      status = err.status;
      return json(err.status, { ok: false, error: err.message });
    }
    status = 500;
    console.error(`engine ${action} unexpected error`, err);
    return json(500, { ok: false, error: `internal error: ${err instanceof Error ? err.message : String(err)}` });
  } finally {
    console.log(JSON.stringify({ fn: "engine", action, kind, status, ms: Math.round(performance.now() - started) }));
  }
});
