// Data access for the engine. One API, two backends (ARCHITECTURE.md v2, "Engine modules" / "Auth model"):
//
//   - live:    the Supabase Edge Function `engine` (POST {action, payload}, header x-engine-token = ENGINE_TOKEN).
//              No service key ever lives in the engine; the function authenticates the token itself.
//   - DRY_RUN: a local JSON "server" (out/db.json + files under out/storage/) that implements the same actions with
//              the same validation, defaults and errors, so a dry run exercises exactly the code paths of a live run.
//
// Every public function goes through call(action, payload), so both backends share one code path.
// Any argument that expects an id also accepts a row object ({ id }).
//
// Env: ENGINE_TOKEN (required unless DRY_RUN), ENGINE_URL (default below), DRY_RUN=1, OUT_DIR,
//      ENGINE_PUBLISHABLE_KEY (optional override of the public key), DRY_RUN_KIND = any | session | publisher
//      (DRY_RUN only; default "any" = union of session + publisher rights, so approval/publish can be simulated).
// HTTPS_PROXY / NO_PROXY are honoured for every request (needed in Claude Code cloud sessions).
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as cfg from './config.js';
import * as logmod from './log.js';
import * as socialRules from './social.js';
import * as core from './claims-core.js';
import { GSC_INSIGHT_METRICS } from './search-insights.js';

// =====================================================================================================================
// Configuration
// =====================================================================================================================

export const DEFAULT_ENGINE_URL = 'https://yexxrcgxhwsopssfyylo.supabase.co/functions/v1/engine';
// Publishable key: public by design (ARCHITECTURE.md). Sent as apikey / Authorization for the API gateway.
const DEFAULT_PUBLISHABLE_KEY = 'sb_publishable_eggopcLFltAS1Q3nTmGecQ_dUMTCIhR';

/** Settings defaults from the contract. Stored values override these key by key. */
export const CONTRACT_SETTINGS = Object.freeze({
  blogs_per_week: 3,
  carousels_per_blog: 1,
  graphics_per_blog: 2,
  videos_per_blog: 1,
  publish_days: ['Monday', 'Wednesday', 'Friday'],
  audience:
    'Founders and operations heads at travel agencies, tour operators, TMCs, OTAs, travel-tech companies and hotels in India and abroad who need reliable back-office, data, support and operations work done.',
  avoid_topics: [],
  extra_guidance: '',
});

const env = (name, fallback = '') => {
  const v = process.env[name];
  return v === undefined || String(v).trim() === '' ? fallback : String(v).trim();
};
const flag = (name) => /^(1|true|yes|on)$/i.test(env(name));

/** True when the JSON-file backend is active (read at call time so tests and CLIs can toggle it). */
const isDryRun = () => flag('DRY_RUN');
export const backendName = () => (isDryRun() ? 'dry-run' : 'edge');

const engineUrl = () => env('ENGINE_URL', DEFAULT_ENGINE_URL);
const publishableKey = () => env('ENGINE_PUBLISHABLE_KEY', DEFAULT_PUBLISHABLE_KEY);
const engineRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = () => path.resolve(env('OUT_DIR', cfg.config?.outDir || path.join(engineRoot, 'out')));

const warn = (...a) => (typeof logmod.warn === 'function' ? logmod.warn(...a) : console.error(...a));
const logText = () => (typeof logmod.getLogText === 'function' ? logmod.getLogText() : '');

const nowISO = () => new Date().toISOString();
const idOf = (x) => (x && typeof x === 'object' ? x.id : x);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (v) => (v === undefined ? v : structuredClone(v));

// IST (UTC+05:30, no DST) calendar helpers, identical to the edge function.
const istToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
function addDaysYmd(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function weekStartIST() {
  const t = istToday();
  return addDaysYmd(t, -((new Date(`${t}T00:00:00Z`).getUTCDay() + 6) % 7));
}

// =====================================================================================================================
// Errors
// =====================================================================================================================

export class EngineError extends Error {
  constructor(action, status, message, { retryable = false, retryAfterMs, cause } = {}) {
    super(`engine.${action}: ${message}${status ? ` (HTTP ${status})` : ''}`, cause ? { cause } : undefined);
    this.name = 'EngineError';
    this.action = action;
    this.status = status;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
  }
}
/** Backwards-compatible alias (older modules caught StoreError). */
export const StoreError = EngineError;

// =====================================================================================================================
// HTTP (node:https, proxy-aware, no dependencies)
// =====================================================================================================================

function proxyFor(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:') return null;
  const proxy = env('HTTPS_PROXY') || env('https_proxy');
  if (!proxy) return null;
  const host = u.hostname.toLowerCase();
  const noProxy = (env('NO_PROXY') || env('no_proxy')).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  for (const np of noProxy) {
    if (np === '*') return null;
    const bare = np.replace(/^\*?\./, '').replace(/:\d+$/, '');
    if (host === bare || host.endsWith(`.${bare}`)) return null;
  }
  return new URL(proxy);
}

/** https.Agent that tunnels through an HTTP proxy with CONNECT (keeps TLS end-to-end). */
class TunnelAgent extends https.Agent {
  constructor(proxyUrl) {
    super({ keepAlive: true, maxSockets: 8 });
    this.proxyUrl = proxyUrl;
  }
  createConnection(options, callback) {
    const p = this.proxyUrl;
    const target = `${options.host}:${options.port || 443}`;
    const headers = { host: target };
    if (p.username) headers['proxy-authorization'] = `Basic ${Buffer.from(`${decodeURIComponent(p.username)}:${decodeURIComponent(p.password)}`).toString('base64')}`;
    const req = (p.protocol === 'https:' ? https : http).request({
      host: p.hostname,
      port: p.port || (p.protocol === 'https:' ? 443 : 80),
      method: 'CONNECT',
      path: target,
      headers,
      agent: false,
    });
    req.once('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        const err = new Error(`proxy CONNECT ${target} failed: ${res.statusCode} ${res.statusMessage || ''}`.trim());
        err.code = 'EPROXYCONNECT';
        err.proxyStatus = res.statusCode;
        callback(err);
        return;
      }
      const tlsSocket = tls.connect({ ...options, socket, servername: options.servername || options.host });
      callback(null, tlsSocket);
    });
    req.once('error', (err) => {
      err.code ||= 'EPROXYCONNECT';
      callback(err);
    });
    req.end();
  }
}

const agents = new Map();
function agentFor(url) {
  const proxy = proxyFor(url);
  const key = proxy ? proxy.href : 'direct';
  if (!agents.has(key)) agents.set(key, proxy ? new TunnelAgent(proxy) : new https.Agent({ keepAlive: true, maxSockets: 8 }));
  return agents.get(key);
}

/** Connection-phase failures: the request never reached the server, so retrying is always safe. */
const CONNECT_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EPROXYCONNECT', 'UND_ERR_CONNECT_TIMEOUT', 'ECONNECT_TIMEOUT']);
const NETWORK_CODES = new Set([...CONNECT_CODES, 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ESOCKETTIMEDOUT', 'UND_ERR_SOCKET', 'ERR_STREAM_PREMATURE_CLOSE']);

/**
 * Minimal proxy-aware HTTP(S) client. Resolves { status, headers, body: Buffer } for any status; rejects on
 * network errors (err.code set; err.connectPhase = true when nothing was sent). Follows up to 5 redirects for GET.
 * Exported so other engine modules (e.g. `cli.js fetch`) can download through the same proxy logic.
 */
export function httpRequest(url, { method = 'GET', headers = {}, body, timeoutMs = 60_000, maxRedirects = 5 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === 'http:' ? http : https;
    const payload = body === undefined || body === null ? null : Buffer.isBuffer(body) ? body : body instanceof Uint8Array ? Buffer.from(body.buffer, body.byteOffset, body.byteLength) : Buffer.from(String(body));
    const h = { 'user-agent': 'dhiti-marketing-engine', ...headers };
    if (payload) h['content-length'] = String(payload.length);
    let connected = false;
    const req = lib.request(u, { method, headers: h, agent: u.protocol === 'https:' ? agentFor(url) : undefined }, (res) => {
      const status = res.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && maxRedirects > 0 && (method === 'GET' || method === 'HEAD')) {
        res.resume();
        resolve(httpRequest(new URL(res.headers.location, u).href, { method, headers, timeoutMs, maxRedirects: maxRedirects - 1 }));
        return;
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status, headers: res.headers, body: Buffer.concat(chunks), url: u.href }));
      res.on('error', reject);
    });
    req.on('socket', (s) => {
      if (!s.connecting) connected = true;
      else s.once(s.encrypted !== undefined ? 'secureConnect' : 'connect', () => (connected = true));
    });
    req.setTimeout(timeoutMs, () => {
      const err = new Error(`${method} ${u.host}${u.pathname} timed out after ${Math.round(timeoutMs / 1000)}s`);
      err.code = connected ? 'ETIMEDOUT' : 'ECONNECT_TIMEOUT';
      req.destroy(err);
    });
    req.on('error', (err) => {
      if (!connected || CONNECT_CODES.has(err.code)) err.connectPhase = true;
      reject(err);
    });
    if (payload) req.write(payload);
    req.end();
  });
}

function retryAfter(headers) {
  const v = headers?.['retry-after'];
  if (!v) return undefined;
  const s = Number(v);
  if (Number.isFinite(s)) return s * 1000;
  const at = Date.parse(v);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : undefined;
}

async function withRetry(label, fn, { retries = 4, baseMs = 800, maxMs = 15_000, shouldRetry }) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      if (attempt >= retries || !shouldRetry(err)) throw err;
      const backoff = Math.min(maxMs, baseMs * 2 ** attempt);
      const wait = Math.max(err.retryAfterMs ?? 0, Math.round(backoff / 2 + Math.random() * (backoff / 2)));
      warn(`${label} failed (attempt ${attempt + 1}/${retries + 1}): ${err.message}. Retrying in ${(wait / 1000).toFixed(1)}s`);
      await sleep(wait);
    }
  }
}

// =====================================================================================================================
// Live backend: the edge function
// =====================================================================================================================

/** Safe to repeat after an ambiguous failure (the server may or may not have applied the first attempt). */
const IDEMPOTENT = new Set([
  'get_settings', 'context', 'get_brief', 'get_topic', 'list_topics', 'get_item', 'list_items', 'list_assets',
  'sign_upload', 'sign_download', 'update_topic', 'update_item', 'finish_run', 'finish_job', 'delete_assets', 'delete_files', 'list_jobs',
  'save_channel_pack', 'list_runs', 'get_social_post', 'list_social_posts', 'update_social_post',
  // v5: the sweep is idempotent by contract; reads; conditional / keyed writes
  'storage_sweep', 'storage_usage', 'list_history', 'list_lessons', 'list_proposals', 'list_blog_metrics', 'update_lesson', 'mark_proposal_applied', 'upsert_scorecard',
  'search_metrics',
]);
const RETRY_STATUS_ANY = new Set([408, 425, 429, 500, 502, 503, 504, 546]);
const RETRY_STATUS_UNSENT = new Set([429, 503]); // the gateway refused before the function ran

function engineToken() {
  const t = env('ENGINE_TOKEN');
  if (!t) {
    throw new EngineError('auth', 0, 'ENGINE_TOKEN is not set. Get one with the Supabase connector: ' +
      "select public.issue_engine_token('session', 8, 'weekly run'); or run with DRY_RUN=1.");
  }
  return t;
}

/** Actions that run the server's claims check (source downloads, PDF pages): allow them longer. */
const SLOW_ACTIONS = new Set(['update_item', 'insert_item', 'verify_blog', 'fetch_source', 'insert_social_post', 'update_social_post', 'storage_sweep', 'storage_usage']);

async function remoteCall(action, payload) {
  const token = engineToken();
  const url = engineUrl();
  const body = JSON.stringify({ action, payload: payload ?? {} });
  const idempotent = IDEMPOTENT.has(action);
  return withRetry(`engine.${action}`, async () => {
    let res;
    try {
      res = await httpRequest(url, {
        method: 'POST',
        timeoutMs: SLOW_ACTIONS.has(action) ? 240_000 : 90_000, // the server re-checks facts on these
        body,
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          apikey: publishableKey(),
          authorization: `Bearer ${publishableKey()}`,
          'x-engine-token': token,
          'x-client-info': 'dhiti-marketing-engine/2',
        },
      });
    } catch (err) {
      throw new EngineError(action, 0, `network error: ${err.message}`, {
        cause: err,
        retryable: err.connectPhase === true || (idempotent && NETWORK_CODES.has(err.code)),
      });
    }
    let json = null;
    try {
      json = JSON.parse(res.body.toString('utf8'));
    } catch {
      /* non-JSON (gateway error page) */
    }
    if (res.status >= 200 && res.status < 300 && json?.ok === true) return json.data;
    const message = json?.error || json?.message || res.body.toString('utf8').slice(0, 300) || 'request failed';
    throw new EngineError(action, res.status, message, {
      retryable: (idempotent ? RETRY_STATUS_ANY : RETRY_STATUS_UNSENT).has(res.status),
      retryAfterMs: retryAfter(res.headers),
    });
  }, { shouldRetry: (e) => e.retryable === true });
}

// =====================================================================================================================
// DRY_RUN backend: a local mirror of the edge function
// =====================================================================================================================

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENUMS = {
  runKind: ['weekly', 'jobs', 'publish', 'manual'],
  runFinish: ['succeeded', 'failed', 'running'],
  itemType: ['blog', 'carousel', 'graphic', 'video'],
  itemStatus: ['generating', 'awaiting_voiceover', 'pending_review', 'changes_requested', 'approved', 'rejected', 'published', 'failed'],
  topicStatus: ['planned', 'producing', 'ready', 'skipped', 'failed'],
  assetKind: ['blog_cover', 'carousel_slide', 'carousel_pdf', 'graphic', 'video', 'video_poster'],
  jobKind: ['run_weekly', 'regenerate', 'publish_now', 'render_video'],
  jobStatus: ['queued', 'running', 'done', 'failed'],
  jobFinish: ['done', 'failed', 'queued'],
};
const FIELDS = {
  brief: ['run_id', 'week_start', 'summary', 'trends', 'pain_points', 'competitor_notes', 'opportunities', 'sources'],
  topic: ['brief_id', 'week_start', 'title', 'angle', 'primary_keyword', 'secondary_keywords', 'audience', 'category', 'rationale', 'priority', 'planned_publish_date', 'status', 'error'],
  itemInsert: ['topic_id', 'parent_id', 'type', 'title', 'status', 'body', 'feedback', 'version', 'scheduled_for', 'error'],
  itemPatchSession: ['title', 'status', 'body', 'feedback', 'version', 'scheduled_for', 'error'],
  itemPatchPublisher: ['status', 'published_at', 'published_url', 'error'],
  asset: ['content_item_id', 'kind', 'storage_path', 'mime', 'width', 'height', 'position', 'meta'],
};
const SESSION_ITEM_STATUSES = ['generating', 'awaiting_voiceover', 'pending_review', 'changes_requested', 'failed'];
const JOB_LEASE_MIN = { publish_now: 30, regenerate: 180, render_video: 180, run_weekly: 600 };
const SESSION_JOB_KINDS = ['run_weekly', 'regenerate', 'render_video'];
const PUBLISHER_JOB_KINDS = ['publish_now'];
/** Job kinds a caller owns (DRY_RUN 'any' = all). */
const ownJobKinds = (kind) => (kind === 'publisher' ? PUBLISHER_JOB_KINDS : kind === 'session' ? SESSION_JOB_KINDS : ENUMS.jobKind);
const PUBLISHER_ITEM_STATUSES = ['published', 'failed'];
const LOCKED_FOR_SESSION = ['approved', 'published'];
const RUN_STATUSES = ['running', 'succeeded', 'failed'];
const PUBLISHER_ACTIONS = new Set(['get_settings', 'list_items', 'get_item', 'list_assets', 'sign_download', 'update_item', 'create_run', 'finish_run', 'claim_jobs', 'finish_job', 'list_jobs']);

const TABLE_DEFAULTS = {
  runs: () => ({ status: 'running', started_at: nowISO(), finished_at: null, log: '', usage: {}, error: null }),
  research_briefs: () => ({ run_id: null, trends: [], pain_points: [], competitor_notes: [], opportunities: [], sources: [], created_at: nowISO() }),
  topics: () => ({ brief_id: null, angle: '', primary_keyword: '', secondary_keywords: [], audience: '', category: '', rationale: '', priority: 0, planned_publish_date: null, status: 'planned', error: null, created_at: nowISO() }),
  content_items: () => ({ topic_id: null, parent_id: null, title: '', status: 'generating', body: {}, feedback: null, version: 1, scheduled_for: null, approved_at: null, approved_by: null, published_at: null, published_url: null, error: null, created_at: nowISO(), updated_at: nowISO() }),
  assets: () => ({ width: null, height: null, position: 0, meta: {}, created_at: nowISO() }),
  jobs: () => ({ payload: {}, status: 'queued', requested_by: null, error: null, created_at: nowISO(), started_at: null, finished_at: null }),
  social_posts: () => ({
    source_item_id: null, needs_voiceover: false, platform: 'linkedin', recommended_format: null, recommendation_reason: null, caption: '', first_comment: '',
    status: 'pending_review', stage: null, comment_status: 'none', approved_at: null, approved_by: null, scheduled_for: null, media_urn: null,
    media_status: null, thumbnail_urn_uploaded: false, post_urn: null, post_url: null, comment_id: null, comment_urn: null, comment_text_sent: null,
    attempts: 0, comment_attempts: 0, next_attempt_at: null, lock_until: null, last_error: null, published_at: null, created_by: 'engine',
    created_at: nowISO(), updated_at: nowISO(),
  }),
  // v5 (ARCHITECTURE.md v5 addendum B)
  content_history: () => ({ version: 1, status: null, body: {}, changed_by: 'engine', created_at: nowISO() }),
  lessons: () => ({ evidence: '', source_item_ids: [], confidence: 0.3, scope: 'general', status: 'candidate', run_id: null, created_at: nowISO(), updated_at: nowISO() }),
  playbook_proposals: () => ({ section: '', rationale: '', lesson_ids: [], status: 'pending', decided_at: null, decided_by: null, applied_at: null, applied_commit: null, created_at: nowISO() }),
  scorecards: () => ({ metrics: {}, created_at: nowISO() }),
  storage_purges: () => ({ actor: 'sweep', content_item_id: null, paths: [], bytes: 0, run_id: null, created_at: nowISO() }),
  blog_metrics: () => ({ clicks: null, impressions: null, ctr: null, position: null, reactions: null, comments: null, shares: null, measured_at: nowISO() }),
  // v6.2 site report (written by the `site` function; read here through search_metrics, owner step 3)
  metrics_daily: () => ({ kind: 'measured', run_id: null, collected_at: nowISO() }),
};
// LINKEDIN.md 2.5: what a session may do with social_posts (the owner approves in the dashboard; the linkedin
// function publishes).
const SOCIAL = {
  formats: ['carousel', 'video', 'graphic'],
  statuses: ['draft', 'pending_review', 'approved', 'publishing', 'published', 'failed', 'cancelled'],
  insert: ['blog_item_id', 'format', 'recommended_format', 'recommendation_reason', 'caption', 'first_comment', 'scheduled_for', 'status', 'source_item_id'],
  patch: ['caption', 'first_comment', 'format', 'recommended_format', 'recommendation_reason', 'scheduled_for', 'status'],
  locked: ['approved', 'publishing', 'published', 'cancelled'],
};
const TABLES = ['settings', ...Object.keys(TABLE_DEFAULTS)];

const fail = (status, msg) => {
  throw Object.assign(new Error(msg), { httpStatus: status });
};
const bad = (msg) => fail(400, msg);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const obj = (v, name = 'payload') => (v == null ? {} : isObj(v) ? v : bad(`${name} must be an object`));
const uuid = (v, name = 'id') => (typeof v === 'string' && UUID.test(v) ? v.toLowerCase() : bad(`${name} must be a uuid`));
const optUuid = (v, name) => (v === undefined ? undefined : v === null ? null : uuid(v, name));
const oneOf = (v, allowed, name) => (typeof v === 'string' && allowed.includes(v) ? v : bad(`${name} must be one of: ${allowed.join(', ')}`));
function int(v, name, { min = 1, max = 1000, dflt }) {
  if (v === undefined || v === null) return dflt;
  const n = Number(v);
  if (!Number.isInteger(n)) bad(`${name} must be an integer`);
  return Math.min(max, Math.max(min, n));
}
function pick(input, allowed, label) {
  const out = {};
  const unknown = [];
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined || k === 'updated_at') continue;
    if (allowed.includes(k)) out[k] = v;
    else unknown.push(k);
  }
  if (unknown.length) bad(`${label}: field(s) not allowed: ${unknown.join(', ')}. Allowed: ${allowed.join(', ')}`);
  return out;
}
const nonEmpty = (o, label) => (Object.keys(o).length ? o : bad(`${label}: nothing to update`));
const SOURCE_FILE = /^sources\/[0-9a-f]{64}\/(meta\.txt|raw\.pdf|raw\.html|raw\.txt|text\.txt)$/;
function storagePathOf(v, { library = false } = {}) {
  if (typeof v !== 'string') bad('path must be a string');
  const p = v.replace(/^\/+/, '');
  if (p.length > 512 || p.split('/').some((s) => s === '' || s === '.' || s === '..')) bad(`invalid storage path "${v}"`);
  // read only: owner library media, and the sources the server fetched (only the server writes there)
  if (library && /^library\/[0-9a-f-]{36}\/[^/]+$/i.test(p) && UUID.test(p.split('/')[1])) return p;
  if (library && SOURCE_FILE.test(p)) return p;
  if (!/^items\/[0-9a-f-]{36}\/[\w.\-/]+$/i.test(p) || !UUID.test(p.split('/')[1])) bad(`storage path must look like items/<content_item_id>/v<version>/<file> (got "${v}")`);
  return p;
}
const truncateTail = (s, max) => {
  const t = typeof s === 'string' ? s : s == null ? '' : JSON.stringify(s);
  return t.length > max ? t.slice(t.length - max) : t;
};
const ymdOk = (v, name) => (v == null || /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? v : bad(`${name}: invalid date "${v}" (YYYY-MM-DD)`));
function inList(v, allowed, name) {
  if (v === undefined || v === null) return undefined;
  const arr = Array.isArray(v) ? v : [v];
  if (!arr.length) return undefined;
  for (const x of arr) if (typeof x !== 'string' || (allowed && !allowed.includes(x))) bad(`${name} has an invalid value: ${x}`);
  return arr;
}
const byCreated = (asc) => (a, b) => (asc ? 1 : -1) * String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''));
const sortAssets = (rows) => rows.sort((a, b) => a.position - b.position || String(a.created_at).localeCompare(String(b.created_at)));

const dbFile = () => path.join(outDir(), 'db.json');
const storageRoot = () => path.join(outDir(), 'storage');
let chain = Promise.resolve();

async function loadDb() {
  let data = {};
  try {
    data = JSON.parse(await fs.readFile(dbFile(), 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw new Error(`Cannot read ${dbFile()}: ${err.message}`);
  }
  for (const t of TABLES) if (!Array.isArray(data[t])) data[t] = [];
  return data;
}

/** Runs fn(db) serialised; writes the file atomically (tmp + rename) when fn reports a change. */
function withDb(fn) {
  const run = chain.then(async () => {
    const data = await loadDb();
    const before = JSON.stringify(data);
    const result = await fn(data);
    if (JSON.stringify(data) !== before) {
      await fs.mkdir(outDir(), { recursive: true });
      const tmp = `${dbFile()}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(data, null, 2));
      await fs.rename(tmp, dbFile());
    }
    return clone(result);
  });
  chain = run.catch(() => {});
  return run;
}

function insertRow(data, table, row) {
  const full = { id: randomUUID(), ...TABLE_DEFAULTS[table](), ...row };
  data[table].push(full);
  return full;
}
const findRow = (data, table, id) => data[table].find((r) => r.id === id) || null;
function requireFk(data, table, id, col) {
  if (id && !findRow(data, table, id)) bad(`${col}: no ${table} row ${id} (foreign key violation)`);
}
/** Approval gate for files (mirror of the edge function): the item must exist and not be approved/published. */
function assertItemWritable(data, id, label, kind) {
  const item = findRow(data, 'content_items', id);
  if (!item) fail(404, `${label}: item ${id} not found`);
  if (kind !== 'any' && LOCKED_FOR_SESSION.includes(item.status)) fail(409, `${label}: item ${id} is ${item.status}; its files can no longer change`);
}
/** Newest child of a blog with this type, in any status (LINKEDIN.md 2.5), or null. */
function newestChild(data, blogId, type) {
  const kids = data.content_items.filter((i) => i.parent_id === blogId && i.type === type).sort(byCreated(false));
  return kids[0]?.id ?? null;
}
/**
 * The reel carries the owner's voiceover (v5.1 D7, as public.reel_has_voiceover): it left awaiting_voiceover and
 * body.voiceover.library_asset_id names a library voiceover for this item (or not linked yet). A duration alone never
 * counts. The mirror keeps library rows only when a test puts them in db.json; without them it needs a uuid.
 */
function reelHasVoiceover(reel, data) {
  if (!reel || reel.type !== 'video' || reel.status === 'awaiting_voiceover') return false;
  const id = String(reel.body?.voiceover?.library_asset_id ?? '').toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return false;
  if (!Array.isArray(data?.library_assets)) return true;
  const lib = data.library_assets.find((l) => l.id === id);
  return Boolean(lib && lib.kind === 'voiceover' && (!lib.content_item_id || lib.content_item_id === reel.id));
}
/** needs_voiceover for a post: a video post whose reel does not have the owner's voiceover yet (LINKEDIN.md 5.1). */
const needsVoiceover = (data, row) => row.format === 'video' && !reelHasVoiceover(row.source_item_id ? findRow(data, 'content_items', row.source_item_id) : null, data);
/** Caption / first comment / reason rules of LINKEDIN.md 5.3 (400 on failure). */
function socialTextChecks(row) {
  if (row.caption !== undefined) {
    const e = socialRules.validateCaption(row.caption);
    if (e) bad(e);
    row.caption = socialRules.normaliseCaption(row.caption);
  }
  if (row.first_comment !== undefined) {
    const e = socialRules.validateFirstComment(row.first_comment);
    if (e) bad(e);
    row.first_comment = String(row.first_comment).trim();
  }
  if (row.recommendation_reason != null && (typeof row.recommendation_reason !== 'string' || row.recommendation_reason.length > 500 || row.recommendation_reason.includes('\n'))) bad('recommendation_reason must be one line of at most 500 characters');
  if (row.scheduled_for != null && (typeof row.scheduled_for !== 'string' || Number.isNaN(Date.parse(row.scheduled_for)))) bad('scheduled_for must be an ISO timestamp or null');
}
/**
 * Postgres jsonb keeps object keys in its own order (shorter first by UTF-8 length, then bytewise), so what the live
 * server reads back is never in the order it was written. The mirror stores content_items.body the same way, so the
 * key-order hazards of the live database show up in DRY_RUN too.
 */
function jsonbOrdered(v) {
  if (Array.isArray(v)) return v.map((x) => (x === undefined ? null : jsonbOrdered(x)));
  if (!v || typeof v !== 'object') return v;
  const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort((a, b) => {
    const x = Buffer.from(a, 'utf8');
    const y = Buffer.from(b, 'utf8');
    return x.length - y.length || Buffer.compare(x, y);
  });
  const out = {};
  for (const k of keys) out[k] = jsonbOrdered(v[k]);
  return out;
}
// ---- the accuracy gate (mirror of the engine function; claims-core.js runs in both) ----
const { sha256Hex, localSourceLoader, markedLexer } = (() => {
  let lexer = null;
  let claimsMod = null;
  const mod = async () => (claimsMod ??= await import('./claims.js'));
  return {
    sha256Hex: async (x) => (await mod()).sha256(typeof x === 'string' ? x : Buffer.from(x)),
    markedLexer: async () => (lexer ??= await (await mod()).markedLexer()),
    localSourceLoader: () => core.storedSourceLoader({
      read: async (sp) => fs.readFile(path.join(storageRoot(), sp)).catch(() => null),
      sha: async (b) => (await mod()).sha256(Buffer.from(b)),
      pdfPages: async (b, pages) => (await (await mod()).pdfPages(Buffer.from(b), pages)).pages,
    }),
  };
})();

/** Blog writes: re-verify the fact list on the "server" before the owner can see it; never keep a client stamp. */
async function gateBlog(next, patchBody, { refuse }) {
  const body = core.withoutStamp(next.body ?? {});
  if (!refuse && !(Array.isArray(body.claims) && body.claims.length)) return patchBody === undefined ? undefined : body;
  const r = await core.serverVerifyBlog(body, { lexer: await markedLexer(), hash: sha256Hex, getSource: localSourceLoader() });
  if (r.passed) return r.body;
  if (refuse) bad(`claims check failed on the server (${r.messages.length} problem(s)): ${r.messages.slice(0, 4).join(' | ')}${r.messages.length > 4 ? ' | ...' : ''}`);
  return patchBody === undefined && !next.body?.claims_check?.server ? undefined : body;
}
/** Creative writes into a review status: every visible fact must be backed by the parent blog's verified claims. */
async function gateCreative(data, next) {
  const parent = findRow(data, 'content_items', next.parent_id);
  if (!parent || parent.type !== 'blog') bad('a creative needs its parent blog (parent_id)');
  if (!(await core.stampValid(parent.body, sha256Hex, { markdown: false }))) fail(409, `the parent blog ${parent.id} has no fact list verified by the engine server; save the blog again with save-blog first`);
  const errs = core.derivedTextErrors(core.creativeTextGroups(next.type, next.body), parent.body.claims, { what: next.type });
  if (errs.length) bad(`facts check failed on the server (${errs.length} problem(s)): ${errs.slice(0, 4).join(' | ')}${errs.length > 4 ? ' | ...' : ''}`);
}
/** A blog body's content without the engine's working mark and the server's check (key order ignored). */
function blogContentKey(b) {
  if (!isObj(b)) return '';
  const { generating, claims_check, ...rest } = b;
  void generating;
  void claims_check;
  return core.canonicalJson(rest);
}
/** The current body carries the server's own valid stamp and `nextBody` has exactly its content (engine v2.10.0). */
async function sameStampedContent(cur, nextBody) {
  // Only a stamp written by the claims rules in force now (no older core version, no legacy hash) is carried over.
  return isObj(cur?.body) && isObj(nextBody) && cur.body.claims_check?.server?.version === core.CORE_VERSION
    && blogContentKey(cur.body) === blogContentKey(nextBody) && (await core.stampValid(cur.body, sha256Hex));
}
async function gateItemWrite(data, kind, cur, patch, { insert = false } = {}) {
  if (kind === 'publisher') return;
  const next = { ...(cur || {}), ...patch };
  if (next.type === 'blog') {
    const touches = insert || patch.status !== undefined || patch.body !== undefined;
    if (!touches) return;
    const reviewStatus = next.status === 'pending_review' || next.status === 'changes_requested';
    // v2.10.0: a revision that failed goes back exactly as it was, without a new check: the item is 'generating', it
    // returns to the status its working mark recorded, and its content equals the current body, whose stamp the
    // server itself wrote (kept through 'generating' below).
    const restore = !insert && cur?.status === 'generating' && reviewStatus && isObj(cur.body?.generating) && cur.body.generating.prev_status === next.status
      && (await sameStampedContent(cur, patch.body ?? cur.body));
    if (restore) {
      const { generating, ...content } = patch.body ?? cur.body;
      void generating;
      patch.body = { ...content, claims_check: cur.body.claims_check };
    } else if (next.status === 'pending_review') patch.body = await gateBlog(next, patch.body, { refuse: true });
    else if (next.status === 'changes_requested' && patch.body !== undefined) patch.body = await gateBlog(next, patch.body, { refuse: false });
    else if (patch.body !== undefined) {
      // Moving into 'generating' (or any other status) with the same content keeps the server's stamp; any change drops it.
      patch.body = !insert && (await sameStampedContent(cur, patch.body)) ? { ...patch.body, claims_check: cur.body.claims_check } : core.withoutStamp(patch.body);
      // prev_status is recorded from the real current status, never taken from the session.
      if (!insert && next.status === 'generating' && cur?.status !== 'generating' && isObj(patch.body) && isObj(patch.body.generating)) {
        patch.body = { ...patch.body, generating: { ...patch.body.generating, prev_status: cur?.status ?? null } };
      }
    }
    if (patch.body === undefined) delete patch.body;
  } else if (core.REVIEW_STATUSES.includes(next.status) && (insert || patch.status !== undefined || patch.body !== undefined)) {
    await gateCreative(data, next);
  }
}
async function gateSocial(data, row) {
  const blog = findRow(data, 'content_items', row.blog_item_id);
  if (!blog || !(await core.stampValid(blog.body, sha256Hex, { markdown: false }))) fail(409, `the blog ${row.blog_item_id} has no fact list verified by the engine server; save the blog again with save-blog first`);
  const errs = socialRules.socialClaimsErrors(row, blog.body);
  if (errs.length) bad(`facts check failed on the server: ${errs.slice(0, 4).join(' | ')}${errs.length > 4 ? ' | ...' : ''}`);
}

/** DRY_RUN mirror of the server's source fetch: stores bytes, text and meta under storage sources/<sha256>/. */
async function storeSource({ url, finalUrl, buffer, mime }) {
  const claims = await import('./claims.js');
  const kind = claims.sourceKind(buffer, mime);
  const sha = claims.sha256(buffer);
  const sp = core.sourcePaths(sha, kind);
  const put = async (rel, b) => {
    const f = path.join(storageRoot(), rel);
    await fs.mkdir(path.dirname(f), { recursive: true });
    await fs.writeFile(f, b);
  };
  let pages = null;
  let title = '';
  let textSha = null;
  if (kind === 'pdf') pages = (await claims.pdfPages(buffer, [1])).total;
  else {
    const str = buffer.toString('utf8');
    const text = core.sourceTextOf(str, kind);
    title = kind === 'html' ? core.htmlTitle(str) : '';
    await put(sp.text, Buffer.from(text, 'utf8'));
    textSha = claims.sha256(Buffer.from(text, 'utf8'));
  }
  await put(sp.raw, buffer);
  let prev = null;
  try {
    prev = JSON.parse(await fs.readFile(path.join(storageRoot(), sp.meta), 'utf8'));
  } catch {
    prev = null;
  }
  const now = nowISO();
  const meta = { sha256: sha, url: prev?.url ?? url, final_url: finalUrl && finalUrl !== url ? finalUrl : prev?.final_url ?? null, urls: [...new Set([...(prev?.urls ?? []), url, ...(finalUrl ? [finalUrl] : [])])], mime: mime || (kind === 'pdf' ? 'application/pdf' : 'text/html'), kind, bytes: buffer.length, pages, title, text_sha256: textSha, fetched_at: now, first_fetched_at: prev?.first_fetched_at ?? now, origin: 'server', core_version: core.CORE_VERSION };
  await put(sp.meta, Buffer.from(JSON.stringify(meta), 'utf8'));
  return { ...meta, raw_path: sp.raw, text_path: kind === 'pdf' ? sp.raw : sp.text };
}

const settingsData = (data) => data.settings.find((r) => r.id === 1)?.data ?? { ...CONTRACT_SETTINGS };

// ---- v5 mirror helpers (ARCHITECTURE.md v5 addendum) ----

/** Mirror of the content_history trigger: one row per insert and per status change. */
function recordHistory(data, item, kind) {
  insertRow(data, 'content_history', {
    content_item_id: item.id, version: item.version ?? 1, status: item.status, body: clone(item.body ?? {}),
    changed_by: kind === 'session' ? 'engine' : kind === 'publisher' ? 'publisher' : 'dry-run',
  });
}

const LESSON_FIELDS = ['rule', 'evidence', 'source_item_ids', 'confidence', 'scope', 'status', 'run_id'];
const PROPOSAL_FIELDS = ['file', 'section', 'before', 'after', 'rationale', 'lesson_ids'];
const METRIC_NAMES = ['first_pass_approval_rate', 'revision_rounds_avg', 'qa_failures', 'magnific_credits_per_blog', 'storage_used_mb',
  'storage_pct', 'blogs_published', 'gsc_clicks_30d', 'gsc_impressions_30d', 'linkedin_engagement_30d'];

function uuidList(v, name, max = 50) {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > max) bad(`${name} must be an array of at most ${max} uuids`);
  return [...new Set(v.map((x, i) => uuid(x, `${name}[${i}]`)))];
}
function text(v, name, { min = 0, max = 4000 } = {}) {
  if (typeof v !== 'string') bad(`${name} must be a string`);
  if (v.trim().length < min) bad(`${name} is required`);
  if (v.length > max) bad(`${name} is longer than ${max} characters`);
  return v;
}
/**
 * Lesson fields from an engine session (v5.1 D1): rule and evidence pass the protected-text check, status is only
 * ever 'candidate' (or 'retired' to withdraw a candidate) and confidence is clamped to at most 0.49. Only the owner
 * confirms a lesson ('active') in the dashboard (DRY_RUN: decide_lesson).
 */
function lessonFields(row, { insert }) {
  if (row.rule !== undefined || insert) row.rule = text(row.rule, 'rule', { min: 1, max: 1000 }).trim();
  if (row.evidence !== undefined) row.evidence = text(row.evidence, 'evidence', { max: 4000 });
  const hits = [...cfg.protectedWords(row.rule), ...cfg.protectedWords(row.evidence)];
  if (hits.length) bad(`protected rule: a lesson may not be about ${[...new Set(hits)].join(', ')} (owner-only rules)`);
  if (row.source_item_ids !== undefined) row.source_item_ids = uuidList(row.source_item_ids, 'source_item_ids');
  if (row.confidence !== undefined) {
    const c = Number(row.confidence);
    if (typeof row.confidence !== 'number' || !Number.isFinite(c) || c < 0 || c > 1) bad('confidence must be a number from 0 to 1');
    row.confidence = Math.min(cfg.CANDIDATE_MAX_CONFIDENCE, Math.round(c * 100) / 100);
  }
  if (row.scope !== undefined) oneOf(row.scope, cfg.LESSON_SCOPES, 'scope');
  if (row.status !== undefined) {
    oneOf(row.status, cfg.LESSON_STATUSES, 'status');
    if (row.status === 'active') row.status = 'candidate'; // only the owner confirms a lesson
    if (insert && row.status === 'retired') bad('a new lesson cannot be retired');
  }
  if (row.run_id !== undefined) row.run_id = optUuid(row.run_id, 'run_id');
  return row;
}
function proposalFields(row) {
  const file = cfg.proposalFile(row.file);
  if (!file) bad(`file must be one of: ${cfg.PROPOSAL_FILES.join(', ')}`);
  row.file = file;
  row.section = row.section === undefined ? '' : text(row.section, 'section', { max: 200 });
  row.before = text(row.before, 'before', { min: 1, max: 20000 });
  row.after = text(row.after, 'after', { max: 20000 });
  if (row.after === row.before) bad('insert_proposal: before and after are the same');
  row.rationale = text(row.rationale ?? '', 'rationale', { max: 4000 });
  row.lesson_ids = uuidList(row.lesson_ids ?? [], 'lesson_ids') ?? [];
  const hits = [...cfg.protectedWords(row.before), ...cfg.protectedWords(row.after)];
  if (hits.length) bad(`protected rule: a playbook proposal may not touch text about ${[...new Set(hits)].join(', ')} (owner-only rules)`);
  return row;
}
/**
 * Location guard (v5.1 D2). The server reads the file from GitHub main; the mirror reads it from REPO_ROOT. A file it
 * cannot read is refused (fail closed).
 */
async function proposalLocation(row) {
  const file = path.join(cfg.config.repoRoot, 'marketing', row.file);
  const current = await fs.readFile(file, 'utf8').catch(() => null);
  const why = cfg.proposalLocationProblem(current, row.before, { file: row.file, after: row.after });
  if (why) bad(`insert_proposal refused: ${why} (${row.file})`);
}
function metricOk(name, m) {
  if (!isObj(m)) bad(`metrics.${name} must be an object {value, unit, kind, note}`);
  const extra = Object.keys(m).filter((x) => !['value', 'unit', 'kind', 'note'].includes(x));
  if (extra.length) bad(`metrics.${name}: field(s) not allowed: ${extra.join(', ')}`);
  if (String(m.unit ?? '').length > 20) bad(`metrics.${name}.unit must be at most 20 characters`);
  if (String(m.note ?? '').length > 500) bad(`metrics.${name}.note must be at most 500 characters`);
  if (m.value !== null && !(typeof m.value === 'number' && Number.isFinite(m.value))) bad(`metrics.${name}.value must be a number or null`);
  oneOf(m.kind, ['measured', 'estimate', 'not connected', 'not measured'], `metrics.${name}.kind`);
  // v5.1 D9: a missing number is null and labelled 'not connected' / 'not measured', never 'measured'
  if ((m.value === null) !== ['not connected', 'not measured'].includes(m.kind)) bad(`metrics.${name}: a null value needs kind "not connected" or "not measured" (and only a null value may have them)`);
  if (typeof (m.unit ?? '') !== 'string' || typeof (m.note ?? '') !== 'string') bad(`metrics.${name}: unit and note must be strings`);
  return { value: m.value, unit: m.unit ?? '', kind: m.kind, note: m.note ?? '' };
}

/** Every stored file under storageRoot as [{path, bytes, mtime}] (paths with forward slashes). */
async function listStoredFiles(prefix = '') {
  const root = storageRoot();
  const entries = await fs.readdir(path.join(root, prefix), { recursive: true, withFileTypes: true }).catch(() => []);
  const out = [];
  for (const e of entries) {
    if (!e.isFile()) continue;
    const full = path.join(e.parentPath ?? e.path, e.name);
    const st = await fs.stat(full).catch(() => null);
    if (st) out.push({ path: path.relative(root, full).split(path.sep).join('/'), bytes: st.size, mtime: st.mtime.toISOString() });
  }
  return out;
}
const prefixOf = (p) => (/^items\/[^/]+\/src\//.test(p) ? 'items_src' : p.startsWith('items/') ? 'items_versions'
  : p.startsWith('sources/') ? 'sources' : p.startsWith('library/') ? 'library' : p.startsWith('code/') ? 'code' : 'other');

const localActions = {
  get_settings: (p, k, data) => settingsData(data),

  context(p, k, data) {
    const weeks = int(p.weeks, 'weeks', { min: 1, max: 104, dflt: 8 });
    const since = addDaysYmd(weekStartIST(), -7 * weeks);
    const keys = ['id', 'title', 'primary_keyword', 'secondary_keywords', 'category', 'week_start', 'planned_publish_date', 'status'];
    const recent = data.topics
      .filter((t) => String(t.week_start) >= since)
      .sort((a, b) => String(b.week_start).localeCompare(String(a.week_start)) || a.priority - b.priority)
      .map((t) => Object.fromEntries(keys.map((x) => [x, t[x] ?? null])));
    const jobs = data.jobs.filter((j) => ['queued', 'running'].includes(j.status)).sort(byCreated(true));
    const revisions = data.content_items
      .filter((i) => i.status === 'changes_requested')
      .sort((a, b) => String(a.updated_at).localeCompare(String(b.updated_at)))
      .map((i) => ({ ...i, assets: sortAssets(data.assets.filter((a) => a.content_item_id === i.id)) }));
    // v5 D: what the run learned (active lessons, highest confidence first, max 25) and owner-approved playbook updates
    // v5.1 D1: `lessons` are owner-confirmed (status active); candidates are the sessions' suggestions, never rules.
    const byConf = (a, b) => b.confidence - a.confidence || String(b.updated_at).localeCompare(String(a.updated_at));
    const lessons = data.lessons.filter((l) => l.status === 'active').sort(byConf).slice(0, 25);
    const candidateLessons = data.lessons.filter((l) => l.status === 'candidate').sort(byConf).slice(0, 25);
    const approvedProposals = data.playbook_proposals.filter((x) => x.status === 'approved').sort(byCreated(true));
    return { settings: settingsData(data), recent_topics: recent, pending_jobs: jobs, revisions, since, week_start: weekStartIST(), lessons, candidate_lessons: candidateLessons, approved_proposals: approvedProposals };
  },

  create_run(p, k, data) {
    const kind = oneOf(p.kind, ENUMS.runKind, 'kind');
    if (k === 'publisher' && kind !== 'publish') fail(403, "publisher tokens may only create 'publish' runs");
    return insertRow(data, 'runs', { kind, status: 'running' });
  },

  finish_run(p, k, data) {
    const id = uuid(p.id);
    const status = oneOf(p.status ?? 'succeeded', ENUMS.runFinish, 'status');
    const row = findRow(data, 'runs', id) || fail(404, `run ${id} not found`);
    if (k !== 'any' && (k === 'publisher') !== (row.kind === 'publish')) fail(403, `${k} tokens may not finish ${row.kind} runs`);
    if (row.status !== 'running') fail(409, `run ${id} is already ${row.status}`);
    const patch = { status, finished_at: status === 'running' ? null : nowISO() };
    if (p.error !== undefined) patch.error = p.error === null ? null : truncateTail(p.error, 8000);
    if (p.log !== undefined) patch.log = truncateTail(p.log, 1_000_000);
    if (p.usage !== undefined && p.usage !== null) patch.usage = isObj(p.usage) ? p.usage : { value: p.usage };
    return Object.assign(row, patch);
  },

  insert_brief(p, k, data) {
    const row = pick(p, FIELDS.brief, 'insert_brief');
    if (typeof row.summary !== 'string' || !row.summary.trim()) bad('insert_brief: summary is required');
    for (const x of ['trends', 'pain_points', 'competitor_notes', 'opportunities', 'sources']) if (row[x] !== undefined && !Array.isArray(row[x])) bad(`insert_brief: ${x} must be an array`);
    if (row.run_id !== undefined) row.run_id = optUuid(row.run_id, 'run_id');
    requireFk(data, 'runs', row.run_id, 'run_id');
    row.week_start = ymdOk(row.week_start ?? weekStartIST(), 'week_start');
    return insertRow(data, 'research_briefs', row);
  },

  get_brief: (p, k, data) => findRow(data, 'research_briefs', uuid(p.id)) || fail(404, `brief ${p.id} not found`),

  insert_topics(p, k, data) {
    if (!Array.isArray(p.topics) || !p.topics.length) bad('insert_topics: topics must be a non-empty array');
    if (p.topics.length > 30) bad('insert_topics: at most 30 topics per call');
    const rows = p.topics.map((t, i) => {
      const row = pick(obj(t, `topics[${i}]`), FIELDS.topic, `insert_topics[${i}]`);
      if (typeof row.title !== 'string' || !row.title.trim()) bad(`insert_topics[${i}]: title is required`);
      if (row.brief_id !== undefined) row.brief_id = optUuid(row.brief_id, 'brief_id');
      requireFk(data, 'research_briefs', row.brief_id, 'brief_id');
      if (row.status !== undefined) oneOf(row.status, ENUMS.topicStatus, `topics[${i}].status`);
      if (row.secondary_keywords !== undefined && !Array.isArray(row.secondary_keywords)) bad(`topics[${i}].secondary_keywords must be an array`);
      row.week_start = ymdOk(row.week_start ?? weekStartIST(), 'week_start');
      ymdOk(row.planned_publish_date, 'planned_publish_date');
      return row;
    });
    return rows.map((r) => insertRow(data, 'topics', r));
  },

  update_topic(p, k, data) {
    const id = uuid(p.id);
    const patch = nonEmpty(pick(obj(p.patch, 'patch'), FIELDS.topic, 'update_topic'), 'update_topic');
    if (patch.status !== undefined) oneOf(patch.status, ENUMS.topicStatus, 'status');
    if (patch.brief_id !== undefined) patch.brief_id = optUuid(patch.brief_id, 'brief_id');
    ymdOk(patch.planned_publish_date, 'planned_publish_date');
    ymdOk(patch.week_start, 'week_start');
    const row = findRow(data, 'topics', id) || fail(404, `topic ${id} not found`);
    return Object.assign(row, patch);
  },

  get_topic: (p, k, data) => findRow(data, 'topics', uuid(p.id)) || fail(404, `topic ${p.id} not found`),

  list_topics(p, k, data) {
    const limit = int(p.limit, 'limit', { min: 1, max: 500, dflt: 100 });
    const status = inList(p.status, ENUMS.topicStatus, 'status');
    const brief = p.brief_id !== undefined ? uuid(p.brief_id, 'brief_id') : undefined;
    return data.topics
      .filter((t) => (!status || status.includes(t.status)) && (brief === undefined || t.brief_id === brief)
        && (p.week_start === undefined || t.week_start === String(p.week_start)) && (p.since === undefined || String(t.week_start) >= String(p.since)))
      .sort((a, b) => String(b.week_start).localeCompare(String(a.week_start)) || a.priority - b.priority)
      .slice(0, limit);
  },

  async insert_item(p, kind, data) {
    const row = pick(p, FIELDS.itemInsert, 'insert_item');
    oneOf(row.type, ENUMS.itemType, 'type');
    if (row.status !== undefined) oneOf(row.status, kind === 'any' ? ENUMS.itemStatus : SESSION_ITEM_STATUSES, 'status');
    if (row.body !== undefined && !isObj(row.body)) bad('insert_item: body must be an object');
    if (row.topic_id !== undefined) row.topic_id = optUuid(row.topic_id, 'topic_id');
    if (row.parent_id !== undefined) row.parent_id = optUuid(row.parent_id, 'parent_id');
    requireFk(data, 'topics', row.topic_id, 'topic_id');
    requireFk(data, 'content_items', row.parent_id, 'parent_id');
    await gateItemWrite(data, kind, null, row, { insert: true });
    if (isObj(row.body)) row.body = jsonbOrdered(row.body);
    const inserted = insertRow(data, 'content_items', row);
    recordHistory(data, inserted, kind);
    return inserted;
  },

  async update_item(p, kind, data) {
    const id = uuid(p.id);
    const allowed = kind === 'publisher' ? FIELDS.itemPatchPublisher : kind === 'session' ? FIELDS.itemPatchSession
      : [...new Set([...FIELDS.itemPatchSession, ...FIELDS.itemPatchPublisher, 'approved_at', 'approved_by'])];
    const patch = nonEmpty(pick(obj(p.patch, 'patch'), allowed, `update_item (${kind} token)`), 'update_item');
    if (patch.status !== undefined) {
      oneOf(patch.status, kind === 'publisher' ? PUBLISHER_ITEM_STATUSES : kind === 'session' ? SESSION_ITEM_STATUSES : ENUMS.itemStatus, `status (${kind} token)`);
    }
    if (patch.body !== undefined && !isObj(patch.body)) bad('update_item: body must be an object');
    if (patch.version !== undefined && (!Number.isInteger(patch.version) || patch.version < 1)) bad('version must be a positive integer');
    const row = findRow(data, 'content_items', id) || fail(404, `item ${id} not found`);
    if (kind === 'session' && LOCKED_FOR_SESSION.includes(row.status)) fail(409, `item ${id} is ${row.status}; session tokens cannot modify approved or published items`);
    if (kind === 'publisher' && !LOCKED_FOR_SESSION.includes(row.status)) fail(409, `item ${id} is ${row.status}; publisher tokens may only update approved or published items`);
    // conditional write (sweep): only while the item is still in the expected status
    if (p.expect_status !== undefined && row.status !== p.expect_status) fail(409, `item ${id} is ${row.status}, not ${p.expect_status}; it changed meanwhile`);
    await gateItemWrite(data, kind, row, patch);
    if (isObj(patch.body)) patch.body = jsonbOrdered(patch.body);
    const statusChanged = patch.status !== undefined && patch.status !== row.status;
    Object.assign(row, patch, { updated_at: nowISO() });
    if (statusChanged) recordHistory(data, row, kind);
    return row;
  },

  get_item(p, k, data) {
    const id = uuid(p.id);
    const row = findRow(data, 'content_items', id) || fail(404, `item ${id} not found`);
    return { ...row, assets: sortAssets(data.assets.filter((a) => a.content_item_id === id)) };
  },

  list_items(p, k, data) {
    const limit = int(p.limit, 'limit', { min: 1, max: 500, dflt: 100 });
    const status = inList(p.status, ENUMS.itemStatus, 'status');
    const type = inList(p.type, ENUMS.itemType, 'type');
    const topic = p.topic_id === undefined ? undefined : p.topic_id === null ? null : uuid(p.topic_id, 'topic_id');
    const parent = p.parent_id === undefined ? undefined : p.parent_id === null ? null : uuid(p.parent_id, 'parent_id');
    return data.content_items
      .filter((i) => (!status || status.includes(i.status)) && (!type || type.includes(i.type))
        && (topic === undefined || i.topic_id === topic) && (parent === undefined || i.parent_id === parent))
      .sort(byCreated(false))
      .slice(0, limit);
  },

  insert_asset(p, k, data) {
    const row = pick(p, FIELDS.asset, 'insert_asset');
    row.content_item_id = uuid(row.content_item_id, 'content_item_id');
    assertItemWritable(data, row.content_item_id, 'insert_asset', k);
    const sp = storagePathOf(row.storage_path);
    if (sp.split('/')[1].toLowerCase() !== row.content_item_id) bad('insert_asset: storage_path must be under items/<content_item_id>/');
    row.storage_path = sp;
    oneOf(row.kind, ENUMS.assetKind, 'kind');
    if (typeof row.mime !== 'string' || !row.mime) bad('insert_asset: mime is required');
    if (row.meta !== undefined && !isObj(row.meta)) bad('insert_asset: meta must be an object');
    requireFk(data, 'content_items', row.content_item_id, 'content_item_id');
    return insertRow(data, 'assets', row);
  },

  list_assets(p, k, data) {
    const id = uuid(p.content_item_id, 'content_item_id');
    return sortAssets(data.assets.filter((a) => a.content_item_id === id));
  },

  delete_assets(p, k, data) {
    const id = uuid(p.content_item_id, 'content_item_id');
    assertItemWritable(data, id, 'delete_assets', k);
    let ids = null;
    if (p.ids !== undefined) {
      if (!Array.isArray(p.ids) || p.ids.length > 500) bad('delete_assets: ids must be an array (max 500)');
      ids = new Set(p.ids.map((x, i) => uuid(x, `ids[${i}]`)));
    }
    const hit = (a) => a.content_item_id === id && (!ids || ids.has(a.id));
    const n = data.assets.filter(hit).length;
    data.assets = data.assets.filter((a) => !hit(a));
    return { deleted: n };
  },

  sign_upload(p, k, data) {
    const sp = storagePathOf(p.path);
    assertItemWritable(data, sp.split('/')[1].toLowerCase(), 'sign_upload', k);
    return { signedUrl: pathToFileURL(path.join(storageRoot(), sp)).href, token: 'dry-run', path: sp };
  },

  async sign_download(p) {
    const sp = storagePathOf(p.path, { library: true });
    const expiresIn = int(p.expiresIn, 'expiresIn', { min: 10, max: 7 * 24 * 3600, dflt: 600 });
    const file = path.join(storageRoot(), sp);
    if (!(await fs.stat(file).catch(() => null))?.isFile()) fail(404, `sign_download: Object not found (${sp})`);
    return { signedUrl: pathToFileURL(file).href, path: sp, expiresIn };
  },

  async delete_files(p, k, data) {
    const id = uuid(p.content_item_id, 'content_item_id');
    const item = findRow(data, 'content_items', id);
    if (item && LOCKED_FOR_SESSION.includes(item.status) && k !== 'any') fail(409, `item ${id} is ${item.status}; its files are kept`);
    const prefix = `items/${id}/`;
    let paths;
    if (p.paths !== undefined) {
      if (!Array.isArray(p.paths) || p.paths.length > 500) bad('paths must be an array (max 500)');
      paths = p.paths.map(storagePathOf);
      if (paths.some((x) => !x.toLowerCase().startsWith(prefix))) bad(`every path must be under ${prefix}`);
    } else {
      const dir = path.join(storageRoot(), 'items', id);
      const entries = await fs.readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
      paths = entries.filter((e) => e.isFile()).map((e) => path.relative(storageRoot(), path.join(e.parentPath ?? e.path, e.name)).split(path.sep).join('/'));
    }
    const deleted = [];
    for (const sp of paths) {
      try {
        await fs.unlink(path.join(storageRoot(), sp));
        deleted.push(sp);
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
    }
    return { deleted };
  },

  claim_jobs(p, kind, data) {
    const limit = int(p.limit, 'limit', { min: 1, max: 50, dflt: 5 });
    const own = ownJobKinds(kind);
    const kinds = inList(p.kinds, ENUMS.jobKind, 'kinds') ?? (kind === 'any' ? SESSION_JOB_KINDS : own);
    if (kinds.some((x) => !own.includes(x))) fail(403, `${kind} tokens may only claim ${own.join(', ')} jobs`);
    const now = Date.now();
    const stale = (j) => j.status === 'running' && j.started_at && Date.parse(j.started_at) < now - (JOB_LEASE_MIN[j.kind] ?? 60) * 60_000;
    const claimed = data.jobs.filter((j) => kinds.includes(j.kind) && (j.status === 'queued' || stale(j))).sort(byCreated(true)).slice(0, limit);
    for (const j of claimed) {
      const reclaimed = j.status === 'running';
      Object.assign(j, { status: 'running', started_at: nowISO(), finished_at: null, error: reclaimed ? `re-claimed: the previous worker did not finish within ${JOB_LEASE_MIN[j.kind] ?? 60} min` : null });
    }
    return claimed;
  },

  list_jobs(p, kind, data) {
    const limit = int(p.limit, 'limit', { min: 1, max: 200, dflt: 50 });
    const kinds = inList(p.kind ?? p.kinds, ENUMS.jobKind, 'kind');
    const statuses = inList(p.status, ENUMS.jobStatus, 'status');
    if (kind === 'publisher' && (!kinds || kinds.some((x) => x !== 'publish_now'))) fail(403, "publisher tokens may only list publish_now jobs (pass kind: 'publish_now')");
    return data.jobs.filter((j) => (!kinds || kinds.includes(j.kind)) && (!statuses || statuses.includes(j.status))).sort(byCreated(true)).slice(0, limit);
  },

  finish_job(p, k, data) {
    const id = uuid(p.id);
    const status = oneOf(p.status ?? 'done', ENUMS.jobFinish, 'status');
    const row = findRow(data, 'jobs', id) || fail(404, `job ${id} not found`);
    if (!ownJobKinds(k).includes(row.kind)) fail(403, `${k} tokens may not finish ${row.kind} jobs`);
    if (row.status !== 'running') fail(409, `job ${id} is ${row.status}, not running; claim it first`);
    const error = p.error == null ? null : truncateTail(p.error, 8000);
    return Object.assign(row, status === 'queued' ? { status, started_at: null, finished_at: null, error } : { status, finished_at: nowISO(), error });
  },

  /** Read-only run lookup (sessions): {ids?, status?, kind?, limit?}. Used by the generating clean-up. */
  list_runs(p, k, data) {
    if (k === 'publisher') fail(403, 'publisher tokens may not call list_runs');
    const limit = int(p.limit, 'limit', { min: 1, max: 200, dflt: 50 });
    const ids = p.ids === undefined ? undefined : Array.isArray(p.ids) ? p.ids.map((x, i) => uuid(x, `ids[${i}]`)) : bad('ids must be an array');
    const status = inList(p.status, RUN_STATUSES, 'status');
    const kinds = inList(p.kind, ENUMS.runKind, 'kind');
    return data.runs
      .filter((r) => (!ids || ids.includes(r.id)) && (!status || status.includes(r.status)) && (!kinds || kinds.includes(r.kind)))
      .sort(byCreated(false)).slice(0, limit)
      .map((r) => ({ id: r.id, kind: r.kind, status: r.status, started_at: r.started_at, finished_at: r.finished_at }));
  },

  // ---- social posts (LINKEDIN.md 2.5) ----
  async insert_social_post(p, k, data) {
    if (k === 'publisher') fail(403, 'publisher tokens may not call insert_social_post');
    const row = pick(p, SOCIAL.insert, 'insert_social_post');
    row.blog_item_id = uuid(row.blog_item_id, 'blog_item_id');
    const blog = findRow(data, 'content_items', row.blog_item_id);
    if (!blog) fail(404, `blog ${row.blog_item_id} not found`);
    if (blog.type !== 'blog') bad(`item ${row.blog_item_id} is a ${blog.type}, not a blog`);
    oneOf(row.format, SOCIAL.formats, 'format');
    if (row.recommended_format != null) oneOf(row.recommended_format, SOCIAL.formats, 'recommended_format');
    row.status = row.status === undefined ? 'pending_review' : oneOf(row.status, ['draft', 'pending_review'], 'status (session token)');
    socialTextChecks(row);
    if (data.social_posts.some((r) => r.blog_item_id === row.blog_item_id && r.platform === 'linkedin' && r.status !== 'cancelled')) {
      fail(409, `insert_social_post: duplicate key value violates unique constraint "social_posts_one_per_blog" (blog ${row.blog_item_id} already has an active LinkedIn post; update it instead)`);
    }
    const derived = newestChild(data, row.blog_item_id, row.format);
    if (row.source_item_id !== undefined && row.source_item_id !== null && uuid(row.source_item_id, 'source_item_id') !== derived) {
      fail(409, `source_item_id ${row.source_item_id} is not the newest ${row.format} of this blog (${derived ?? 'none'})`);
    }
    row.source_item_id = derived;
    row.needs_voiceover = needsVoiceover(data, row);
    await gateSocial(data, row);
    return insertRow(data, 'social_posts', row);
  },

  async update_social_post(p, k, data) {
    if (k === 'publisher') fail(403, 'publisher tokens may not call update_social_post');
    const id = uuid(p.id);
    const patch = nonEmpty(pick(obj(p.patch, 'patch'), SOCIAL.patch, 'update_social_post'), 'update_social_post');
    const row = findRow(data, 'social_posts', id) || fail(404, `social post ${id} not found`);
    if (SOCIAL.locked.includes(row.status)) fail(409, `social post ${id} is ${row.status}; a session can no longer change it`);
    if (row.post_urn) fail(409, `social post ${id} is already on LinkedIn; a session can no longer change it`);
    if (patch.status !== undefined) {
      oneOf(patch.status, ['draft', 'pending_review'], 'status (session token)');
      if (patch.status !== row.status && !(row.status === 'draft' && patch.status === 'pending_review')) fail(409, `status may only go from draft to pending_review (it is ${row.status})`);
    }
    if (patch.format !== undefined) oneOf(patch.format, SOCIAL.formats, 'format');
    if (patch.recommended_format != null) oneOf(patch.recommended_format, SOCIAL.formats, 'recommended_format');
    socialTextChecks(patch);
    if (patch.format !== undefined && patch.format !== row.format) Object.assign(patch, { source_item_id: newestChild(data, row.blog_item_id, patch.format), media_urn: null, media_status: null });
    patch.needs_voiceover = needsVoiceover(data, { ...row, ...patch });
    await gateSocial(data, { ...row, ...patch });
    return Object.assign(row, patch, { updated_at: nowISO() });
  },

  get_social_post(p, k, data) {
    if (k === 'publisher') fail(403, 'only session tokens may call get_social_post');
    return findRow(data, 'social_posts', uuid(p.id)) || fail(404, `social post ${p.id} not found`);
  },

  list_social_posts(p, k, data) {
    if (k === 'publisher') fail(403, 'only session tokens may call list_social_posts');
    const limit = int(p.limit, 'limit', { min: 1, max: 200, dflt: 50 });
    const blog = p.blog_item_id === undefined ? undefined : uuid(p.blog_item_id, 'blog_item_id');
    const status = inList(p.status, SOCIAL.statuses, 'status');
    return data.social_posts.filter((r) => (blog === undefined || r.blog_item_id === blog) && (!status || status.includes(r.status))).sort(byCreated(false)).slice(0, limit);
  },

  /** The server fetches a source itself (sessions only); the sha256-bound copy is what the claims check reads. */
  async fetch_source(p, k) {
    if (k === 'publisher') fail(403, 'only session tokens may call fetch_source');
    const url = core.checkSourceUrl(p.url);
    if (url.error) bad(url.error);
    const res = await httpRequest(url.href, { method: 'GET', timeoutMs: 120_000, maxRedirects: 8, headers: { 'user-agent': core.SOURCE_UA, accept: 'text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8', 'accept-language': 'en-IN,en;q=0.9' } });
    if (res.status !== 200) fail(502, `fetch_source: ${url.href} answered HTTP ${res.status}`);
    if (!res.body?.length) fail(502, `fetch_source: ${url.href} sent an empty response`);
    if (res.body.length > core.SOURCE_MAX_BYTES) fail(413, 'fetch_source: the source is larger than 30 MB');
    const h = res.headers?.['content-type'] ?? '';
    const mime = String(Array.isArray(h) ? h[0] : h).split(';')[0].trim().toLowerCase();
    return storeSource({ url: url.href, finalUrl: res.url, buffer: res.body, mime });
  },

  /** Read-only: the server's claims check on a blog body, without saving. */
  async verify_blog(p, k) {
    if (k === 'publisher') fail(403, 'only session tokens may call verify_blog');
    const body = obj(p.body, 'body');
    const r = await core.serverVerifyBlog(core.withoutStamp(body), { lexer: await markedLexer(), hash: sha256Hex, getSource: localSourceLoader() });
    if (!r.passed) return { passed: false, messages: r.messages, warnings: r.warnings ?? [] };
    return { passed: true, messages: [], warnings: r.warnings ?? [], stats: r.body.claims_check.stats, server: r.body.claims_check.server };
  },

  /** The live function loads its pinned claims rules from storage; the DRY_RUN mirror imports them directly. */
  async install_core(p) {
    const sha = (await import('./claims.js')).sha256(String(p.content ?? ''));
    return { installed: true, sha256: sha, core_version: core.CORE_VERSION, dry_run: true };
  },

  // ---- v5: storage lifecycle (ARCHITECTURE.md v5 C) ----

  /**
   * Deletes stored files that are no longer needed (mirror of the engine function, ARCHITECTURE.md v5 C + v5.1 D4).
   * ONE switch: every call is a dry run unless settings.data.storage_sweep_live is true; a forced dry run answers
   * {live:false, reason:"Automatic clean-up is off"}. Rules, each checked against the state NOW:
   *   failed_7d            every file of an item failed 7+ days ago that never reached pending_review, approved or
   *                        published (no approved_at, no such content_history row)
   *   published_cover_copy a published blog's cover copies only (its blog_cover asset paths and v<n>/cover.* files)
   *   src_after_final      items/<id>/src/ once the item is approved, published or rejected
   *   superseded_version   keep v<N> and v<N-1>; older version folders go
   * Every rule skips: any path a blog body or a social_post mentions, any path an asset row of an item that is not
   * finished uses (src/ and version rules: any asset row at all), anything in a sources folder inside an item folder,
   * items in awaiting_voiceover or generating, and everything outside items/ (sources/, code/, library/).
   */
  async storage_sweep(p, k, data) {
    if (k === 'publisher') fail(403, 'publisher tokens may not call storage_sweep');
    const live = settingsData(data).storage_sweep_live === true;
    const dryRun = !live || p.dry_run === true;
    // Path characters only, ending on a name character: "(items/<id>/v1/a.png)", "a.png," and "?token=" never stick.
    const ITEM_PATH = /items\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9._\/-]*[A-Za-z0-9_-]/gi;
    const mentioned = new Set();
    const mention = (v) => { for (const m of JSON.stringify(v ?? null).match(ITEM_PATH) ?? []) mentioned.add(m.replace(/^items\/([^/]+)/, (x, id) => `items/${id.toLowerCase()}`)); };
    for (const i of data.content_items) if (i.type === 'blog') mention(i.body);
    for (const sp of data.social_posts) mention(sp);
    const FINISHED = ['approved', 'published', 'rejected', 'failed'];
    const itemOf = new Map(data.content_items.map((i) => [i.id, i]));
    const assetRefs = new Map(); // path -> Set(item ids)
    for (const a of data.assets) {
      if (!assetRefs.has(a.storage_path)) assetRefs.set(a.storage_path, new Set());
      assetRefs.get(a.storage_path).add(a.content_item_id);
    }
    const usedByAnyAsset = (f) => assetRefs.has(f);
    const usedByOtherRow = (f, item) => [...(assetRefs.get(f) ?? [])].some((id) => id !== item.id || !FINISHED.includes(itemOf.get(id)?.status));
    const reached = new Set(data.content_history.filter((h) => ['pending_review', 'approved', 'published'].includes(h.status)).map((h) => h.content_item_id));
    const files = await listStoredFiles('items');
    const plan = new Map(); // path -> {reason, item, bytes}
    const add = (f, reason, item) => { if (!plan.has(f.path)) plan.set(f.path, { reason, item, bytes: f.bytes }); };
    const weekAgo = Date.now() - 7 * 24 * 3600e3;
    for (const f of files) {
      const parts = f.path.split('/');
      const item = UUID.test(parts[1] ?? '') ? findRow(data, 'content_items', parts[1].toLowerCase()) : null;
      if (!item) continue; // unknown folders are left alone
      if (['awaiting_voiceover', 'generating'].includes(item.status)) continue;
      if (mentioned.has(f.path) || parts.includes('sources')) continue;
      // same order as the engine function: failed_7d, published_cover_copy, src_after_final, superseded_version
      if (item.status === 'failed') {
        const neverReviewed = !item.approved_at && !item.published_at && !reached.has(item.id);
        if (neverReviewed && Date.parse(item.updated_at) < weekAgo && !usedByOtherRow(f.path, item)) add(f, 'failed_7d', item);
        continue;
      }
      if (item.type === 'blog' && item.status === 'published') {
        const coverAsset = data.assets.some((a) => a.storage_path === f.path && a.content_item_id === item.id && a.kind === 'blog_cover');
        const coverFile = /^v\d+$/.test(parts[2] ?? '') && parts.length === 4 && /^cover\.[a-z0-9]+$/i.test(parts[3]);
        if (coverAsset || coverFile) {
          if (!usedByOtherRow(f.path, item)) add(f, 'published_cover_copy', item);
          continue;
        }
        // any other file of a published blog: the src/ and version rules below (never the whole folder)
      }
      if (parts[2] === 'src') {
        if (['approved', 'published', 'rejected'].includes(item.status) && !usedByAnyAsset(f.path)) add(f, 'src_after_final', item);
        continue;
      }
      const m = /^v(\d+)$/.exec(parts[2] ?? '');
      if (m && Number(m[1]) < Number(item.version ?? 1) - 1 && !usedByAnyAsset(f.path)) add(f, 'superseded_version', item);
    }
    const groups = new Map();
    for (const [sp, x] of plan) {
      if (!dryRun) {
        try {
          await fs.unlink(path.join(storageRoot(), sp));
        } catch (err) {
          if (err.code !== 'ENOENT') throw err;
          continue;
        }
      }
      const key = `${x.item.id}|${x.reason}`;
      if (!groups.has(key)) groups.set(key, { content_item_id: x.item.id, reason: x.reason, paths: [], bytes: 0 });
      const g = groups.get(key);
      g.paths.push(sp);
      g.bytes += x.bytes;
    }
    const done = [...groups.values()];
    if (!dryRun) {
      const runId = p.run_id && UUID.test(p.run_id) ? p.run_id.toLowerCase() : null;
      for (const g of done) insertRow(data, 'storage_purges', { actor: 'sweep', ...g, run_id: runId });
    }
    const mb = (b) => Math.round((b / 1048576) * 10) / 10;
    const byReason = {};
    for (const r of ['superseded_version', 'src_after_final', 'failed_7d', 'published_cover_copy']) {
      const gs = done.filter((g) => g.reason === r);
      const bytes = gs.reduce((n, g) => n + g.bytes, 0);
      byReason[r] = { files: gs.reduce((n, g) => n + g.paths.length, 0), bytes, mb: mb(bytes) };
    }
    const total = done.reduce((n, g) => n + g.bytes, 0);
    const itemIds = new Set(files.map((f) => f.path.split('/')[1]?.toLowerCase()).filter((x) => UUID.test(x ?? '')));
    return {
      dry_run: dryRun, live, ...(live ? {} : { reason: 'Automatic clean-up is off' }), deleted: done, files: done.reduce((n, g) => n + g.paths.length, 0), bytes: total, mb: mb(total), by_reason: byReason,
      kind: 'measured', orphan_item_folders: [...itemIds].filter((x) => !findRow(data, 'content_items', x)), errors: [],
      storage: await localActions.storage_usage({}, k), checked_at: nowISO(),
    };
  },

  /**
   * Storage used, measured from the stored objects' sizes. The server sums every bucket of the project (the 1 GB quota
   * is project-wide); the mirror's local store holds every bucket it has (only `marketing`), so it counts them all too.
   */
  async storage_usage(p, k) {
    if (k === 'publisher') fail(403, 'publisher tokens may not call storage_usage');
    const byPrefix = { items_src: 0, items_versions: 0, sources: 0, library: 0, code: 0, other: 0 };
    let used = 0;
    let n = 0;
    for (const f of await listStoredFiles()) {
      byPrefix[prefixOf(f.path)] += f.bytes;
      used += f.bytes;
      n += 1;
    }
    const limit = cfg.STORAGE_LIMIT_BYTES;
    return { used_bytes: used, limit_bytes: limit, pct: Math.round((used / limit) * 1000) / 10, files: n, by_prefix: byPrefix, kind: 'measured', measured_at: nowISO() };
  },

  // ---- v5: learning loop (ARCHITECTURE.md v5 D) ----

  /** content_history rows (oldest first): {content_item_id?, since?, status?, include_body?, limit? (max 500)}. */
  list_history(p, k, data) {
    if (k === 'publisher') fail(403, 'publisher tokens may not call list_history');
    const limit = int(p.limit, 'limit', { min: 1, max: 500, dflt: 100 });
    const item = p.content_item_id === undefined ? undefined : uuid(p.content_item_id, 'content_item_id');
    if (p.since !== undefined && (typeof p.since !== 'string' || Number.isNaN(Date.parse(p.since)))) bad('since must be an ISO date or timestamp');
    const since = p.since === undefined ? undefined : Date.parse(p.since);
    const status = inList(p.status, ENUMS.itemStatus, 'status');
    return data.content_history
      .filter((h) => (item === undefined || h.content_item_id === item) && (since === undefined || Date.parse(h.created_at) >= since) && (!status || status.includes(h.status)))
      .sort(byCreated(true)).slice(0, limit)
      .map((h) => (p.include_body === false ? (({ body, ...rest }) => rest)(h) : h));
  },

  list_lessons(p, k, data) {
    if (k === 'publisher') fail(403, 'publisher tokens may not call list_lessons');
    const limit = int(p.limit, 'limit', { min: 1, max: 200, dflt: 100 });
    const status = inList(p.status, cfg.LESSON_STATUSES, 'status');
    const scope = inList(p.scope, cfg.LESSON_SCOPES, 'scope');
    return data.lessons.filter((l) => (!status || status.includes(l.status)) && (!scope || scope.includes(l.scope)))
      .sort((a, b) => b.confidence - a.confidence || String(b.created_at).localeCompare(String(a.created_at))).slice(0, limit);
  },

  list_proposals(p, k, data) {
    if (k === 'publisher') fail(403, 'publisher tokens may not call list_proposals');
    const limit = int(p.limit, 'limit', { min: 1, max: 200, dflt: 50 });
    const status = inList(p.status, ['pending', 'approved', 'rejected', 'applied'], 'status');
    return data.playbook_proposals.filter((x) => !status || status.includes(x.status)).sort(byCreated(false)).slice(0, limit);
  },

  insert_lesson(p, k, data) {
    if (k === 'publisher') fail(403, 'publisher tokens may not call insert_lesson');
    const row = lessonFields(pick(p, LESSON_FIELDS, 'insert_lesson'), { insert: true });
    return insertRow(data, 'lessons', { confidence: 0.3, ...row, status: 'candidate' });
  },

  update_lesson(p, k, data) {
    if (k === 'publisher') fail(403, 'publisher tokens may not call update_lesson');
    const id = uuid(p.id);
    const patch = nonEmpty(lessonFields(pick(obj(p.patch, 'patch'), LESSON_FIELDS.filter((f) => f !== 'run_id'), 'update_lesson'), { insert: false }), 'update_lesson');
    const row = findRow(data, 'lessons', id) || fail(404, `lesson ${id} not found`);
    if (row.status !== 'candidate') fail(409, `lesson ${id} is ${row.status}; only the owner changes a confirmed or dismissed lesson`);
    return Object.assign(row, patch, { updated_at: nowISO() });
  },

  async insert_proposal(p, k, data) {
    if (k === 'publisher') fail(403, 'publisher tokens may not call insert_proposal');
    const row = proposalFields(pick(p, PROPOSAL_FIELDS, 'insert_proposal'));
    await proposalLocation(row);
    if (data.playbook_proposals.some((x) => x.status === 'pending' && x.file === row.file && x.before === row.before)) {
      fail(409, 'insert_proposal: a pending proposal already changes this text');
    }
    const since = Date.now() - 6 * 24 * 3600e3;
    if (data.playbook_proposals.filter((x) => Date.parse(x.created_at) >= since).length >= cfg.MAX_PROPOSALS_PER_RETRO) {
      fail(409, `insert_proposal: at most ${cfg.MAX_PROPOSALS_PER_RETRO} proposals per weekly retro (6 days)`);
    }
    return insertRow(data, 'playbook_proposals', { ...row, status: 'pending' });
  },

  /**
   * v5.1 D3: the commit must change exactly the proposal's file and nothing but its before -> after replacement. The
   * server reads the commit from the GitHub API; the mirror checks it with git in REPO_ROOT (same rule as the CLI).
   */
  async mark_proposal_applied(p, k, data) {
    if (k === 'publisher') fail(403, 'publisher tokens may not call mark_proposal_applied');
    const id = uuid(p.id);
    const commit = typeof p.applied_commit === 'string' && /^[0-9a-f]{7,40}$/.test(p.applied_commit) ? p.applied_commit : bad('applied_commit must be a git commit sha');
    const row = findRow(data, 'playbook_proposals', id) || fail(404, `proposal ${id} not found`);
    if (row.status !== 'approved') fail(409, `proposal ${id} is ${row.status}; only an approved proposal can be marked applied`);
    const pb = await import('./publish/playbook.js');
    let full;
    try {
      full = await pb.verifyProposalCommit(cfg.config.repoRoot, commit, row, { requireRemote: false });
    } catch (err) {
      bad(`mark_proposal_applied refused: ${err.message}`);
    }
    return Object.assign(row, { status: 'applied', applied_at: nowISO(), applied_commit: full });
  },

  upsert_scorecard(p, k, data) {
    if (k === 'publisher') fail(403, 'publisher tokens may not call upsert_scorecard');
    const week = ymdOk(p.week_start, 'week_start') ?? bad('week_start is required');
    const metrics = {};
    for (const [name, m] of Object.entries(obj(p.metrics, 'metrics'))) {
      if (!METRIC_NAMES.includes(name)) bad(`metrics: unknown metric ${name}. Allowed: ${METRIC_NAMES.join(', ')}`);
      metrics[name] = metricOk(name, m);
    }
    const row = data.scorecards.find((r) => r.week_start === week);
    if (row) return Object.assign(row, { metrics });
    return insertRow(data, 'scorecards', { week_start: week, metrics });
  },

  /** blog_metrics rows (Search Console / LinkedIn, filled by the `metrics` function): {source?, window_days?, content_item_id?}. */
  list_blog_metrics(p, k, data) {
    if (k === 'publisher') fail(403, 'publisher tokens may not call list_blog_metrics');
    const source = inList(p.source, ['gsc', 'linkedin'], 'source');
    const win = p.window_days === undefined ? undefined : int(p.window_days, 'window_days', { min: 1, max: 365 });
    const item = p.content_item_id === undefined ? undefined : uuid(p.content_item_id, 'content_item_id');
    return data.blog_metrics.filter((r) => (!source || source.includes(r.source)) && (win === undefined || r.window_days === win)
      && (item === undefined || r.content_item_id === item));
  },

  /**
   * Search Console rows for planning (owner step 3): the 7-day query_* and page_* rows of metrics_daily (source gsc)
   * for one day, by default the newest day that has them. Read only. -> {day, metrics, rows: [{day, metric, dimension,
   * value, kind}]}; {day: null, rows: []} when the site report has stored none yet.
   */
  search_metrics(p, k, data) {
    if (k === 'publisher') fail(403, 'publisher tokens may not call search_metrics');
    if (p.day !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(p.day))) bad('day must be YYYY-MM-DD');
    const mine = data.metrics_daily.filter((r) => r.source === 'gsc' && GSC_INSIGHT_METRICS.includes(r.metric));
    const day = p.day ?? mine.map((r) => r.day).sort().at(-1) ?? null;
    const rows = day ? mine.filter((r) => r.day === day).map((r) => ({ day: r.day, metric: r.metric, dimension: r.dimension ?? '', value: r.value, kind: r.kind })) : [];
    return { day: rows.length ? day : null, metrics: [...GSC_INSIGHT_METRICS], rows };
  },

  // DRY_RUN only: metrics_daily rows as the `site` function stores them (tests). Upsert on (day, source, metric, dimension).
  seed_metrics_daily(p, k, data) {
    if (!Array.isArray(p.rows)) bad('rows must be an array');
    for (const r of p.rows) {
      const row = { day: String(r.day), source: String(r.source ?? 'gsc'), metric: String(r.metric), dimension: String(r.dimension ?? ''), value: r.value, kind: r.kind ?? 'measured' };
      const at = data.metrics_daily.findIndex((x) => x.day === row.day && x.source === row.source && x.metric === row.metric && x.dimension === row.dimension);
      if (at >= 0) data.metrics_daily.splice(at, 1);
      insertRow(data, 'metrics_daily', row);
    }
    return { rows: p.rows.length };
  },

  // DRY_RUN only: the owner's Approve / Reject in the dashboard (the live API has no such action for sessions).
  decide_proposal(p, k, data) {
    const id = uuid(p.id);
    const status = oneOf(p.status, ['approved', 'rejected'], 'status');
    const row = findRow(data, 'playbook_proposals', id) || fail(404, `proposal ${id} not found`);
    if (row.status !== 'pending') fail(409, `proposal ${id} is ${row.status}`);
    return Object.assign(row, { status, decided_at: nowISO(), decided_by: p.decided_by ?? 'owner@dry-run' });
  },

  // DRY_RUN only: the owner's Settings save (dashboard). Merges keys into settings.data, e.g. {storage_sweep_live: true}.
  dry_set_settings(p, k, data) {
    const patch = obj(p.data, 'data');
    let row = data.settings.find((r) => r.id === 1);
    if (!row) {
      row = { id: 1, data: { ...CONTRACT_SETTINGS } };
      data.settings.push(row);
    }
    row.data = { ...row.data, ...patch };
    return row.data;
  },

  // DRY_RUN only: the owner confirms ('active', a house rule at confidence 0.5+) or dismisses ('retired') a lesson.
  decide_lesson(p, k, data) {
    const id = uuid(p.id);
    const status = oneOf(p.status, ['active', 'retired'], 'status');
    const row = findRow(data, 'lessons', id) || fail(404, `lesson ${id} not found`);
    const patch = { status, updated_at: nowISO() };
    if (p.confidence !== undefined) patch.confidence = Math.min(1, Math.max(0, Number(p.confidence)));
    return Object.assign(row, patch);
  },

  // DRY_RUN only: the owner's Approve of a LinkedIn post, with the database trigger's rule (v5.1 D7): a video post
  // waiting for the reel's voiceover cannot be approved.
  decide_social_post(p, k, data) {
    const id = uuid(p.id);
    const status = oneOf(p.status, ['approved', 'publishing', 'cancelled', 'draft', 'pending_review'], 'status');
    const row = findRow(data, 'social_posts', id) || fail(404, `social post ${id} not found`);
    if (['approved', 'publishing'].includes(status) && row.format === 'video') {
      const reel = row.source_item_id ? findRow(data, 'content_items', row.source_item_id) : null;
      if (!reelHasVoiceover(reel, data)) fail(409, 'Record your voice first: this video post needs the reel with your voiceover');
    }
    return Object.assign(row, { status, ...(status === 'approved' ? { approved_at: nowISO(), approved_by: 'owner@dry-run' } : {}), updated_at: nowISO() });
  },

  // DRY_RUN only: a blog_metrics row as the `metrics` function would write it (tests).
  seed_blog_metric(p, k, data) {
    const row = { ...p, content_item_id: uuid(p.content_item_id, 'content_item_id') };
    oneOf(row.source, ['gsc', 'linkedin'], 'source');
    if (![7, 30, 90].includes(row.window_days)) bad('window_days must be 7, 30 or 90');
    const at = data.blog_metrics.findIndex((r) => r.content_item_id === row.content_item_id && r.source === row.source && r.window_days === row.window_days);
    if (at >= 0) data.blog_metrics.splice(at, 1);
    return insertRow(data, 'blog_metrics', row);
  },

  // DRY_RUN only: put a local file in the server's source store as if the server had fetched it (tests).
  async seed_source(p) {
    const url = core.checkSourceUrl(p.url);
    if (url.error) bad(url.error);
    const buffer = await fs.readFile(String(p.file));
    return storeSource({ url: url.href, finalUrl: p.final_url, buffer, mime: p.mime || '' });
  },

  // DRY_RUN only (the live API has no insert_job: the dashboard inserts jobs under RLS).
  insert_job(p, k, data) {
    const kindV = oneOf(p.kind, ENUMS.jobKind, 'kind');
    if (p.payload !== undefined && !isObj(p.payload)) bad('payload must be an object');
    return insertRow(data, 'jobs', { kind: kindV, payload: p.payload ?? {}, status: 'queued', requested_by: p.requested_by ?? 'engine' });
  },
};

async function localCall(action, payload) {
  const kind = ['session', 'publisher', 'any'].includes(env('DRY_RUN_KIND')) ? env('DRY_RUN_KIND') : 'any';
  const handler = Object.hasOwn(localActions, action) ? localActions[action] : null;
  try {
    if (!handler) bad(`unknown action "${action}"`);
    if (kind === 'publisher' && !PUBLISHER_ACTIONS.has(action)) fail(403, `publisher tokens may not call ${action}`);
    return await withDb((data) => handler(obj(clone(payload)), kind, data));
  } catch (err) {
    if (err.httpStatus) throw new EngineError(action, err.httpStatus, err.message);
    throw err;
  }
}

// =====================================================================================================================
// Low-level entry point
// =====================================================================================================================

/** Calls one edge-function action (or its DRY_RUN mirror) and returns `data`. Throws EngineError. */
export function engineCall(action, payload = {}) {
  return isDryRun() ? localCall(action, payload) : remoteCall(action, payload);
}

// =====================================================================================================================
// Client-side filtering for listItems / listTopics (keeps the old rich filter API)
// =====================================================================================================================

const OPS = ['eq', 'neq', 'lt', 'lte', 'gt', 'gte', 'in', 'is'];
const isOpObject = (v) => isObj(v) && Object.keys(v).length > 0 && Object.keys(v).every((k) => OPS.includes(k));

function toConditions(filter = {}) {
  const conds = [];
  for (const [col, v] of Object.entries(filter || {})) {
    if (v === undefined) continue;
    if (v === null) conds.push([col, 'is', null]);
    else if (Array.isArray(v)) conds.push([col, 'in', v.map(idOf)]);
    else if (isOpObject(v)) for (const [op, val] of Object.entries(v)) conds.push([col, op, Array.isArray(val) ? val.map(idOf) : idOf(val)]);
    else conds.push([col, 'eq', idOf(v)]);
  }
  return conds;
}

const ISO_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
/** Timestamps compare as instants ("...+00:00" from Postgres vs "...Z" from JS); everything else as-is. */
const comparable = (x, val) => (typeof x === 'string' && typeof val === 'string' && ISO_TS.test(x) && ISO_TS.test(val) ? [Date.parse(x), Date.parse(val)] : [x, val]);

function matches(row, conds) {
  return conds.every(([col, op, v]) => {
    const [x, val] = ['lt', 'lte', 'gt', 'gte'].includes(op) ? comparable(row[col], v) : [row[col], v];
    switch (op) {
      case 'eq': return x === val;
      case 'neq': return x !== val;
      case 'lt': return x != null && x < val;
      case 'lte': return x != null && x <= val;
      case 'gt': return x != null && x > val;
      case 'gte': return x != null && x >= val;
      case 'in': return val.includes(x);
      case 'is': return val === null ? x == null : x === val;
      default: return false;
    }
  });
}

/**
 * Splits a rich filter into the part the server understands (`server`) and conditions to apply locally.
 * `serverKeys` maps a filter column to a function(cond) => server payload fragment or undefined.
 */
function splitFilter(filter, serverKeys) {
  const server = {};
  const rest = [];
  for (const cond of toConditions(filter)) {
    const [col, op, val] = cond;
    const frag = serverKeys[col]?.(op, val);
    if (frag && !Object.keys(frag).some((k) => k in server)) Object.assign(server, frag);
    else rest.push(cond);
  }
  return { server, rest };
}

function finishList(rows, rest, { order, ascending = false, limit } = {}) {
  let out = rest.length ? rows.filter((r) => matches(r, rest)) : rows;
  if (order) {
    out = [...out].sort((a, b) => {
      const x = a[order] ?? '';
      const y = b[order] ?? '';
      const c = x < y ? -1 : x > y ? 1 : 0;
      return ascending ? c : -c;
    });
  }
  return limit ? out.slice(0, limit) : out;
}

/** The server may cut the list only when no client-side filter or re-ordering follows. */
const serverLimit = (rest, opts, serverOrder) =>
  !rest.length && opts.limit && (!opts.order || (opts.order === serverOrder && !opts.ascending)) ? Math.min(500, opts.limit) : 500;

const eqOrIn = (name) => (op, val) => (op === 'eq' ? { [name]: val } : op === 'in' ? { [name]: val } : undefined);
const eqOrNull = (name) => (op, val) => (op === 'eq' ? { [name]: val } : op === 'is' && val === null ? { [name]: null } : undefined);

// =====================================================================================================================
// Public API (contract)
// =====================================================================================================================

/** settings.data merged over the contract defaults. */
export async function getSettings() {
  const data = (await engineCall('get_settings', {})) || {};
  const merged = { ...CONTRACT_SETTINGS };
  for (const [k, v] of Object.entries(data)) if (v !== null && v !== undefined && v !== '') merged[k] = v;
  return merged;
}

/**
 * `{settings, recent_topics, pending_jobs, revisions, since, week_start}`. settings are merged over the contract
 * defaults. Accepts `context(8)` or `context({ weeks: 8 })`.
 */
export async function context(opts = {}) {
  const weeks = typeof opts === 'number' ? opts : opts?.weeks;
  const data = await engineCall('context', weeks ? { weeks } : {});
  const merged = { ...CONTRACT_SETTINGS };
  for (const [k, v] of Object.entries(data?.settings || {})) if (v !== null && v !== undefined && v !== '') merged[k] = v;
  return { ...data, settings: merged };
}

// ---- runs ----

/** Creates a runs row with status 'running'. Returns the row. */
export function createRun(kind) {
  return engineCall('create_run', { kind });
}

/** Closes a run. The process log buffer (log.js) is saved unless `log` is given. */
export function finishRun(id, { status = 'succeeded', error, usage, log } = {}) {
  const payload = { id: idOf(id), status, log: log ?? logText() };
  if (error !== undefined && error !== null) payload.error = String(error?.message || error).slice(0, 8000);
  if (usage !== undefined && usage !== null) payload.usage = usage;
  return engineCall('finish_run', payload);
}

// ---- research briefs ----

export const insertBrief = (brief) => engineCall('insert_brief', normalizeFks(brief));
export const getBrief = (id) => engineCall('get_brief', { id: idOf(id) });

// ---- topics ----

/** Inserts topic rows; returns them in the same order. */
export async function insertTopics(topics) {
  const arr = Array.isArray(topics) ? topics : topics?.topics;
  if (!arr?.length) return [];
  return engineCall('insert_topics', { topics: arr.map(normalizeFks) });
}
export const updateTopic = (id, patch) => engineCall('update_topic', { id: idOf(id), patch: normalizeFks(patch) });
export const getTopic = (id) => engineCall('get_topic', { id: idOf(id) });

const TOPIC_SERVER_KEYS = {
  status: eqOrIn('status'),
  brief_id: (op, val) => (op === 'eq' ? { brief_id: val } : undefined),
  week_start: (op, val) => (op === 'eq' ? { week_start: val } : op === 'gte' ? { since: val } : undefined),
};

/** listTopics(filter, { order, ascending, limit }) with the rich filter syntax (see listItems). */
export async function listTopics(filter = {}, opts = {}) {
  const { server, rest } = splitFilter(filter, TOPIC_SERVER_KEYS);
  const rows = await engineCall('list_topics', { ...server, limit: serverLimit(rest, opts, 'week_start') });
  return finishList(rows, rest, opts);
}

/** Topics whose week_start is within the last `weeks` weeks (newest first). */
export const listRecentTopics = (weeks = 8) => engineCall('list_topics', { since: addDaysYmd(weekStartIST(), -7 * weeks), limit: 500 });

// ---- content items ----

export const insertItem = (item) => engineCall('insert_item', normalizeFks(item));
export const updateItem = (id, patch, { expectStatus } = {}) => engineCall('update_item', { id: idOf(id), patch: normalizeFks(patch), ...(expectStatus ? { expect_status: expectStatus } : {}) });
/** Item row plus `assets` (sorted by position). */
export const getItem = (id) => engineCall('get_item', { id: idOf(id) });

const ITEM_SERVER_KEYS = { status: eqOrIn('status'), type: eqOrIn('type'), topic_id: eqOrNull('topic_id'), parent_id: eqOrNull('parent_id') };

/**
 * listItems(filter, { order, ascending, limit }).
 * Filter values: scalar => equals, array => IN, null => IS NULL, or { eq|neq|lt|lte|gt|gte|in|is: value }.
 * status / type / topic_id / parent_id are filtered by the server; anything else (e.g. scheduled_for: { lte: now })
 * is applied here. Default order: created_at descending (server order).
 */
export async function listItems(filter = {}, opts = {}) {
  const { server, rest } = splitFilter(filter, ITEM_SERVER_KEYS);
  const rows = await engineCall('list_items', { ...server, limit: serverLimit(rest, opts, 'created_at') });
  return finishList(rows, rest, opts);
}

// ---- assets ----

export const insertAsset = (asset) => engineCall('insert_asset', normalizeFks(asset));
export const listAssets = (itemId) => engineCall('list_assets', { content_item_id: idOf(itemId) });
/**
 * Deletes the asset rows of an item (files are kept; new versions use new paths): all of them, or only `ids`.
 * Refused (409) once the item is approved or published. Returns the count.
 */
export async function deleteAssets(itemId, { ids } = {}) {
  const payload = { content_item_id: idOf(itemId) };
  if (ids) payload.ids = ids.map(idOf);
  const res = await engineCall('delete_assets', payload);
  return res?.deleted ?? 0;
}

// ---- storage ----

/** `{ signedUrl, token, path }` for a PUT upload (bucket `marketing`, upsert). */
export const signUpload = (storagePath) => engineCall('sign_upload', { path: storagePath });
/** `{ signedUrl, path, expiresIn }` (default 600 s). */
export const signDownload = (storagePath, expiresIn) => engineCall('sign_download', expiresIn ? { path: storagePath, expiresIn } : { path: storagePath });

// Outer retry for transfers: engine calls inside already retry on their own, so only the PUT/GET is retried here.
const outerRetry = (e) => e.retryable === true && e.name !== 'EngineError';
const toBuffer = (b) => (Buffer.isBuffer(b) ? b : b instanceof Uint8Array ? Buffer.from(b.buffer, b.byteOffset, b.byteLength) : null);

/** Uploads a Buffer to `marketing/<storagePath>` (sign_upload, then PUT to the signed URL). Returns the path. */
export async function uploadFile(storagePath, buffer, mime = 'application/octet-stream') {
  const buf = toBuffer(buffer);
  if (!buf) throw new Error(`uploadFile(${storagePath}): expected a Buffer`);
  const timeoutMs = 60_000 + Math.ceil(buf.length / (256 * 1024)) * 1000; // >= 256 KB/s
  return withRetry(`uploadFile(${storagePath})`, async () => {
    const { signedUrl, path: p } = await signUpload(storagePath); // fresh URL per attempt
    if (signedUrl.startsWith('file:')) {
      const file = fileURLToPath(signedUrl);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, buf);
      return p;
    }
    let res;
    try {
      res = await httpRequest(signedUrl, { method: 'PUT', body: buf, timeoutMs, headers: { 'content-type': mime || 'application/octet-stream', 'x-upsert': 'true', 'cache-control': 'max-age=3600' } });
    } catch (err) {
      throw Object.assign(new Error(`upload network error: ${err.message}`, { cause: err }), { retryable: true });
    }
    if (res.status < 200 || res.status >= 300) {
      const text = res.body.toString('utf8').slice(0, 300);
      const err = new Error(`upload failed: HTTP ${res.status} ${text}`);
      err.status = res.status;
      err.retryable = RETRY_STATUS_ANY.has(res.status);
      err.retryAfterMs = retryAfter(res.headers);
      if (res.status === 413) err.message += ' (file exceeds the storage upload size limit)';
      throw err;
    }
    return p;
  }, { retries: 3, shouldRetry: outerRetry });
}

/** Returns the file at `marketing/<storagePath>` as a Buffer (sign_download, then GET). */
export async function downloadFile(storagePath) {
  return withRetry(`downloadFile(${storagePath})`, async () => {
    const { signedUrl } = await signDownload(storagePath, 900);
    if (signedUrl.startsWith('file:')) {
      try {
        return await fs.readFile(fileURLToPath(signedUrl));
      } catch (err) {
        throw new Error(`downloadFile: ${storagePath} not found in ${storageRoot()} (${err.code || err.message})`);
      }
    }
    let res;
    try {
      res = await httpRequest(signedUrl, { timeoutMs: 300_000 });
    } catch (err) {
      throw Object.assign(new Error(`download network error: ${err.message}`, { cause: err }), { retryable: true });
    }
    if (res.status !== 200) {
      const err = new Error(`download failed: HTTP ${res.status} ${res.body.toString('utf8').slice(0, 300)}`);
      err.status = res.status;
      err.retryable = RETRY_STATUS_ANY.has(res.status);
      throw err;
    }
    return res.body;
  }, { retries: 3, shouldRetry: outerRetry });
}

/**
 * Deletes stored files of an item (all under items/<id>/, or just `paths`). Refused (409) while the item is approved
 * or published. Returns the deleted paths.
 */
export async function deleteFiles(itemId, paths) {
  const res = await engineCall('delete_files', paths ? { content_item_id: idOf(itemId), paths } : { content_item_id: idOf(itemId) });
  return res?.deleted ?? [];
}

// ---- jobs ----

/**
 * Atomically moves up to `limit` queued jobs to running and returns them (oldest first).
 * claimJobs(5) / claimJobs(5, ['regenerate']) / claimJobs({ limit, kinds }).
 * Default kinds: session => run_weekly + regenerate + render_video; publisher => publish_now.
 */
export function claimJobs(limit = 5, kinds) {
  const o = isObj(limit) ? limit : { limit, kinds };
  const payload = { limit: Math.max(1, Number(o.limit) || 5) };
  if (o.kinds?.length) payload.kinds = o.kinds;
  return engineCall('claim_jobs', payload);
}

export function finishJob(id, { status = 'done', error } = {}) {
  const payload = { id: idOf(id), status };
  if (error !== undefined && error !== null) payload.error = String(error?.message || error).slice(0, 8000);
  return engineCall('finish_job', payload);
}

/** Jobs without claiming them: listJobs({ kind, status, limit }). Publisher tokens: kind 'publish_now' only. */
export function listJobs({ kind, kinds, status, limit } = {}) {
  const payload = {};
  if (kind ?? kinds) payload.kind = kind ?? kinds;
  if (status) payload.status = status;
  if (limit) payload.limit = limit;
  return engineCall('list_jobs', payload);
}

/** Queues a job. DRY_RUN only (live jobs come from the dashboard, or via SQL with the Supabase connector). */
export function insertJob(kind, payload = {}, requestedBy = 'engine') {
  if (!isDryRun()) {
    return Promise.reject(new EngineError('insert_job', 0, 'not available on the live API; the dashboard queues jobs (or insert via the Supabase connector)'));
  }
  return engineCall('insert_job', { kind, payload, requested_by: requestedBy });
}

// ---- runs (read-only) ----

/** Runs by id/status/kind (sessions). Throws EngineError 400 'unknown action' on an older engine API. */
/** v8: one row per channel (RPC channel_pack_save behind the engine function); saving the same pack again changes nothing. */
export const saveChannelPack = (pack) => engineCall('save_channel_pack', pack);
/** v8: channel posts as the owner left them, with the note on the ones sent back. */
export const listChannelPosts = (q = {}) => engineCall('list_channel_posts', q);
export const listRuns = ({ ids, status, kind, limit } = {}) => engineCall('list_runs', { ...(ids ? { ids } : {}), ...(status ? { status } : {}), ...(kind ? { kind } : {}), ...(limit ? { limit } : {}) });

// ---- social posts (LINKEDIN.md 2.5) ----

/** The engine server fetches a source and keeps it (sources/<sha256>/); returns its meta and storage paths. */
export const fetchSource = (url) => engineCall('fetch_source', { url });
/** The server's claims check on a blog body, without saving (read only). */
export const verifyBlog = (body) => engineCall('verify_blog', { body });
/** DRY_RUN only: seed the server's source store with a local file (tests). */
export const seedSource = (url, file, mime, finalUrl) => engineCall('seed_source', { url, file, mime, ...(finalUrl ? { final_url: finalUrl } : {}) });
export const insertSocialPost = (row) => engineCall('insert_social_post', normalizeFks(row));
export const updateSocialPost = (id, patch) => engineCall('update_social_post', { id: idOf(id), patch });
export const getSocialPost = (id) => engineCall('get_social_post', { id: idOf(id) });
export const listSocialPosts = ({ blog_item_id, status, limit } = {}) => engineCall('list_social_posts', { ...(blog_item_id ? { blog_item_id: idOf(blog_item_id) } : {}), ...(status ? { status } : {}), ...(limit ? { limit } : {}) });

// ---- v5: storage lifecycle and learning loop (ARCHITECTURE.md v5 addendum) ----

/**
 * Runs the storage clean-up rules now (or only lists what they would delete with `dryRun`).
 * Returns `{deleted, bytes, by_reason, dry_run}`; `deleted` entries are paths or `{path, bytes, reason}`.
 */
export const storageSweep = ({ dryRun = false, runId } = {}) => engineCall('storage_sweep', { dry_run: Boolean(dryRun), ...(runId ? { run_id: runId } : {}) });
/** `{used_bytes, limit_bytes, pct, by_prefix}` measured from the stored objects. */
export const storageUsage = () => engineCall('storage_usage', {});
/** content_history rows, oldest first: listHistory({ content_item_id, since, status, include_body, limit (max 500) }). */
export const listHistory = ({ content_item_id, since, status, include_body, limit } = {}) => engineCall('list_history', {
  ...(content_item_id ? { content_item_id: idOf(content_item_id) } : {}), ...(since ? { since } : {}), ...(status ? { status } : {}),
  ...(include_body === false ? { include_body: false } : {}), ...(limit ? { limit } : {}),
});
/** Lessons: listLessons({ status: 'active', scope, limit (max 200) }), highest confidence first. */
export const listLessons = ({ status, scope, limit } = {}) => engineCall('list_lessons', { ...(status ? { status } : {}), ...(scope ? { scope } : {}), ...(limit ? { limit } : {}) });
/** Playbook proposals, newest first: listProposals({ status, limit }). */
export const listProposals = ({ status, limit } = {}) => engineCall('list_proposals', { ...(status ? { status } : {}), ...(limit ? { limit } : {}) });
/** Inserts a lesson {rule, evidence, source_item_ids, confidence, scope, status?, run_id?}. */
export const insertLesson = (lesson) => engineCall('insert_lesson', normalizeFks(lesson));
/** Patches a lesson: rule, evidence, source_item_ids, confidence, scope, status ('active' | 'retired'). */
export const updateLesson = (id, patch) => engineCall('update_lesson', { id: idOf(id), patch });
/** Inserts a playbook proposal {file, section, before, after, rationale, lesson_ids}; it waits for the owner (pending). */
export const insertProposal = (proposal) => engineCall('insert_proposal', proposal);
/** Marks an owner-approved proposal applied in commit `commit`. */
export const markProposalApplied = (id, commit) => engineCall('mark_proposal_applied', { id: idOf(id), applied_commit: String(commit).toLowerCase() });
/** Inserts or replaces the scorecard of a week: upsertScorecard('2026-11-30', {metric: {value, unit, kind, note}}). */
export const upsertScorecard = (weekStart, metrics) => engineCall('upsert_scorecard', { week_start: weekStart, metrics });
/** blog_metrics rows (Search Console / LinkedIn); listBlogMetrics({ source, window_days, content_item_id }). */
export const listBlogMetrics = ({ source, window_days, content_item_id } = {}) => engineCall('list_blog_metrics', {
  ...(source ? { source } : {}), ...(window_days ? { window_days } : {}), ...(content_item_id ? { content_item_id: idOf(content_item_id) } : {}),
});
/** DRY_RUN only: the owner's Approve / Reject of a playbook proposal (tests). */
export function decideProposal(id, status) {
  if (!isDryRun()) return Promise.reject(new EngineError('decide_proposal', 0, 'only the owner decides, in the dashboard'));
  return engineCall('decide_proposal', { id: idOf(id), status });
}
/**
 * Search Console rows for planning (search-insights): the 7-day query and page rows of metrics_daily for `day`, by
 * default the newest day that has them. -> {day, metrics, rows}.
 */
export const searchMetrics = ({ day } = {}) => engineCall('search_metrics', day ? { day } : {});
/** DRY_RUN only: metrics_daily rows as the site report stores them (tests). */
export function seedMetricsDaily(rows) {
  if (!isDryRun()) return Promise.reject(new EngineError('seed_metrics_daily', 0, 'DRY_RUN only'));
  return engineCall('seed_metrics_daily', { rows });
}
/** DRY_RUN only: a blog_metrics row (tests). */
export function seedBlogMetric(row) {
  if (!isDryRun()) return Promise.reject(new EngineError('seed_blog_metric', 0, 'DRY_RUN only'));
  return engineCall('seed_blog_metric', normalizeFks(row));
}
/** True when an EngineError means the server does not have this action yet (older engine API). */
export const isUnknownAction = (err) => err?.name === 'EngineError' && (err.status === 400 || err.status === 404) && /unknown action/i.test(err.message);

// ---- helpers ----

/** Foreign keys passed as row objects ({ topic_id: topicRow }) become ids; undefined keys are dropped. */
function normalizeFks(row = {}) {
  const out = {};
  for (const [k, v] of Object.entries(row || {})) {
    if (v === undefined) continue;
    out[k] = k.endsWith('_id') && isObj(v) && 'id' in v ? v.id : v;
  }
  return out;
}
