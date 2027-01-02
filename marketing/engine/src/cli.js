#!/usr/bin/env node
// Dhiti marketing engine CLI (ARCHITECTURE.md "Engine CLI"). Called by the scheduled Claude Code session (which does
// the research, planning and writing itself) and by the GitHub Actions publisher. No AI API is ever called here, and
// every image/video is a licensed Magnific stock file that the session downloaded with `fetch`.
//
// Every command prints ONE JSON value to stdout; logs go to stderr. Exit codes: 0 ok, 1 error, 2 check failed
// (check-blog only; JSON is still printed). Errors print {"ok":false,"error":"..."}.
//
// Env: ENGINE_TOKEN (unless DRY_RUN), ENGINE_URL, DRY_RUN=1, CHROMIUM_PATH, REPO_ROOT, GIT_PUSH=0, OUT_DIR.
// Run `node src/cli.js help` for the command list.
import fs from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import matter from 'gray-matter';
import { reviewSheet, CRITERIA_IDS } from './standard.js';
import { config, requireEnv, BLOG_CATEGORIES, STORAGE_LIMIT_BYTES, storageLevel, proposalFile, protectedWords, proposalLocationProblem, PROPOSAL_FILES, LESSON_SCOPES, MAX_PROPOSALS_PER_RETRO, CANDIDATE_MAX_CONFIDENCE, HOUSE_RULE_CONFIDENCE } from './config.js';
import { log } from './log.js';
import { retry, istToUTC, todayIST, addDays, nextPublishDates, mimeFromPath, extFromMime, errorMessage, weekStart, lineDiff, countOccurrences } from './util.js';
import { planBlogSlot, slotDateOf, SLOT_STATUSES, dateWarnings, blogReadiness, blogReaderText, isRefresh } from './schedule.js';
import * as store from './store.js';
import { checkBlogText, checkBlogFile, listExistingPosts, sameBody, HARD_RULES } from './blogcheck.js';
import { searchInsights, topicCheck, GSC_INSIGHT_METRICS, OPEN_UPDATE_STATUSES } from './search-insights.js';
import { regulationDue, recheckProblems, recheckDraftProblems, regulationNoteLines, isOfficialSource, isCheckOnly, SOURCE_FRESH_DAYS } from './regulation.js';
import { getBrandContext } from './brand.js';
import { verifyClaims, storedClaims, prepareClaims, defaultSourcesDir, recordSource, resolveSource, findQuote, sha256, mergeFactcheck, factcheckSheet, derivedTextErrors, creativeTextGroups, sourcePaths, SHA_RE } from './claims.js';
import { tagDhitiLinks, UTM_SLUG } from './utm.js';
import { validateCaption, validateFirstComment, captionHouseChecks, validateReason, buildCommentary, commentText, normaliseCaption, socialClaimsErrors, SOCIAL_FORMATS } from './social.js';

const HELP = `Dhiti marketing engine

  context                                   settings, brand, recent topics, pending jobs, revisions
  fetch <url|library/<uuid>/<file>> --out <file>   download a stock file now (Magnific URLs expire in minutes)
  run start --kind weekly|jobs|publish|manual
  run finish --id <id> --status succeeded|failed [--log <file>] [--error <msg>] [--usage <json|file>]
  save-brief <brief.json> [--run <runId>]   insert research brief -> {id}
  save-topics <topics.json>                 insert topics -> [{id,title,planned_publish_date}]
  fetch-source <url> [<url> ...] [--dir <sources dir>]   the engine SERVER fetches a source page/PDF (sha256 + text); copied locally
  restore-sources --item <blogId> [--dir <sources dir>]  bring back the server-fetched sources of a saved blog (revisions)
  check-blog <draft.md> [--slug <slug> | --refresh <slug> [--reason low_ctr,boost,regulation,owner_fix] [--recheck <recheck.json>]] [--claims <claims.json> --meta <meta.json>] [--factcheck <factcheck.json>] [--review <review.json>]
  factcheck-sheet --claims <claims.json> --out <sheet.json> [--md <draft.md> --meta <meta.json>]   the sheet the independent fact-checker fills in
  review-sheet --md <draft.md> --meta <meta.json> --out <review.json> [--round N]   the 10/10 sheet the fresh reviewer scores (blog-editing.md step 1)
  install-core                              after deploying the engine function: install the claims rules it is pinned to
  slot --topic <id> [--item <blogId>]       the go-live day save-blog will use (write and date-check the draft for it)
  slot --refresh <slug> [--item <blogId>]   the go-live day of an update of a live post (it goes in "updated")
  slot --free <n>                           the next n free go-live days after today (planning)
  reslot --pending [--dry-run] | reslot --item <blogId> [--dry-run]   give every blog waiting for review a safe go-live
            slot (future, 10:00 IST on a publish day, one a day, settings.blogs_per_week a week); updates scheduled_for
            and the topic's planned_publish_date; needs_resave lists blogs to re-save (written for another day, or a
            page title without " | Dhiti")
  save-blog --topic <id> --md <draft.md> --claims <claims.json> --factcheck <factcheck.json> --review <review.json> --cover <photo> --stock <stock.json> --cover-options <options.json> --meta <meta.json>
            [--item <id>] [--focus x,y] [--sources-dir <dir>] [--owner-note "<text shown to the owner above the post>"]
  save-blog --refresh <slug> --reason low_ctr|boost|regulation|owner_fix [--insights <search-insights.json>] [--recheck <recheck.json>] --md <draft.md>
            --claims <claims.json> --factcheck <factcheck.json> [--meta] [--item <id>] [--owner-note]   an UPDATE of a live
            post (revisions.md section 8): keeps its address, date, order and photo; goes to Review; the publisher
            writes it over content/blog/<slug>.md only after the owner approves it
  save-social --blog <id> --format carousel|video|graphic --source-item <id> --caption <caption.txt>
            --first-comment <comment.txt> --reason "<one line the owner sees>" [--item <socialPostId>] [--draft]
  social list [--blog <id>] | social get --id <id>
  sweep [--dry-run] [--run <runId>] [--hours 2] [--items-only]   stuck 'generating' items cleaned up (never a live run's),
            then the storage clean-up rules (the server deletes only when the owner turned on "Automatic clean-up";
            otherwise it only lists) and the storage meter (>= 70% warn, >= 85% alert)
  storage                                   storage used (measured), warning level and a plain-English line
  lesson add --rule "<rule>" --evidence "<why>" --items <id[,id]> --scope writing|seo|video|planning|stock|linkedin|general [--confidence 0.3]
  lesson retire --id <lessonId>             record a lesson candidate (or withdraw one); only the owner confirms lessons
  retro --week YYYY-MM-DD [--out <file>]    the week's evidence: owner edits, feedback, rejects, revision rounds, metrics, lessons
  retro --week YYYY-MM-DD --apply <plan.json> [--dry-run]   save lessons and at most 3 playbook proposals (owner approves)
  apply-proposals [--check]                 apply ONE owner-approved playbook update to marketing/playbook/*.md here
                                            (already-committed ones are verified and recorded)
  apply-proposals --commit <sha> [--id <proposalId>]   after committing and pushing that one file: verify and mark it applied
  scorecard --week YYYY-MM-DD [--credits <n>] [--dry-run]   the week's numbers: measured, estimate, or null labelled
            "not connected" / "not measured" (--credits = the measured Magnific balance change)
  make-carousel --parent <blogId> --spec <carousel.json> [--item <id>]
  make-graphic  --parent <blogId> --spec <graphic.json>  [--item <id>]
  make-video    --parent <blogId> --spec <video.json>    [--item <id>] [--voiceover <file>] [--voiceover-asset <id>]
  make-video    --item <id> --voiceover <file> [--voiceover-asset <id>]   re-render from stored sources
  preview carousel|graphic|video --spec <file> --out <dir> [--voiceover <file>] [--publish-date YYYY-MM-DD]
  preview video --spec <film.json> --out <dir> --at 0.1,3.2,12      film style: stills at those seconds only
            (the reel style follows the planned publish month, config.reelStyleByMonth; --publish-date sets it)
            (video previews also write safe-zone-sheet.jpg; warnings lists dates to re-check)
  preview cover --cover <photo> --out <dir> [--focus x,y]
  topic --id <id> --status planned|producing|ready|skipped|failed [--error <msg>]
  job claim [--kinds regenerate,run_weekly] [--limit 5]
  job finish --id <id> --status done|failed|queued [--error <msg>]
  item --id <id>                            item + assets
  search-insights [--rows <rows.json>] [--day YYYY-MM-DD] [--out <file>]   Search Console in planning (planning.md
            section 0): topic candidates (searches with no dedicated post), low-CTR posts (new page title and
            description) and boost posts (position 8 to 20); only measured data, never estimated. --rows = the
            metrics_daily rows from the Supabase connector when the server has no search_metrics yet. Thresholds:
            --min-query-impressions --max-query-words --max-candidates --min-ctr-impressions --ctr-below
            --boost-from --boost-to --min-boost-impressions --max-updates
  regulation-due [--day YYYY-MM-DD] [--max 3] [--out <file>]   regulation posts (DGCA, GST, IATA/BSP, RBI, a law; or
            frontmatter regulation: true) due for their 60-day re-check (revisions.md section 9), oldest first, at
            most --max a run; other posts past the ~6-month refresh are listed apart. The re-check is saved for
            Review with save-blog --refresh <slug> --reason regulation --recheck <recheck.json>: a changed rule is
            an update (old text, new text, official link); no change is a check-only update (only last_checked)
  pack check --file <pack.json>   check a channel pack (LinkedIn, Groundwork, carousel, Instagram) against its live article
  pack save --file <pack.json>    the same checks, then save each channel for the owner's own yes (needs the v8_0 migration)
  next-job    is a writing session needed, and for what one job? Plain rules, no model (run this first; stop on skip)
  session-usage [--since <ISO time>] [--transcript <file>]   what this Claude session really used, for run finish --usage
  pack list [--status changes_requested]   channel posts the owner sent back, with the note
  reconcile   approved posts against the website files: which are stale, already live or past their date (read only)
  publish [--dry-list] [--summary <file>]   publish approved blogs that are due (or have a publish_now job); a post that
            breaks a hard rule is STOPPED (not published, left approved, listed first in --summary and the run); needs a
            publisher token, REPO_ROOT on main and pushing on (GIT_PUSH not 0)
  index-published --result <publish.json> [--summary <file>]   after publish: wait until each new/updated post
            answers 200, ping IndexNow (Bing), list Search Console "Request indexing" links; never fails
`;

// =====================================================================================================================
// Args
// =====================================================================================================================

const BOOL_FLAGS = new Set(['dry-list', 'dry-run', 'items-only', 'check', 'help', 'keep-work', 'force-new', 'draft', 'pending']);

/** Minimal parser: positionals, --key value, --key=value, boolean --flags. Repeated keys become arrays. */
export function parseArgs(argv) {
  const pos = [];
  const opts = {};
  const set = (k, v) => {
    if (k in opts) opts[k] = [].concat(opts[k], v);
    else opts[k] = v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      pos.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--') && a.length > 2) {
      const eq = a.indexOf('=');
      if (eq > 0) {
        set(a.slice(2, eq), a.slice(eq + 1));
        continue;
      }
      const key = a.slice(2);
      const next = argv[i + 1];
      if (BOOL_FLAGS.has(key) || next === undefined || (next.startsWith('--') && next.length > 2)) set(key, true);
      else {
        set(key, next);
        i += 1;
      }
    } else pos.push(a);
  }
  return { pos, opts };
}

class UsageError extends Error {}
const need = (opts, key, hint = '') => {
  const v = opts[key];
  if (v === undefined || v === true || v === '') throw new UsageError(`missing --${key}${hint ? ` (${hint})` : ''}`);
  if (Array.isArray(v)) throw new UsageError(`--${key} given more than once`);
  return String(v);
};
const optStr = (opts, key) => (opts[key] === undefined || opts[key] === true ? undefined : String([].concat(opts[key]).pop()));

// =====================================================================================================================
// Small helpers
// =====================================================================================================================

async function readJsonFile(file, label = 'JSON') {
  const full = path.resolve(file);
  let text;
  try {
    text = await fs.readFile(full, 'utf8');
  } catch (err) {
    throw new UsageError(`cannot read ${label} file ${full}: ${err.code || err.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new UsageError(`${full} is not valid JSON: ${err.message}`);
  }
}

/** JSON value given inline or as a file path. */
async function jsonArg(v, label) {
  if (v === undefined) return undefined;
  const s = String(v).trim();
  if (s.startsWith('{') || s.startsWith('[')) return JSON.parse(s);
  return readJsonFile(s, label);
}

const isUuid = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));
function needUuid(opts, key) {
  const v = need(opts, key);
  if (!isUuid(v)) throw new UsageError(`--${key} must be a uuid (got "${v}")`);
  return v.toLowerCase();
}

function ensureAuth() {
  if (!config.isDryRun) requireEnv('ENGINE_TOKEN');
}

/** Safe storage file name: [A-Za-z0-9._-], keeps the extension. */
function safeName(name, fallback = 'file') {
  const ext = path.extname(name).toLowerCase().replace(/[^a-z0-9.]/g, '');
  const base = path.basename(name, path.extname(name)).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || fallback;
  return `${base}${ext}`;
}

const workRoot = async () => {
  const dir = path.join(config.outDir, 'work');
  await fs.mkdir(dir, { recursive: true });
  return dir;
};

// ---------------------------------------------------------------------------------------------
// Stock licence metadata
// ---------------------------------------------------------------------------------------------

/**
 * Normalises stock metadata to [{provider, id, title, url_preview, url?, author?, license?, type?}].
 * Accepts an object, an array, or {stock:[...]}. Refuses anything marked AI-generated (hard constraint).
 */
export function normalizeStock(input, label = 'stock') {
  if (input === undefined || input === null || input === '') return [];
  let arr = Array.isArray(input) ? input : Array.isArray(input?.stock) ? input.stock : [input];
  arr = arr.filter((x) => x !== null && x !== undefined);
  return arr.map((s, i) => {
    if (typeof s !== 'object') throw new UsageError(`${label}[${i}] must be an object like {"id":"...","title":"...","url_preview":"..."}`);
    const id = s.id ?? s.resource_id ?? s.stock_id ?? s.library_asset_id; // owner library: {provider:'library', library_asset_id}
    if (id === undefined || id === null || String(id).trim() === '') throw new UsageError(`${label}[${i}]: id is required (the Magnific stock id, or library_asset_id for owner media)`);
    const ai = s.ai_generated ?? s.is_ai_generated ?? s.aiGenerated;
    if (ai === true || /^(true|yes|1|only|included)$/i.test(String(ai ?? '')) || /ai[-_ ]?generated/i.test(String(s.type ?? ''))) {
      throw new UsageError(`${label}[${i}] (${id}) is AI-generated; only real licensed stock is allowed (search with ai_generated: "excluded")`);
    }
    const out = {
      provider: String(s.provider || 'magnific').toLowerCase(),
      id: String(id).trim(),
      title: String(s.title ?? s.name ?? '').trim(),
      url_preview: String(s.url_preview ?? s.preview ?? s.preview_url ?? s.thumbnail ?? s.thumbnail_url ?? '').trim(),
    };
    for (const k of ['url', 'author', 'license', 'premium', 'owner_pick', 'type', 'width', 'height', 'duration', 'library_asset_id', 'credit_cost', 'note']) if (s[k] !== undefined && s[k] !== null && s[k] !== '') out[k] = s[k];
    return out;
  });
}

const stockKey = (s) => `${s.provider}:${s.id}`;
const uniqStock = (list) => {
  const seen = new Set();
  return list.filter((s) => (seen.has(stockKey(s)) ? false : (seen.add(stockKey(s)), true)));
};

// ---------------------------------------------------------------------------------------------
// Items: create or start a new version
// ---------------------------------------------------------------------------------------------

/**
 * Returns { item, version, isNew, prevStatus }. With itemId: loads it, checks type, bumps version and moves it to
 * 'generating' first. That status change is conditional on the server (409 once a person approved it), and it hides
 * Approve / Publish in the dashboard while the revision is being made, so nobody can approve a half-replaced item.
 * Otherwise inserts a new item with status 'generating'.
 */
async function openItem({ itemId, type, topicId, parentId, title }) {
  if (itemId) {
    const item = await store.getItem(itemId);
    if (!item) throw new Error(`item ${itemId} not found`);
    if (item.type !== type) throw new UsageError(`item ${itemId} is a ${item.type}, not a ${type}`);
    if (['approved', 'published', 'rejected'].includes(item.status)) throw new UsageError(`item ${itemId} is ${item.status}; it can no longer be revised`);
    const prevStatus = item.status;
    if (prevStatus !== 'generating') {
      try {
        await store.updateItem(item.id, { status: 'generating', body: { ...(item.body || {}), generating: generatingMark(prevStatus) } });
      } catch (err) {
        if (err.status === 409) throw new UsageError(`item ${itemId} was approved or published meanwhile; it can no longer be revised`);
        throw err;
      }
    }
    return { item, version: (Number(item.version) || 1) + 1, isNew: false, prevStatus, prevBody: item.body || {}, prevAssets: Array.isArray(item.assets) ? item.assets : [] };
  }
  const item = await store.insertItem({ type, topic_id: topicId ?? null, parent_id: parentId ?? null, title: title || '', status: 'generating', body: { generating: generatingMark() }, version: 1 });
  return { item, version: 1, isNew: true };
}

/** Who is making this item: the run (RUN_ID from `run start`, kept in env.sh) and when it started. */
function generatingMark(prevStatus = null) {
  const runId = process.env.RUN_ID && isUuid(process.env.RUN_ID) ? process.env.RUN_ID.toLowerCase() : null;
  return { run_id: runId, started_at: new Date().toISOString(), prev_status: prevStatus };
}

const RESTORABLE = new Set(['awaiting_voiceover', 'pending_review', 'changes_requested', 'failed']);

/**
 * Marks a half-made item failed (new items), or puts a revision back exactly as it was before: its previous status and
 * content first (restoreRevision, a write conditional on the item still being 'generating'), and only when that
 * conditional write succeeded, its previous asset rows (when this run had already swapped them). A failed save never
 * leaves an item in 'generating'.
 *
 * The order matters. When the final update_item reached the server but its answer was lost (a timeout or network
 * error), the item is already pending_review with the NEW content and the NEW cover: restoreRevision then gets 409
 * and the asset rows are left alone, so the item stays consistent. The server's update_item is itself conditional
 * on the status it read, so a save still running on the server after our restore is refused (409) and cannot
 * overwrite the restored version. A failure while putting the assets back is logged and reported; the status and
 * content are already back.
 */
export async function failItem(ctx, err) {
  if (!ctx?.item) return;
  if (ctx.isNew) {
    try {
      await store.updateItem(ctx.item.id, { status: 'failed', error: errorMessage(err) });
    } catch (e) {
      log.warn(`could not record the failure on item ${ctx.item.id}: ${e.message}`);
    }
    return;
  }
  let status = null;
  try {
    status = await restoreRevision(ctx.item, { prevStatus: ctx.prevStatus, body: ctx.prevBody, error: `revision v${ctx.version} failed: ${errorMessage(err)}` });
    ctx.restoredStatus = status;
  } catch (e) {
    // 409: the item is no longer 'generating' (the save did reach the server, or another session finished it). Its
    // content and assets belong together; nothing is changed.
    log.warn(`could not put item ${ctx.item.id} back: ${e.message}`);
    if (e.status === 409) ctx.saveLanded = true;
    return;
  }
  try {
    await restoreAssets(ctx);
  } catch (e) {
    ctx.assetRestoreError = e.message;
    log.warn(`item ${ctx.item.id} is back in ${status} with its previous content, but its previous cover/media rows could not be put back: ${e.message}`);
  }
}

/**
 * The previous asset rows again (same stored files), when this run had already replaced them with new ones. Inserts
 * every previous row first (removing the ones it inserted if one fails), then deletes this run's rows.
 */
async function restoreAssets(ctx) {
  const added = ctx.newAssetRows || [];
  const before = ctx.prevAssets || [];
  if (!added.length || !before.length) return;
  const back = [];
  try {
    for (const a of before) {
      back.push(await store.insertAsset({ content_item_id: ctx.item.id, kind: a.kind, storage_path: a.storage_path, mime: a.mime, width: a.width ?? null, height: a.height ?? null, position: a.position ?? 0, meta: a.meta ?? {} }));
    }
  } catch (e) {
    if (back.length) await store.deleteAssets(ctx.item.id, { ids: back.map((r) => r.id) }).catch((e2) => log.warn(`could not remove the partial asset rows: ${e2.message}`));
    throw e;
  }
  await store.deleteAssets(ctx.item.id, { ids: added.map((r) => r.id) });
  ctx.newAssetRows = [];
  log(`item ${ctx.item.id}: previous ${back.length} asset row(s) restored`);
}

/**
 * Puts an item that is in 'generating' back to the status it had before the revision (prevStatus, default
 * pending_review) with its previous content, conditional on it still being 'generating'. Returns the status set.
 *
 * The engine server (v2.10.0) keeps the server's fact-list stamp through 'generating' when the content is unchanged
 * and restores such a blog without re-checking it, so this always succeeds there. An older server re-checks the
 * previous version; if that is refused (400: for example a fact list saved before the hash fixes), the blog goes to
 * 'changes_requested' with its previous content and an engine note in `error`, so it stays in the dashboard and the
 * next revisions run saves it again (playbook/revisions.md section 1). It is never left in 'generating'.
 */
export async function restoreRevision(item, { prevStatus, body, error }) {
  const back = RESTORABLE.has(prevStatus) ? prevStatus : 'pending_review';
  const content = Object.fromEntries(Object.entries(body || {}).filter(([k]) => k !== 'generating'));
  const hasContent = Object.keys(content).length > 0;
  if (!hasContent) {
    await store.updateItem(item.id, { status: 'failed', error }, { expectStatus: 'generating' });
    return 'failed';
  }
  try {
    await store.updateItem(item.id, { status: back, body: content, error }, { expectStatus: 'generating' });
    return back;
  } catch (e) {
    if (e.status !== 400) throw e; // 409: it changed meanwhile (another session finished it); never overwrite
    const why = `${error}. The previous version could not be put back for review (${errorMessage(e).slice(0, 300)})`;
    if (item.type === 'blog') {
      await store.updateItem(item.id, { status: 'changes_requested', body: content, error: `${why}; the next revisions run saves it again` }, { expectStatus: 'generating' });
      return 'changes_requested';
    }
    await store.updateItem(item.id, { status: 'failed', error: why }, { expectStatus: 'generating' });
    return 'failed';
  }
}

/**
 * Uploads buffers and replaces the item's asset rows. files: [{name, buffer, mime, kind, width, height, position, meta}]
 * Order matters: upload every file, insert every new row, and only then delete the previous rows by id. A failure
 * part-way removes the rows this call inserted, so the item always keeps one complete set of assets.
 */
async function replaceAssets(itemId, version, files, ctx = null) {
  const uploaded = [];
  for (const f of files) {
    const storagePath = `items/${itemId}/v${version}/${f.name}`;
    await store.uploadFile(storagePath, f.buffer, f.mime);
    uploaded.push({ ...f, storagePath });
    log(`uploaded ${storagePath} (${(f.buffer.length / 1e6).toFixed(2)} MB)`);
  }
  const previous = (await store.listAssets(itemId)) || [];
  const rows = [];
  try {
    for (const f of uploaded) {
      rows.push(
        await store.insertAsset({
          content_item_id: itemId,
          kind: f.kind,
          storage_path: f.storagePath,
          mime: f.mime,
          width: f.width ?? null,
          height: f.height ?? null,
          position: f.position ?? 0,
          meta: f.meta ?? {},
        }),
      );
    }
    const newIds = new Set(rows.map((r) => r.id));
    const oldIds = previous.map((a) => a.id).filter((id) => !newIds.has(id));
    if (oldIds.length) await store.deleteAssets(itemId, { ids: oldIds });
    if (ctx) ctx.newAssetRows = rows; // a later failure puts the previous rows back (restoreAssets)
  } catch (err) {
    if (rows.length) await store.deleteAssets(itemId, { ids: rows.map((r) => r.id) }).catch((e) => log.warn(`could not remove the partial asset rows: ${e.message}`));
    throw err;
  }
  return rows;
}

const assetSummary = (rows) => rows.map((a) => ({ id: a.id, kind: a.kind, path: a.storage_path, position: a.position, width: a.width, height: a.height }));

// ---------------------------------------------------------------------------------------------
// Source media (stock files used by creatives) -> items/<id>/src/ so they can be re-rendered later
// ---------------------------------------------------------------------------------------------

const MAX_UPLOAD = 45 * 1024 * 1024; // stay under Supabase's default 50 MB object limit

/** Photo for storage: <= 2560 px long edge JPEG (renders never need more for 1080-wide output). */
async function storablePhoto(file) {
  const buf = await sharp(file, { failOn: 'none', limitInputPixels: false })
    .rotate()
    .resize({ width: 2560, height: 2560, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: '4:4:4' })
    .toBuffer();
  return { buffer: buf, mime: 'image/jpeg', ext: '.jpg' };
}

/** Clip for storage: as-is when small, else re-encoded to <= 1920 px H.264 (no audio). */
async function storableClip(file) {
  const size = statSync(file).size;
  if (size <= MAX_UPLOAD) return { buffer: await fs.readFile(file), mime: mimeFromPath(file) === 'application/octet-stream' ? 'video/mp4' : mimeFromPath(file), ext: path.extname(file).toLowerCase() || '.mp4' };
  const { runFfmpeg } = await import('./render/video.js');
  const out = path.join(await workRoot(), `src-${process.pid}-${Date.now()}.mp4`);
  try {
    for (const crf of [21, 25, 29]) {
      await runFfmpeg(['-y', '-loglevel', 'error', '-i', file, '-an', '-vf', "scale='if(gt(iw,ih),min(1920,iw),-2)':'if(gt(iw,ih),-2,min(1920,ih))':flags=lanczos", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { label: 'source clip re-encode' });
      const buf = await fs.readFile(out);
      if (buf.length <= MAX_UPLOAD) return { buffer: buf, mime: 'video/mp4', ext: '.mp4' };
    }
    throw new Error(`clip ${file} is still larger than ${MAX_UPLOAD / 1e6} MB after re-encoding; trim it first`);
  } finally {
    await fs.rm(out, { force: true }).catch(() => {});
  }
}

/**
 * A zoomed clip (scene.zoom > 1) is stored already cropped to the region the reel shows, at source resolution, so a
 * later re-render (voiceover) never has to upscale a downscaled copy. Returns {file, baked} where baked holds the
 * scene fields to store instead (zoom 1, centred focus, subject remapped into the crop), or null when not needed.
 */
async function bakeZoomedClip(file, scene) {
  const zoom = Number(scene?.zoom) || 1;
  if (zoom <= 1) return null;
  const { runFfmpeg, probeMedia } = await import('./render/video.js');
  const { clipCropRect, parseSubject } = await import('./render/browser.js');
  const info = await probeMedia(file);
  if (!info.width || !info.height) return null;
  const c = clipCropRect(info.width, info.height, { width: 1080, height: 1920, focus: scene.focus, zoom });
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  const w = even(c.width), h = even(c.height), x = even(c.left), y = even(c.top);
  const out = path.join(await workRoot(), `baked-${process.pid}-${Date.now()}.mp4`);
  await runFfmpeg(['-y', '-loglevel', 'error', '-i', file, '-an', '-vf', `crop=${w}:${h}:${x}:${y},scale='min(1080,iw)':-2:flags=lanczos`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { label: 'zoomed clip bake' });
  const sub = parseSubject(scene.subject);
  const baked = { zoom: 1, focus: { x: 0.5, y: 0.5 } };
  if (sub) baked.subject = { x: +((sub.x * info.width - x) / w).toFixed(4), y: +((sub.y * info.height - y) / h).toFixed(4), w: +((sub.w * info.width) / w).toFixed(4), h: +((sub.h * info.height) / h).toFixed(4) };
  return { file: out, baked };
}

async function uploadSource(itemId, name, file, kind, scene = null) {
  const bake = kind === 'clip' ? await bakeZoomedClip(file, scene) : null;
  try {
    const path_ = await uploadPrepared(itemId, name, bake ? bake.file : file, kind);
    return bake ? { path: path_, baked: bake.baked } : path_;
  } finally {
    if (bake) await fs.rm(bake.file, { force: true }).catch(() => {});
  }
}

async function uploadPrepared(itemId, name, file, kind) {
  const prepared = kind === 'clip' ? await storableClip(file) : await storablePhoto(file);
  const storagePath = `items/${itemId}/src/${safeName(name)}${prepared.ext}`;
  await store.uploadFile(storagePath, prepared.buffer, prepared.mime);
  log(`stored source ${storagePath} (${(prepared.buffer.length / 1e6).toFixed(2)} MB)`);
  return storagePath;
}

/** Downloads a stored source to the work dir; returns the local path. */
async function downloadSource(storagePath, dir) {
  const local = path.join(dir, path.basename(storagePath));
  if (!existsSync(local)) await fs.writeFile(local, await store.downloadFile(storagePath));
  return local;
}

/** Resolves a spec's local file reference relative to the spec file. Throws if missing. */
function resolveLocal(ref, specDir, label) {
  if (ref === undefined || ref === null || ref === '') return null;
  if (typeof ref !== 'string') throw new UsageError(`${label} must be a file path string`);
  const p = path.resolve(specDir, ref.startsWith('file://') ? fileURLToPath(ref) : ref);
  if (!existsSync(p)) throw new UsageError(`${label}: file not found: ${p}`);
  return p;
}

// =====================================================================================================================
// Commands
// =====================================================================================================================

async function cmdContext() {
  ensureAuth();
  const [ctx, brand] = await Promise.all([store.context({ weeks: 8 }), getBrandContext()]);
  const { logoDataUri, markDataUri, ...brandOut } = brand;
  const settings = ctx.settings || {};
  const from = addDays(todayIST(), 1);
  return {
    today_ist: todayIST(),
    week_start: ctx.week_start ?? store.weekStartIST?.(),
    settings,
    suggested_publish_dates: nextPublishDates(Number(settings.blogs_per_week) || 3, settings.publish_days, from),
    brand: { ...brandOut, logo: 'src/assets/logos/dhiti-logo.webp', mark: 'src/assets/logos/dhiti-mark.webp' },
    recent_topics: ctx.recent_topics ?? [],
    pending_jobs: ctx.pending_jobs ?? [],
    revisions: ctx.revisions ?? [],
    // v5: apply these lessons in this run (highest confidence first); approved playbook updates waiting to be applied
    // v5.1 D1: `lessons` are owner-confirmed (house rules at confidence 0.5+); candidates are suggestions only
    lessons: ctx.lessons ?? [],
    candidate_lessons: ctx.candidate_lessons ?? [],
    approved_proposals: ctx.approved_proposals ?? [],
    backend: store.backendName?.() ?? (config.isDryRun ? 'dry-run' : 'edge'),
  };
}

async function cmdFetch({ pos, opts }) {
  const url = pos[0] || optStr(opts, 'url');
  if (!url) throw new UsageError('usage: fetch <url> --out <file>');
  let out = path.resolve(need(opts, 'out'));
  await fs.mkdir(path.dirname(out), { recursive: true });

  let buffer;
  let mime;
  if (/^(library|items)\/[0-9a-f-]{36}\//i.test(url) && !existsSync(url)) {
    // Owner library media (or a stored item file) from the marketing bucket.
    ensureAuth();
    buffer = await store.downloadFile(url);
    mime = mimeFromPath(url);
  } else if (/^file:\/\//.test(url) || (!/^[a-z]+:\/\//i.test(url) && existsSync(url))) {
    const src = url.startsWith('file://') ? fileURLToPath(url) : path.resolve(url);
    buffer = await fs.readFile(src);
    mime = mimeFromPath(src);
  } else {
    if (!/^https?:\/\//i.test(url)) throw new UsageError(`fetch: unsupported URL ${url}`);
    const res = await retry(
      async () => {
        let r;
        try {
          r = await store.httpRequest(url, { method: 'GET', timeoutMs: 600_000, maxRedirects: 8, headers: { 'user-agent': 'dhiti-engine/1.0', accept: '*/*' } });
        } catch (err) {
          throw Object.assign(new Error(`network error: ${err.message}`), { retryable: true });
        }
        if (r.status !== 200) {
          const text = r.body.toString('utf8').slice(0, 300);
          const hint = r.status === 403 || r.status === 410 || /expired|signature/i.test(text) ? ' (download links expire after ~5-15 minutes: call stock_download again and fetch immediately)' : '';
          throw Object.assign(new Error(`HTTP ${r.status}${hint}: ${text}`), { status: r.status, retryable: r.status === 429 || r.status >= 500 });
        }
        return r;
      },
      { retries: 4, baseMs: 1500, label: 'fetch', shouldRetry: (e) => e.retryable === true },
    );
    buffer = res.body;
    const h = res.headers?.['content-type'] ?? res.headers?.get?.('content-type') ?? '';
    mime = String(Array.isArray(h) ? h[0] : h).split(';')[0].trim().toLowerCase() || 'application/octet-stream';
  }
  if (!buffer?.length) throw new Error('fetch: empty response');
  const head = buffer.subarray(0, 64).toString('utf8').trimStart().toLowerCase();
  if (/^(<!doctype|<html|<\?xml|<error|\{"error|\{"message)/.test(head) || /^text\/html|application\/(xml|json)/.test(mime)) {
    throw new Error(`fetch: got ${mime || 'text'} instead of a media file (expired or invalid link?): ${buffer.subarray(0, 200).toString('utf8')}`);
  }
  // Sniff the real type (CDNs often say octet-stream).
  if (mime === 'application/octet-stream' || !mime) {
    const sig = buffer.subarray(0, 12);
    if (sig[0] === 0xff && sig[1] === 0xd8) mime = 'image/jpeg';
    else if (sig.subarray(0, 4).toString('hex') === '89504e47') mime = 'image/png';
    else if (sig.subarray(0, 4).toString() === 'RIFF' && sig.subarray(8, 12).toString() === 'WEBP') mime = 'image/webp';
    else if (sig.subarray(4, 8).toString() === 'ftyp') mime = 'video/mp4';
    else mime = mimeFromPath(out);
  }
  if (!path.extname(out)) out += extFromMime(mime);
  const tmp = `${out}.part-${process.pid}`;
  await fs.writeFile(tmp, buffer);
  await fs.rename(tmp, out);
  const result = { path: out, bytes: buffer.length, mime };
  if (mime.startsWith('image/')) {
    try {
      const m = await sharp(buffer, { failOn: 'none', limitInputPixels: false }).metadata();
      Object.assign(result, { width: m.width, height: m.height });
    } catch {
      /* not decodable by sharp */
    }
  }
  log(`fetched ${result.bytes} bytes -> ${out}`);
  return result;
}

async function cmdRun({ pos, opts }) {
  ensureAuth();
  const sub = pos[0];
  if (sub === 'start') {
    const kind = optStr(opts, 'kind') || 'weekly';
    const row = await store.createRun(kind);
    return { id: row.id, kind: row.kind, status: row.status, started_at: row.started_at };
  }
  if (sub === 'finish') {
    const id = needUuid(opts, 'id');
    const status = optStr(opts, 'status') || 'succeeded';
    const logFile = optStr(opts, 'log');
    const logText = logFile ? await fs.readFile(path.resolve(logFile), 'utf8') : undefined;
    const usage = await jsonArg(optStr(opts, 'usage'), 'usage');
    const row = await store.finishRun(id, { status, error: optStr(opts, 'error'), usage, log: logText ?? '' });
    return { id: row.id, status: row.status, finished_at: row.finished_at };
  }
  throw new UsageError('usage: run start --kind weekly | run finish --id <id> --status succeeded [--log file]');
}

async function cmdSaveBrief({ pos, opts }) {
  ensureAuth();
  const file = pos[0] || optStr(opts, 'brief');
  if (!file) throw new UsageError('usage: save-brief <brief.json>');
  const brief = await readJsonFile(file, 'brief');
  if (!brief || typeof brief !== 'object' || Array.isArray(brief)) throw new UsageError('brief must be a JSON object');
  if (optStr(opts, 'run')) brief.run_id = optStr(opts, 'run');
  const row = await store.insertBrief(brief);
  return { id: row.id, week_start: row.week_start };
}

async function cmdSaveTopics({ pos, opts }) {
  ensureAuth();
  const file = pos[0] || optStr(opts, 'topics');
  if (!file) throw new UsageError('usage: save-topics <topics.json>');
  const json = await readJsonFile(file, 'topics');
  const topics = Array.isArray(json) ? json : json?.topics;
  if (!Array.isArray(topics) || !topics.length) throw new UsageError('topics file must be a non-empty array (or {topics:[...]})');
  topics.forEach((t, i) => {
    if (!t?.title) throw new UsageError(`topics[${i}]: title is required`);
    if (t.category && !BLOG_CATEGORIES.includes(t.category)) throw new UsageError(`topics[${i}]: category "${t.category}" is not one of ${BLOG_CATEGORIES.join(', ')}`);
    if (t.planned_publish_date && !/^\d{4}-\d{2}-\d{2}$/.test(t.planned_publish_date)) throw new UsageError(`topics[${i}]: planned_publish_date must be YYYY-MM-DD`);
    if (!t.planned_publish_date) log.warn(`topics[${i}] "${t.title}" has no planned_publish_date; its blog will publish as soon as it is approved`);
  });
  const rows = await store.insertTopics(topics);
  return rows.map((r) => ({ id: r.id, title: r.title, planned_publish_date: r.planned_publish_date ?? null, priority: r.priority ?? null }));
}

async function cmdCheckBlog({ pos, opts }) {
  const file = pos[0] || optStr(opts, 'md');
  if (!file) throw new UsageError('usage: check-blog <draft.md>');
  if (!existsSync(file)) throw new UsageError(`file not found: ${path.resolve(file)}`);
  const refreshSlug = optStr(opts, 'refresh');
  const refresh = refreshSlug ? await refreshTarget(refreshSlug, opts, { needReason: false }) : null;
  if (refresh && !optStr(opts, 'reason')) refresh.reasons = [];
  const meta0 = await readMeta(optStr(opts, 'meta'));
  const reviewFile = optStr(opts, 'review');
  const r = await checkBlogFile(file, { slug: refresh ? refresh.slug : optStr(opts, 'slug'), ...HARD_RULES, faq: faqOf(meta0), standard: await standardOpts(meta0, file, reviewFile ? await jsonArg(reviewFile, 'review') : undefined), ...(refresh ? { allowExisting: true, liveImage: refresh.live.image, liveBody: refresh.live.content } : {}) });
  const extraProblems = updateProblems(r.frontmatter || {}, r.markdown, refresh);
  if (extraProblems.length) Object.assign(r, { passed: false, messages: [...r.messages, ...extraProblems] });
  const out = { passed: r.passed, messages: r.messages, warnings: r.warnings, words: r.words, sections: r.sections, tables: r.tables, minutes: r.minutes, slug: r.slug, toc: r.toc.map((t) => t.text), ...(r.review ? { review: { average: r.review.average, min: r.review.min, round: r.review.round } } : {}) };
  const claimsFile = optStr(opts, 'claims');
  if (claimsFile) {
    const meta = await readMeta(optStr(opts, 'meta'));
    const faq = faqOf(meta, r.frontmatter);
    const ledger = await checkLedger(claimsFile, { markdown: r.markdown, frontmatter: r.frontmatter, faq, sourcesDir: optStr(opts, 'sources-dir'), factcheckFile: optStr(opts, 'factcheck') });
    out.claims = { passed: ledger.passed, messages: ledger.messages, warnings: ledger.warnings, stats: ledger.stats };
    out.passed = r.passed && ledger.passed;
  } else out.warnings = [...(out.warnings || []), 'no --claims given: save-blog will refuse the post until every factual sentence is in a verified claims.json'];
  return { result: out, exitCode: out.passed ? 0 : 2 };
}

/**
 * The 10/10 standard's inputs (standard.js): keyword, snippet answer and market from meta.json, the draft's date as
 * the publish day, and the fresh reviewer's review.json when given.
 */
async function standardOpts(meta, mdFile, review, { requireReview = false } = {}) {
  let date = null;
  try {
    date = matter(await fs.readFile(mdFile, 'utf8'), {}).data?.date ?? null;
  } catch {
    /* reported by the check */
  }
  return {
    keyword: meta?.primary_keyword ?? '',
    snippet: meta?.snippet ?? '',
    market: meta?.market == null ? null : String(meta.market).trim().toLowerCase(),
    publishDate: date instanceof Date ? date.toISOString().slice(0, 10) : date,
    ...(review !== undefined ? { review } : {}),
    requireReview,
  };
}

/** The FAQ the post carries: meta.json's faq wins, else the frontmatter's (check-blog and save-blog use the same). */
function faqOf(meta, frontmatter) {
  const src = Array.isArray(meta?.faq) ? meta.faq : frontmatter?.faq;
  return Array.isArray(src) ? src.filter((f) => f && (f.q || f.question)).map((f) => ({ q: String(f.q ?? f.question), a: String(f.a ?? f.answer ?? '') })) : [];
}

/** Runs the claims ledger (claims.js) for a post; with a fact-check file, the verdicts are merged and required. */
async function checkLedger(claimsFile, { markdown, frontmatter, faq, sourcesDir, factcheckFile }) {
  let claims = await readJsonFile(claimsFile, 'claims');
  if (!Array.isArray(claims)) claims = Array.isArray(claims?.claims) ? claims.claims : claims;
  if (factcheckFile && Array.isArray(claims)) claims = mergeFactcheck(claims, await readJsonFile(factcheckFile, 'factcheck'));
  const dir = path.resolve(sourcesDir || defaultSourcesDir());
  const ledger = await verifyClaims(claims, { markdown, frontmatter, faq, sourcesDir: dir, requireFactcheck: Boolean(factcheckFile) });
  ledger.sourcesDir = dir;
  ledger.input = claims;
  return ledger;
}

/** After a deploy of the engine function: installs the claims rules it is pinned to (this repo's claims-core.js). */
async function cmdInstallCore() {
  ensureAuth();
  const file = fileURLToPath(new URL('./claims-core.js', import.meta.url));
  const content = await fs.readFile(file, 'utf8');
  const r = await store.engineCall('install_core', { content });
  return { ...r, file };
}

/** The sheet for the independent fact-checker (playbook/blog-editing.md step 4). */
async function cmdReviewSheet({ opts }) {
  const mdFile = path.resolve(need(opts, 'md'));
  const meta = await readMeta(need(opts, 'meta'));
  const r = await checkBlogFile(mdFile, { slug: optStr(opts, 'slug') });
  const round = Number.parseInt(optStr(opts, 'round') || '1', 10);
  const sheet = reviewSheet({ markdown: r.markdown, frontmatter: r.frontmatter, meta, words: r.words, minutes: r.minutes, round });
  const out = path.resolve(need(opts, 'out'));
  await fs.writeFile(out, `${JSON.stringify(sheet, null, 2)}\n`);
  return { result: { out, text_sha256: sheet.text_sha256, words: r.words, minutes: r.minutes, criteria: CRITERIA_IDS } };
}

async function cmdFactcheckSheet({ opts }) {
  let claims = await readJsonFile(need(opts, 'claims', 'claims.json'), 'claims');
  if (!Array.isArray(claims)) claims = claims?.claims;
  if (!Array.isArray(claims)) throw new UsageError('--claims must be a JSON array');
  const sheet = factcheckSheet(claims);
  const prepWarnings = prepareClaims(claims).warnings;
  // With the draft, the sheet also shows what the engine found (loose matches, the worked dates, problems).
  const mdFile = optStr(opts, 'md');
  if (mdFile) {
    const r = await checkBlogFile(path.resolve(mdFile), { slug: optStr(opts, 'slug'), strictPageTitle: true, strictTables: true, strictLength: true });
    const meta = await readMeta(optStr(opts, 'meta'));
    const ledger = await verifyClaims(claims, { markdown: r.markdown, frontmatter: r.frontmatter, faq: faqOf(meta, r.frontmatter), sourcesDir: path.resolve(optStr(opts, 'sources-dir') || defaultSourcesDir()) });
    const byId = new Map(ledger.claims.map((c) => [c.id, c]));
    for (const row of sheet) {
      const v = byId.get(String(row.id));
      if (!v) continue;
      const loose = [v, ...(v.extra_quotes || [])].filter((q) => q.match === 'loose').map((q) => q.source_url);
      if (loose.length) row.look_closely = `quote matched only after removing spacing and line breaks (${loose.join(', ')}): compare it with the source`;
      if (v.derived?.arithmetic) row.derived_working = v.derived.arithmetic;
      const probs = ledger.messages.filter((m) => m.startsWith(`claim ${JSON.stringify(String(row.id))}:`));
      if (probs.length) row.engine_problems = probs;
      if (v.kind === 'illustrative' || v.kind === 'advice') row.check = v.kind === 'advice' ? 'is this really advice (no hidden fact or rule)?' : 'is this clearly an example, and could a reader take it as a fact?';
    }
  }
  const out = optStr(opts, 'out');
  if (out) await fs.writeFile(path.resolve(out), JSON.stringify(sheet, null, 2));
  return { claims: sheet.length, out: out ? path.resolve(out) : null, sheet: out ? undefined : sheet, ...(prepWarnings.length ? { warnings: prepWarnings } : {}), how: 'for each row set verdict ("correct" | "wrong" | "unsure"), a short note on what you checked, and current: true for law claims once you searched for newer rules; keep id and claim_hash' };
}

// ---------------------------------------------------------------------------------------------
// Sources for the claims ledger
// ---------------------------------------------------------------------------------------------


async function cmdFetchSource({ pos, opts }) {
  ensureAuth();
  const urls = [...pos, ...[].concat(opts.url ?? [])].map(String).filter(Boolean);
  if (!urls.length) throw new UsageError('usage: fetch-source <url> [<url> ...] [--dir <sources dir>]');
  const dir = path.resolve(optStr(opts, 'dir') || defaultSourcesDir());
  const results = [];
  for (const url of urls) {
    if (!/^https:\/\//i.test(url)) {
      results.push({ url, ok: false, error: 'only https sources can be cited' });
      continue;
    }
    try {
      // The engine SERVER fetches the page and keeps the bytes (sources/<sha256>/); a session cannot write there.
      const meta = await store.fetchSource(url);
      const buffer = await store.downloadFile(meta.raw_path);
      if (sha256(buffer) !== meta.sha256) throw new Error('the downloaded copy does not match the sha256 the server recorded');
      const entry = await recordSource(dir, { url, finalUrl: meta.final_url || undefined, buffer, mime: meta.mime, origin: 'server', fetchedAt: meta.fetched_at, server: meta });
      if (meta.text_sha256 && entry.text_sha256 !== meta.text_sha256) throw new Error('the local text extraction differs from the server\'s; update the engine (claims-core.js must match the deployed function)');
      const warn = entry.text_chars < 400 ? 'almost no text was extracted: the page may need JavaScript. Find a static copy (for example the PDF) of the same document and cite that URL' : undefined;
      results.push({ ok: true, url, final_url: entry.final_url ?? null, sha256: entry.sha256, kind: entry.kind, mime: entry.mime, bytes: entry.bytes, pages: entry.pages ?? null, text_chars: entry.text_chars, title: entry.title, fetched_at: entry.fetched_at, text_file: path.join(dir, entry.text_file), ...(warn ? { warning: warn } : {}) });
      log(`fetched source ${url} on the server -> ${entry.text_file} (${entry.text_chars} chars)`);
    } catch (err) {
      results.push({ ok: false, url, error: errorMessage(err), hint: 'a source the engine server cannot fetch cannot back a claim: cite another primary page that says the same thing, or drop the claim' });
    }
  }
  const failed = results.filter((r) => !r.ok).length;
  return { result: { dir, fetched: results.length - failed, failed, sources: results }, exitCode: failed ? 1 : 0 };
}

/**
 * Revisions: brings back the server-fetched sources a saved blog was verified against (sources/<sha256>/ in storage),
 * so the claims of unchanged sentences verify again. Fetch a source again (fetch-source) to check it for newer rules.
 */
async function cmdRestoreSources({ opts }) {
  ensureAuth();
  const itemId = needUuid(opts, 'item');
  const dir = path.resolve(optStr(opts, 'dir') || defaultSourcesDir());
  const item = await store.getItem(itemId);
  if (!item) throw new UsageError(`item ${itemId} not found`);
  const claims = Array.isArray(item.body?.claims) ? item.body.claims : [];
  if (!claims.length) throw new UsageError(`item ${itemId} has no stored claims; fetch the sources again with fetch-source`);
  const seen = new Map();
  for (const c of claims) for (const q of [c, ...(c.extra_quotes || [])]) if (q.sha256 && SHA_RE.test(q.sha256) && !seen.has(q.sha256)) seen.set(q.sha256, q);
  const restored = [];
  for (const q of seen.values()) {
    try {
      const meta = JSON.parse((await store.downloadFile(sourcePaths(q.sha256).meta)).toString('utf8'));
      const buffer = await store.downloadFile(sourcePaths(q.sha256, meta.kind).raw);
      if (sha256(buffer) !== q.sha256) throw new Error('stored source does not match its sha256');
      const entry = await recordSource(dir, { url: q.source_url, finalUrl: meta.final_url || undefined, buffer, mime: meta.mime, origin: 'server', fetchedAt: meta.fetched_at, server: { ...meta, raw_path: sourcePaths(q.sha256, meta.kind).raw, text_path: meta.kind === 'pdf' ? sourcePaths(q.sha256, 'pdf').raw : sourcePaths(q.sha256).text } });
      restored.push({ ok: true, url: q.source_url, sha256: entry.sha256, fetched_at: entry.fetched_at });
    } catch (err) {
      restored.push({ ok: false, url: q.source_url, error: `${errorMessage(err)} (older blogs kept their sources elsewhere: fetch the source again with fetch-source)` });
    }
  }
  const failed = restored.filter((r) => !r.ok).length;
  return { result: { dir, restored: restored.length - failed, failed, sources: restored, note: 'restored sources keep their original fetched_at; fetch a source again (fetch-source) to check it for newer rules' }, exitCode: failed ? 1 : 0 };
}


/**
 * Sources = unique external https links in the post, in order of appearance. A title from meta.json's sources
 * ("Publisher: page title (Mon YYYY)") wins over the link's anchor text.
 */
function extractSources(markdown, titled = []) {
  const titles = new Map((Array.isArray(titled) ? titled : []).filter((s) => s?.url && s?.title).map((s) => [String(s.url).trim(), String(s.title).trim()]));
  const seen = new Set();
  const out = [];
  for (const m of String(markdown).matchAll(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g)) {
    const url = m[2];
    if (/dhitiservices\.com/i.test(url) || seen.has(url)) continue;
    seen.add(url);
    out.push({ title: titles.get(url) || m[1].replace(/[*_`]/g, '').trim(), url });
  }
  return out;
}

/**
 * Target market of a post (owner step 8, Dec 2026; shown in Review): meta.json `market` or a frontmatter `market`,
 * "india" (India-only readers) or "international". Not set -> null (Review says "Not set"; nothing is guessed).
 */
export function marketOf(v) {
  if (v === undefined || v === null || v === '') return null;
  const m = String(v).trim().toLowerCase();
  if (m === 'india' || m === 'international') return m;
  throw new UsageError(`market must be "india" or "international" (got ${JSON.stringify(String(v).slice(0, 40))})`);
}

/** meta.json: { primary_keyword, secondary_keywords[], faq[{q,a}], sources[{title,url}], market } (all optional). */
async function readMeta(file) {
  if (!file) return {};
  const meta = await jsonArg(file, 'meta');
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw new UsageError('--meta must be a JSON object {primary_keyword, secondary_keywords, faq, sources}');
  return meta;
}

// Blog covers (owner, 7 Dec 2026): premium licensed stock, at least 4000 px on the long edge, saved at 2400x1350 WebP q85.
export const COVER_WIDTH = 2400;
export const COVER_HEIGHT = 1350;
export const COVER_QUALITY = 85;
export const COVER_SOURCE_MIN = 4000;
export const COVER_OPTIONS = 3;

/** Problems with a new post's cover stock entry: premium Magnific stock, or an owner-library photo the owner picked. */
export function coverStockProblems(s, label = 'cover') {
  if (!s) return [`${label}: no stock entry`];
  if (s.provider === 'library') return s.owner_pick === true ? [] : [`${label} (${s.id}) is an owner-library photo; use one only when the owner picked it ("owner_pick": true)`];
  const premium = s.premium === true || String(s.license ?? '').toLowerCase() === 'premium';
  return premium ? [] : [`${label} (${s.id}) is not premium stock; covers use premium licensed photos only (stock_search license: "premium")`];
}

/** 2400x1350 WebP q85 cover, attention crop (or --focus). strict: the source must be >= 4000 px on the long edge. */
export async function makeCover(photo, focus, { strict = false } = {}) {
  const meta = await sharp(photo, { failOn: 'none', limitInputPixels: false }).metadata();
  if (!meta.width || !meta.height) throw new UsageError(`cover ${photo} is not a readable image`);
  const w = meta.orientation >= 5 ? meta.height : meta.width;
  const h = meta.orientation >= 5 ? meta.width : meta.height;
  const long = Math.max(w, h);
  if (strict && long < COVER_SOURCE_MIN) throw new UsageError(`cover ${photo} is only ${w}x${h}; a blog cover needs the full premium file, at least ${COVER_SOURCE_MIN} px on the long edge`);
  if (w < 1200 || h < 675) throw new UsageError(`cover ${photo} is only ${w}x${h}; download the full-resolution stock file (>= ${COVER_SOURCE_MIN} px on the long edge)`);
  if (long < COVER_SOURCE_MIN) log.warn(`cover ${photo} is ${w}x${h}; a blog cover needs at least ${COVER_SOURCE_MIN} px on the long edge`);
  let pipeline;
  if (focus) {
    renderersLoaded = true;
    const { loadPhoto } = await import('./render/browser.js');
    pipeline = await loadPhoto(photo, { width: COVER_WIDTH, height: COVER_HEIGHT, focus });
  } else {
    pipeline = sharp(photo, { failOn: 'none', limitInputPixels: false }).rotate().resize({ width: COVER_WIDTH, height: COVER_HEIGHT, fit: 'cover', position: sharp.strategy.attention });
  }
  const buffer = await pipeline.webp({ quality: COVER_QUALITY, effort: 5, smartSubsample: true }).toBuffer();
  return { buffer, width: COVER_WIDTH, height: COVER_HEIGHT, source: { width: w, height: h, format: meta.format } };
}

/** --cover-options: exactly 3 distinct premium (non-AI) stock options with previews; the chosen cover is one of them and comes first. */
async function readCoverOptions(file, chosen) {
  const list = normalizeStock(await jsonArg(file, 'cover-options'), 'cover-options');
  const problems = [...coverStockProblems(chosen, 'the cover')];
  if (list.length !== COVER_OPTIONS) problems.push(`--cover-options has ${list.length} option(s); shortlist exactly ${COVER_OPTIONS}`);
  if (new Set(list.map(stockKey)).size !== list.length) problems.push('--cover-options repeats a photo');
  list.forEach((o, i) => {
    problems.push(...coverStockProblems(o, `cover option ${i + 1}`));
    if (!/^https:\/\//.test(o.url_preview)) problems.push(`cover option ${i + 1} (${o.id}) needs an https url_preview the owner can see`);
  });
  const at = list.findIndex((o) => stockKey(o) === stockKey(chosen));
  if (chosen.provider !== 'library' && at < 0) problems.push(`the chosen cover (${chosen.id}) is not one of the --cover-options`);
  if (problems.length) throw new UsageError(problems.join('; '));
  const pick = (o) => ({ provider: o.provider, id: o.id, title: o.title, url_preview: o.url_preview, ...(o.width ? { width: o.width } : {}), ...(o.height ? { height: o.height } : {}) });
  return at < 0 ? list.map(pick) : [list[at], ...list.filter((_, i) => i !== at)].map((o, i) => ({ ...pick(o), chosen: i === 0 }));
}

async function cmdSaveBlog({ opts }) {
  ensureAuth();
  // --refresh <slug>: an update of a post that is already live (revisions.md section 8), not a new post. It keeps the
  // live post's address, date, order and photo; `updated` is its go-live day. The owner approves it in Review like any
  // blog, and only then does the publisher write it over content/blog/<slug>.md.
  const refreshSlug = optStr(opts, 'refresh');
  // A revision of an update (--item) keeps the reasons and the Search Console numbers it was started with.
  const refresh = refreshSlug ? await refreshTarget(refreshSlug, opts, { needReason: !optStr(opts, 'item') || Boolean(optStr(opts, 'reason')) }) : null;
  const topicId = refresh && !optStr(opts, 'topic') ? null : needUuid(opts, 'topic');
  const mdFile = path.resolve(need(opts, 'md'));
  if (refresh && (optStr(opts, 'cover') || optStr(opts, 'stock'))) throw new UsageError(`an update keeps the photo the live post already uses (src/assets/photos/${refresh.live.image}); leave out --cover and --stock`);
  const coverFile = refresh ? refresh.photo : path.resolve(need(opts, 'cover', 'a downloaded Magnific stock photo'));
  const stockFile = refresh ? null : need(opts, 'stock', 'JSON with the Magnific id/title/url_preview of the cover');
  const claimsFile = need(opts, 'claims', 'claims.json: every factual sentence mapped to a source the engine fetched (playbook/blog-writing.md section 1)');
  const factcheckFile = need(opts, 'factcheck', 'factcheck.json: the independent fact-checker\'s verdict for every claim (playbook/blog-editing.md step 4; cli.js factcheck-sheet)');
  const itemId = optStr(opts, 'item') ? needUuid(opts, 'item') : undefined;
  if (!existsSync(mdFile)) throw new UsageError(`--md not found: ${mdFile}`);
  if (!existsSync(coverFile)) throw new UsageError(refresh ? `the live post's photo ${coverFile} is not in this checkout` : `--cover not found: ${coverFile}`);
  const stock = refresh
    ? [{ provider: 'site', id: refresh.live.image, title: 'The photo the live post already uses (unchanged by this update)', url_preview: `${config.siteUrl}/blog/${refresh.slug}/` }]
    : normalizeStock(await jsonArg(stockFile, 'stock'), 'stock');
  if (!stock.length) throw new UsageError('--stock must describe the cover photo ({"id","title","url_preview"})');
  const meta = await readMeta(optStr(opts, 'meta'));
  const ownerNote = optStr(opts, 'owner-note')?.trim().slice(0, 1000) || null;

  const topic = topicId ? await store.getTopic(topicId) : null;
  if (topicId && !topic) throw new UsageError(`topic ${topicId} not found`);
  const text = await fs.readFile(mdFile, 'utf8');
  let extra = {};
  try {
    extra = matter(text, {}).data || {};
  } catch {
    /* reported by the check */
  }

  // A revision keeps its slug, so its own (unpublished) slug never counts as a collision.
  let prev = null;
  if (itemId) prev = await store.getItem(itemId);
  if (prev && isRefresh(prev) !== Boolean(refresh)) {
    throw new UsageError(isRefresh(prev) ? `item ${itemId} is an update of the live post "${prev.body.refresh.slug}"; save it again with --refresh ${prev.body.refresh.slug}` : `item ${itemId} is a new post, not an update of a live post; save it without --refresh`);
  }
  if (prev && refresh && prev.body.refresh.slug !== refresh.slug) throw new UsageError(`item ${itemId} updates "${prev.body.refresh.slug}", not "${refresh.slug}"`);
  // A new post: a premium cover, and the 3 premium options the owner sees on the approval screen (the chosen one first).
  const coverOptions = refresh ? null : await readCoverOptions(need(opts, 'cover-options', `JSON array of the ${COVER_OPTIONS} premium cover options shortlisted for the owner (the chosen cover among them)`), stock[0]);
  if (prev && refresh && !refresh.reasons.length) {
    refresh.reasons = Array.isArray(prev.body.refresh.reasons) ? prev.body.refresh.reasons.filter((r) => UPDATE_REASONS.includes(r)) : [];
    refresh.search = prev.body.refresh.search ?? null;
    refresh.regulation = prev.body.refresh.regulation ?? null;
    if (refresh.reasons.includes('regulation') && !refresh.regulation) throw new UsageError('--recheck is required: the stored regulation update has no re-check record');
    if (!refresh.reasons.length) throw new UsageError('--reason is required: the stored update has no reasons');
  }
  const slug = refresh ? refresh.slug : optStr(opts, 'slug') || (prev?.body?.slug && !extra.slug && extra.image === `${prev.body.slug}.webp` ? prev.body.slug : undefined);
  const reviewFile = refresh ? optStr(opts, 'review') : need(opts, 'review', 'review.json: the fresh reviewer\'s 10 scores (playbook/blog-editing.md step 1; cli.js review-sheet)');
  const reviewIn = reviewFile ? await jsonArg(reviewFile, 'review') : undefined;
  const check = await checkBlogText(text, { file: mdFile, slug, ...HARD_RULES, faq: faqOf(meta), standard: await standardOpts(meta, mdFile, reviewIn, { requireReview: !refresh }), ...(refresh ? { allowExisting: true, liveImage: refresh.live.image, liveBody: refresh.live.content } : {}) });
  if (check.passed) check.messages.push(...updateProblems(check.frontmatter, check.markdown, refresh));
  if (check.messages.length) {
    const err = new Error(`blog check failed: ${check.messages.join('; ')}`);
    err.details = { passed: false, messages: check.messages, warnings: check.warnings, words: check.words, sections: check.sections, slug: check.slug };
    throw err;
  }
  const faq = faqOf(meta, extra);
  const market = marketOf(meta.market ?? extra.market);

  // The go-live slot the owner's Approve will use as it is (schedule.js): never past, one blog a day, the weekly cap.
  // The writer date-checks the post for one day (blog-writing.md 1.9: every deadline against the go-live day) and
  // writes that day as `date`. A draft checked for another day is refused here, before anything is written: its
  // deadlines may be wrong on the real go-live day. `cli.js slot --topic <id> [--item <id>]` prints this day first.
  const slot = await blogSlot({ topic, selfId: itemId ?? null, prev, refresh: Boolean(refresh) });
  const dateKey = refresh ? 'updated' : 'date';
  // A check-only update (a regulation re-check that found no change) keeps the live `updated`: the text is the same.
  const checkOnly = Boolean(refresh) && isCheckOnly(refresh);
  if (!checkOnly && check.frontmatter[dateKey] !== slot.date) {
    const err = new UsageError(`go-live is ${slot.date} 10:00 IST${slot.moved ? ` (moved from ${slot.from || 'no planned date'}: ${slot.reason})` : ''}, but the draft was written for ${dateKey} "${check.frontmatter[dateKey] ?? ''}". Redo the date check (blog-writing.md section 1, point 9) for ${slot.date}, set ${dateKey}: "${slot.date}" in the frontmatter${refresh ? ` (date stays "${refresh.live.date}", the day the post first went live)` : ''}, then run check-blog and the fact-check again for any sentence you change`);
    err.details = { passed: false, slot: { date: slot.date, moved: slot.moved, reason: slot.reason, planned: slot.from }, [`draft_${dateKey}`]: check.frontmatter[dateKey] ?? null };
    throw err;
  }
  const slotDateWarnings = dateWarnings(blogReaderText({ frontmatter: check.frontmatter, markdown: check.markdown, meta: { faq } }), slot.date);

  // The claims ledger: no override. A wrong or unsourced fact never reaches the owner. The engine server repeats
  // this check with its own copies of the sources and refuses the save if anything differs.
  const ledger = await checkLedger(claimsFile, { markdown: check.markdown, frontmatter: check.frontmatter, faq, sourcesDir: optStr(opts, 'sources-dir'), factcheckFile });
  if (!ledger.passed) {
    const err = new Error(`claims check failed with ${ledger.messages.length} problem(s); fix or remove each sentence: ${ledger.messages.slice(0, 3).join(' | ')}${ledger.messages.length > 3 ? ' | ...' : ''}`);
    err.details = { passed: false, claims: { messages: ledger.messages, warnings: ledger.warnings, stats: ledger.stats } };
    throw err;
  }
  if (topic?.category && check.frontmatter.category !== topic.category) log.warn(`category "${check.frontmatter.category}" differs from the topic's "${topic.category}"`);

  // Other blog items (not yet published) must not already use this slug. An update only clashes with another open
  // update of the same live post (the published item that first put it live is not a clash).
  const others = await store.listItems({ type: 'blog' }, { limit: 500 });
  const clash = refresh
    ? others.find((i) => i.id !== itemId && i.body?.slug === check.slug && (isRefresh(i) ? OPEN_UPDATE_STATUSES.includes(i.status) : !['rejected', 'failed', 'published'].includes(i.status)))
    : others.find((i) => i.id !== itemId && i.body?.slug === check.slug && !['rejected', 'failed'].includes(i.status));
  if (clash) {
    throw new UsageError(refresh
      ? `an update of "${check.slug}" is already open: blog item ${clash.id} (${clash.status}); revise that one (revisions.md section 8) instead of starting another`
      : `slug "${check.slug}" is already used by blog item ${clash.id} (${clash.status}); pick another slug`);
  }

  // Duplicate-topic check of a new post, shown to the owner before Approve (never a block; a failed lookup = "Not run").
  const primaryKeyword = meta.primary_keyword ?? extra.primary_keyword ?? topic?.primary_keyword ?? '';
  let topicChecked = null;
  if (!refresh) {
    try {
      const [posts, topics] = await Promise.all([listExistingPosts(), store.listRecentTopics(8)]);
      topicChecked = topicCheck({ keyword: primaryKeyword, title: check.frontmatter.title, slug: check.slug, posts: posts.filter((p) => !p.error), items: others, topics, selfId: itemId ?? null, topicId });
    } catch (e) {
      log.warn(`duplicate-topic check not run: ${errorMessage(e)}`);
    }
  }

  const cover = refresh ? await livePhoto(coverFile) : await makeCover(coverFile, optStr(opts, 'focus'), { strict: true });
  const frontmatter = refresh
    ? { ...check.frontmatter, image: refresh.live.image, date: refresh.live.date, order: refresh.live.order, updated: checkOnly ? (refresh.live.updated || undefined) : slot.date }
    : { ...check.frontmatter, image: `${check.slug}.webp`, date: slot.date };
  const body = {
    slug: check.slug,
    frontmatter,
    markdown: check.markdown,
    word_count: check.words,
    meta: {
      primary_keyword: primaryKeyword,
      ...(market ? { market } : {}),
      secondary_keywords: Array.isArray(meta.secondary_keywords) ? meta.secondary_keywords : Array.isArray(extra.secondary_keywords) ? extra.secondary_keywords : topic?.secondary_keywords ?? [],
      faq,
      ...(typeof meta.snippet === 'string' && meta.snippet.trim() ? { snippet: meta.snippet.trim() } : {}),
    },
    ...(check.review ? { review: check.review } : {}),
    sources: extractSources(check.markdown, meta.sources),
    ...(topicChecked ? { topic_check: topicChecked } : {}),
    claims: storedClaims(ledger.claims),
    claims_check: { passed: true, stats: ledger.stats, warnings: ledger.warnings, checked_at: new Date().toISOString() },
    owner_note: refresh ? refreshOwnerNote(refresh, frontmatter, check.words, ownerNote) : ownerNote,
    checks: { passed: true, messages: [], warnings: check.warnings, sections: check.sections, minutes: check.minutes, checked_at: new Date().toISOString() },
    cover_stock: { id: stock[0].id, title: stock[0].title, provider: stock[0].provider, url_preview: stock[0].url_preview },
    ...(coverOptions ? { cover_options: coverOptions } : {}),
    ...(refresh ? { refresh: { slug: refresh.slug, reasons: refresh.reasons, live: refresh.liveRecord, ...(refresh.search ? { search: refresh.search } : {}), ...(refresh.regulation ? { regulation: refresh.regulation } : {}), ...(checkOnly ? { check_only: true } : {}) } } : {}),
  };
  // Every source must be one the engine server fetched (it keeps them under sources/<sha256>/).
  const notServer = ledger.claims.flatMap((c) => [c, ...(c.extra_quotes || [])]).filter((q) => q.sha256 && !q.source_text_path);
  if (notServer.length) throw new UsageError(`${new Set(notServer.map((q) => q.source_url)).size} source(s) were not fetched by the engine server (for example ${notServer[0].source_url}); run fetch-source for them and check again`);
  // The server's own check of this exact body BEFORE the item is touched: a refusal leaves the item (and a revision's
  // previous version, still in Review) exactly as it was.
  await serverPreflight(body);

  const itemTitle = refresh ? `${checkOnly ? 'Re-check' : 'Update'}: ${frontmatter.title}` : frontmatter.title;
  const ctx = await openItem({ itemId, type: 'blog', topicId, title: itemTitle });
  try {
    if (!ctx.isNew && ctx.item.topic_id && ctx.item.topic_id !== topicId) throw new UsageError(`item ${ctx.item.id} belongs to topic ${ctx.item.topic_id}, not ${topicId}`);
    const assets = await replaceAssets(ctx.item.id, ctx.version, [
      {
        name: 'cover.webp',
        buffer: cover.buffer,
        mime: 'image/webp',
        kind: 'blog_cover',
        width: cover.width ?? COVER_WIDTH,
        height: cover.height ?? COVER_HEIGHT,
        position: 0,
        meta: { stock, source: cover.source, alt: frontmatter.imageAlt },
      },
    ], ctx);
    const item = await store.updateItem(ctx.item.id, {
      title: itemTitle,
      status: 'pending_review',
      body,
      version: ctx.version,
      scheduled_for: slot.scheduled_for,
      feedback: null,
      error: null,
    });
    const topicPatch = !topic ? {} : {
      ...(topic.status === 'planned' ? { status: 'producing' } : {}),
      ...(topic.planned_publish_date !== slot.date ? { planned_publish_date: slot.date } : {}),
    };
    if (topic && !refresh && Object.keys(topicPatch).length) await store.updateTopic(topicId, topicPatch).catch((e) => log.warn(`topic ${topicId}: ${e.message}`));
    if (slot.moved) log.warn(`go-live moved to ${slot.date} 10:00 IST: ${slot.reason}`);
    // A revision whose go-live day changed: the creatives already made for the old day are date-checked again.
    const prevDay = prev ? slotDateOf(prev) : null;
    const creatives = prev && prevDay !== slot.date ? await creativesToRecheck(ctx.item.id, slot.date) : [];
    return {
      id: item.id,
      version: item.version,
      status: item.status,
      slug: body.slug,
      title: item.title,
      scheduled_for: item.scheduled_for,
      ...(refresh ? { refresh: { slug: refresh.slug, reasons: refresh.reasons, live_date: refresh.live.date, updated: checkOnly ? (refresh.live.updated || null) : slot.date, ...(checkOnly ? { check_only: true } : {}) } } : {}),
      slot: { date: slot.date, moved: slot.moved, reason: slot.reason, planned: slot.from },
      words: check.words,
      sections: check.sections,
      warnings: [...check.warnings, ...ledger.warnings],
      date_warnings: slotDateWarnings,
      ...(creatives.length ? { creatives_to_recheck: creatives } : {}),
      claims: ledger.stats,
      server_check: item.body?.claims_check?.server ?? null,
      assets: assetSummary(assets),
    };
  } catch (err) {
    await failItem(ctx, err);
    if (ctx.restoredStatus) err.message = `${err.message} (item ${ctx.item.id} is back in ${ctx.restoredStatus}${ctx.assetRestoreError ? `; its previous cover could not be put back: ${ctx.assetRestoreError}` : ''})`;
    else if (ctx.saveLanded) err.message = `${err.message} (the save may have reached the server: item ${ctx.item.id} is no longer generating; check it with "item --id ${ctx.item.id}" before saving again)`;
    throw err;
  }
}

/** Blog items that hold a go-live day (schedule.js SLOT_STATUSES), newest first. */
const slotHolders = () => store.listItems({ type: 'blog', status: [...SLOT_STATUSES] }, { limit: 500 });

/**
 * The slot for a blog being saved: its current day (a revision) or the topic's planned day when that is still safe,
 * else the next free publish day.
 */
async function blogSlot({ topic, selfId, prev, refresh = false }) {
  const [settings, others] = await Promise.all([store.getSettings(), slotHolders()]);
  const planned = (prev ? slotDateOf(prev) : null) || (refresh ? null : topic?.planned_publish_date) || null;
  return planBlogSlot({ planned, others, selfId, settings, now: new Date(), time: config.publishTimeIST, refresh });
}

// ---------------------------------------------------------------------------------------------
// Updates of a live post (save-blog / check-blog / slot --refresh; revisions.md section 8)
// ---------------------------------------------------------------------------------------------

// Search Console reasons (step 3), the 60-day re-check of regulation posts (step 4, src/regulation.js) and a
// correction the owner asked for (owner_fix, e.g. the hard-rule fixes of 7 Dec 2026; --owner-note says what was asked).
const UPDATE_REASONS = ['low_ctr', 'boost', 'regulation', 'owner_fix'];
const SEARCH_REASONS = ['low_ctr', 'boost'];

/**
 * The live post an update replaces: content/blog/<slug>.md in REPO_ROOT (this checkout of main), the reasons
 * (--reason low_ctr|boost, comma-separated) and the measured Search Console numbers from a search-insights output (--insights <file>): the owner sees why the post is being changed.
 */
async function refreshTarget(slug, opts, { needReason = true } = {}) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new UsageError(`--refresh takes the slug of a live post (got "${slug}")`);
  const live = (await listExistingPosts()).find((p) => p.slug === slug);
  if (!live || live.error) throw new UsageError(`--refresh ${slug}: content/blog/${slug}.md is not in this checkout${live?.error ? ` (${live.error})` : ''}; an update is only for a post that is live on the site (pull main first)`);
  if (!live.image) throw new UsageError(`content/blog/${slug}.md has no image`);
  const reasonsRaw = optStr(opts, 'reason');
  if (!reasonsRaw && needReason) throw new UsageError(`--reason is required with --refresh: ${UPDATE_REASONS.join(', ')} (comma-separated when more than one applies)`);
  const reasons = [...new Set(String(reasonsRaw || '').split(',').map((r) => r.trim()).filter(Boolean))];
  const badReason = reasons.find((r) => !UPDATE_REASONS.includes(r));
  if (badReason) throw new UsageError(`--reason "${badReason}" is not one of ${UPDATE_REASONS.join(', ')}`);
  let search = null;
  const insightsFile = optStr(opts, 'insights');
  if (reasons.includes('owner_fix') && needReason && !optStr(opts, 'owner-note')) throw new UsageError('--owner-note "<what the owner asked to change>" is required for an owner_fix update (the owner reads it above the update)');
  if (reasons.some((r) => SEARCH_REASONS.includes(r)) && needReason) {
    if (!insightsFile) throw new UsageError('--insights <search-insights.json> is required for a low_ctr or boost update (the measured numbers the owner sees)');
    const ins = await readJsonFile(insightsFile, 'search-insights');
    const hits = [...(ins?.low_ctr || []).map((e) => ['low_ctr', e]), ...(ins?.boost || []).map((e) => ['boost', e])].filter(([, e]) => e?.slug === slug);
    for (const r of reasons.filter((x) => SEARCH_REASONS.includes(x))) {
      if (!hits.some(([k]) => k === r)) throw new UsageError(`${insightsFile} does not list "${slug}" under ${r}; run search-insights again and use only what it lists`);
    }
    const e = hits[0][1];
    const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
    search = { source: 'Google Search Console (site report, metrics_daily)', kind: 'measured', day: ins.day ?? null, window: ins.window ?? null, impressions: n(e.impressions), clicks: n(e.clicks), ctr: n(e.ctr), position: n(e.position), lists: hits.map(([k]) => k) };
  }
  const liveRecord = { sha256: sha256(Buffer.from(live.raw, 'utf8')), date: live.date, order: live.order, image: live.image, title: live.title, seo_title: live.seo_title || null, description: live.description, words: live.words };
  // A regulation update carries its re-check: each changed rule with the old text, the new text and the official link.
  const regulation = reasons.includes('regulation') ? await readRecheck(opts, { slug, liveSha: liveRecord.sha256, liveBody: live.content }) : null;
  return { slug, live, reasons, search, regulation, liveRecord, photo: path.join(config.repoRoot, 'src', 'assets', 'photos', live.image) };
}

/**
 * Reads and checks --recheck <recheck.json> (src/regulation.js) against the live post and the sources the engine
 * fetched: official site, fetched within SOURCE_FRESH_DAYS of the re-check, the quote on the page as fetched.
 * Refuses with every problem; returns the record stored with the update.
 */
async function readRecheck(opts, { slug, liveSha, liveBody }) {
  const file = optStr(opts, 'recheck');
  if (!file) throw new UsageError('--recheck <recheck.json> is required for a regulation update or check: every rule the post states, re-checked against its official source (revisions.md section 9)');
  const data = await readJsonFile(file, 'recheck');
  const { problems, record } = recheckProblems(data, { slug, liveSha, liveBody, today: todayIST() });
  if (record) problems.push(...(await recheckSourceProblems(record, optStr(opts, 'sources-dir'))));
  if (problems.length) {
    const err = new UsageError(`recheck.json has ${problems.length} problem(s): ${problems.slice(0, 4).join(' | ')}${problems.length > 4 ? ' | ...' : ''}`);
    err.details = { passed: false, recheck: { messages: problems } };
    throw err;
  }
  return record;
}

/** Each rule's official source must be one the engine fetched for this re-check, with the quote on it. */
async function recheckSourceProblems(record, sourcesDir) {
  const dir = sourcesDir ? path.resolve(sourcesDir) : defaultSourcesDir();
  const out = [];
  const oldest = /^\d{4}-\d{2}-\d{2}$/.test(record.checked_on || '') ? addDays(record.checked_on, -SOURCE_FRESH_DAYS) : null;
  for (const r of record.rules) {
    if (!isOfficialSource(r.source_url)) continue; // reported by recheckProblems
    const src = await resolveSource(dir, r.source_url);
    if (src.error) { out.push(`"${r.rule}": ${r.source_url} ${src.error}`); continue; }
    if (src.entry.final_url && !isOfficialSource(src.entry.final_url)) out.push(`"${r.rule}": ${r.source_url} redirects to ${src.entry.final_url}, which is not an official site`);
    const fetched = String(src.entry.fetched_at || '').slice(0, 10);
    if (oldest && !(fetched >= oldest)) out.push(`"${r.rule}": ${r.source_url} was fetched on ${fetched || 'an unknown day'}; fetch it again (fetch-source) for this re-check`);
    if (r.quote && !findQuote(r.quote, src.text).match) out.push(`"${r.rule}": the quote is not on ${r.source_url} as the engine fetched it; copy the words exactly from the official page`);
  }
  return out;
}

/** What an update must keep and must change (empty for a new post, except that a new post has no `updated`). */
function updateProblems(fm, markdown, refresh) {
  if (!refresh) return fm.updated ? ['updated is only for an update of a live post (save-blog --refresh <slug>); a new post has no updated date'] : [];
  const { live, reasons } = refresh;
  const out = [];
  if ((fm.regulation ?? null) !== (live.regulation ?? null)) out.push(live.regulation === null ? 'an update keeps the live post\'s regulation flag: the live post has none, so leave regulation out' : `an update keeps the live post's regulation flag: set regulation: ${live.regulation}`);
  if (reasons.includes('regulation')) out.push(...recheckDraftProblems(refresh.regulation, { markdown, frontmatter: fm }));
  if (fm.date !== live.date) out.push(`an update keeps the live post's date: set date: "${live.date}" (the new go-live day goes in updated)`);
  if (String(fm.order) !== String(live.order)) out.push(`an update keeps the live post's order: set order: ${live.order}`);
  if (fm.image !== live.image) out.push(`an update keeps the live post's photo: set image: "${live.image}"`);
  const norm = (t) => String(t ?? '').replace(/\r\n/g, '\n').trim();
  const sameText = sameBody(markdown, live.content);
  const sameMeta = ['title', 'seo_title', 'description', 'imageAlt', 'category'].every((k) => norm(fm[k]) === norm(live[k]));
  if (isCheckOnly(refresh)) {
    // A regulation re-check that found no change: only last_checked may change (revisions.md section 9).
    if (!sameText || !sameMeta || reasons.length > 1) out.push('the re-check found no changed rule, so this is a check-only update: the text, title, page title, description, alt text and category stay exactly as live (only last_checked changes). A change for another reason is its own update');
    if (norm(fm.updated) !== norm(live.updated)) out.push(live.updated ? `a check-only update keeps updated: "${live.updated}"` : 'a check-only update has no updated date (the text does not change); leave it out');
  } else {
    if (!fm.updated) out.push('an update needs updated: "<go-live day>" (slot --refresh <slug> prints it)');
    if (sameText && sameMeta) out.push('nothing changed: the draft is the live post as it is');
  }
  if (reasons.includes('low_ctr')) {
    if (!fm.seo_title || norm(fm.seo_title) === norm(live.seo_title)) out.push(`a low-CTR update proposes a NEW seo_title (42 to 57 characters, primary keyword first); the live page title is "${live.seo_title || live.title} | Dhiti"`);
    if (norm(fm.description) === norm(live.description)) out.push('a low-CTR update proposes a NEW description (130 to 155 characters)');
  }
  if (reasons.includes('boost') && sameText) out.push('a boost update changes the post itself: a 40 to 60 word direct answer near the top, more depth, more internal links');
  return out;
}

/** The live photo, stored unchanged as the update's cover (the publisher never rewrites it). */
async function livePhoto(file) {
  const buffer = await fs.readFile(file);
  const m = await sharp(buffer, { failOn: 'none' }).metadata();
  if (m.format !== 'webp') throw new UsageError(`the live photo ${file} is not a WebP file`);
  return { buffer, width: m.width, height: m.height, source: { width: m.width, height: m.height, format: m.format, live_photo: path.relative(config.repoRoot, file) } };
}

/** The note the owner reads above an update in Review: what is changing on the live page, and why (measured). */
function refreshOwnerNote(refresh, fm, words, extra) {
  const { live, search, slug } = refresh;
  const lines = [isCheckOnly(refresh)
    ? `This is a RE-CHECK of a post that is already live (${config.siteUrl}/blog/${slug}/, live since ${live.date}), not a new post. Approve publishes only the new last_checked date; the text, title, dates and photo stay as they are.`
    : `This is an UPDATE of a post that is already live (${config.siteUrl}/blog/${slug}/, live since ${live.date}), not a new post. Approve publishes it over the live page: same address, date and photo, with "updated" set to the day it goes live.`];
  lines.push(...regulationNoteLines(refresh.regulation));
  if (search) {
    const bits = [`${search.impressions} impressions`, `${search.clicks} clicks`, search.ctr !== null ? `CTR ${Math.round(search.ctr * 10000) / 100}%` : null, search.position !== null ? `average position ${search.position}` : null].filter(Boolean);
    lines.push(`Why: Google Search Console, 7 days to ${search.day} (measured): ${bits.join(', ')} (${search.lists.map((k) => (k === 'low_ctr' ? 'few clicks for its impressions' : 'close to page 1')).join('; ')}).`);
  }
  const oldPage = `${live.seo_title || live.title} | Dhiti`;
  const newPage = `${fm.seo_title || fm.title} | Dhiti`;
  if (oldPage !== newPage) lines.push(`Page title in Google: "${oldPage}" becomes "${newPage}".`);
  if (String(live.description) !== String(fm.description)) lines.push(`Description in Google: "${live.description}" becomes "${fm.description}".`);
  if (live.title !== fm.title) lines.push(`Headline: "${live.title}" becomes "${fm.title}".`);
  lines.push(`Body text: ${live.words} words now, ${words} words in this update.`);
  if (extra) lines.push(extra);
  // A regulation update states each changed rule in full (old text, new text, link): room for several.
  return lines.join(' ').slice(0, refresh.regulation ? 6000 : 2000);
}

/**
 * The blog's creatives still waiting for the owner (pending_review, awaiting_voiceover, changes_requested), with the
 * dated lines that fall before the blog's new go-live day: they were made and date-checked for the old day, so the
 * run revises them (revisions.md) instead of leaving them in Review.
 */
async function creativesToRecheck(blogId, date) {
  const kids = await store.listItems({ parent_id: blogId }).catch((e) => (log.warn(`creatives of ${blogId}: ${e.message}`), []));
  return kids
    .filter((k) => ['pending_review', 'awaiting_voiceover', 'changes_requested'].includes(k.status))
    .map((k) => ({ id: k.id, type: k.type, status: k.status, title: k.title, date_warnings: dateWarnings(k.body || {}, date) }));
}

/** The engine server's read-only verdict on a blog body (verify_blog); refuses before anything is written. */
export async function serverPreflight(body) {
  let r;
  try {
    r = await store.verifyBlog(body);
  } catch (err) {
    if (store.isUnknownAction(err)) {
      log.warn('the engine server has no verify_blog; skipping the pre-check');
      return;
    }
    throw err;
  }
  if (r?.passed) return;
  const msgs = r?.messages || [];
  const err = new Error(`the engine server refused this version (nothing was changed; the item stays as it was): ${msgs.slice(0, 3).join(' | ')}${msgs.length > 3 ? ' | ...' : ''}`);
  err.details = { passed: false, server: { messages: msgs, warnings: r?.warnings ?? [] } };
  throw err;
}

// ---------------------------------------------------------------------------------------------
// reslot: every blog waiting for review gets a safe go-live slot (daily run, PLAYBOOK section 6)
// ---------------------------------------------------------------------------------------------

async function cmdReslot({ opts }) {
  ensureAuth();
  const dryRun = opts['dry-run'] === true;
  const only = optStr(opts, 'item') ? needUuid(opts, 'item') : null;
  if (!only && opts.pending !== true) throw new UsageError('usage: reslot --pending [--dry-run]  |  reslot --item <blogId> [--dry-run]');
  const [settings, blogs] = await Promise.all([store.getSettings(), slotHolders()]);
  const now = new Date();
  const byDate = (a, b) => String(a.scheduled_for ?? '9999').localeCompare(String(b.scheduled_for ?? '9999')) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''));
  const waiting = blogs.filter((b) => b.status === 'pending_review').sort(byDate);
  const todo = only ? waiting.filter((b) => b.id === only) : waiting;
  if (only && !todo.length) throw new UsageError(`blog ${only} is not waiting for review (only pending_review blogs are re-slotted)`);
  const held = blogs.filter((b) => !todo.includes(b));
  const items = [];
  const plan = (b) => planBlogSlot({ planned: slotDateOf(b), others: held, selfId: b.id, settings, now, time: config.publishTimeIST, refresh: isRefresh(b) });
  // Pass 1: blogs whose slot is still good keep it (earliest first), so a moved blog never pushes a good one out.
  const moving = [];
  for (const b of todo) {
    const p = plan(b);
    if (!p.moved && Date.parse(b.scheduled_for) === Date.parse(p.scheduled_for)) {
      held.push(b);
      items.push({ id: b.id, title: b.title, date: p.date, scheduled_for: b.scheduled_for, moved: false });
    } else moving.push(b);
  }
  // Pass 2: the others move to the next free slot.
  for (const b of moving) {
    const p = plan(b);
    const row = { id: b.id, title: b.title, from: b.scheduled_for ?? null, date: p.date, scheduled_for: p.scheduled_for, moved: true, reason: p.reason || 'the go-live time is not 10:00 IST' };
    if (!dryRun) {
      await store.updateItem(b.id, { scheduled_for: p.scheduled_for }, { expectStatus: 'pending_review' });
      if (b.topic_id) {
        const topic = await store.getTopic(b.topic_id).catch(() => null);
        if (topic && topic.planned_publish_date !== p.date) await store.updateTopic(b.topic_id, { planned_publish_date: p.date }).catch((e) => log.warn(`topic ${b.topic_id}: ${e.message}`));
      }
    }
    held.push({ ...b, scheduled_for: p.scheduled_for });
    items.push(row);
  }
  // Audit: is every blog in Review safe to approve as it is on its go-live day? A blog written and date-checked for
  // another day (a moved slot, or one that moved earlier) or with a page title that drops " | Dhiti" is listed in
  // needs_resave; the run re-saves it through the revisions flow (revisions.md section 1) the same day. Its creatives
  // still waiting for the owner are listed with the dated lines to re-check.
  const needsResave = [];
  for (const row of items) {
    const b = todo.find((x) => x.id === row.id);
    const r = blogReadiness(b, row.date);
    row.date_warnings = r.date_warnings;
    if (!r.problems.length) continue;
    const creatives = slotDateOf(b) !== row.date || (b.body?.frontmatter?.date && b.body.frontmatter.date !== row.date) ? await creativesToRecheck(b.id, row.date) : [];
    needsResave.push({ id: b.id, title: b.title, topic_id: b.topic_id ?? null, date: row.date, problems: r.problems, date_warnings: r.date_warnings, ...(creatives.length ? { creatives } : {}) });
  }
  return { moved: items.filter((i) => i.moved).length, kept: items.filter((i) => !i.moved).length, dry_run: dryRun, items, needs_resave: needsResave };
}

/**
 * slot --topic <id> [--item <id>]: the go-live day save-blog will give a blog (read-only): write and date-check the
 * draft for this day.
 * slot --free <n>: the next n free go-live days after today for planning (planning.md section 5): publish days only,
 * one blog a day, the weekly cap, counting blogs that hold a day and planned/producing/ready topics without one.
 */
async function cmdSlot({ opts }) {
  ensureAuth();
  if (opts.free !== undefined) {
    const n = Number(opts.free);
    if (!Number.isInteger(n) || n < 1 || n > 14) throw new UsageError('--free takes a count from 1 to 14');
    const [settings, blogs, topics] = await Promise.all([store.getSettings(), slotHolders(), store.listRecentTopics(8)]);
    const today = todayIST();
    const withBlog = new Set(blogs.map((b) => b.topic_id).filter(Boolean));
    const others = [...blogs];
    for (const t of topics || []) {
      if (['planned', 'producing', 'ready'].includes(t.status) && t.planned_publish_date && t.planned_publish_date > today && !withBlog.has(t.id)) {
        others.push({ id: `topic:${t.id}`, type: 'blog', status: 'pending_review', title: t.title, scheduled_for: istToUTC(t.planned_publish_date, config.publishTimeIST) });
      }
    }
    const from = new Date(istToUTC(addDays(today, 1), '00:00'));
    const dates = [];
    for (let i = 0; i < n; i++) {
      const p = planBlogSlot({ planned: null, others, settings, now: from, time: config.publishTimeIST, leadHours: 0 });
      dates.push(p.date);
      others.push({ id: `free:${i}`, type: 'blog', status: 'pending_review', scheduled_for: p.scheduled_for });
    }
    return { dates };
  }
  const refreshSlug = optStr(opts, 'refresh');
  if (refreshSlug) {
    // An update of a live post: the next 10:00 IST at least 2 hours ahead (it holds no day and is not counted).
    const live = (await listExistingPosts()).find((p) => p.slug === refreshSlug && !p.error);
    if (!live) throw new UsageError(`content/blog/${refreshSlug}.md is not in this checkout; an update is only for a live post`);
    const itemId = optStr(opts, 'item') ? needUuid(opts, 'item') : null;
    const prev = itemId ? await store.getItem(itemId) : null;
    if (itemId && !prev) throw new UsageError(`item ${itemId} not found`);
    const slot = await blogSlot({ topic: null, selfId: itemId, prev, refresh: true });
    return { date: slot.date, scheduled_for: slot.scheduled_for, moved: slot.moved, reason: slot.reason, live_date: live.date, how: `keep date: "${live.date}", order: ${live.order} and image: "${live.image}" as they are; write and date-check the update for ${slot.date} (blog-writing.md section 1, point 9) and set updated: "${slot.date}"` };
  }
  const topicId = needUuid(opts, 'topic');
  const itemId = optStr(opts, 'item') ? needUuid(opts, 'item') : null;
  const topic = await store.getTopic(topicId);
  if (!topic) throw new UsageError(`topic ${topicId} not found`);
  const prev = itemId ? await store.getItem(itemId) : null;
  if (itemId && !prev) throw new UsageError(`item ${itemId} not found`);
  const slot = await blogSlot({ topic, selfId: itemId, prev });
  return { date: slot.date, scheduled_for: slot.scheduled_for, moved: slot.moved, reason: slot.reason, planned: slot.from, how: `write and date-check the post for ${slot.date} (blog-writing.md section 1, point 9) and set date: "${slot.date}"; save-blog refuses a draft dated for another day` };
}

// ---------------------------------------------------------------------------------------------
// Creatives
// ---------------------------------------------------------------------------------------------

const KIND_TYPE = { carousel: 'carousel', graphic: 'graphic', video: 'video' };

/**
 * Loads a creative spec. Local media paths are resolved relative to the spec file. Returns
 * { body, media: [{ref: {obj,key}, file, kind:'photo'|'clip', name, stock}] }.
 */
async function loadSpec(kind, specFile) {
  const full = path.resolve(specFile);
  const raw = await readJsonFile(full, `${kind} spec`);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new UsageError(`${kind} spec must be a JSON object`);
  const body = structuredClone(raw);
  const dir = path.dirname(full);
  const media = [];
  const add = (obj, key, mkind, name, label) => {
    const file = resolveLocal(obj[key], dir, label);
    if (!file) return;
    obj[key] = file;
    media.push({ obj, key, file, kind: mkind, name, stock: normalizeStock(obj.stock, `${label}.stock`) });
  };
  if (kind === 'carousel') {
    if (!Array.isArray(body.slides) || !body.slides.length) throw new UsageError('carousel spec needs slides[]');
    body.slides.forEach((s, i) => add(s, 'photo', 'photo', `slide-${String(i + 1).padStart(2, '0')}`, `slides[${i}].photo`));
  } else if (kind === 'graphic') {
    add(body, 'photo', 'photo', 'photo', 'photo');
  } else if (kind === 'video') {
    if (!Array.isArray(body.scenes) || !body.scenes.length) throw new UsageError('video spec needs scenes[]');
    body.scenes.forEach((s, i) => {
      const n = `scene-${String(i + 1).padStart(2, '0')}`;
      if (s.clip) add(s, 'clip', 'clip', n, `scenes[${i}].clip`);
      if (s.photo) add(s, 'photo', 'photo', `${n}-photo`, `scenes[${i}].photo`);
    });
    if (body.voiceover_path) body.voiceover_path = resolveLocal(body.voiceover_path, dir, 'voiceover_path');
  }
  // A top-level "stock" list may name each file ({file, provider, id, ...}): attach those entries to the media
  // that use the file, so every asset keeps its own licence trail (playbook spec shape).
  if (Array.isArray(raw.stock)) {
    raw.stock.forEach((entry, i) => {
      if (!entry || typeof entry !== 'object' || !entry.file) return;
      const file = resolveLocal(entry.file, dir, `stock[${i}].file`);
      for (const m of media) if (m.file === file && !m.stock.length) m.stock = normalizeStock(entry, `stock[${i}]`);
    });
  }
  // Every asset that embeds a file carries its own licence trail (carousel slide rows read slides[i].stock).
  for (const m of media) if (m.stock.length && !m.obj.stock) m.obj.stock = m.stock.length === 1 ? m.stock[0] : m.stock;
  if (body.stock !== undefined) body.stock = normalizeStock(body.stock, 'stock');
  return { body, media };
}

// ---------------------------------------------------------------------------------------------
// Set-level checks (v3.2)
// ---------------------------------------------------------------------------------------------

/** Every {provider,id} stock entry anywhere in a stored body (slides[].stock, scenes[].stock, stock, cover_stock). */
function stockIdsIn(value, out = new Set()) {
  if (Array.isArray(value)) value.forEach((v) => stockIdsIn(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if ((k === 'stock' || k === 'cover_stock') && v) {
        for (const e of Array.isArray(v) ? v : [v]) {
          if (e && typeof e === 'object' && (e.id ?? e.library_asset_id) != null) out.add(`${String(e.provider || 'magnific').toLowerCase()}:${e.id ?? e.library_asset_id}`);
        }
      } else stockIdsIn(v, out);
    }
  }
  return out;
}

/**
 * One photo or clip per creative across a blog's set: a creative may not reuse a stock file that the blog cover or
 * another creative of the same blog already uses (the cover stays on the blog and its link previews only).
 */
async function assertNoStockReuse(parent, itemId, stockAll) {
  const mine = new Set(stockAll.map((x) => `${x.provider}:${x.id}`));
  if (!mine.size) return;
  const owners = new Map();
  for (const id of stockIdsIn(parent.body?.cover_stock ? { cover_stock: parent.body.cover_stock } : {})) owners.set(id, 'the blog cover');
  const siblings = await store.listItems({ parent_id: parent.id });
  for (const sib of siblings) {
    if (sib.id === itemId || ['rejected', 'failed'].includes(sib.status)) continue;
    for (const id of stockIdsIn(sib.body)) if (!owners.has(id)) owners.set(id, `${sib.type} ${sib.id}`);
  }
  const clashes = [...mine].filter((id) => owners.has(id)).map((id) => `${id} (already used by ${owners.get(id)})`);
  if (clashes.length) throw new UsageError(`stock reuse inside one blog's set is not allowed: ${clashes.join(', ')}. Pick another photo or clip, or drop the photo.`);
}

/** Rebuilds a spec from a stored item body, downloading its stored sources (for re-renders). */
async function specFromItem(kind, item, dir) {
  const body = structuredClone(item.body || {});
  const media = [];
  const restore = async (obj, key, mkind, name) => {
    const src = obj.source && obj.source_kind === mkind ? obj.source : null;
    if (!src) return;
    const file = await downloadSource(src, dir);
    obj[key] = file;
    media.push({ obj, key, file, kind: mkind, name, stock: normalizeStock(obj.stock, 'stock'), storedAt: src });
  };
  if (kind === 'carousel') for (const [i, s] of (body.slides || []).entries()) await restore(s, 'photo', 'photo', `slide-${String(i + 1).padStart(2, '0')}`);
  if (kind === 'graphic') await restore(body, 'photo', 'photo', 'photo');
  if (kind === 'video') {
    for (const [i, s] of (body.scenes || []).entries()) {
      const n = `scene-${String(i + 1).padStart(2, '0')}`;
      await restore(s, 'clip', 'clip', n);
      await restore(s, 'photo', 'photo', `${n}-photo`);
    }
  }
  if (!media.length && body.style !== 'film') throw new UsageError(`item ${item.id} has no stored sources; pass --spec to re-render it`);
  return { body, media };
}

async function brandForRender() {
  const b = await getBrandContext({ voiceSamples: 0 });
  return { colors: b.colors, logoDataUri: b.logoDataUri, markDataUri: b.markDataUri };
}

/** Renders a creative body. Returns { files: [{name, buffer, mime, kind, width, height, position, meta}], info }. */
async function renderCreative(kind, body, { brand, stockAll, keepWork }) {
  renderersLoaded = true;
  if (kind === 'carousel') {
    const { renderCarousel, CAROUSEL_SIZE } = await import('./render/carousel.js');
    const size = CAROUSEL_SIZE || { width: 1080, height: 1350 };
    const r = await renderCarousel(body, { brand });
    const files = r.slides.map((buf, i) => ({
      name: `slide-${String(i + 1).padStart(2, '0')}.png`,
      buffer: buf,
      mime: 'image/png',
      kind: 'carousel_slide',
      ...size,
      position: i,
      meta: { stock: normalizeStock(body.slides?.[i]?.stock) },
    }));
    files.push({ name: 'carousel.pdf', buffer: r.pdf, mime: 'application/pdf', kind: 'carousel_pdf', ...size, position: r.slides.length, meta: { pages: r.slides.length, stock: stockAll } });
    return { files, info: { slides: r.slides.length } };
  }
  if (kind === 'graphic') {
    const { renderGraphic, GRAPHIC_SIZES } = await import('./render/graphic.js');
    const sizes = GRAPHIC_SIZES || { square: { width: 1080, height: 1080 }, landscape: { width: 1200, height: 627 } };
    const r = await renderGraphic(body, { brand });
    return {
      files: [
        { name: 'square.png', buffer: r.square, mime: 'image/png', kind: 'graphic', ...sizes.square, position: 0, meta: { format: 'square', stock: stockAll } },
        { name: 'landscape.png', buffer: r.landscape, mime: 'image/png', kind: 'graphic', ...sizes.landscape, position: 1, meta: { format: 'landscape', stock: stockAll } },
      ],
      info: {},
    };
  }
  const { renderVideo, VIDEO_SIZE } = await import('./render/video.js');
  const size = VIDEO_SIZE || { width: 1080, height: 1920 };
  // The reel style (render/reel-styles.js) was resolved by the caller from the spec or the planned publish month.
  const { REEL_STYLES, DEFAULT_REEL_STYLE } = await import('./render/reel-styles.js');
  const style = REEL_STYLES[body?.style] ? body.style : DEFAULT_REEL_STYLE;
  const r = style === DEFAULT_REEL_STYLE
    ? await renderVideo(body, { brand, workDir: await workRoot(), keepWork })
    : await REEL_STYLES[style].render(body, { brand, workDir: await workRoot(), keepWork });
  const posterMime = r.posterMime || 'image/jpeg';
  return {
    files: [
      { name: 'reel.mp4', buffer: r.mp4, mime: 'video/mp4', kind: 'video', width: r.width ?? size.width, height: r.height ?? size.height, position: 0, meta: { duration: r.duration, fps: r.fps, transition: r.transition, timeline: r.timeline, voiceover: Boolean(body.voiceover_path), stock: stockAll, ...(r.audio ? { audio: r.audio, font: r.font } : {}) } },
      { name: `poster${extFromMime(posterMime) || '.jpg'}`, buffer: r.poster, mime: posterMime, kind: 'video_poster', ...size, position: 1, meta: { stock: stockAll } },
    ],
    info: { duration: r.duration, timeline: r.timeline, voiceover_duration: r.voiceover_duration ?? r.voiceoverDuration, ...(r.audio ? { audio: r.audio, font: r.font, layout_warnings: r.layout_warnings } : {}) },
  };
}

/**
 * Sets body.style to the reel style for this reel (spec, else the planned publish month, else the default; see
 * render/reel-styles.js) so the saved reel keeps its look when it is re-rendered later. Returns the resolution.
 */
async function applyReelStyle(body, publishDate) {
  const { resolveReelStyle, DEFAULT_REEL_STYLE } = await import('./render/reel-styles.js');
  const rs = resolveReelStyle(body, { publishDate });
  if (rs.style === DEFAULT_REEL_STYLE) delete body.style;
  else body.style = rs.style;
  log(`reel style: ${rs.style} (${rs.source}${rs.month ? `, publish month ${rs.month}` : ''})`);
  return rs;
}

/** Body as stored in the DB: local paths replaced by stock metadata (+ stored source path for re-renders). */
function storedBody(kind, body, media, sources) {
  const out = structuredClone(body);
  const strip = (obj, key, ref) => {
    const m = media.find((x) => x.obj === ref && x.key === key);
    if (!m) {
      if (obj[key] !== undefined) obj[key] = null;
      return;
    }
    obj[key] = null;
    if (m.stock.length) obj.stock = m.stock.length === 1 ? m.stock[0] : m.stock;
    else delete obj.stock;
    obj.source = sources.get(m) ?? m.storedAt ?? null;
    obj.source_kind = m.kind;
    if (m.baked) Object.assign(obj, m.baked); // stored clip is pre-cropped: zoom 1, focus centred, subject remapped
  };
  if (kind === 'carousel') (out.slides || []).forEach((s, i) => strip(s, 'photo', body.slides[i]));
  if (kind === 'graphic') strip(out, 'photo', body);
  if (kind === 'video') {
    (out.scenes || []).forEach((s, i) => {
      const ref = body.scenes[i];
      const clipM = media.find((x) => x.obj === ref && x.key === 'clip');
      const photoM = media.find((x) => x.obj === ref && x.key === 'photo');
      strip(s, 'clip', ref);
      if (clipM && photoM) {
        // Both given: the clip wins in the renderer; keep the photo source too.
        s.photo_source = sources.get(photoM) ?? photoM.storedAt ?? null;
        s.photo = null;
      } else strip(s, 'photo', ref);
    });
    delete out.voiceover_path;
  }
  return out;
}

async function cmdMake(kind, { opts }) {
  ensureAuth();
  const type = KIND_TYPE[kind];
  const itemId = optStr(opts, 'item') ? needUuid(opts, 'item') : undefined;
  const specFile = optStr(opts, 'spec');
  if (!specFile && !itemId) throw new UsageError(`usage: make-${kind} --parent <blogItemId> --spec <${kind}.json> [--item <id>]`);

  let parentId = optStr(opts, 'parent') ? needUuid(opts, 'parent') : undefined;
  let existing = null;
  if (itemId) {
    existing = await store.getItem(itemId);
    if (!existing) throw new UsageError(`item ${itemId} not found`);
    parentId = parentId || existing.parent_id;
  }
  if (!parentId) throw new UsageError('missing --parent <blogItemId>');
  const parent = await store.getItem(parentId);
  if (!parent) throw new UsageError(`parent item ${parentId} not found`);
  if (parent.type !== 'blog') throw new UsageError(`parent ${parentId} is a ${parent.type}; creatives hang off a blog item`);

  const dl = await fs.mkdtemp(path.join(await workRoot(), `${kind}-src-`));
  try {
    const spec = specFile ? await loadSpec(kind, specFile) : await specFromItem(kind, existing, dl);
    const { body, media } = spec;

    // Voiceover (v3): local file aligned by the renderer; library asset id recorded in the body.
    let voiceoverDuration = null;
    if (kind === 'video') {
      const vo = optStr(opts, 'voiceover');
      if (vo) body.voiceover_path = resolveLocal(vo, process.cwd(), '--voiceover');
      if (body.voiceover_path) {
        const { probeMedia } = await import('./render/video.js');
        voiceoverDuration = (await probeMedia(body.voiceover_path)).duration || null;
        if (!voiceoverDuration) throw new UsageError(`--voiceover ${body.voiceover_path} has no readable audio`);
      }
      const voAsset = optStr(opts, 'voiceover-asset');
      if (voAsset || body.voiceover_path) body.voiceover = { library_asset_id: voAsset ?? body.voiceover?.library_asset_id ?? null, duration: voiceoverDuration };
      else if (body.voiceover === undefined) body.voiceover = null;
      // The reel caption is the YouTube Shorts description: its Dhiti links carry youtube UTM tags (utm.js).
      if (typeof body.caption === 'string' && UTM_SLUG.test(String(parent.body?.slug || ''))) body.caption = tagDhitiLinks(body.caption, 'youtube', parent.body.slug);
    }

    const stockAll = uniqStock([...media.flatMap((m) => m.stock), ...normalizeStock(body.stock)]);
    const missingStock = media.filter((m) => !m.stock.length && !normalizeStock(body.stock).length);
    if (missingStock.length) log.warn(`${missingStock.length} media file(s) have no stock metadata (add "stock": {"id","title","url_preview"} next to each photo/clip for the licence trail)`);

    await assertNoStockReuse(parent, itemId, stockAll);
    // Every visible fact (slides, stats, captions, on-screen text, voiceover lines) must be backed by the blog's
    // verified claims, number by number and in context. The engine server repeats this check on save.
    if (!parent.body?.claims_check?.server?.passed) throw new UsageError(`the blog ${parentId} has no fact list verified by the engine server; save the blog with save-blog first`);
    const factErrors = derivedTextErrors(creativeTextGroups(kind, body), parent.body.claims, { what: kind });
    if (factErrors.length) {
      const err = new UsageError(`${kind} not saved: ${factErrors.length} fact(s) are not backed by the blog's verified claims: ${factErrors.slice(0, 3).join(' | ')}${factErrors.length > 3 ? ' | ...' : ''}`);
      err.details = { passed: false, messages: factErrors };
      throw err;
    }
    const warnings = dateWarnings(body, parent.scheduled_for || parent.body?.frontmatter?.date);
    if (kind === 'video') {
      const rs = await applyReelStyle(body, parent.scheduled_for || parent.body?.frontmatter?.date);
      if (rs.warning) warnings.push(rs.warning);
    }
    for (const w of warnings) log.warn(`date check: ${w}`);

    const title = body.title || existing?.title || `${kind[0].toUpperCase()}${kind.slice(1)}: ${parent.title || parent.body?.frontmatter?.title || ''}`.trim();
    const ctx = await openItem({ itemId, type, topicId: parent.topic_id, parentId, title });
    try {
      // Keep the source media so the item can be re-rendered later (download links expire).
      const sources = new Map();
      const srcCache = new Map();
      for (const m of media) {
        if (m.storedAt && m.storedAt.startsWith(`items/${ctx.item.id}/`)) {
          sources.set(m, m.storedAt);
          continue;
        }
        const zoomed = m.kind === 'clip' && Number(m.obj?.zoom) > 1;
        const key = zoomed ? `${m.kind}:${m.file}:${JSON.stringify([m.obj.zoom, m.obj.focus])}` : `${m.kind}:${m.file}`;
        if (!srcCache.has(key)) srcCache.set(key, await uploadSource(ctx.item.id, m.name, m.file, m.kind, zoomed ? m.obj : null));
        const up = srcCache.get(key);
        if (up && typeof up === 'object') {
          sources.set(m, up.path);
          m.baked = up.baked;
        } else sources.set(m, up);
      }

      const brand = await brandForRender();
      const { files, info } = await renderCreative(kind, body, { brand, stockAll, keepWork: Boolean(opts['keep-work']) });
      const assets = await replaceAssets(ctx.item.id, ctx.version, files, ctx);
      const saved = storedBody(kind, body, media, sources);
      if (kind === 'video' && info.duration) saved.duration = info.duration;
      if (stockAll.length) saved.stock = stockAll;

      let status = 'pending_review';
      if (kind === 'video' && String(body.voiceover_script || '').trim() && !body.voiceover_path) status = 'awaiting_voiceover';
      const patch = { title, status, body: saved, version: ctx.version, feedback: null, error: null };
      let item;
      try {
        item = await store.updateItem(ctx.item.id, patch);
      } catch (err) {
        if (status === 'awaiting_voiceover' && err.status === 400) {
          log.warn(`status awaiting_voiceover not accepted by the backend (${err.message}); using pending_review`);
          item = await store.updateItem(ctx.item.id, { ...patch, status: 'pending_review' });
        } else throw err;
      }
      return {
        id: item.id,
        type: item.type,
        version: item.version,
        status: item.status,
        parent_id: parentId,
        title: item.title,
        ...info,
        assets: assetSummary(assets),
        sources: [...new Set(sources.values())],
        warnings,
      };
    } catch (err) {
      await failItem(ctx, err);
      throw err;
    }
  } finally {
    await fs.rm(dl, { recursive: true, force: true }).catch(() => {});
  }
}

async function cmdPreview({ pos, opts }) {
  const kind = pos[0];
  const outDir = path.resolve(need(opts, 'out'));
  await fs.mkdir(outDir, { recursive: true });
  if (kind === 'cover' || kind === 'blog') {
    const photo = path.resolve(need(opts, 'cover'));
    const cover = await makeCover(photo, optStr(opts, 'focus'));
    const file = path.join(outDir, 'cover.webp');
    await fs.writeFile(file, cover.buffer);
    const result = { kind: 'cover', files: [file], source: cover.source };
    const md = optStr(opts, 'md');
    if (md) {
      const r = await checkBlogFile(md, { slug: optStr(opts, 'slug') });
      result.check = { passed: r.passed, messages: r.messages, warnings: r.warnings, words: r.words, sections: r.sections };
    }
    return result;
  }
  if (!KIND_TYPE[kind]) throw new UsageError('usage: preview carousel|graphic|video|cover --spec <file> --out <dir>');
  const { body, media } = await loadSpec(kind, need(opts, 'spec'));
  if (kind === 'video') {
    const rs = await applyReelStyle(body, optStr(opts, 'publish-date'));
    if (rs.warning) log.warn(`reel style: ${rs.warning}`);
  }
  if (kind === 'video' && body.style === 'film' && optStr(opts, 'at')) {
    // Film review aid: only the frames at the given times (seconds, comma-separated), as PNG files.
    const times = optStr(opts, 'at').split(',').map(Number).filter((n) => Number.isFinite(n) && n >= 0);
    if (!times.length) throw new UsageError('--at needs seconds, e.g. --at 0.1,3.2,12');
    renderersLoaded = true; // closes the browser on exit
    const { renderFilmStills } = await import('./render/film.js');
    const r = await renderFilmStills(body, times, { brand: await brandForRender(), outDir, workDir: await workRoot() });
    return { kind: 'film-stills', files: r.files, total: r.total, fit: r.fit, layout_warnings: r.layout };
  }
  if (kind === 'video' && optStr(opts, 'voiceover')) body.voiceover_path = resolveLocal(optStr(opts, 'voiceover'), process.cwd(), '--voiceover');
  const stockAll = uniqStock([...media.flatMap((m) => m.stock), ...normalizeStock(body.stock)]);
  const { files, info } = await renderCreative(kind, body, { brand: await brandForRender(), stockAll, keepWork: Boolean(opts['keep-work']) });
  const written = [];
  for (const f of files) {
    const p = path.join(outDir, f.name);
    await fs.writeFile(p, f.buffer);
    written.push(p);
  }
  const extra = {};
  if (kind === 'video') {
    const mp4 = written.find((p) => p.endsWith('.mp4'));
    if (mp4 && info.timeline) extra.safe_zone_sheet = await safeZoneSheet(mp4, info.timeline, path.join(outDir, 'safe-zone-sheet.jpg'));
  }
  const warnings = dateWarnings(body, optStr(opts, 'publish-date'));
  return { kind, files: written, ...info, ...extra, warnings, media: media.map((m) => ({ file: m.file, kind: m.kind, stock: m.stock.map((s) => s.id) })) };
}

/**
 * Self-review aid: one frame per scene (once its text is up) with the platform UI zones drawn on top: the top bar
 * (y < 250), the bottom caption / username / audio zone of Reels and LinkedIn video (bottom 35%, y > 1248) and the
 * right-hand action rail (x > 930, y 1100..1650). Text and faces must stay out of the shaded areas.
 */
async function safeZoneSheet(mp4, timeline, out) {
  const { runFfmpeg } = await import('./render/video.js');
  const dir = await fs.mkdtemp(path.join(await workRoot(), 'safezone-'));
  try {
    const W = 360, H = 640, k = W / 1080;
    const guide = Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="${W}" height="${250 * k}" fill="rgba(0,160,255,0.28)"/>
      <rect x="0" y="${1248 * k}" width="${W}" height="${H - 1248 * k}" fill="rgba(255,0,0,0.30)"/>
      <rect x="${930 * k}" y="${1100 * k}" width="${W - 930 * k}" height="${550 * k}" fill="rgba(255,200,0,0.45)"/>
      <line x1="0" y1="${1248 * k}" x2="${W}" y2="${1248 * k}" stroke="#ff2a2a" stroke-width="2"/>
      <rect x="${90 * k}" y="${770 * k}" width="${830 * k}" height="${470 * k}" fill="none" stroke="#00e08a" stroke-width="1.5" stroke-dasharray="5 4"/>
    </svg>`);
    const tiles = [];
    for (const t of timeline) {
      const at = t.scene === 'outro' ? t.start + 1.2 : t.start + Math.min(1.0, Math.max(0.2, t.duration - 0.3));
      const f = path.join(dir, `f-${tiles.length}.png`);
      await runFfmpeg(['-y', '-loglevel', 'error', '-ss', String(at.toFixed(3)), '-i', mp4, '-frames:v', '1', '-vf', `scale=${W}:${H}`, f], { label: 'safe-zone frame' });
      tiles.push(await sharp(f).composite([{ input: guide }]).png().toBuffer());
    }
    const gap = 8;
    await sharp({ create: { width: tiles.length * (W + gap) + gap, height: H + 2 * gap, channels: 3, background: '#111' } })
      .composite(tiles.map((input, i) => ({ input, left: gap + i * (W + gap), top: gap })))
      .jpeg({ quality: 84 }).toFile(out);
    return out;
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

async function cmdTopic({ opts }) {
  ensureAuth();
  const id = needUuid(opts, 'id');
  const patch = {};
  if (optStr(opts, 'status')) patch.status = optStr(opts, 'status');
  if (opts.error !== undefined) patch.error = optStr(opts, 'error') ?? null;
  if (optStr(opts, 'planned-publish-date')) patch.planned_publish_date = optStr(opts, 'planned-publish-date');
  if (!Object.keys(patch).length) throw new UsageError('usage: topic --id <id> --status ready [--error msg]');
  const row = await store.updateTopic(id, patch);
  return { id: row.id, status: row.status, title: row.title, error: row.error ?? null };
}

async function cmdJob({ pos, opts }) {
  ensureAuth();
  const sub = pos[0];
  if (sub === 'finish') {
    const id = needUuid(opts, 'id');
    const row = await store.finishJob(id, { status: optStr(opts, 'status') || 'done', error: optStr(opts, 'error') });
    return { id: row.id, kind: row.kind, status: row.status, finished_at: row.finished_at ?? null };
  }
  if (sub === 'claim') {
    const kinds = optStr(opts, 'kinds')?.split(',').map((s) => s.trim()).filter(Boolean);
    const limit = Number(optStr(opts, 'limit') || 5);
    const rows = await store.claimJobs({ limit, kinds });
    return { jobs: rows };
  }
  throw new UsageError('usage: job finish --id <id> --status done | job claim [--kinds a,b] [--limit n]');
}

async function cmdItem({ opts, pos }) {
  ensureAuth();
  const id = optStr(opts, 'id') || pos[0];
  if (!isUuid(id)) throw new UsageError('usage: item --id <id>');
  return store.getItem(id);
}

// ---------------------------------------------------------------------------------------------
// LinkedIn post (social_posts, LINKEDIN.md 2.5 and 5). Sessions create or edit; only the owner approves.
// ---------------------------------------------------------------------------------------------

async function readTextArg(file, label) {
  const full = path.resolve(file);
  try {
    return await fs.readFile(full, 'utf8');
  } catch (err) {
    throw new UsageError(`cannot read ${label} file ${full}: ${err.code || err.message}`);
  }
}

async function cmdSaveSocial({ opts }) {
  ensureAuth();
  const blogId = needUuid(opts, 'blog');
  const format = need(opts, 'format', SOCIAL_FORMATS.join('|'));
  if (!SOCIAL_FORMATS.includes(format)) throw new UsageError(`--format must be one of ${SOCIAL_FORMATS.join(', ')}`);
  const sourceId = needUuid(opts, 'source-item');
  const caption = normaliseCaption(await readTextArg(need(opts, 'caption', 'caption.txt'), 'caption'));
  const firstComment = (await readTextArg(need(opts, 'first-comment', 'comment.txt'), 'first comment')).replace(/\r\n?/g, '\n').trim();
  const reason = String(need(opts, 'reason', 'one line the owner sees, e.g. "Carousel: the 5-step routine reads best as slides"')).trim();
  const postId = optStr(opts, 'item') ? needUuid(opts, 'item') : undefined;

  const problems = [];
  const e1 = validateCaption(caption);
  if (e1) problems.push(e1);
  const e2 = validateFirstComment(firstComment);
  if (e2) problems.push(e2);
  const e3 = validateReason(reason);
  if (e3) problems.push(e3);

  const blog = await store.getItem(blogId);
  if (!blog) throw new UsageError(`blog ${blogId} not found`);
  if (blog.type !== 'blog') throw new UsageError(`item ${blogId} is a ${blog.type}, not a blog`);
  const slug = blog.body?.slug;
  if (!slug) throw new UsageError(`blog ${blogId} has no slug yet`);
  const house = captionHouseChecks(caption, { blogBody: blog.body });
  problems.push(...house.errors);
  problems.push(...socialClaimsErrors({ first_comment: firstComment, recommendation_reason: reason }, blog.body).filter((e) => !problems.includes(e)));
  const warnings = [...house.warnings];

  // The source creative: a child of this blog with the chosen format, and the newest one (the server derives it).
  const src = await store.getItem(sourceId);
  if (!src) throw new UsageError(`--source-item ${sourceId} not found`);
  if (src.parent_id !== blogId) problems.push(`--source-item ${sourceId} is not a creative of blog ${blogId}`);
  if (src.type !== format) problems.push(`--source-item is a ${src.type}; the post format is ${format}`);
  if (['rejected', 'failed'].includes(src.status)) problems.push(`--source-item is ${src.status}; make the ${format} again first`);
  const kids = (await store.listItems({ parent_id: blogId, type: format })).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  if (kids[0] && kids[0].id !== sourceId) problems.push(`--source-item is not the newest ${format} of this blog (${kids[0].id}); the post always uses the newest one`);
  // LINKEDIN.md 5.1 (v5.1 D7): a video post may be drafted while its reel waits for the owner's voice; it is marked
  // needs_voiceover and cannot be approved until the reel carries the recording ("Record your voice first").
  // As public.reel_has_voiceover: only the owner's library recording counts, never a duration alone (v5.1 D7).
  const hasVoice = src.status !== 'awaiting_voiceover' && Boolean(src.body?.voiceover?.library_asset_id);
  const needsVoiceover = format === 'video' && !hasVoice;
  if (needsVoiceover && src.status !== 'awaiting_voiceover') problems.push('this reel has no voiceover and is not waiting for one (LINKEDIN.md 5.1); recommend the carousel or a graphic, or make the reel again');
  if (needsVoiceover && src.status === 'awaiting_voiceover') warnings.push('needs_voiceover: the reel waits for the owner\'s voice; the owner cannot approve this post until the voiced reel is re-rendered (or switches the format)');
  if (!['approved', 'published'].includes(src.status)) warnings.push(`the ${format} is ${src.status}: the owner must approve it before this post can be approved`);
  if (problems.length) {
    const err = new UsageError(`LinkedIn post not saved: ${problems.join(' | ')}`);
    err.details = { passed: false, messages: problems, warnings };
    throw err;
  }

  const row = {
    caption,
    first_comment: firstComment,
    format,
    recommended_format: SOCIAL_FORMATS.includes(optStr(opts, 'recommended') || '') ? optStr(opts, 'recommended') : format,
    recommendation_reason: reason,
    ...(optStr(opts, 'scheduled-for') ? { scheduled_for: optStr(opts, 'scheduled-for') } : {}),
  };
  let saved;
  if (postId) {
    const cur = await store.getSocialPost(postId);
    if (cur.blog_item_id !== blogId) throw new UsageError(`social post ${postId} belongs to blog ${cur.blog_item_id}`);
    saved = await store.updateSocialPost(postId, { ...row, ...(opts.draft ? {} : cur.status === 'draft' ? { status: 'pending_review' } : {}) });
  } else {
    saved = await store.insertSocialPost({ blog_item_id: blogId, source_item_id: sourceId, ...row, status: opts.draft ? 'draft' : 'pending_review' });
  }
  const commentary = buildCommentary(caption);
  if (commentary.length > 3000) warnings.push(`after little-text escaping the commentary is ${commentary.length} characters; LinkedIn's limit is about 3,000`);
  return {
    id: saved.id,
    status: saved.status,
    blog_item_id: blogId,
    format: saved.format,
    recommended_format: saved.recommended_format,
    recommendation_reason: saved.recommendation_reason,
    source_item_id: saved.source_item_id,
    needs_voiceover: saved.needs_voiceover ?? needsVoiceover,
    caption_chars: caption.length,
    hook: caption.slice(0, 200),
    commentary_chars: commentary.length,
    first_comment_preview: commentText(firstComment, slug),
    warnings,
  };
}

async function cmdSocial({ pos, opts }) {
  ensureAuth();
  if (pos[0] === 'get') return store.getSocialPost(needUuid(opts, 'id'));
  if (pos[0] === 'list' || !pos[0]) return store.listSocialPosts({ blog_item_id: optStr(opts, 'blog'), status: optStr(opts, 'status'), limit: Number(optStr(opts, 'limit') || 50) });
  throw new UsageError('usage: social list [--blog <id>] [--status pending_review] | social get --id <id>');
}

// ---------------------------------------------------------------------------------------------
// sweep: never leave items in generating, never touch items another live run is still making
// ---------------------------------------------------------------------------------------------

const RUN_DEAD_AFTER_H = 12; // a run 'running' for longer than this (run_weekly lease is 10 h) is a dead session

async function cmdSweep({ opts }) {
  ensureAuth();
  const dryRun = opts['dry-run'] === true || opts['dry-list'] === true;
  const myRun = (optStr(opts, 'run') || process.env.RUN_ID || '').toLowerCase() || null;
  if (myRun && !isUuid(myRun)) throw new UsageError('--run must be a run id (uuid)');
  const hours = Number(optStr(opts, 'hours') || 2);
  const cutoff = Date.now() - hours * 3600e3;
  const rows = await store.listItems({ status: 'generating' }, { limit: 500 });
  const runIds = [...new Set(rows.map((r) => r.body?.generating?.run_id).filter((x) => x && x !== myRun))];
  let runs = null;
  if (runIds.length) {
    try {
      runs = new Map((await store.listRuns({ ids: runIds, limit: 200 })).map((r) => [r.id, r]));
    } catch (err) {
      log.warn(`list_runs is not available (${err.message}); falling back to the ${hours} h updated_at rule`);
    }
  }
  const failed = [];
  const kept = [];
  for (const r of rows) {
    const g = r.body?.generating || {};
    const touched = Date.parse(r.updated_at || g.started_at || r.created_at);
    let why = null;
    if (myRun && g.run_id === myRun) why = 'this run ended before it was finished';
    else if (g.run_id && runs) {
      const run = runs.get(g.run_id);
      if (!run) why = 'its run no longer exists';
      else if (run.status !== 'running') why = `its run is ${run.status}`;
      else if (Date.parse(run.started_at) < Date.now() - RUN_DEAD_AFTER_H * 3600e3) why = `its run has been running for over ${RUN_DEAD_AFTER_H} h (dead session)`;
    } else if (touched < cutoff) why = `not touched for over ${hours} h`;
    if (!why) {
      kept.push({ id: r.id, type: r.type, reason: g.run_id ? 'another run is still making it' : `updated less than ${hours} h ago` });
      continue;
    }
    if (dryRun) {
      failed.push({ id: r.id, type: r.type, reason: why, dry: true });
      continue;
    }
    // A revision goes back to where it was (previous body and assets are intact; restoreRevision); a new item fails.
    // Conditional on the status read above: an item another session finished meanwhile is never overwritten.
    const msg = 'The session ended before this was finished. Ask for changes to make it again.';
    let status;
    try {
      status = RESTORABLE.has(g.prev_status)
        ? await restoreRevision(r, { prevStatus: g.prev_status, body: r.body, error: msg })
        : (await store.updateItem(r.id, { status: 'failed', error: msg }, { expectStatus: 'generating' }), 'failed');
    } catch (e) {
      if (e.status === 409) {
        kept.push({ id: r.id, type: r.type, reason: 'it changed meanwhile' });
        continue;
      }
      log.warn(`sweep ${r.id}: ${e.message}`);
      status = 'generating';
    }
    failed.push({ id: r.id, type: r.type, reason: why, status });
  }
  if (opts['items-only']) return { failed, kept, run_id: myRun, dry_run: dryRun };
  // v5 C: the storage clean-up rules, then the meter (the weekly summary reports both)
  let storage;
  try {
    storage = sweepSummary(await store.storageSweep({ dryRun, runId: myRun }));
  } catch (err) {
    storage = { ok: false, error: store.isUnknownAction(err) ? 'the engine server has no storage_sweep yet (v5 not deployed)' : errorMessage(err) };
    log.warn(`storage sweep: ${storage.error}`);
  }
  const usage = await usageOrError();
  return { failed, kept, run_id: myRun, dry_run: dryRun, storage, usage };
}

// ---------------------------------------------------------------------------------------------
// v5: storage meter (ARCHITECTURE.md v5 C)
// ---------------------------------------------------------------------------------------------

const MB = 1024 * 1024;
const toMb = (b) => Math.round(((Number(b) || 0) / MB) * 10) / 10;

/**
 * Plain summary of a storage_sweep answer. `deleted` holds groups {content_item_id, reason, paths, bytes} (engine
 * function v2.7.0); plain paths or {path, bytes, reason} entries are read too.
 */
function sweepSummary(r) {
  const deleted = (r?.deleted ?? []).flatMap((d) => {
    if (typeof d === 'string') return [{ path: d }];
    if (Array.isArray(d?.paths)) {
      const each = d.paths.length ? (Number(d.bytes) || 0) / d.paths.length : 0;
      return d.paths.map((p) => ({ path: p, reason: d.reason ?? null, bytes: d.paths.length === 1 ? d.bytes : each, approx: d.paths.length > 1 }));
    }
    return [d];
  });
  const byReason = {};
  for (const [reason, v] of Object.entries(r?.by_reason ?? {})) {
    byReason[reason] = typeof v === 'object' && v ? { files: v.files ?? v.count ?? null, mb: toMb(v.bytes) } : { files: null, mb: toMb(v) };
  }
  const bytes = Number(r?.bytes ?? deleted.reduce((n, d) => n + (Number(d.bytes) || 0), 0));
  // v5.1 D4: the server decides. Unless the owner turned on "Automatic clean-up" every sweep only lists.
  const forcedDry = r?.live === false;
  const off = forcedDry ? `${r?.reason || 'Automatic clean-up is off'}: nothing was deleted. ` : '';
  return {
    ok: !(r?.errors?.length),
    dry_run: Boolean(r?.dry_run),
    live: r?.live ?? null,
    ...(forcedDry ? { reason: r?.reason || 'Automatic clean-up is off' } : {}),
    files: deleted.length,
    mb: toMb(bytes),
    bytes,
    by_reason: byReason,
    paths: deleted.slice(0, 50).map((d) => ({ path: d.path, reason: d.reason ?? null })),
    ...(deleted.length > 50 ? { more: deleted.length - 50 } : {}),
    ...(r?.errors?.length ? { errors: r.errors } : {}),
    ...(r?.orphan_item_folders?.length ? { orphan_item_folders: r.orphan_item_folders.length } : {}),
    message: off + (deleted.length
      ? `${r?.dry_run ? 'Would free' : 'Freed'} ${toMb(bytes)} MB (${deleted.length} old file${deleted.length === 1 ? '' : 's'}).`
      : 'Nothing to clean up.'),
  };
}

/** Storage meter: measured bytes, percent of the 1 GB free plan, level ok | warn (>= 70%) | alert (>= 85%). */
export function usageSummary(u) {
  const limit = Number(u?.limit_bytes) || STORAGE_LIMIT_BYTES;
  const used = Number(u?.used_bytes);
  const pct = Number.isFinite(used) ? Math.round((used / limit) * 1000) / 10 : Number(u?.pct);
  const level = storageLevel(pct);
  const line = `Storage is ${pct}% full (${toMb(used)} MB of ${toMb(limit)} MB).`;
  const message = level === 'alert' ? `${line} Remove media from posted items now, or new work may not upload.`
    : level === 'warn' ? `${line} Remove media from posted items soon.` : line;
  return {
    kind: 'measured',
    used_bytes: Number.isFinite(used) ? used : null,
    used_mb: toMb(used),
    limit_mb: toMb(limit),
    pct,
    level,
    message,
    by_prefix_mb: Object.fromEntries(Object.entries(u?.by_prefix ?? {}).map(([k, v]) => [k, toMb(v)])),
  };
}

async function usageOrError() {
  try {
    return usageSummary(await store.storageUsage());
  } catch (err) {
    const error = store.isUnknownAction(err) ? 'the engine server has no storage_usage yet (v5 not deployed)' : errorMessage(err);
    log.warn(`storage usage: ${error}`);
    return { ok: false, level: 'unknown', error };
  }
}

async function cmdStorage() {
  ensureAuth();
  return usageSummary(await store.storageUsage());
}

// ---------------------------------------------------------------------------------------------
// v5: learning loop (ARCHITECTURE.md v5 D): lessons, weekly retro, playbook proposals, scorecard
// ---------------------------------------------------------------------------------------------

const normRule = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/**
 * Confidence of a lesson candidate from how many items show the pattern (v5.1 D1: a session never reaches the
 * house-rule level of 0.5; only the owner confirms a lesson): 1 item 0.3, 2 items 0.4, 3 items 0.45, 4+ 0.49.
 */
const confidenceFor = (n) => (n >= 4 ? CANDIDATE_MAX_CONFIDENCE : n === 3 ? 0.45 : n === 2 ? 0.4 : 0.3);
const clampCandidate = (x) => Math.min(CANDIDATE_MAX_CONFIDENCE, Math.max(0, Math.round(Number(x) * 100) / 100));

/** A week argument: any date in the week; returns its Monday (IST weeks start on Monday). */
function weekArg(opts) {
  const v = optStr(opts, 'week');
  if (v === undefined) return weekStart(new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) throw new UsageError('--week must be a date YYYY-MM-DD (the Monday of the week)');
  return weekStart(v);
}

/** Validates one lesson from a plan or the command line; returns the clean row (throws UsageError). */
function cleanLesson(l, label) {
  if (!l || typeof l !== 'object') throw new UsageError(`${label}: must be an object`);
  if (l.id !== undefined && !isUuid(l.id)) throw new UsageError(`${label}: id must be a lesson uuid`);
  if (l.id && l.status === 'retired' && l.rule === undefined) return { id: l.id.toLowerCase(), status: 'retired' };
  const rule = String(l.rule ?? '').replace(/\s+/g, ' ').trim();
  if (rule.length < 8 || rule.length > 500) throw new UsageError(`${label}: rule must be one clear sentence (8 to 500 characters)`);
  const evidence = String(l.evidence ?? '').trim();
  if (!evidence) throw new UsageError(`${label}: evidence is required: the feedback or edit itself, short, as "Feedback: ..." or "Edit: ...", with item ids (say what changed, not who changed it: words such as owner, review, approve or publish are refused)`);
  if (evidence.length > 4000) throw new UsageError(`${label}: evidence is longer than 4000 characters`);
  const hits = [...new Set([...protectedWords(rule), ...protectedWords(evidence)])];
  if (hits.length) throw new UsageError(`${label}: protected rule (${hits.join(', ')}): lessons never touch the owner's rules (approval, publishing, security, budgets, generation, ...)`);
  const ids = [...new Set([].concat(l.source_item_ids ?? []).map((x) => String(x).toLowerCase()))];
  if (!ids.length || ids.some((x) => !isUuid(x))) throw new UsageError(`${label}: source_item_ids needs the uuid of every item the lesson comes from`);
  const scope = l.scope ?? 'general';
  if (!LESSON_SCOPES.includes(scope)) throw new UsageError(`${label}: scope must be one of ${LESSON_SCOPES.join(', ')}`);
  if (l.confidence != null && !(Number(l.confidence) >= 0 && Number(l.confidence) <= 1)) throw new UsageError(`${label}: confidence must be from 0 to 1`);
  if (l.status !== undefined && !['candidate', 'active', 'retired'].includes(l.status)) throw new UsageError(`${label}: status must be candidate or retired`);
  if (l.status === 'active') throw new UsageError(`${label}: only the owner confirms a lesson (status active); a run saves candidates`);
  return { ...(l.id ? { id: l.id.toLowerCase() } : {}), rule, evidence, source_item_ids: ids, scope, confidence: l.confidence == null ? undefined : clampCandidate(l.confidence), status: 'candidate' };
}

/**
 * Writes one lesson candidate (v5.1 D1): a withdraw ('retired'), an update by id, or an insert. A rule that matches an
 * existing candidate (same words) is merged into it: source items joined, evidence appended, confidence raised (at
 * most 0.49). A rule that matches an owner-confirmed lesson is left alone (it is already a house rule).
 */
async function writeLesson(l, existing, runId) {
  if (l.status === 'retired' && l.id && l.rule === undefined) {
    const cur = existing.find((x) => x.id === l.id);
    if (cur && cur.status !== 'candidate') throw new UsageError(`lesson ${l.id} was confirmed by the owner; only the owner retires it (log an owner action with the evidence)`);
    const row = await store.updateLesson(l.id, { status: 'retired' });
    return { id: row.id, action: 'retired', rule: row.rule };
  }
  const confirmed = existing.find((x) => x.status === 'active' && (l.id ? x.id === l.id : normRule(x.rule) === normRule(l.rule)));
  if (confirmed) return { id: confirmed.id, action: 'already_confirmed', rule: confirmed.rule, note: 'the owner already confirmed this lesson; nothing changed' };
  const same = existing.find((x) => x.status === 'candidate' && (l.id ? x.id === l.id : normRule(x.rule) === normRule(l.rule)));
  if (same) {
    const ids = [...new Set([...(same.source_item_ids ?? []), ...l.source_item_ids])];
    const conf = l.confidence ?? Math.max(Number(same.confidence) || 0, confidenceFor(ids.length));
    const evidence = same.evidence && !same.evidence.includes(l.evidence) ? `${same.evidence}\n${l.evidence}`.slice(-4000) : l.evidence;
    const row = await store.updateLesson(same.id, { rule: l.rule, evidence, source_item_ids: ids.slice(0, 50), scope: l.scope, confidence: clampCandidate(conf), status: 'candidate' });
    Object.assign(same, row);
    return { id: row.id, action: 'updated', status: row.status, rule: row.rule, confidence: row.confidence, scope: row.scope };
  }
  if (l.id) throw new UsageError(`lesson ${l.id} is not a lesson candidate (context lists them under candidate_lessons)`);
  const row = await store.insertLesson({ rule: l.rule, evidence: l.evidence, source_item_ids: l.source_item_ids, scope: l.scope, confidence: clampCandidate(l.confidence ?? confidenceFor(l.source_item_ids.length)), status: 'candidate', ...(runId ? { run_id: runId } : {}) });
  existing.push(row);
  return { id: row.id, action: 'inserted', status: row.status, rule: row.rule, confidence: row.confidence, scope: row.scope };
}

const runIdEnv = () => (isUuid(process.env.RUN_ID) ? process.env.RUN_ID.toLowerCase() : undefined);

/** Owner-confirmed (active) lessons and candidates (list_lessons, up to 200 each), else what context carries. */
async function activeLessons() {
  try {
    // no status filter (works on every server version); retired lessons are dropped here
    return (await store.listLessons({ limit: 200 })).filter((l) => ['active', 'candidate'].includes(l.status));
  } catch (err) {
    if (!store.isUnknownAction(err)) throw err;
    const ctx = await store.context({ weeks: 1 });
    return [...(ctx.lessons ?? []), ...(ctx.candidate_lessons ?? [])];
  }
}

/** lesson add | lesson retire: the revisions playbook records the owner's feedback as a lesson candidate. */
async function cmdLesson({ pos, opts }) {
  ensureAuth();
  const sub = pos[0];
  const existing = await activeLessons();
  if (sub === 'retire') return writeLesson({ id: needUuid(opts, 'id'), status: 'retired' }, existing);
  if (sub !== 'add') throw new UsageError('usage: lesson add --rule "..." --evidence "..." --items <id[,id]> --scope writing | lesson retire --id <id>');
  const l = cleanLesson({
    rule: need(opts, 'rule'),
    evidence: need(opts, 'evidence'),
    source_item_ids: [].concat(opts.items ?? []).flatMap((x) => String(x).split(',')).map((x) => x.trim()).filter(Boolean),
    scope: optStr(opts, 'scope') ?? 'general',
    ...(optStr(opts, 'confidence') !== undefined ? { confidence: Number(optStr(opts, 'confidence')) } : {}),
  }, 'lesson');
  return writeLesson(l, existing, runIdEnv());
}

/** Text fields of a stored body as {path: text}, without engine bookkeeping (stock trail, sources, fact list). */
function bodyTexts(value, at = '', out = {}) {
  const SKIP = new Set(['stock', 'cover_stock', 'source', 'source_kind', 'photo_source', 'generating', 'claims', 'claims_check', 'checks', 'markdown', 'voiceover', 'sources', 'word_count']);
  if (typeof value === 'string') out[at || '.'] = value;
  else if (Array.isArray(value)) value.forEach((v, i) => bodyTexts(v, `${at}[${i}]`, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) if (!SKIP.has(k)) bodyTexts(v, at ? `${at}.${k}` : k, out);
  return out;
}

/** What the owner changed between the last pending_review body and the approved body. */
function ownerEdit(before = {}, after = {}) {
  const cut = (s) => (String(s).length > 300 ? `${String(s).slice(0, 300)}...` : String(s));
  const a = bodyTexts(before);
  const b = bodyTexts(after);
  const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k])
    .slice(0, 30).map((k) => ({ field: k, before: a[k] === undefined ? null : cut(a[k]), after: b[k] === undefined ? null : cut(b[k]) }));
  const md = before.markdown !== after.markdown ? lineDiff(before.markdown ?? '', after.markdown ?? '', { max: 25 }) : null;
  return fields.length || md ? { fields, ...(md ? { markdown: md } : {}) } : null;
}

const inRange = (t, from, to) => {
  const x = Date.parse(t);
  return x >= Date.parse(from) && x < Date.parse(to);
};

/**
 * The week's review history from content_history: per item the status rows, the first decision (approved or
 * rejected) inside the week, the revision rounds before it, and the owner's edits.
 */
async function weekReview(ws) {
  const from = istToUTC(ws, '00:00');
  const to = istToUTC(addDays(ws, 7), '00:00');
  // 1. which items changed status this week (no bodies; list_history pages are at most 500 rows, oldest first)
  const seen = new Map();
  for (let since = from, guard = 0; guard < 40; guard++) {
    const page = await store.listHistory({ since, include_body: false, limit: 500 });
    let fresh = 0;
    for (const h of page) if (!seen.has(h.id) && Date.parse(h.created_at) < Date.parse(to)) { seen.set(h.id, h); fresh += 1; }
    const last = page.at(-1)?.created_at;
    if (page.length < 500 || !fresh || !last || Date.parse(last) >= Date.parse(to)) break;
    since = last;
  }
  // 2. each of those items' whole history, with bodies (a few rows per item)
  const ids = [...new Set([...seen.values()].map((h) => h.content_item_id))];
  const byItem = new Map();
  for (let i = 0; i < ids.length; i += 4) {
    const chunk = ids.slice(i, i + 4);
    const lists = await Promise.all(chunk.map((id) => store.listHistory({ content_item_id: id, limit: 500 })));
    chunk.forEach((id, j) => byItem.set(id, lists[j].filter((h) => Date.parse(h.created_at) < Date.parse(to))));
  }
  const rows = [...byItem.values()].flat();
  const decided = [];
  const failures = [];
  const requests = [];
  for (const [id, hs] of byItem) {
    hs.sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)));
    const firstDecision = hs.findIndex((h) => ['approved', 'rejected'].includes(h.status));
    if (firstDecision >= 0 && inRange(hs[firstDecision].created_at, from, to)) {
      const d = hs[firstDecision];
      const before = hs.slice(0, firstDecision);
      const rounds = before.filter((h) => h.status === 'changes_requested').length;
      const lastReview = [...before].reverse().find((h) => h.status === 'pending_review');
      decided.push({ item_id: id, status: d.status, at: d.created_at, rounds, first_pass: d.status === 'approved' && rounds === 0, changed_by: d.changed_by ?? null, edit: d.status === 'approved' && lastReview ? ownerEdit(lastReview.body, d.body) : null });
    }
    for (const h of hs) {
      if (!inRange(h.created_at, from, to)) continue;
      if (h.status === 'failed') failures.push({ item_id: id, at: h.created_at });
      if (h.status === 'changes_requested') requests.push({ item_id: id, at: h.created_at });
    }
  }
  return { from, to, rows: rows.length, items: byItem.size, decided, failures, requests };
}

async function itemIndex() {
  const rows = await store.listItems({}, { limit: 500 });
  const title = (r) => r.title || r.body?.frontmatter?.title || r.body?.headline || r.body?.slides?.[0]?.headline || '';
  return new Map(rows.map((r) => [r.id, { type: r.type, title: title(r), status: r.status, parent_id: r.parent_id, created_at: r.created_at, published_at: r.published_at, body: r.body, feedback: r.feedback, error: r.error }]));
}

/** blog_metrics rows, or {available:false, note} when the server or the owner's connection is not there yet. */
async function metricsRows() {
  try {
    const rows = await store.listBlogMetrics({});
    return { available: rows.length > 0, rows, note: rows.length ? 'measured by the metrics function' : 'Search Console and LinkedIn are not connected yet (no rows)' };
  } catch (err) {
    if (store.isUnknownAction(err)) return { available: false, rows: [], note: 'the engine server has no list_blog_metrics yet' };
    throw err;
  }
}

/** retro --week: the evidence pack the session reads to write lessons and proposals (no writes). */
async function retroEvidence(ws) {
  const [review, items, lessons, metrics, jobs] = await Promise.all([
    weekReview(ws),
    itemIndex(),
    activeLessons(),
    metricsRows(),
    store.listJobs({ kind: 'regenerate', limit: 200 }).catch((e) => {
      log.warn(`list_jobs: ${e.message}`);
      return [];
    }),
  ]);
  const meta = (id) => {
    const i = items.get(id);
    return { item_id: id, type: i?.type ?? null, title: i?.title ?? null };
  };
  const feedback = jobs
    .filter((j) => inRange(j.created_at, review.from, review.to) && j.payload?.content_item_id)
    .map((j) => ({ ...meta(j.payload.content_item_id), feedback: String(j.payload.feedback ?? '').slice(0, 1500), at: j.created_at, from: 'the owner asked for changes' }));
  for (const [id, i] of items) {
    if (i.status === 'changes_requested' && i.feedback && !feedback.some((f) => f.item_id === id && f.feedback === String(i.feedback).slice(0, 1500))) {
      feedback.push({ ...meta(id), feedback: String(i.feedback).slice(0, 1500), at: null, from: 'waiting for a revision now' });
    }
  }
  const files = [];
  for (const f of PROPOSAL_FILES) {
    const st = await fs.stat(path.join(config.repoRoot, 'marketing', f)).catch(() => null);
    files.push({ file: f, bytes: st?.size ?? null });
  }
  const decided = review.decided.map((d) => ({ ...meta(d.item_id), ...d }));
  return {
    week_start: ws,
    window: { from: review.from, to: review.to },
    summary: {
      decided: decided.length,
      approved_first_time: decided.filter((d) => d.first_pass).length,
      changes_requested: review.requests.length,
      rejected: decided.filter((d) => d.status === 'rejected').length,
      owner_edits: decided.filter((d) => d.edit).length,
      failures: review.failures.length,
      history_rows: review.rows,
    },
    feedback,
    rejects: decided.filter((d) => d.status === 'rejected').map((d) => ({ item_id: d.item_id, type: d.type, title: d.title, at: d.at, rounds: d.rounds })),
    owner_edits: decided.filter((d) => d.edit).map((d) => ({ item_id: d.item_id, type: d.type, title: d.title, at: d.at, ...d.edit })),
    revision_rounds: decided.filter((d) => d.rounds > 0).map((d) => ({ item_id: d.item_id, type: d.type, title: d.title, rounds: d.rounds, outcome: d.status })),
    failures: review.failures.map((f) => ({ ...meta(f.item_id), at: f.at, error: items.get(f.item_id)?.error ?? null })),
    metrics: { ...metrics, rows: metrics.rows.map((r) => ({ ...r, title: items.get(r.content_item_id)?.title ?? null })) },
    // v5.1 D1: active = confirmed by the owner (house rules at confidence 0.5+); candidates = the runs' suggestions
    lessons: {
      active: lessons.filter((l) => l.status === 'active'),
      candidates: lessons.filter((l) => l.status === 'candidate'),
    },
    playbook_files: files,
    rules: {
      lessons: 'One general rule per lesson, with evidence (the feedback or edit itself, short, as "Feedback: ..." or "Edit: ...": say what changed, not who changed it or which step) and the uuid of every item it comes from. Never invent a pattern the evidence does not show. Every lesson a run saves is a candidate (confidence at most 0.49); only the owner confirms it. Never about the protected subjects below.',
      proposals: `At most ${MAX_PROPOSALS_PER_RETRO}. Only these files: ${PROPOSAL_FILES.join(', ')}. "before" is copied exactly from the current file, appears there once, and is at least 3 lines away from any <!-- protected --> block. Never text about approval, publishing, the owner or review, security, tokens, keys, secrets, passwords, credentials, RLS, auth, budgets, credits, costs, paid or premium items, generation, TTS, upscaling, AI media, fabrication, deleting or sweeping media, or LinkedIn posting (protected rules). Plain ASCII letters only.`,
    },
    plan_template: {
      lessons: [{ rule: '', evidence: '', source_item_ids: [], scope: 'writing' }],
      proposals: [{ file: 'playbook/voice.md', section: '', before: '', after: '', rationale: '', lesson_refs: [0] }],
    },
  };
}

/** Validates a whole retro plan (nothing is written when anything is wrong). */
async function checkRetroPlan(plan, existing) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw new UsageError('the plan must be {"lessons": [...], "proposals": [...]}');
  const lessons = (plan.lessons ?? []).map((l, i) => cleanLesson(l, `lessons[${i}]`));
  const proposals = plan.proposals ?? [];
  if (!Array.isArray(proposals)) throw new UsageError('proposals must be an array');
  if (proposals.length > MAX_PROPOSALS_PER_RETRO) throw new UsageError(`at most ${MAX_PROPOSALS_PER_RETRO} playbook proposals per week (got ${proposals.length})`);
  const problems = [];
  const texts = new Map();
  const clean = [];
  for (const [i, p] of proposals.entries()) {
    const label = `proposals[${i}]`;
    const file = proposalFile(p?.file);
    if (!file) {
      problems.push(`${label}: "${p?.file}" is not allowed (only ${PROPOSAL_FILES.join(', ')})`);
      continue;
    }
    const before = typeof p.before === 'string' ? p.before : '';
    const after = typeof p.after === 'string' ? p.after : '';
    const rationale = String(p.rationale ?? '').trim();
    if (!before.trim()) problems.push(`${label}: before is empty`);
    if (before === after) problems.push(`${label}: after is the same as before`);
    if (before.length > 4000 || after.length > 4000) problems.push(`${label}: before/after must be at most 4000 characters`);
    if (!rationale) problems.push(`${label}: rationale is required (which lessons and evidence it comes from)`);
    const hits = [...new Set([...protectedWords(before), ...protectedWords(after)])];
    if (hits.length) problems.push(`${label}: protected rule (${hits.join(', ')}): only the owner changes those rules`);
    if (!texts.has(file)) texts.set(file, await fs.readFile(path.join(config.repoRoot, 'marketing', file), 'utf8').catch(() => null));
    const text = texts.get(file);
    const n = text == null ? -1 : countOccurrences(text, before);
    if (n === -1) problems.push(`${label}: ${file} is not in this checkout (${config.repoRoot})`);
    else if (n !== 1 && before) problems.push(`${label}: before must match the current ${file} exactly once (found ${n} times)`);
    else if (before) {
      const where = proposalLocationProblem(text, before, { file, after });
      if (where) problems.push(`${label}: ${where}`);
      else texts.set(file, text.replace(before, () => after)); // later proposals see this one applied
    }
    const refs = [].concat(p.lesson_refs ?? []);
    if (refs.some((r) => !Number.isInteger(r) || r < 0 || r >= lessons.length)) problems.push(`${label}: lesson_refs must be indexes into lessons (0 to ${lessons.length - 1})`);
    const ids = [].concat(p.lesson_ids ?? []).map((x) => String(x).toLowerCase());
    if (ids.some((x) => !isUuid(x) || !existing.some((l) => l.id === x))) problems.push(`${label}: lesson_ids must be ids of current lessons (confirmed or candidates)`);
    if (!refs.length && !ids.length) problems.push(`${label}: link the lesson(s) it comes from (lesson_refs or lesson_ids)`);
    clean.push({ file, section: String(p.section ?? '').slice(0, 200), before, after, rationale: rationale.slice(0, 2000), refs, ids });
  }
  if (problems.length) throw Object.assign(new UsageError(`the retro plan was not saved (${problems.length} problem(s)): ${problems.join(' | ')}`), { details: problems });
  return { lessons, proposals: clean };
}

async function retroApply(ws, plan, { dryRun }) {
  const existing = await activeLessons();
  const checked = await checkRetroPlan(plan, existing);
  if (dryRun) return { week_start: ws, dry_run: true, lessons: checked.lessons.length, proposals: checked.proposals.map((p) => ({ file: p.file, section: p.section })), message: 'The plan is valid. Nothing was saved.' };
  const runId = runIdEnv();
  const lessons = [];
  for (const l of checked.lessons) lessons.push(await writeLesson(l, existing, runId));
  const proposals = [];
  for (const p of checked.proposals) {
    const lessonIds = [...new Set([...p.ids, ...p.refs.map((r) => lessons[r].id)])];
    try {
      const row = await store.insertProposal({ file: p.file, section: p.section, before: p.before, after: p.after, rationale: p.rationale, lesson_ids: lessonIds });
      proposals.push({ id: row.id, file: row.file, section: row.section, status: row.status });
    } catch (err) {
      // 409: an open proposal already changes this text; other 4xx: the server refused it (for example its limit of
      // 3 proposals a week). The lessons above are saved either way.
      if (!(err.name === 'EngineError' && err.status >= 400 && err.status < 500)) throw err;
      const dup = err.status === 409 && /already changes this text/.test(err.message);
      proposals.push({ file: p.file, section: p.section, status: dup ? 'skipped' : 'refused', reason: dup ? 'a pending proposal already changes this text' : errorMessage(err) });
    }
  }
  const result = { week_start: ws, lessons, proposals, message: proposals.some((p) => p.id) ? 'Playbook updates wait for the owner (Approve or Reject in the dashboard).' : 'No playbook update proposed.' };
  return { result, exitCode: proposals.some((p) => p.status === 'refused') ? 1 : 0 };
}

async function cmdRetro({ opts }) {
  ensureAuth();
  const ws = weekArg(opts);
  const planFile = optStr(opts, 'apply');
  if (planFile) return retroApply(ws, await readJsonFile(planFile, 'retro plan'), { dryRun: opts['dry-run'] === true });
  const ev = await retroEvidence(ws).catch((err) => {
    if (store.isUnknownAction(err)) throw new Error(`the engine server does not have the v5 learning loop yet (${err.action}); skip the retro this week and say so in the run log`);
    throw err;
  });
  const out = path.resolve(optStr(opts, 'out') || path.join(process.env.WORK || (await workRoot()), `retro-${ws}.json`));
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.writeFile(out, `${JSON.stringify(ev, null, 2)}\n`);
  return { ...ev, written_to: out };
}

/**
 * apply-proposals (v5.1 D2/D3): owner-approved playbook updates, ONE proposal per commit.
 *   (no flag)        records every approved proposal that is already in the file (it finds the exact commit on
 *                    origin/main and verifies it), then applies the next ready one to the checkout
 *   --check          only reports
 *   --commit <sha>   verifies that commit against the approved proposal it makes (or --id) and marks it applied
 */
async function cmdApplyProposals({ opts }) {
  ensureAuth();
  const ctx = await store.context({ weeks: 1 });
  const approved = ctx.approved_proposals ?? [];
  const pb = await import('./publish/playbook.js');
  const commit = optStr(opts, 'commit');
  const onlyId = optStr(opts, 'id') ? needUuid(opts, 'id') : null;
  const requireRemote = !config.isDryRun;
  if (!approved.length) return { approved: 0, results: [], files_changed: [], message: 'No approved playbook updates are waiting.' };
  const mark = async (p, sha, list, bad) => {
    try {
      const row = await store.markProposalApplied(p.id, sha);
      list.push({ id: row.id, file: row.file, applied_commit: row.applied_commit });
    } catch (err) {
      bad.push({ id: p.id, file: p.file, reason: errorMessage(err) });
    }
  };
  if (commit) {
    const pool = onlyId ? approved.filter((p) => p.id === onlyId) : approved;
    if (onlyId && !pool.length) throw new UsageError(`proposal ${onlyId} is not an approved proposal waiting to be applied`);
    const marked = [];
    const notMarked = [];
    const reasons = [];
    let match = null;
    for (const p of pool) {
      try {
        match = { p, sha: await pb.verifyProposalCommit(config.repoRoot, commit, p, { requireRemote }) };
        break;
      } catch (err) {
        reasons.push(`${p.file}: ${err.message}`);
      }
    }
    if (match) await mark(match.p, match.sha, marked, notMarked);
    else notMarked.push({ id: onlyId, file: null, reason: `commit ${commit} is not exactly one approved change: ${reasons.join(' | ')}` });
    return { result: { commit: match?.sha ?? commit, marked, not_marked: notMarked }, exitCode: notMarked.length ? 1 : 0 };
  }
  const check = opts.check === true;
  const { results } = await pb.applyProposals(approved, { repoRoot: config.repoRoot, write: false });
  // Already in the file: find and verify the commit that made exactly this change, then record it.
  const recorded = [];
  const notRecorded = [];
  if (!check) {
    for (const r of results.filter((x) => x.state === 'already_in_file')) {
      const p = approved.find((x) => x.id === r.id);
      if (await pb.fileDirty(config.repoRoot, proposalFile(p.file))) {
        Object.assign(r, { state: 'applied_uncommitted', reason: 'applied in this checkout; commit and push it, then run apply-proposals --commit <sha>' });
        continue;
      }
      const sha = await pb.findProposalCommit(config.repoRoot, p, { requireRemote, ref: requireRemote ? undefined : 'HEAD' });
      if (sha) await mark(p, sha, recorded, notRecorded);
      else notRecorded.push({ id: p.id, file: p.file, reason: 'the text is in the file but no single commit on main makes exactly this change' });
    }
  }
  let applied = { results: [], filesChanged: [] };
  // one proposal per commit: while one is applied but not committed, apply nothing else
  if (!check && !results.some((r) => r.state === 'applied_uncommitted')) {
    const left = approved.filter((p) => results.find((r) => r.id === p.id)?.state === 'ready');
    if (left.length) applied = await pb.applyProposals(left, { repoRoot: config.repoRoot, write: true, limit: 1 });
  }
  const merged = results.map((r) => applied.results.find((x) => x.id === r.id) ?? r);
  const blocked = merged.filter((r) => ['conflict', 'refused'].includes(r.state));
  const now = applied.results.find((r) => r.state === 'applied_now');
  const result = {
    approved: approved.length,
    mode: check ? 'check' : 'apply',
    results: merged,
    recorded,
    ...(notRecorded.length ? { not_recorded: notRecorded } : {}),
    files_changed: applied.filesChanged,
    applied_id: now?.id ?? null,
    next: now
      ? `Commit only ${applied.filesChanged[0]} on main, push, then run: node src/cli.js apply-proposals --commit <sha> --id ${now.id}; then run apply-proposals again for the next one`
      : null,
    ...(blocked.length || notRecorded.length
      ? { owner_action: `${blocked.length + notRecorded.length} approved playbook update(s) could not be applied: ${[...blocked, ...notRecorded].map((b) => `${b.file} (${b.reason})`).join('; ')}` }
      : {}),
  };
  return { result, exitCode: blocked.length || notRecorded.length ? 1 : 0 };
}

/** Magnific stock files in a stored body: photos and clips (library media is free and not counted). */
function stockCounts(value, out = { photos: new Set(), clips: new Set() }) {
  if (Array.isArray(value)) value.forEach((v) => stockCounts(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if ((k === 'stock' || k === 'cover_stock') && v) {
        const clip = k === 'stock' && (value.source_kind === 'clip' || /\.(mp4|mov|webm|m4v)$/i.test(String(value.source ?? '')));
        for (const e of [].concat(v)) {
          if (!e || typeof e !== 'object' || e.id == null || String(e.provider || 'magnific').toLowerCase() !== 'magnific') continue;
          (clip ? out.clips : out.photos).add(String(e.id));
        }
      } else stockCounts(v, out);
    }
  }
  return out;
}

/**
 * One scorecard number (v5.1 D9). A missing number is null and never labelled measured: 'not connected' when its
 * source (Search Console, LinkedIn) is not connected, else 'not measured'.
 */
const NULL_KINDS = ['not connected', 'not measured'];
const metric = (value, unit, kind, note) => {
  const v = value == null || !Number.isFinite(Number(value)) ? null : Math.round(Number(value) * 100) / 100;
  return { value: v, unit, kind: v === null ? (NULL_KINDS.includes(kind) ? kind : 'not measured') : kind, note };
};

/** scorecard --week: the week's numbers, measured from the tables; anything else is labelled estimate. */
async function cmdScorecard({ opts }) {
  ensureAuth();
  const ws = weekArg(opts);
  const from = istToUTC(ws, '00:00');
  const to = istToUTC(addDays(ws, 7), '00:00');
  const m = {};
  const [items, metrics] = await Promise.all([itemIndex(), metricsRows()]);

  let review = null;
  try {
    review = await weekReview(ws);
  } catch (err) {
    if (!store.isUnknownAction(err)) throw err;
  }
  if (!review) {
    const why = 'content_history is not on the engine server yet';
    m.first_pass_approval_rate = metric(null, '%', 'not measured', why);
    m.revision_rounds_avg = metric(null, 'rounds', 'not measured', why);
    m.qa_failures = metric(null, 'items', 'not measured', why);
  } else {
    const d = review.decided;
    const fp = d.filter((x) => x.first_pass).length;
    m.first_pass_approval_rate = d.length
      ? metric((100 * fp) / d.length, '%', 'measured', `${fp} of ${d.length} items approved without a change request (content_history)`)
      : metric(null, '%', 'not measured', 'no item was approved or rejected this week');
    m.revision_rounds_avg = d.length
      ? metric(d.reduce((n, x) => n + x.rounds, 0) / d.length, 'rounds', 'measured', `change requests per decided item, ${d.length} items (content_history)`)
      : metric(null, 'rounds', 'not measured', 'no item was approved or rejected this week');
    const failed = new Set(review.failures.map((f) => f.item_id));
    m.qa_failures = metric(failed.size, 'items', 'measured', 'items that ended in "failed" this week (content_history)');
  }

  // An update of a live post (save-blog --refresh) is not a new blog: not counted as made or published.
  const blogsMade = [...items.values()].filter((i) => i.type === 'blog' && !isRefresh(i) && inRange(i.created_at, from, to));
  const credits = optStr(opts, 'credits');
  if (credits !== undefined) {
    const n = Number(credits);
    if (credits.trim() === '' || !Number.isFinite(n) || n < 0) throw new UsageError('--credits must be the Magnific credits used that week (a number)');
    m.magnific_credits_per_blog = blogsMade.length
      ? metric(n / blogsMade.length, 'credits', 'measured', `${n} credits used (Magnific account balance before and after each run, runs.usage) / ${blogsMade.length} blogs made`)
      : metric(null, 'credits', 'not measured', `${n} credits used (measured balance change), but no blog was made this week`);
  } else {
    // v5.1 D9: no list-price guess. Stock downloads have not moved the measured balance so far (95,487 before and
    // after the 30 Nov clip downloads), so a price list would show a cost the account never paid.
    const made = [...items.values()].filter((i) => inRange(i.created_at, from, to));
    const c = stockCounts(made.map((i) => i.body));
    m.magnific_credits_per_blog = metric(null, 'credits', 'not measured', `no measured balance for every run this week (${c.photos.size} stock photos and ${c.clips.size} clips used); pass --credits with the measured balance change`);
  }

  const usage = await usageOrError();
  if (usage.ok === false) {
    m.storage_used_mb = metric(null, 'MB', 'not measured', usage.error);
    m.storage_pct = metric(null, '%', 'not measured', usage.error);
  } else {
    m.storage_used_mb = metric(usage.used_mb, 'MB', 'measured', 'storage_usage (stored object sizes) at the time of the scorecard');
    m.storage_pct = metric(usage.pct, '%', 'measured', `of the 1 GB free plan; ${usage.level === 'ok' ? 'fine' : usage.level === 'warn' ? 'warning (70% or more)' : 'alert (85% or more)'}`);
  }

  const published = [...items.values()].filter((i) => i.type === 'blog' && !isRefresh(i) && i.published_at && inRange(i.published_at, from, to));
  m.blogs_published = metric(published.length, 'blogs', 'measured', 'new blogs that went live this week (content_items.published_at; updates of live posts not counted)');

  const sum = (rows, keys) => rows.reduce((n, r) => n + keys.reduce((k, key) => k + (Number(r[key]) || 0), 0), 0);
  const gsc = metrics.rows.filter((r) => r.source === 'gsc' && Number(r.window_days) === 30);
  const li = metrics.rows.filter((r) => r.source === 'linkedin' && Number(r.window_days) === 30);
  const notConnected = (what) => `${what} is not connected yet`;
  m.gsc_clicks_30d = gsc.length ? metric(sum(gsc, ['clicks']), 'clicks', 'measured', `Search Console, last 30 days, ${gsc.length} blogs`) : metric(null, 'clicks', 'not connected', notConnected('Search Console'));
  m.gsc_impressions_30d = gsc.length ? metric(sum(gsc, ['impressions']), 'impressions', 'measured', `Search Console, last 30 days, ${gsc.length} blogs`) : metric(null, 'impressions', 'not connected', notConnected('Search Console'));
  m.linkedin_engagement_30d = li.length ? metric(sum(li, ['reactions', 'comments', 'shares']), 'interactions', 'measured', `reactions + comments + shares on LinkedIn, last 30 days, ${li.length} posts`) : metric(null, 'interactions', 'not connected', notConnected('LinkedIn analytics'));

  const dryRun = opts['dry-run'] === true;
  let saved = false;
  if (!dryRun) {
    // The server (engine API 2.8.1+) stores the v5.1 labels as they are; a missing number is never relabelled.
    await store.upsertScorecard(ws, m);
    saved = true;
  }
  const lines = Object.entries(m).map(([k, v]) => (v.value === null
    ? `${k}: n/a (${v.kind}${v.note ? `; ${v.note}` : ''})`
    : `${k}: ${v.value} ${v.unit} (${v.kind}${v.note ? `; ${v.note}` : ''})`));
  return { week_start: ws, saved, metrics: m, summary: lines };
}

// ---------------------------------------------------------------------------------------------
// publish
// ---------------------------------------------------------------------------------------------

const isDue = (item, now) => !item.scheduled_for || Date.parse(item.scheduled_for) <= now;

/**
 * What a published item is marked with. An update of a live post (body.refresh) gets no published_url: the address
 * stays with the item that first put the post live, so the metrics function (which maps each published_url to one
 * item) and the scorecard count the post once, with its history on one item.
 */
export function publishedPatch(item, pub, now = new Date()) {
  const patch = { status: 'published', published_at: now.toISOString(), error: null };
  if (!isRefresh(item) && !pub?.refresh) patch.published_url = pub.url;
  return patch;
}

/** Channel packs (pack.js): `pack list` shows what the owner sent back, `pack check|save --file pack.json`. Nothing is posted. */
async function cmdPack({ pos, opts }) {
  const what = pos[0];
  if (what === 'list') {
    ensureAuth();
    const posts = await store.listChannelPosts({ status: optStr(opts, 'status') || 'changes_requested' });
    return { ok: true, count: posts.length, posts };
  }
  if (!['check', 'save'].includes(what)) throw new UsageError('use: pack check|save --file <pack.json>, or pack list [--status changes_requested]');
  const { checkPack, packLink } = await import('./pack.js');
  let pack;
  try { pack = JSON.parse(await readTextArg(need(opts, 'file', 'pack.json'), 'pack')); } catch (e) { if (e instanceof UsageError) throw e; throw new UsageError(`the pack is not valid JSON: ${e.message}`); }
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(pack.slug || '')) throw new UsageError('the pack has no valid slug');
  const article = await readTextArg(path.join(config.repoRoot, 'content', 'blog', `${pack.slug}.md`), 'article');
  const r = checkPack(pack, article);
  const out = { ...r, links: Object.fromEntries(r.channels.map((c) => [c, packLink(c, pack.slug)])) };
  if (!r.ok) return { exitCode: 1, result: out };
  if (what === 'check') return out;
  ensureAuth();
  return { ...out, saved: await store.saveChannelPack({ slug: pack.slug, source_sha256: pack.source_sha256, channels: pack.channels }) };
}

/** Read only: what would happen to each approved post if publishing were switched on now. */
async function cmdReconcile() {
  ensureAuth();
  const { reconcile } = await import('./pack.js');
  const list = await store.listItems({ status: 'approved', type: 'blog' }, { limit: 200 });
  const full = [];
  for (const i of list) full.push(await store.getItem(i.id));
  const { readFileSync, existsSync } = await import('node:fs');
  const live = (slug) => { const f = path.join(config.repoRoot, 'content', 'blog', `${slug}.md`); return existsSync(f) ? readFileSync(f) : null; };
  const posts = reconcile(full, live);
  return { ok: true, read_only: true, safe_to_restart: posts.every((p) => ['ready', 'later'].includes(p.state)), posts };
}

/** Is a session needed, and for which one job? Read only, no model call. */
async function cmdNextJob() {
  ensureAuth();
  const { nextJob } = await import('./nextjob.js');
  const { readFileSync, readdirSync, existsSync } = await import('node:fs');
  const dir = path.join(config.repoRoot, 'marketing', 'editorial');
  const plans = existsSync(dir) ? readdirSync(dir).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8'))) : [];
  const items = await store.listItems({ type: 'blog' }, { limit: 400 });
  // Channel posts need the v8_0 migration and engine 2.12. Before that the step is simply left out.
  const posts = await store.listChannelPosts({ limit: 200 }).catch((e) => { log.warn(`channel posts are left out: ${e.message}`); return null; });
  const liveSlugs = readdirSync(path.join(config.repoRoot, 'content', 'blog')).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3));
  return { ok: true, ...nextJob({ items, liveSlugs, plan: { articles: plans.flatMap((p) => p.articles) }, sentBack: (posts || []).filter((p) => p.status === 'changes_requested'), packSlugs: posts && posts.map((p) => p.slug) }) };
}

/** Numbers only, from the transcript Claude Code keeps on this machine. Nothing is sent anywhere. */
async function cmdSessionUsage({ opts }) {
  const { newestTranscript, sessionUsage } = await import('./nextjob.js');
  const os = await import('node:os');
  const file = optStr(opts, 'transcript') || newestTranscript(os.homedir());
  if (!file) return { measured: false, why: 'no Claude Code transcript on this machine' };
  return sessionUsage(file, optStr(opts, 'since'));
}

async function cmdPublish({ opts }) {
  ensureAuth();
  const now = Date.now();
  const dryList = Boolean(opts['dry-list']);
  // A publish that is not pushed is not live: never mark an item published from a local-only commit.
  if (!dryList && !config.gitPush && !config.isDryRun) throw new UsageError('publish must push to main to put a blog live, but GIT_PUSH=0 is set; run it with GIT_PUSH=1 on a checkout of main (PLAYBOOK.md section 6)');
  const approved = await store.listItems({ status: 'approved', type: 'blog' }, { limit: 200 });
  if (dryList) {
    return {
      approved: approved.map((i) => ({ id: i.id, title: i.title, scheduled_for: i.scheduled_for, due: isDue(i, now) })),
      due: approved.filter((i) => isDue(i, now)).length,
    };
  }

  const run = await store.createRun('publish').catch((e) => {
    log.warn(`could not create a run row: ${e.message}`);
    return null;
  });
  // stopped: due posts that break a hard rule (publish/blog.js HARD_RULES). They are not published and stay approved
  // with the reason in their error field; the run is marked failed and the Action summary lists them first.
  const result = { run_id: run?.id ?? null, published: [], stopped: [], skipped: [], failed: [], jobs: [] };
  let jobs = [];
  // Stop starting new publishes after this long, so the CI job (timeout 30 min, of which up to 10 are for the indexing step) never dies mid-push with jobs held.
  const budgetMs = Number(process.env.PUBLISH_BUDGET_MS) || 12 * 60_000;
  const deadline = now + budgetMs;
  try {
    if (config.gitPush) {
      const { assertPublishBranch } = await import('./publish/blog.js');
      await assertPublishBranch(config.repoRoot);
    }
    try {
      jobs = await store.claimJobs({ limit: 20, kinds: ['publish_now'] });
    } catch (err) {
      log.warn(`could not claim publish_now jobs (${err.message}); publishing due items only`);
    }
    // Jobs for items that are not approved can never be published by this worker.
    const jobItemIds = new Set(jobs.map((j) => j.payload?.content_item_id).filter(Boolean));
    const byId = new Map(approved.map((i) => [i.id, i]));
    const queue = approved.filter((i) => isDue(i, now) || jobItemIds.has(i.id));
    queue.sort((a, b) => String(a.scheduled_for ?? '').localeCompare(String(b.scheduled_for ?? '')));
    for (const i of approved) if (!queue.includes(i)) result.skipped.push({ id: i.id, title: i.title, scheduled_for: i.scheduled_for, reason: 'not due yet' });
    if (!queue.length && !jobs.length) log('publish: nothing is due');

    const { publishBlog } = await import('./publish/blog.js');
    const { searchConsoleInspectUrl, gscProperty } = await import('./publish/indexing.js');
    const outcome = new Map(); // itemId -> {ok, error}
    for (const summary of queue) {
      if (Date.now() > deadline - 60_000) {
        result.skipped.push({ id: summary.id, title: summary.title, reason: 'time budget used; next run' });
        outcome.set(summary.id, { ok: false, retry: true, error: 'time budget used; next run' });
        continue;
      }
      try {
        const item = await store.getItem(summary.id);
        if (item.status !== 'approved') {
          result.skipped.push({ id: item.id, title: item.title, reason: `status is ${item.status}` });
          outcome.set(item.id, { ok: item.status === 'published', error: `status is ${item.status}` });
          continue;
        }
        const coverAsset = (item.assets || []).find((a) => a.kind === 'blog_cover');
        if (!coverAsset) throw Object.assign(new Error('no blog_cover asset'), { permanent: true });
        const cover = await store.downloadFile(coverAsset.storage_path);
        log(`publish: "${item.title}" (${item.id})`);
        // Re-read right before the push: an un-approve, edit or reject in the dashboard meanwhile aborts the publish
        // (the local commit is undone) instead of putting unapproved content live.
        const beforePush = async () => {
          const now2 = await store.getItem(item.id);
          if (now2?.status !== 'approved' || String(now2.updated_at) !== String(item.updated_at) || Number(now2.version) !== Number(item.version)) {
            throw Object.assign(new Error(`item changed during publish (now ${now2?.status ?? 'missing'}); not published`), { changed: true });
          }
        };
        const pub = await publishBlog({ item, cover, beforePush, deadline: Math.max(deadline, Date.now() + 3 * 60_000) });
        await retry(
          () => store.updateItem(item.id, publishedPatch(item, pub)),
          { retries: 4, baseMs: 2000, label: 'mark published' },
        );
        // search_console_url: the owner opens it and presses "Request indexing" (the Action's job summary lists it).
        result.published.push({ id: item.id, title: pub.title, url: pub.url, commit: pub.commit, pushed: pub.pushed, date: pub.date, already: pub.alreadyPublished, refresh: Boolean(pub.refresh), search_console_url: searchConsoleInspectUrl(pub.url, gscProperty()) });
        outcome.set(item.id, { ok: true });
      } catch (err) {
        const msg = errorMessage(err);
        if (err.stopped) {
          // Owner, 7 Dec 2026: never publish a post that breaks a hard rule, never mark it failed either. It stays
          // approved, the dashboard shows why (error), and the other due posts of this run still publish.
          log.error(`publish STOPPED for ${summary.id} ("${summary.title}"): ${msg}`);
          result.stopped.push({ id: summary.id, title: summary.title, scheduled_for: summary.scheduled_for ?? null, problems: err.problems, status: 'approved (not published)' });
          outcome.set(summary.id, { ok: false, error: msg });
          const note = `Stopped by the publisher, not published (fix it through Review): ${err.problems.join('; ')}`;
          if (summary.error !== note) await store.updateItem(summary.id, { error: note }).catch((e) => log.warn(`could not record the stop on item ${summary.id}: ${e.message}`));
          continue;
        }
        if (err.changed) {
          log.warn(`publish skipped for ${summary.id}: ${msg}`);
          result.skipped.push({ id: summary.id, title: summary.title, reason: msg });
          outcome.set(summary.id, { ok: false, error: msg });
          continue;
        }
        log.error(`publish failed for ${summary.id}: ${msg}`);
        result.failed.push({ id: summary.id, title: summary.title, error: msg, permanent: Boolean(err.permanent) });
        outcome.set(summary.id, { ok: false, error: msg });
        // Content problems need a human (status failed); transient problems keep it approved for the next run.
        const patch = err.permanent ? { status: 'failed', error: msg } : { error: `publish attempt failed (will retry): ${msg}` };
        await store.updateItem(summary.id, patch).catch((e) => log.warn(`could not record the failure: ${e.message}`));
      }
    }

    for (const job of jobs) {
      const id = job.payload?.content_item_id;
      let status = 'done';
      let error;
      if (!id) [status, error] = ['failed', 'payload.content_item_id is missing'];
      else if (outcome.has(id)) {
        const o = outcome.get(id);
        if (o.retry) [status, error] = ['queued', o.error]; // released for the next run
        else if (!o.ok) [status, error] = ['failed', o.error];
      } else if (!byId.has(id)) {
        const item = await store.getItem(id).catch(() => null);
        if (item?.status === 'published') status = 'done';
        else [status, error] = ['failed', item ? `item is ${item.status}, not approved` : 'item not found'];
      }
      await store.finishJob(job.id, { status, error }).catch((e) => log.warn(`finish_job ${job.id}: ${e.message}`));
      result.jobs.push({ id: job.id, content_item_id: id ?? null, status, error: error ?? null });
    }
  } catch (err) {
    // Release claimed jobs that were not finished so the next run picks them up.
    for (const job of jobs) {
      if (!result.jobs.find((j) => j.id === job.id)) await store.finishJob(job.id, { status: 'queued', error: errorMessage(err) }).catch(() => {});
    }
    if (run) await store.finishRun(run.id, { status: 'failed', error: errorMessage(err) }).catch(() => {});
    throw err;
  }
  const bad = result.failed.length + result.stopped.length;
  if (run) {
    const status = bad ? 'failed' : 'succeeded';
    const error = [
      ...result.stopped.map((s) => `STOPPED (not published, still approved) ${s.title}: ${s.problems.join('; ')}`),
      ...result.failed.map((f) => `${f.title}: ${f.error}`),
    ].join('\n') || undefined;
    await store
      .finishRun(run.id, { status, error, usage: { published: result.published.length, stopped: result.stopped.length, failed: result.failed.length } })
      .catch((e) => log.warn(`finish_run: ${e.message}`));
  }
  if (opts.summary) {
    await fs.appendFile(path.resolve(String(opts.summary)), `${publishSummaryMarkdown(result)}\n`).catch((e) => log.warn(`publish: summary not written (${e.message})`));
  }
  return { result, exitCode: bad ? 1 : 0 };
}

/** The publish run in plain English for the GitHub Action summary: stopped posts first, with every reason. */
export function publishSummaryMarkdown(result = {}) {
  const lines = ['### Marketing publish', ''];
  const stoppedPosts = result.stopped || [];
  if (stoppedPosts.length) {
    lines.push(`**${stoppedPosts.length} post(s) STOPPED: not published, still approved.** Each breaks a hard rule (marketing/playbook/blog-writing.md); fix it through Review, then approve it again.`, '');
    for (const s of stoppedPosts) {
      lines.push(`- **${s.title}** (item ${s.id}${s.scheduled_for ? `, scheduled ${s.scheduled_for}` : ''})`);
      for (const p of s.problems || []) lines.push(`  - ${p}`);
    }
    lines.push('');
  }
  for (const p of result.published || []) lines.push(`- Published: ${p.title} ${p.url}${p.already ? ' (already on main)' : ''}`);
  for (const f of result.failed || []) lines.push(`- FAILED: ${f.title}: ${f.error}`);
  for (const s of result.skipped || []) if (s.reason !== 'not due yet') lines.push(`- Skipped: ${s.title}: ${s.reason}`);
  if (lines.length === 2) lines.push('Nothing was due.');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// index-published (owner step 7): after the publish step, wait for the live page, ping IndexNow, list GSC links
// ---------------------------------------------------------------------------------------------

/**
 * Reads the publish command's JSON output (--result), and for each post that went live in that run waits for the
 * live page, pings IndexNow and returns the Search Console inspect links (--summary appends them as Markdown, e.g. to
 * $GITHUB_STEP_SUMMARY). Always exits 0: indexing never fails a publish. No auth needed (no engine API calls).
 */
async function cmdIndexPublished({ opts }) {
  const { indexPublished, summaryMarkdown } = await import('./publish/indexing.js');
  if (!opts.result) throw new UsageError('index-published needs --result <publish-result.json>');
  let publishResult = null;
  try {
    publishResult = JSON.parse(await fs.readFile(path.resolve(opts.result), 'utf8'));
  } catch (err) {
    log.warn(`index-published: could not read ${opts.result} (${err.message}); nothing to index`);
  }
  const report = await indexPublished(publishResult);
  if (opts.summary) {
    const md = summaryMarkdown(report);
    if (md) await fs.appendFile(path.resolve(opts.summary), `${md}\n`).catch((e) => log.warn(`index-published: summary not written (${e.message})`));
  }
  return { result: report, exitCode: 0 };
}

// =====================================================================================================================
// Main
// =====================================================================================================================

// =====================================================================================================================
// search-insights (owner step 3): Search Console data in weekly planning
// =====================================================================================================================

const INSIGHT_FLAGS = {
  'min-query-impressions': 'minQueryImpressions',
  'max-query-words': 'maxQueryWords',
  'max-candidates': 'maxCandidates',
  'min-ctr-impressions': 'minCtrImpressions',
  'ctr-below': 'ctrBelow',
  'boost-from': 'boostFrom',
  'boost-to': 'boostTo',
  'min-boost-impressions': 'minBoostImpressions',
  'max-updates': 'maxUpdates',
};

/** The SQL the session runs with the Supabase connector when the server has no search_metrics action yet. */
const SEARCH_ROWS_SQL = (() => {
  const list = GSC_INSIGHT_METRICS.map((m) => `'${m}'`).join(', ');
  return `select day, metric, dimension, value, kind from metrics_daily where source = 'gsc' and metric in (${list}) `
    + `and day = (select max(day) from metrics_daily where source = 'gsc' and metric in (${list})) order by metric, dimension;`;
})();

async function cmdSearchInsights({ opts }) {
  const options = {};
  for (const [flag, key] of Object.entries(INSIGHT_FLAGS)) {
    const v = optStr(opts, flag);
    if (v === undefined) continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new UsageError(`--${flag} must be a number of 0 or more`);
    if (key === 'ctrBelow' && n >= 1) throw new UsageError('--ctr-below is a fraction: 0.01 means 1%');
    options[key] = n;
  }
  const day = optStr(opts, 'day');
  if (day !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new UsageError('--day must be a date like 2026-12-01');

  let rows;
  let from;
  const rowsFile = optStr(opts, 'rows');
  if (rowsFile) {
    const data = await readJsonFile(rowsFile, 'rows');
    rows = Array.isArray(data) ? data : Array.isArray(data?.rows) ? data.rows : null;
    if (!rows) throw new UsageError('--rows must be a JSON array of metrics_daily rows (day, metric, dimension, value), or {rows: [...]}');
    rows = rows.filter((r) => r && (r.source === undefined || r.source === 'gsc'));
    if (day) rows = rows.filter((r) => String(r.day).slice(0, 10) === day);
    from = `file ${path.resolve(rowsFile)}`;
  } else {
    try {
      rows = (await store.searchMetrics({ day })).rows ?? [];
      from = 'engine search_metrics';
    } catch (err) {
      if (!store.isUnknownAction(err)) throw err;
      throw new UsageError('the engine function has no search_metrics action yet (it is in v2.11.0, waiting for the owner to deploy it). '
        + `Read the rows with the Supabase connector (execute_sql, read only): ${SEARCH_ROWS_SQL} Save the result as rows.json and run: search-insights --rows rows.json`);
    }
  }

  const posts = (await listExistingPosts()).filter((p) => !p.error);
  const [items, topics] = await Promise.all([
    store.listItems({ type: 'blog' }, { limit: 500 }),
    store.listRecentTopics(8),
  ]);
  const result = { ok: true, rows_from: from, ...searchInsights({ rows, posts, items, topics, options }) };
  const out = optStr(opts, 'out');
  if (out) {
    await fs.mkdir(path.dirname(path.resolve(out)), { recursive: true });
    await fs.writeFile(path.resolve(out), `${JSON.stringify(result, null, 2)}\n`);
    result.saved_to = path.resolve(out);
  }
  return result;
}

// =====================================================================================================================
// regulation-due (owner step 4): the 60-day re-check of regulation posts (revisions.md section 9)
// =====================================================================================================================

async function cmdRegulationDue({ opts }) {
  const day = optStr(opts, 'day') ?? todayIST();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new UsageError('--day must be a date like 2026-12-07');
  const options = {};
  const max = optStr(opts, 'max');
  if (max !== undefined) {
    if (!/^\d+$/.test(max)) throw new UsageError('--max must be a whole number of 0 or more');
    options.max = Number(max);
  }
  const posts = (await listExistingPosts()).map((p) => (p.error ? p : { ...p, sha256: sha256(Buffer.from(p.raw, 'utf8')) }));
  const items = await store.listItems({ type: 'blog' }, { limit: 500 });
  const result = { ok: true, ...regulationDue({ posts, items, today: day, options }) };
  const out = optStr(opts, 'out');
  if (out) {
    await fs.mkdir(path.dirname(path.resolve(out)), { recursive: true });
    await fs.writeFile(path.resolve(out), `${JSON.stringify(result, null, 2)}\n`);
    result.saved_to = path.resolve(out);
  }
  return result;
}

const COMMANDS = {
  context: cmdContext,
  'search-insights': cmdSearchInsights,
  'regulation-due': cmdRegulationDue,
  fetch: cmdFetch,
  run: cmdRun,
  'save-brief': cmdSaveBrief,
  'save-topics': cmdSaveTopics,
  'check-blog': cmdCheckBlog,
  'fetch-source': cmdFetchSource,
  'factcheck-sheet': cmdFactcheckSheet,
  'review-sheet': cmdReviewSheet,
  'install-core': cmdInstallCore,
  reslot: cmdReslot,
  slot: cmdSlot,
  'restore-sources': cmdRestoreSources,
  'save-social': cmdSaveSocial,
  social: cmdSocial,
  sweep: cmdSweep,
  storage: cmdStorage,
  lesson: cmdLesson,
  retro: cmdRetro,
  'apply-proposals': cmdApplyProposals,
  scorecard: cmdScorecard,
  'save-blog': cmdSaveBlog,
  'make-carousel': (a) => cmdMake('carousel', a),
  'make-graphic': (a) => cmdMake('graphic', a),
  'make-video': (a) => cmdMake('video', a),
  preview: cmdPreview,
  topic: cmdTopic,
  job: cmdJob,
  item: cmdItem,
  pack: cmdPack,
  reconcile: cmdReconcile,
  'next-job': cmdNextJob,
  'session-usage': cmdSessionUsage,
  publish: cmdPublish,
  'index-published': cmdIndexPublished,
};

function print(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

let renderersLoaded = false;
async function closeRenderers() {
  if (!renderersLoaded) return;
  try {
    const b = await import('./render/browser.js');
    await b.closeBrowser?.();
  } catch {
    /* not loaded or not installed */
  }
}

export async function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    process.stderr.write(HELP);
    print({ ok: true, commands: Object.keys(COMMANDS), help: HELP.split('\n').filter((l) => l.startsWith('  ')).map((l) => l.trim()) });
    return 0;
  }
  const fn = COMMANDS[command];
  if (!fn) {
    print({ ok: false, error: `unknown command "${command}". Run: node src/cli.js help` });
    return 1;
  }
  const args = parseArgs(rest);
  const started = Date.now();
  try {
    const out = await fn(args);
    const isWrapped = out && typeof out === 'object' && !Array.isArray(out) && 'exitCode' in out && 'result' in out && Object.keys(out).length === 2;
    print(isWrapped ? out.result : out);
    log(`${command} finished in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    return isWrapped ? out.exitCode : 0;
  } catch (err) {
    const usage = err instanceof UsageError;
    log.error(`${command} failed: ${usage ? err.message : err.stack || err.message}`);
    print({ ok: false, command, error: errorMessage(err), ...(err.details ? { details: err.details } : {}), ...(usage ? { usage: true } : {}) });
    return 1;
  } finally {
    await closeRenderers();
  }
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (err) => {
      process.stderr.write(`${err?.stack || err}\n`);
      process.exitCode = 1;
    },
  );
}

