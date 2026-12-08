# Engine API: Supabase Edge Function `engine`

The marketing engine never holds a Supabase service key. Every read and write from the Claude session
(`marketing/engine` CLI) and from the GitHub publish workflow goes through this one function, which checks a
short-lived engine token and then uses the service-role key that Supabase injects into the function.

Contract: `marketing/ARCHITECTURE.md` (v2). Source: `functions/engine/index.ts` (Deno, `npm:@supabase/supabase-js@2.49.4`).

- Project: `yexxrcgxhwsopssfyylo`
- URL: `https://yexxrcgxhwsopssfyylo.supabase.co/functions/v1/engine`
- Deployed with **verify_jwt = false**, because the function does its own authentication.
- `GET` on the URL returns `{ok:true, data:{service:"dhiti-engine", version, core_sha256}}`. Use it as a health check. It
  needs no token. Current: version `2.8.0`, claims rules `claims-core.js` 4.3.0
  (`core_sha256` `61f6028db761fb9c187e702d846bdee16d737d35f426ee0ccaacce499696f28b`).
- Migrations of this folder: `migrations/v5_*.sql` (the v5 storage lifecycle and learning loop) and
  `migrations/v5_1_hardening.sql` (v5.1: applied as migrations `v5_1_hardening` and `v5_1_topics_grant`). Earlier
  migrations live only in the database (`list_migrations`); the LinkedIn ones are in `functions/linkedin/migrations/`.

## Calling it

```
POST /functions/v1/engine
content-type: application/json
apikey: sb_publishable_eggopcLFltAS1Q3nTmGecQ_dUMTCIhR          (public by design)
authorization: Bearer sb_publishable_eggopcLFltAS1Q3nTmGecQ_dUMTCIhR
x-engine-token: <engine token>

{ "action": "get_item", "payload": { "id": "<uuid>" } }
```

A successful call returns HTTP 200 with `{ "ok": true, "data": ... }`. A failed call returns
`{ "ok": false, "error": "message" }` with one of these statuses:

| status | meaning |
|---|---|
| 400 | bad payload: unknown action, a field that is not whitelisted, an invalid uuid/enum/date, or a constraint/foreign-key violation |
| 401 | the `x-engine-token` is missing, malformed, unknown, expired or revoked (or the cron secret / owner sign-in is wrong) |
| 403 | a caller used an action outside its allowlist (publisher, cron, owner), or a publisher tried to claim a job that is not `publish_now` |
| 404 | the row or storage object does not exist |
| 409 | an approval-gate refusal (see below), or a unique violation |
| 413 | the storage upload limit was exceeded |
| 500 | an unexpected error (details are in the function logs) |

In Node, use `marketing/engine/src/store.js` rather than calling the function by hand. It adds retries and
proxy support, and it has a DRY_RUN mirror (see below).

## Who can call (v2.8.0)

The function picks the caller in this order. Each caller gets only its own actions.

| caller | how it proves who it is | actions |
|---|---|---|
| session (Claude run) | `x-engine-token` of kind `session` | every action below except the owner actions |
| publisher (GitHub) | `x-engine-token` of kind `publisher` | the publisher allowlist (unchanged) |
| cron (pg_cron) | `x-cron-secret` equal to Vault secret `engine_cron_secret`, checked inside the database by `public.engine_cron_secret_ok()` (the function never reads the secret) | `storage_sweep` only |
| owner (dashboard) | `Authorization: Bearer <the owner's Supabase access token>` and no engine token. The function checks it with `auth.getUser(jwt)`, then calls `is_team()` as that user, exactly like the `linkedin` function | `owner_media_list`, `owner_remove_media`, `owner_save_blog` only |

An engine token can never call the owner actions (403), and the owner's token can never call anything else (403).

## Tokens

`public.engine_tokens` stores only `sha256(token)` as hex. The plaintext token is returned once, when it is issued.
Issuing a token works only from `postgres` or `service_role`, for example with the Supabase connector:

```sql
-- weekly Claude session (8 hours)
select public.issue_engine_token('session', 8, 'weekly run');
-- long-lived publisher token for the GitHub secret DHITI_ENGINE_TOKEN (1 year)
select public.issue_engine_token('publisher', 24*365, 'github publisher');
-- revoke
update public.engine_tokens set revoked = true where label = 'weekly run';
```

Each request is checked with `token_hash = sha256(x-engine-token) and not revoked and expires_at > now()`.
Issuing a new token also deletes tokens that expired more than 7 days ago.

## Actions

The table below lists every action in the contract, plus three read helpers, `delete_files` and `list_jobs`. These
extra actions are additive. All but `list_jobs` work with session tokens only. Version 2.4.0 hardened the approval gate and job ownership (see below). Version 2.3.0 (v3 addendum) added
the `awaiting_voiceover` item status, the `render_video` job kind, `list_jobs`, and read access to the owner library
(`library/<uuid>/<file>`) through `sign_download`.

| action | payload | data | publisher |
|---|---|---|---|
| `get_settings` | `{}` | `settings.data` | yes |
| `context` | `{weeks?: 8}` | `{settings, recent_topics, pending_jobs, revisions, since, week_start}` | no |
| `create_run` | `{kind}` (`weekly`\|`jobs`\|`publish`\|`manual`) | run row | yes |
| `finish_run` | `{id, status?='succeeded', error?, log?, usage?}` | run row (`finished_at` set) | yes |
| `insert_brief` | brief fields (`summary` required, `week_start` defaults to the current IST Monday) | row | no |
| `get_brief` | `{id}` | row | no |
| `insert_topics` | `{topics:[...]}` (max 30; missing keys get the column defaults) | rows, in input order | no |
| `update_topic` | `{id, patch}` | row | no |
| `get_topic` | `{id}` | row | no |
| `list_topics` | `{status?, brief_id?, week_start?, since?, limit?}` | rows (week_start desc, priority asc) | no |
| `insert_item` | item fields (`type` required) | row | no |
| `update_item` | `{id, patch}` | row | yes (restricted) |
| `get_item` | `{id}` | row + `assets` (sorted by position) | yes |
| `list_items` | `{status?, type?, topic_id?, parent_id?, limit?}` (status/type may be arrays; `parent_id:null` means blogs only) | rows (created_at desc, max 500) | yes |
| `insert_asset` | asset fields (`storage_path` must be under `items/<content_item_id>/`) | row | no |
| `list_assets` | `{content_item_id}` | rows (position asc) | yes |
| `delete_assets` | `{content_item_id, ids?}` | `{deleted}` (count of rows; only `ids` when given) | no |
| `sign_upload` | `{path}` | `{signedUrl, token, path}` (bucket `marketing`, upsert) | no |
| `sign_download` | `{path, expiresIn?=600}` (10 s to 7 days); `path` may also be `library/<uuid>/<file>` | `{signedUrl, path, expiresIn}` | yes |
| `delete_files` | `{content_item_id, paths?}` | `{deleted:[paths]}` | no |
| `claim_jobs` | `{kinds?, limit?=5}` (max 50) | claimed jobs, oldest first | yes (`publish_now` only) |
| `list_jobs` | `{kind?, status?, limit?=50}` (kind/status may be arrays; max 200) | jobs, oldest first, nothing is claimed | yes (`kind: 'publish_now'` only) |
| `finish_job` | `{id, status?='done', error?}` (`done`\|`failed`\|`queued`, where `queued` re-queues the job) | row | yes |

### v2.7.0 actions (ARCHITECTURE.md v5)

| action | caller | payload | data |
|---|---|---|---|
| `storage_sweep` | session, cron | `{dry_run?: false, run_id?}` (`dry_run` must be a boolean; it is forced to `true` while the switch is off) | `{dry_run, live, reason? ("Automatic clean-up is off"), deleted:[{content_item_id, reason, paths, bytes}], files, bytes, mb, by_reason:{reason:{files, bytes, mb}}, kind:"measured", orphan_item_folders, errors, storage, checked_at}` |
| `storage_usage` | session | `{}` | `{used_bytes, limit_bytes: 1073741824, pct, files, by_prefix:{items_src, items_versions, sources, library, code, other}, kind:"measured", measured_at}` |
| `owner_media_list` | owner | `{content_item_id}` | `[{path, bytes, signed_download_url}]` (download links last 10 minutes) |
| `owner_remove_media` | owner | `{content_item_id, confirm_paths}` | `{removed, files, bytes, mb, media_removed_at}` |
| `owner_save_blog` (2.8.0) | owner | `{content_item_id, title, description, markdown, word_count?, expect_updated_at?}` | the item row. Only while the blog is `pending_review` or `changes_requested`; the server re-runs the claims check and stamps the edited body only when it passes (otherwise the stamp is removed and the fact list shows as unchecked) |
| `insert_lesson` | session | `{rule, evidence?, source_item_ids?, confidence?, scope?, status?, run_id?}` | row, always `status: "candidate"` with `confidence` at most 0.49 |
| `update_lesson` | session | `{id, patch}` (rule, evidence, source_item_ids, confidence, scope, status `candidate`/`retired`) | row; only a `candidate` (409 for a lesson the owner confirmed or dismissed) |
| `list_lessons` | session | `{status?, scope?, limit?=100}` | rows (confidence desc) |
| `insert_proposal` | session | `{file, section?, before, after, rationale?, lesson_ids?}` | row (status `pending`) |
| `list_proposals` | session | `{status?, limit?=50}` | rows (newest first) |
| `mark_proposal_applied` | session | `{id, applied_commit}` (git sha) | row (only an `approved` proposal; 409 otherwise) |
| `upsert_scorecard` | session | `{week_start: "YYYY-MM-DD", metrics}` | row |
| `list_history` | session | `{content_item_id?, since?, status?, include_body?=true, limit?=100}` | `content_history` rows, oldest first |
| `list_blog_metrics` (2.8.0) | session | `{source? ("gsc"\|"linkedin", or an array), window_days? (7\|30\|90), content_item_id?, limit?=500}` | `blog_metrics` rows, newest first |
| `search_metrics` (2.11.0) | session | `{day?: "YYYY-MM-DD"}` | `{day, metrics, rows: [{day, metric, dimension, value, kind}]}`: the 7-day Search Console query and page rows of `metrics_daily` (source `gsc`) for that day, by default the newest; `{day: null, rows: []}` when there are none. Read only (engine `search-insights`, planning.md section 0) |

`context` also returns `lessons` (status `active`: confirmed by the owner, highest confidence first, at most 25; a
house rule when its confidence is 0.5 or more), `candidate_lessons` (the sessions' own suggestions, never rules, at
most 25) and `approved_proposals` (approved, not yet applied). `get_settings` / `context.settings` always report
`stock_only: true` and `no_ai_generation: true`, whatever is stored, and leave out the legacy `image_model` key.

**One switch (v2.8.0).** Every `storage_sweep` call, from a session token or from the daily job, is a dry run unless
`settings.data.storage_sweep_live` is `true`. The server enforces it; the answer then says `live: false, reason:
"Automatic clean-up is off"`. The owner turns it on in the dashboard (Settings, "Automatic clean-up", off by default).
`dry_run: true` always gives a dry run.

**storage_sweep rules** (the DRY_RUN mirror in `engine/src/store.js` has exactly the same). Each rule deletes only when
its condition is true at that moment. Before deleting an item's files the function reads the item, every row that may
use them and the files again, and re-applies the rules. It only looks under `items/`; it never touches `sources/`,
`code/` or `library/`. Always skipped: items in `awaiting_voiceover` or `generating`; any path that a blog body, a
`social_posts` row or a `library_assets` row mentions; anything under a `sources/` folder inside an item folder.

1. `superseded_version`: keep `v<N>` (the current version) and `v<N-1>`; delete older `v<k>/` files that no
   `assets` row uses.
2. `src_after_final`: delete `items/<id>/src/` files no `assets` row uses, once the item is approved, published or
   rejected.
3. `failed_7d`: every file of an item that failed more than 7 days ago (`updated_at`) and never reached
   `pending_review`, `approved` or `published` (no `approved_at`/`published_at`, no such `content_history` row), except
   a file an asset row of another item (or of an unfinished item) uses.
4. `published_cover_copy`: only a published blog's cover copies (its `blog_cover` asset paths and `v<n>/cover.*`
   files); nothing else of the blog, and nothing else is changed (the site keeps its own cover in
   `src/assets/photos/`).

Every real deletion writes a `storage_purges` row (`actor: "sweep"`, reason, paths, bytes). A dry run deletes and logs
nothing. Folders whose item row no longer exists are only reported (`orphan_item_folders`).

**Daily job.** pg_cron job `engine-storage-sweep` runs at 20:40 UTC (02:10 IST) and posts `storage_sweep` with the
cron secret through pg_net. It is a dry run while the switch is off (the job also asks for one; the server decides).

Check the last calls with `select id, status_code, content::jsonb->'data'->'by_reason' from net._http_response order by id desc limit 3;`.

**owner_remove_media rules.** Only for an `approved` or `published` item; a blog only once it is `published` (its cover is
needed to post it); refused while any LinkedIn post that uses the item (its `source_item_id`, its blog, or the newest
item of its format when none is set) is `draft`, `pending_review`, `approved` or `publishing` (only `published`,
`failed` and `cancelled` are final). The checks are `public.owner_media_busy(id)`. `confirm_paths`
must equal the item's current file list exactly (409 "The file list changed" otherwise). The files go, the row,
captions, `published_url`, the assets rows and their stock licence trail stay; `media_removed_at` is set and a
`storage_purges` row (`actor: "owner"`, reason `owner_remove_media`) is written. This is the only way anything removes
files of an approved or published item. Error messages of the two owner actions are written for the dashboard, in plain
English.

**Protected text (v2.8.0).** Proposals (`before`, `after`) and lessons (`rule`, `evidence`) are normalised (NFKC,
Unicode format characters such as zero-width spaces removed, lowercase) and refused (400; and by the database CHECKs
through `public.playbook_text_protected()`) when they contain any letter outside ASCII (look-alikes such as Cyrillic
"а"; symbols like ₹ and dashes are fine) or match this list (the same text in `PROTECTED_TEXT`, in
`engine/src/config.js` `PROTECTED_PROPOSAL_RE` and in `public.playbook_protected_pattern()`, where the database reads
`\b` as `\y`):

```
approv|publish|go.?live|sign.?off|owner|\breview|secur|\btokens?\b|secret|password|\bkeys?\b|api.?key|credential|
service.?role|\benv\b|env\.sh|budget|credit|\bcosts?\b|\bpaid\b|premium|generat|images?_generate|video_generate|\btts\b|
text.?to.?(speech|image|video)|upscal|ai.?generated|fabricat|non.?negotiable|\brls\b|\bauth|login|vault|\bdelete|purge|
remove media|sweep|linkedin.?(post|publish)
```

**Proposal rules.** `file` must be one of `playbook/voice.md, seo.md, blog-writing.md, blog-editing.md, planning.md,
research.md, video.md, stock-selection.md, linkedin.md`. Protected text as above; `after` may not contain an HTML
comment. **Location guard:** the function reads `marketing/<file>` from `main` of the public repository
(raw.githubusercontent.com) and refuses (409) unless `before` appears there exactly once, does not overlap an owner
rule fenced with `<!-- protected -->` ... `<!-- /protected -->` and is not within 3 lines of one; if GitHub cannot be
read it refuses (503, nothing saved). A duplicate pending change of the same text is 409, and at most 3 proposals may
be created in 6 days (one weekly retro). Only the owner approves or rejects.

**mark_proposal_applied (v2.8.0)** checks the commit on GitHub (api.github.com, no credentials) and refuses (409)
unless it has exactly one parent, changes exactly `marketing/<file>` (status modified), the file after the commit is
the file before it with `before` replaced by `after` and nothing else, the place passes the location guard on the
parent's file, and the commit is on `main`. It stores the full sha. GitHub unreachable or rate-limited: 503, nothing
saved.

**Lessons (v2.8.0).** Anything a session writes is a `candidate` with confidence at most 0.49 (an `active` request is
stored as `candidate`). Only the owner confirms one (dashboard: `active`, the trigger raises its confidence to at least
0.5, so it becomes a house rule) or dismisses it (`retired`). A session can change only candidates.

**Scorecard metrics:** `first_pass_approval_rate, revision_rounds_avg, qa_failures, magnific_credits_per_blog,
storage_used_mb, storage_pct, blogs_published, gsc_clicks_30d, gsc_impressions_30d, linkedin_engagement_30d`; each one is
`{value: number|null, unit, kind: "measured"|"estimate", note}`.

### v5 schema (migrations `v5_storage_lifecycle`, `v5_content_history`, `v5_learning_loop`, `v5_storage_sweep_cron`)

| object | who can do what |
|---|---|
| `content_items` (v5.1) | team: UPDATE only `status, feedback, scheduled_for, approved_at, approved_by, published_at, published_url` (column grant). `body`, `title`, claims and stamps, `media_removed_at`, `version` are not writable by the dashboard; blog text edits go through `owner_save_blog` |
| `content_items.media_removed_at` | set by `owner_remove_media` |
| `settings` (v5.1) | team: UPDATE `data` only; trigger `settings_guard` keeps `stock_only` and `no_ai_generation` true and requires a boolean `storage_sweep_live` |
| `topics` (v5.1) | team: UPDATE `status` only |
| `social_posts.needs_voiceover` (v5.1) | kept by triggers (`social_posts_zz_media_gate`, `content_items_social_voiceover`): true for a video post whose reel has no owner voiceover (`public.reel_has_voiceover()`: the reel left `awaiting_voiceover` and `body.voiceover` records the recording). The gate trigger refuses `approved` / `publishing` while it is true ("Record your voice first") and when the post's item had its media removed |
| `storage_purges` | team: read. Writes: the engine function only |
| `content_history` | team: read. Written only by trigger `content_items_history` (after insert, and after an update that changes `status`; it stores the body, version and `changed_by` = the signed-in email, or `engine` for the function). Existing items got one `backfill` row |
| `lessons` | team: read, and change `status` only: confirm (`active`) or dismiss (`retired`) (trigger `lessons_guard` + column grant). Engine: insert and update candidates only (the trigger forces `candidate` and confidence at most 0.49). CHECK `lessons_protected` on rule and evidence |
| `playbook_proposals` | team: read, and `pending` to `approved`/`rejected` only (trigger `playbook_proposals_guard` sets `decided_at`/`decided_by`). Engine: insert as `pending`, and `approved` to `applied` only; it can never approve. CHECKs: allowed files, protected words, `before <> after` |
| `blog_metrics`, `scorecards` | team: read. Writes: service role only (`blog_metrics.kind` is `measured` for the `metrics` function) |
| `owner_media_busy(uuid)`, `metrics_gsc_secret()` | service role only |
| `storage_usage()` | team (`is_team()` checked inside), service role, direct database sessions |
| `engine_storage_list(prefix)` | service role only; prefix `items/` or `items/<uuid>/` |
| `engine_cron_secret_ok(text)` | service role only |

`anon` has nothing on any of these. Tested in rolled-back transactions with a stranger JWT, the owner's JWT, `anon`
and `service_role` (39 checks, all as expected). v5.1 (2026-12-01): 37 more rolled-back checks (column grants, settings
guard, lessons candidate/confirm, protected-text CHECKs, needs_voiceover gate incl. the approved-to-publishing path,
owner_media_busy) and 57 live API checks against engine 2.8.0 with a temporary session token (attack strings in
Cyrillic, zero-width, full-width, combining marks and the review's rewordings; forced dry sweep from a session and from
pg_net; GitHub-checked proposals and commits), all as expected; every test row was removed.

### Whitelisted fields

`id`, `created_at` and other system columns are never writable. `updated_at` is ignored, because a trigger sets it.
A field that is not on the list is rejected with 400 rather than silently dropped.

- **research_briefs (insert):** `run_id, week_start, summary, trends, pain_points, competitor_notes, opportunities, sources`
- **topics (insert/patch):** `brief_id, week_start, title, angle, primary_keyword, secondary_keywords, audience, category, rationale, priority, planned_publish_date, status, error`
- **content_items (insert):** `topic_id, parent_id, type, title, status, body, feedback, version, scheduled_for, error`
- **content_items (patch, session):** `title, status, body, feedback, version, scheduled_for, error`
- **content_items (patch, publisher):** `status, published_at, published_url, error`
- **assets (insert):** `content_item_id, kind, storage_path, mime, width, height, position, meta`

### Approval gate

Only a person in the dashboard approves content. The function enforces that:

- **Session tokens:**
  - They may set an item's status only to `generating`, `awaiting_voiceover`, `pending_review`, `changes_requested`
    (restoring a failed revision) or `failed`. They can never set `approved`, `rejected`, `published`, `approved_*`
    or `published_*`.
  - They cannot update an item that is `approved` or `published` (409).
  - They cannot change its files either (v2.4.0): `sign_upload`, `insert_asset`, `delete_assets` and `delete_files`
    answer 409 for such an item (404 for an unknown one), so an approved blog always publishes the cover a person saw.
- **Publisher tokens:**
  - They may update only items that are `approved` or `published` (409 otherwise).
  - They may set status only to `published` or `failed`.

### Jobs

`claim_jobs` is race-safe. It first selects the oldest queued ids, then runs
`update jobs set status='running', started_at=now() where id in (...) and status='queued' returning *`.
Two workers that claim at the same moment therefore get disjoint sets of jobs.

Leases (v2.4.0): a job left `running` longer than its lease (publish_now 30 min, regenerate and render_video 3 h,
run_weekly 10 h) is presumed abandoned by a crashed worker and is claimed again; the update re-checks `started_at`,
so only one claimer wins. `finish_job` only finishes a `running` job (409 otherwise) of the caller's own kinds (403);
`finish_run` only a `running` run, and the publisher only `publish` runs (sessions the rest).

If `kinds` is omitted, each worker gets its own queue:

- A **session** claims `run_weekly`, `regenerate` and `render_video`.
- A **publisher** claims `publish_now`. It is not allowed to claim any other kind, and a session may not claim
  `publish_now` (it could never mark the blog published, so that "Publish now" would be lost).

Jobs are created by the dashboard under RLS, which allows only queued jobs of the four shapes the dashboard sends, for items in the right state (see ARCHITECTURE.md v3.1.1). There is no `insert_job` action.
For tests, insert a job through the Supabase connector:
`insert into jobs(kind,payload,requested_by) values ('regenerate','{}','test')`.

### Storage

- Bucket `marketing` is private.
- Paths must match `items/<uuid>/<more>/<file>`, using only `[A-Za-z0-9_.-/]` with no `.` or `..` segments.
  `sign_download` (read only) also accepts `library/<uuid>/<file>`, the owner media the dashboard uploads.
- Upload: call `sign_upload`, then `PUT <signedUrl>` with the raw bytes, `content-type` and `x-upsert: true`.
  The signed upload URL is valid for 2 hours.
- `delete_files` with no `paths` removes everything under `items/<id>/`. You can also call it after the item row
  has been deleted, to clean up orphaned files.
- SQL cannot delete from `storage.objects`, because Supabase blocks it. Use this action instead.

## Leads per blog (migration `v6_6_leads_per_blog.sql`, owner step 9)

Apply after `v6_3_market_and_digest.sql` (SQL editor or `apply_migration`); it is additive and safe to run again.
No Edge Function changes: the `intel` function already stores `digest_numbers()` with each digest.

| Object | Who can use it |
|---|---|
| `lead_sources` (form, source_blog, utm_source, utm_medium, utm_campaign, created_day; no personal data) | anon: INSERT of those five columns only (the website, publishable key). No SELECT/UPDATE/DELETE for anon or authenticated; service role all |
| `blog_numbers(start, end)` | team (`is_team()` checked inside), service role, direct database sessions; per blog: visits, downloads, leads (null = not available) |
| `digest_numbers(start, end)` | as before, plus `blogs` = `blog_numbers(start, end)` |

Until it is applied the website's insert fails quietly (the enquiry email is not affected) and digests have no
`blogs` part. Details: `playbook/site-report.md` "Leads per blog".

## The `metrics` function (dormant, v5.1 D8)

`functions/metrics/index.ts`, deployed with **verify_jwt = true**, no cron. Only the service role or a signed-in team
member may call it. Until the owner stores the Google service-account JSON key in Vault as `gsc_service_account`
(and adds that service account as a read-only user of the Search Console property `sc-domain:dhitiservices.com`), every
call answers `{connected: false}` and changes nothing. Connected, `POST {"action":"refresh"}` reads the Search
Console API (free) for the last 7, 30 and 90 days (ending 3 days ago, when the numbers are final) and upserts one
`blog_metrics` row per published blog and window (`source: "gsc"`, `kind: "measured"`, clicks, impressions, ctr,
impression-weighted position; a blog with no row in Search Console gets measured zeros). `POST {"action":"status"}`
answers `{connected}`. The key never leaves the function and is never logged.

## The `site-live` function (live website analytics)

`functions/site-live/index.ts` (wiring) and `functions/site-live/core.js` (logic, plain JS, tested with Node in
`marketing/engine/test/site-live.test.mjs`). Deployed with **verify_jwt = false**; it checks the caller itself, exactly
like `linkedin` (`auth.getUser(jwt)`, then `is_team()` as that user): no sign-in is 401 `UNAUTHORIZED`, a user outside
the team is 403 `FORBIDDEN`. CORS allows only `DASHBOARD_ORIGIN`.

`POST /functions/v1/site-live` with `authorization: Bearer <user JWT>`, `apikey: <publishable key>` and body `{}`
answers `{ok:true, data:{status, detail, fetched_at, cached, realtime, today}}`. `status` is `ok` (numbers read from
the GA4 Data API just now, free), `not_connected` (a secret is missing; `detail` names it) or `error` (`detail` says
in plain words what Google refused, for example the service account is not a Viewer in GA4). `realtime` is GA4
realtime for the last 30 minutes (active users, per minute, top countries, pages and devices); `today` is GA4's
`today` in the property time zone (sessions, users, engaged sessions, key events, top countries and channels). Both
are `null` unless measured. The whole answer is cached for 45 seconds per instance, so one open dashboard costs at most
one set of Google calls per 45 seconds.

Secrets (Edge Functions, Secrets; never in git): `GOOGLE_SA_JSON` (the same service-account key file as the GitHub
secret) and `GA4_PROPERTY_ID` (digits only). The key, the access token, the property id and the numbers are never
logged; each request logs one line `{fn, status, result, cached, code, ms}`.

## Deploying

Option 1: use the Supabase connector (`deploy_edge_function`). Set name `engine`, entrypoint `index.ts`,
`verify_jwt: false`, and pass the content of `functions/engine/index.ts` (and `claims-core.js`). `metrics`:
entrypoint `index.ts`, `verify_jwt: true`. `linkedin`: all four files, `verify_jwt: false`.
`site-live`: `index.ts` and `core.js`, `verify_jwt: false`.

Option 2: use the Supabase CLI, from `marketing/`:

```bash
supabase functions deploy engine --project-ref yexxrcgxhwsopssfyylo --no-verify-jwt
```

You do not need to set any secrets, because `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected
automatically. To check the function after a deploy:

1. `curl https://yexxrcgxhwsopssfyylo.supabase.co/functions/v1/engine` should report the expected `version` and
   `core_sha256`.
2. A POST without a token must return 401.
3. Install the claims rules the function is pinned to: `cd marketing/engine && ENGINE_TOKEN=... node src/cli.js
   install-core` (until then every action answers 503). Deploy only `index.ts`; the function loads
   `claims-core.js` from storage (`code/claims-core-<sha256>.js`).

To get a short-lived session token without ever printing it: create it locally
(`openssl rand -hex 32 > token-file`, mode 600), insert only its sha256 into `public.engine_tokens` (kind `session`,
a few hours), pass it through the environment, and set `revoked = true` when you are done.

Logs: in the Supabase dashboard (Edge Functions, `engine`, Logs), or with the connector's `query_logs` on source
`function_logs`. Each request logs one JSON line, `{fn, action, kind, status, ms}`. Tokens and payloads are never
logged.

## store.js (engine client)

`marketing/engine/src/store.js` exposes the same API on two backends.

| export | action |
|---|---|
| `getSettings()` | `get_settings` merged over the contract defaults (3 blogs/week, Mon/Wed/Fri, ...) |
| `context({weeks})` or `context(8)` | `context` (settings merged as above) |
| `createRun(kind)`, `finishRun(id, {status, error, usage, log})` | `create_run`, `finish_run` (`log` defaults to the log.js buffer) |
| `insertBrief(obj)`, `getBrief(id)` | `insert_brief`, `get_brief` |
| `insertTopics(arr)`, `updateTopic(id, patch)`, `getTopic(id)`, `listTopics(filter, opts)`, `listRecentTopics(weeks)` | topic actions |
| `insertItem(obj)`, `updateItem(id, patch)`, `getItem(id)`, `listItems(filter, opts)` | item actions |
| `insertAsset(obj)`, `listAssets(itemId)`, `deleteAssets(itemId)` (returns a count) | asset actions |
| `signUpload(path)`, `signDownload(path, expiresIn)` | `sign_upload`, `sign_download` |
| `uploadFile(path, buffer, mime)` (returns the path), `downloadFile(path)` (returns a Buffer) | sign, then PUT or GET |
| `deleteFiles(itemId, paths?)` | `delete_files` |
| `claimJobs(limit, kinds)` or `claimJobs({limit, kinds})`, `finishJob(id, {status, error})`, `listJobs({kind, status, limit})` | job actions (`listJobs` never claims) |
| `insertJob(kind, payload, by)` | DRY_RUN only |
| `engineCall(action, payload)`, `httpRequest(url, opts)`, `backendName()` ("dry-run"|"edge"), `weekStartIST()`, `EngineError` (alias `StoreError`) | low level |

How store.js behaves:

- **Ids:** any id argument also accepts a row object. FK fields such as `topic_id: topicRow` are normalised to ids.
- **Filters:** `listItems` and `listTopics` keep the rich filter syntax: scalar, array, `null`, and
  `{eq,neq,lt,lte,gt,gte,in,is}`. The server applies the keys it supports. Store applies the rest on the client,
  comparing timestamps as instants. Example: `listItems({type:'blog', status:'approved', scheduled_for:{lte: now}})`.
- **Errors:** failures throw `EngineError` with `.status` (HTTP), `.action` and `.retryable`.
- **Retries:** reads and updates are retried on network errors and 408/429/5xx. Inserts and `claim_jobs` are
  retried only when the request provably never reached the function (a connect-phase failure, 429 or 503), so
  retries never create duplicates.
- **Proxy:** `HTTPS_PROXY` and `NO_PROXY` are honoured through a built-in CONNECT tunnel. This is required in
  Claude Code cloud sessions, where Node's `fetch` ignores the proxy unless `NODE_USE_ENV_PROXY=1` is set.
  Other modules can import `httpRequest` for proxy-aware downloads.
- **DRY_RUN=1:** a local mirror of every action, with the same whitelists, enums, defaults, FK checks and errors.
  Data is stored in `$OUT_DIR/db.json` (default `marketing/engine/out/`) and files under `$OUT_DIR/storage/`.
  Signed URLs are `file://` URLs.
- **DRY_RUN_KIND:** sets which rights the DRY_RUN mirror applies.
  - `any` (the default) combines session and publisher rights and also allows `approved`/`approved_*`, so
    approval and publishing can be simulated locally.
  - `session` or `publisher` gives exactly the live permissions of that token kind.
