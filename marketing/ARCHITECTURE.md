# Dhiti Marketing Engine — Architecture & Contracts (v2)

Autonomous weekly blog + creative pipeline for Dhiti Services:
research → plan 3 topics → 3 SEO blogs → stock cover photo → carousel → graphics → reel video →
human approval in the dashboard → blog auto-published to www.dhitiservices.com.

## Hard constraints (from the owner)

1. **No paid Claude API.** The "brain" (research, planning, writing, choosing stock) is a **scheduled Claude Code
   cloud session** that follows `marketing/PLAYBOOK.md`. It uses its own WebSearch/WebFetch tools and the
   Magnific + Supabase connectors. Engine code never calls the Anthropic API and never needs an Anthropic key.
2. **No AI image/video generation.** Every image and video is **licensed Magnific (Freepik) stock**, found with
   `mcp__Magnific__stock_search` (use `ai_generated: "excluded"`) and downloaded with `mcp__Magnific__stock_download`.
   Download URLs expire in ~5 minutes (video) / ~15 minutes (photo): download immediately with `cli.js fetch`.
   Never call any `images_generate`, `video_generate` or other generation tool.
3. **3 blogs per week** (settings.blogs_per_week = 3), each with 1 carousel, 2 graphics, 1 reel.
4. **Dashboard font: SF Pro Display only**, from the owner's licensed OTF files in `marketing/dashboard/public/fonts/`
   (gitignored, never committed), `@font-face` 400/500/700 with `font-display: swap`, stack `"SF Pro Display",
   -apple-system, BlinkMacSystemFont, system-ui, sans-serif`; Dhiti colours, premium/smooth/real-app feel.
   Creatives (carousel/graphic/video) use **Inter**, embedded by the engine.

## Components

| Part | Path | Runs on |
|---|---|---|
| Playbook (instructions the scheduled Claude session follows) | `marketing/PLAYBOOK.md`, `marketing/playbook/*.md` | Claude Code scheduled cloud session (env "DhitiServices") |
| Engine CLI (Node 20+, plain ESM JS; render, upload, validate, publish) | `marketing/engine/` | the Claude session + GitHub Actions |
| Engine API (Supabase Edge Function `engine`, Deno TS) | `marketing/supabase/functions/engine/index.ts` | Supabase |
| Dashboard (React 18 + Vite 5 + Tailwind 3 + framer-motion, JSX) | `marketing/dashboard/` | Netlify |
| Publish workflow | `.github/workflows/marketing-publish.yml` | GitHub Actions, every 30 min |

Website (repo root) is built by Render from `main`. Publishing a blog = committing
`content/blog/<slug>.md` + `src/assets/photos/<slug>.webp` to `main`. Nothing under `marketing/` may change the
website build; root `npm run build` must keep passing.

## Auth model (no service key in sessions)

- Table `engine_tokens(id, token_hash, kind['session'|'publisher'], label, expires_at, created_at, revoked)`.
- SQL `public.issue_engine_token(p_kind text, p_hours int, p_label text) returns text` (plaintext token, stores sha256;
  executable by `postgres`/`service_role` only). The Claude session gets a token via the Supabase connector:
  `select public.issue_engine_token('session', 8, 'weekly run');`
- Long-lived `publisher` token (kind publisher, 24*365 h) lives in GitHub secret `DHITI_ENGINE_TOKEN`.
- Edge Function `engine` (verify_jwt **false**; it authenticates itself): header `x-engine-token: <token>`.
  Uses the auto-provided `SUPABASE_SERVICE_ROLE_KEY` inside the function. Rejects missing/expired/revoked tokens (401).
  `publisher` tokens may only call: get_settings, list_items, get_item, list_assets, sign_download, update_item,
  create_run, finish_run, claim_jobs, finish_job, list_jobs.
- URL: `https://yexxrcgxhwsopssfyylo.supabase.co/functions/v1/engine`. Also send headers
  `apikey: <publishable key>` and `Authorization: Bearer <publishable key>` (publishable key:
  `sb_publishable_eggopcLFltAS1Q3nTmGecQ_dUMTCIhR`, public by design).
- Request: `POST {action, payload}` JSON → `{ok:true, data}` or `{ok:false, error}` (HTTP 4xx/5xx).

### Edge function actions

| action | payload | data |
|---|---|---|
| `get_settings` | `{}` | settings.data object |
| `context` | `{weeks?: 8}` | `{settings, recent_topics:[{title,primary_keyword,week_start,status}], pending_jobs:[...], revisions:[items with status changes_requested incl. feedback, body, assets]}` |
| `create_run` | `{kind}` | run row |
| `finish_run` | `{id, status, error?, log?, usage?}` | run row |
| `insert_brief` | brief object | row |
| `insert_topics` | `{topics:[...]}` | rows |
| `update_topic` | `{id, patch}` | row |
| `insert_item` | item object | row |
| `update_item` | `{id, patch}` | row |
| `get_item` | `{id}` | row + `assets` |
| `list_items` | `{status?, type?, topic_id?, parent_id?, limit?}` | rows |
| `insert_asset` | asset object | row |
| `list_assets` | `{content_item_id}` | rows |
| `delete_assets` | `{content_item_id, ids?}` | `{deleted}` (only `ids` when given) |
| `sign_upload` | `{path}` | `{signedUrl, token, path}` (storage `createSignedUploadUrl`, bucket `marketing`, upsert true) |
| `sign_download` | `{path, expiresIn?}` | `{signedUrl}` |
| `claim_jobs` | `{kinds?:[], limit?}` | jobs moved queued→running (conditional update), plus jobs left `running` past their lease |
| `finish_job` | `{id, status, error?}` | row (only a `running` job of the caller's own kinds) |
| `list_jobs` | `{kind?, status?, limit?}` (read-only; publisher: `kind:'publish_now'` only) | rows |

v2.3.0 additions (v3): item status `awaiting_voiceover` (session-settable), job kind `render_video` (session default
claim), `sign_download` also reads `library/<uuid>/<file>`.
v2.4.0 (security review): the approval gate covers files too (`sign_upload`, `insert_asset`, `delete_assets` answer
409 for approved/published items and 404 for unknown items); `delete_assets` takes `ids` so a revision inserts its
new rows before deleting the old ones; sessions may also set `changes_requested` (to restore a failed revision); jobs
belong to a token kind (publisher: `publish_now`; session: `run_weekly`, `regenerate`, `render_video`; claiming or
finishing another kind is 403) and only `running` jobs can be finished (409); `claim_jobs` re-claims jobs left
`running` past a lease (publish_now 30 min, regenerate/render_video 3 h, run_weekly 10 h); runs: the publisher creates
and finishes only `publish` runs, sessions the others, and only `running` runs can be finished. A revision moves the
item to `generating` first (conditional, so it fails once a person approved it). Extra session-only helpers: `get_topic`, `list_topics`,
`get_brief`, `delete_files` (see `marketing/supabase/README.md`).

Patch fields are whitelisted per table (never allow changing ids/created_at).

## Supabase schema (applied; see migrations)

- `allowed_users(email pk, role)`, `is_team()`.
- `settings(id=1, data jsonb)` — keys: `blogs_per_week`(3), `carousels_per_blog`(1), `graphics_per_blog`(2),
  `videos_per_blog`(1), `publish_days`(["Monday","Wednesday","Friday"]), `audience`, `avoid_topics`[], `extra_guidance`.
- `runs(id, kind['weekly'|'jobs'|'publish'|'manual'], status['running'|'succeeded'|'failed'], started_at, finished_at, log, usage jsonb, error)`
- `research_briefs(id, run_id, week_start date, summary, trends, pain_points, competitor_notes, opportunities, sources)`
  - `trends`: `[{title, detail, source_urls[]}]`; `pain_points`: `[{audience, pain, evidence, source_urls[]}]`;
    `competitor_notes`: `[{competitor, url, observation}]`; `opportunities`: `[{idea, why_now, source_urls[]}]`; `sources`: `[{title,url}]`
- `topics(id, brief_id, week_start, title, angle, primary_keyword, secondary_keywords[], audience, category, rationale, priority, planned_publish_date, status['planned'|'producing'|'ready'|'skipped'|'failed'], error)`
- `content_items(id, topic_id, parent_id, type['blog'|'carousel'|'graphic'|'video'], title, status, body jsonb, feedback, version, scheduled_for, approved_at, approved_by, published_at, published_url, error, created_at, updated_at)`
  - status: `generating` → `pending_review` → (`approved` | `changes_requested` | `rejected`) → `published`; `failed`.
  - Derived items (carousel/graphic/video) have `parent_id` = blog item id and same `topic_id`.
- `assets(id, content_item_id, kind['blog_cover'|'carousel_slide'|'carousel_pdf'|'graphic'|'video'|'video_poster'], storage_path, mime, width, height, position, meta)`
  - `meta.stock`: `[{provider:'magnific', id, title, url_preview}]` — licence trail for every stock file used.
- `jobs(id, kind['run_weekly'|'regenerate'|'publish_now'], payload, status, requested_by, error, ...)`
  - Dashboard "Request changes" sets item `changes_requested` + `feedback` and inserts `regenerate {content_item_id, feedback}`.
  - Dashboard "Run now" inserts `run_weekly`. "Publish now" inserts `publish_now {content_item_id}`.
- Storage bucket `marketing` (private). Paths: `items/<content_item_id>/v<version>/<file>`.
- RLS: team (authenticated + allowlisted) SELECT all; UPDATE settings/topics/content_items; INSERT jobs (queued only);
  read storage `marketing` (signed URLs).

## content_items.body shapes

```jsonc
// blog
{ "slug": "kebab-case", "frontmatter": { "title", "description" /* <=160 chars */, "category", "image" /* "<slug>.webp" */,
  "imageAlt", "order" /* int */, "date" /* "YYYY-MM-DD" */ },
  "markdown": "body without frontmatter", "word_count": 1234, "meta": { "primary_keyword", "secondary_keywords": [], "faq": [{"q","a"}] },
  "sources": [{"title","url"}], "checks": { "passed": true, "messages": [] }, "cover_stock": {"id","title"} }
// carousel  (1080x1350 PNG slides + one PDF)
{ "caption_linkedin": "...", "caption_instagram": "...", "hashtags": ["..."],
  "slides": [ { "kind": "cover"|"point"|"stat"|"quote"|"cta", "eyebrow": "", "headline": "", "body": "", "stat": "", "photo": "<local file or null>" } ] }
// graphic   (1080x1080 + 1200x627 PNG)
{ "kind": "quote"|"stat"|"tip", "headline": "", "body": "", "stat": "", "attribution": "", "caption": "", "hashtags": [], "photo": "<local file or null>" }
// video     (1080x1920 H.264 MP4 reel, 20–40 s, burned-in text, no voiceover)
{ "caption": "", "hashtags": [], "scenes": [ { "duration": 4.5, "on_screen_text": "", "clip": "<local mp4>"|null, "photo": "<local jpg>"|null } ] }
```
Local file fields are stripped/replaced by stock metadata before saving to the DB.

## Brand

- Colours: brand red `#EE0800` (deep `#C20600`, bright `#FF3A26`), warm ink `#161110` (soft `#4A403E`, mute
  `#857A77`), white, warm off-white `#FAF7F2`; dark bands `#251c1b` to `#181315` (as on dhitiservices.com). The
  dashboard uses `#C20600` for brand-coloured text so it meets WCAG AA.
- Logo: `src/assets/logos/dhiti-logo.webp` (wordmark), `src/assets/logos/dhiti-mark.webp` (mark).
- Voice: read recent posts in `content/blog/` — practical, specific, plain English, scenario openings, a bold key
  sentence, real external sources cited inline, no hype, no em dashes (—), made-up examples labelled ("For example",
  "Say" or the reader's own "your"; never the word "illustrative").
- Website blog rules (`scripts/check-blog.mjs`): ≥1000 words of body text (`scripts/reading-time.mjs`; the engine's
  house length is 1,200 to 1,500, `playbook/blog-writing.md` section 9), ≥5 `##` sections, no "—", description ≤160 chars,
  ≥1 `](https:` link, no raw HTML, category from existing set
  (Travel operations, Hotel operations, Operations, Customer support, Quality, People & careers).

## Engine CLI (`marketing/engine/src/cli.js`) — what the Claude session calls

Env: `ENGINE_TOKEN` (required unless DRY_RUN), `ENGINE_URL` (default above), `DRY_RUN=1` (local JSON store under
`out/`), `CHROMIUM_PATH` (optional Playwright executable, e.g. `/opt/pw-browsers/chromium`), `REPO_ROOT`, `GIT_PUSH=0`.
Every command prints a single JSON object to stdout (logs to stderr) and exits non-zero on failure.

| command | does |
|---|---|
| `context` | settings + brand context (existing posts, categories, next order, voice samples) + recent topics + pending jobs + revisions |
| `fetch <url> --out <file>` | download a stock file immediately (retries); prints `{path, bytes, mime}` |
| `run start --kind weekly` / `run finish --id X --status succeeded [--log file]` | run bookkeeping |
| `save-brief <brief.json>` | insert research brief → `{id}` |
| `save-topics <topics.json>` | insert topics (array) → `[{id,title}]` |
| `check-blog <draft.md>` | validate a full markdown file with frontmatter using the site's exact rules → `{passed, messages, words, sections}` |
| `save-blog --topic <id> --md <draft.md> --cover <photo> --stock <stock.json> --cover-options <options.json> [--meta <meta.json>] [--owner-note <text>] [--item <id>]` | validates, makes a 2400x1350 webp q85 cover (premium, source >= 4000 px), stores 3 cover options, uploads, creates (or new version of) blog item `pending_review`, sets `scheduled_for` to a safe go-live slot (topic.planned_publish_date 10:00 IST when still safe; see "Blog-ready fixes" at the end) |
| `make-carousel --parent <blogItemId> --spec <carousel.json> [--item <id>]` | renders slides + PDF, uploads, item `pending_review` |
| `make-graphic --parent <blogItemId> --spec <graphic.json> [--item <id>]` | renders 1080² + 1200×627, uploads |
| `make-video --parent <blogItemId> --spec <video.json> [--item <id>]` | renders reel MP4 + poster, uploads |
| `preview <kind> --spec <file> --out <dir>` | render locally without uploading (for self-review) |
| `topic --id <id> --status ready` | update topic status |
| `job finish --id <id> --status done` | finish a job |
| `publish` | (refuses unless REPO_ROOT is on `main` or detached at `origin/main` when pushing; re-reads the item before the push and aborts if it changed) publish approved blogs due now (or with a `publish_now` job): download cover → write md+webp → run `node scripts/check-blog.mjs` → commit "Blog: <title>" as "Dhiti Marketing Bot <marketing-bot@dhitiservices.com>" → `git pull --rebase` → push `main` → item `published` with URL `https://www.dhitiservices.com/blog/<slug>/` |

`--item <id>` = revision: bump `version`, upload under new version path, replace asset rows, status back to
`pending_review`, clear `feedback`.

## Engine modules (`marketing/engine/src/`)

- `config.js`, `log.js`, `util.js` (exist; adapt as needed).
- `store.js` — same function names as before, backed by the edge function (`ENGINE_TOKEN`) or the DRY_RUN JSON
  file. `uploadFile(path, buffer, mime)` = `sign_upload` then PUT to signed URL; `downloadFile(path)` = `sign_download` then GET.
- `brand.js` — `getBrandContext()` → `{colors, logoDataUri, markDataUri, voiceSamples, existingPosts, categories, nextOrder}`.
- `blogcheck.js` — exact mirror of `scripts/check-blog.mjs` + `scripts/blog-data.mjs` rules for one file, plus link
  safety: every marked link token must be https/http/mailto/#anchor/relative, reference-style definitions are rejected.
- `render/browser.js`, `render/carousel.js`, `render/graphic.js`, `render/video.js`, templates in `marketing/engine/templates/`.
- `publish/blog.js`, `cli.js`.
- Remove anything that calls Anthropic or Gemini APIs.

## Local development

- Smoke test: `cd marketing/engine && CHROMIUM_PATH=/opt/pw-browsers/chromium DRY_RUN=1 node src/cli.js <cmd>`.
- Deps installed: `@supabase/supabase-js`, `sharp`, `playwright` 1.56, `ffmpeg-static`, `gray-matter`
  (`@anthropic-ai/sdk` must be removed from package.json).
- Sample stock files for tests: `/tmp/claude-0/-home-user/1ebfa328-06a3-5c75-bfad-24f0f6f77acf/scratchpad/stock/`.

## v3 addendum (owner decisions, supersedes anything above that conflicts)

1. **Absolutely no Magnific generation of any kind** — no images, video, voiceover/TTS, music or SFX generation.
   Magnific is used ONLY for `stock_search` / `stock_get` / `stock_download` (photos + footage).
2. **Owner-provided media.** The owner uploads their own photos and voiceovers (they make voiceovers themselves,
   e.g. in ElevenLabs with the "Anika" voice). Table `library_assets(id, kind['photo'|'video'|'voiceover'|'music'|'logo'|'other'],
   storage_path 'library/<uuid>/<file>', mime, title, notes, tags[], content_item_id, used_count, uploaded_by, created_at)`;
   the dashboard uploads into bucket `marketing` under `library/` (RLS allows team insert/delete there).
   The playbook should prefer relevant owner photos from the library over stock, and must record usage.
3. **Reel flow with owner voiceover:**
   - The session writes the reel spec INCLUDING `voiceover_script` (natural spoken English for Indian B2B travel audience,
     ~2.3 words/sec, 22–35 s) and per-scene `vo_line`; downloads stock clips/photos and **uploads them to storage**
     under `items/<id>/src/` (so the reel can be re-rendered later without re-downloading expiring URLs); renders a
     silent captioned preview; sets the video item status **`awaiting_voiceover`**.
   - Dashboard shows the script with a copy button and an upload control. On upload it creates a `library_assets`
     row (kind voiceover, content_item_id = the video item) and inserts job **`render_video {content_item_id, library_asset_id}`**.
   - The next revisions run (daily scheduled session) claims `render_video` jobs, downloads the voiceover + stored source
     clips, re-times scenes to the voiceover length (proportional to each scene's `vo_line` word count), mixes the
     audio (loudness-normalised, -14 LUFS, video audio muted), re-renders, and sets the item `pending_review`.
   - `make-video` accepts `--voiceover <file>`; `render/video.js` accepts `body.voiceover_path` and aligns to it.
   - Body adds: `"voiceover_script": "", "voiceover": {"library_asset_id", "duration"} | null`, scene `vo_line`.
4. **Dashboard design bar:** Apple × Notion × Stripe — world-class, premium gradients (Dhiti red family on
   ink/off-white, subtle mesh/aurora gradients, glass surfaces), **SF Pro Display** for everything: the owner's
   licensed OTF files in `marketing/dashboard/public/fonts/` (`SF-Pro-Display-Regular|Medium|Bold.otf`, gitignored,
   never committed) loaded with `@font-face` (400/500/700, `font-display: swap`), stack `"SF Pro Display",
   -apple-system, BlinkMacSystemFont, system-ui, sans-serif`; CSP `font-src 'self'`. No other fonts in the dashboard.
5. Cover images, carousel and graphic photos, and reel footage must be top-tier: authentic, high resolution,
   editorial, on-topic; never cheesy, never AI-generated (`ai_generated: "excluded"`).

## v3.1 Security addendum (owner: "only I can access this portal"; NO authenticator app) — binding

**Updated after go-live (owner decision, recorded in v5.1):** the owner signs in with a **password or an email
code**. `strip_password` now runs on INSERT only (nobody can plant a password at sign-up; the signed-in owner can set
or change it in Settings → Password). **"Extra safety"** (Settings, off by default; stored as
`settings.data.require_email_code`) makes the database accept only sessions that signed in with an email code
(`public.session_ok()`, checked by `is_team()`); turning it on signs out every device. Lines below that say "email
code only" or "no passwords" are superseded by this paragraph.

Applied in migrations `owner_only_security` + `email_code_only_login(_fix)`:
- `gate_signup` trigger on `auth.users`: any sign-up whose email is not in `allowed_users` is rejected inside the database (tested: stranger insert blocked). Email changes to a non-allowlisted address are rejected too (`gate_email_change`).
- `is_team()` requires: `auth.uid()` exists, `email_confirmed_at` set, not banned, and the JWT email is in `allowed_users`. Every RLS and storage policy uses it (tested: stranger JWT reads 0 rows). Not executable by `anon`.
- `is_allowlisted()` (authenticated only) for the dashboard's post-login check.
- No two-factor / TOTP anywhere. Do not build an authenticator screen.

Dashboard login flow (must implement exactly; password sign-in added after go-live, see above):
0. Email + password → `signInWithPassword` (refused by the database while Extra safety is on). Leave the password
   empty to get an email code instead (steps 1 and 2).
1. Email → `signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: window.location.origin } })` sending a 6-digit code (the same email's link also signs in: implicit flow, `detectSessionInUrl`, URL cleaned after). Show the same neutral message for any email ("If this email has access, a code is on its way") — never reveal whether an email is allowed. Resend button with a 60 s cooldown.
2. 6-box code input (paste-aware, auto-submit) → `verifyOtp({ email, token, type: 'email' })`.
3. `rpc('is_allowlisted')` false → sign out, neutral error.
4. Idle lock: 30 min without input → sign out; tab hidden > 12 h → sign out. Settings has "Sign out everywhere" (`signOut({ scope: 'global' })`).
5. Only the publishable key is in the bundle; no other secrets.
Netlify: strict CSP pinned to the project host, HSTS, frame-ancestors none, noindex, no third-party scripts or fonts
(fonts are served by the site itself: `font-src 'self'`).
Owner one-time Supabase steps (Site URL/redirect URL, `{{ .Token }}` in the Magic Link and Confirm signup templates):
`marketing/dashboard/README.md` → "Owner setup".
Owner step right after the first login (no longer optional): Supabase → Authentication → turn off sign-ups. Also set the
OTP expiry to 600 s and tighten the OTP send/verify rate limits (README "Owner setup" steps 3 to 5).

### v3.1.1 hardening (migrations `no_passwords_strip_encrypted_password`, `jobs_insert_policy_strict`, `library_uploads_type_and_path_checks`, `least_privilege_table_grants`)

- **No planted passwords, enforced in the database.** (Originally "no passwords": since go-live `strip_password` runs
  on INSERT only, so the owner can set a password after signing in; see the v3.1 update above.) Trigger
  `strip_password` (BEFORE INSERT on `auth.users`) sets `encrypted_password = ''`, so `/auth/v1/signup` with a
  password can never produce a usable login. This closes the pre-account takeover where someone plants a password on the allowlisted
  address before the owner's first code sign-in. Tested in a rolled-back transaction: insert with a bcrypt hash →
  stored ''; later UPDATE of the hash → ''; confirmed owner row still passes `is_team()`; strangers still blocked.
- **Jobs** (`jobs.team_insert`): only `run_weekly {source:'dashboard'}`, `regenerate {content_item_id, feedback<=4000}`
  for an item in `changes_requested`, `publish_now {content_item_id}` for an approved/published blog, `render_video
  {content_item_id, library_asset_id}` for a reel in `awaiting_voiceover` with a voiceover row that is unassigned or
  recorded for that reel; `status='queued'`, `requested_by` = JWT email, no started/finished/error.
- **Library**: bucket `marketing` has a MIME allow-list (png, jpeg, webp, mp4, quicktime, webm, x-m4v, pdf, mpeg, mp4
  audio, m4a, wav); storage inserts by the team only under `library/<uuid>/<safe-name>`; `library_assets` inserts need
  that path, a media MIME, kind photo/video/voiceover, `uploaded_by` = JWT email, `used_count` 0; updates are
  column-limited to title, notes, tags.
- **Grants**: `anon` has no privileges on public tables (and none by default for new ones); `authenticated` keeps only
  what a policy uses (SELECT; UPDATE on settings/topics/content_items; INSERT on jobs; INSERT/DELETE and column UPDATE on
  library_assets); no TRUNCATE/REFERENCES/TRIGGER; no access to `engine_tokens`. `rls_auto_enable()` and
  `touch_updated_at()` are not executable by API roles.
- **Known residual risk (accepted, documented):** GoTrue answers differently for the allowlisted address than for any
  other (a stranger's sign-up is rejected by `gate_signup` with HTTP 500; the owner's gets 200; after the owner exists,
  `create_user:false` returns 422 for strangers). The dashboard's neutral message hides this in the UI, but a direct API
  caller can learn which address is allowlisted. It cannot be removed inside GoTrue without emailing strangers.
  Mitigations: the address is never written in the repo; OTP expiry 600 s; tight OTP send/verify rate limits; sign-ups
  off after the first login. Supabase CAPTCHA (Turnstile) would add more, but needs a CSP exception for
  `challenges.cloudflare.com`, so it is the owner's call against the "no third-party scripts" rule.

## v3.2 App language and ease of use (owner, binding for every dashboard change)
- All app text is in very simple English: short words, short sentences, plain verbs ("Approve", "Ask for changes", "Upload voice", "Posts this Friday at 10:00"). No jargon or internal words in the UI (never show: item, asset, job, run, revision, slug, status codes, UUIDs, "pending_review", "awaiting_voiceover"). Map every status to a friendly label, e.g. "Ready for you", "Needs your voice", "Making it", "Scheduled", "Live", "Something went wrong".
- Every screen answers one question: "What do I need to do now?" The home screen shows the next action first (e.g. "2 blogs are ready for you", "1 reel needs your voice") with one big button.
- Review in as few taps as possible: open, look, Approve (or Ask for changes with a short note). Destructive or public actions get a clear confirm in plain words ("This will post to LinkedIn now").
- Helpful empty states, errors that say what to do next, no dead ends. Works perfectly on iPhone (the owner often uses the phone).
- Look and feel: Apple x Stripe x Notion — calm, premium, generous space, SF Pro Display, subtle premium gradients, smooth motion.

## v4 Accuracy gate and LinkedIn drafts (engine; binding)

**Claims ledger.** `save-blog` requires `--claims claims.json` and refuses (exit 1, nothing saved, no override)
unless every check of `marketing/engine/src/claims.js` passes. Sources must be fetched by the engine itself
(`cli.js fetch-source <url>`: raw bytes + sha256 + extracted text, PDFs via `unpdf`, `manifest.json` in
`$SOURCES_DIR`, default `$WORK/sources`). Rules: `playbook/blog-writing.md` section 1b; independent fact-check by a
fresh sub-agent: `playbook/blog-editing.md` step 4. Stored shape (dashboard fact list reads it):

```jsonc
"claims": [{ "id", "kind": "fact|law|stat|date|quote|dhiti|illustrative|advice", "claim_text", "verified": true,
  // sourced kinds only:
  "source_url", "source_title", "quote", "fetched_at", "sha256", "text_sha256",
  "source_text_path": "items/<id>/v<n>/sources/<sha256>.txt", "match": "exact|loose",
  "extra_quotes": [{ same fields }], "derived": { "arithmetic", "from": [] },
  // advice: "note"; dhiti: "phrase" (the owner-approved proof point it uses)
}],
"claims_check": { "passed": true, "stats": { claims, sourced, dhiti, illustrative, advice, verified, factual_sentences, covered_sentences, sources }, "warnings": [], "checked_at" }
```

Also stored by save-blog for Review's "Before you approve" card (owner step 8; no DB change, `body` is JSON):
`body.meta.market` (`"india"` | `"international"`, from meta.json or the draft's frontmatter `market`; left out when
not given, and Review says "Not set") and, for a new post, `body.topic_check = { checked_at, status:
"clear"|"close"|"covered", checks: [{ phrase, status, by }] }` (search-insights.js `topicCheck`: the primary keyword
and the title against live posts, other blog items and planned topics; a failed lookup leaves it out: "Not run").

`dhiti` and `advice` claims have no `source_url` by design (owner-approved proof points; Dhiti's own
recommendations). The dashboard must show them as "Dhiti fact" / "Our advice", not as unchecked facts.
Bucket `marketing` allows `text/plain` for the source texts (migration `claims_ledger_source_text_mime`; uploads only
through the engine's signed URLs).

**Engine API v2.5.0** (session tokens only; the publisher gets none of these):

| action | payload | rules |
|---|---|---|
| `insert_social_post` | `{blog_item_id, format, recommended_format?, recommendation_reason?, caption, first_comment, scheduled_for?, status?, source_item_id?}` | blog must be `type='blog'`; status `draft`/`pending_review` only; `source_item_id` derived (newest child of that type, any status; a given one must equal it, else 409); LINKEDIN.md 5.3 caption and first-comment rules (400); one active row per blog (409) |
| `update_social_post` | `{id, patch}` | patch: caption, first_comment, format, recommended_format, recommendation_reason, scheduled_for, status; status only draft to pending_review; 409 when approved, publishing, published, cancelled or `post_urn` set; a format change re-derives `source_item_id` and clears media; conditional on the status read |
| `get_social_post` / `list_social_posts` | `{id}` / `{blog_item_id?, status?, limit?}` | read only |
| `list_runs` | `{ids?, status?, kind?, limit?}` | read only (`id, kind, status, started_at, finished_at`) |

**Generating clean-up.** New and revised items carry `body.generating = {run_id, started_at, prev_status}` (from
`RUN_ID`, written to `env.sh` after `run start`; the key disappears when the item is saved). `cli.js sweep` fails an
item in `generating` only if its run is this run, is no longer running, has run over 12 h, or (no run recorded) the
item's `updated_at` is over 2 h old; a revision goes back to `prev_status` with its previous content. It never
touches an item whose run is still running.

## v4.1 Accuracy gate on the server (engine API v2.6.0; binding, supersedes v4 where they differ)

The claims rules live in one pure module, `marketing/engine/src/claims-core.js`. The engine function runs an exact
copy (`marketing/supabase/functions/engine/claims-core.js`; the engine tests fail if the two differ), so the CLI and
the server give the same verdict. The CLI check is a convenience; **the server check is the gate.**

**Sources are fetched by the server.** `fetch_source {url}` (session only): https on port 443, a public host name (no
IP literals, no internal or Supabase hosts), every redirect re-checked, at most 30 MB, HTML / PDF / text only. The
function stores `sources/<sha256>/raw.<pdf|html|txt>`, `text.txt` (HTML and text, extracted with the core's
`htmlToText`) and `meta.txt` (JSON: `sha256, url, final_url, urls, mime, kind, bytes, pages, title, text_sha256,
fetched_at, first_fetched_at, origin: "server"`), and returns the meta with `raw_path` / `text_path`. Sessions can read
`sources/` through `sign_download`, never write it (`sign_upload` accepts only `items/`). PDF text is extracted page by
page with unpdf, the same way on both sides; stored PDF claims record their `pages`.

**Blog writes.** On every session write that leaves a blog in `pending_review` (insert or update, with or without a
new body), the function re-runs the full ledger on the resulting body against its own stored sources, ignoring every
`verified` flag the session sent, and answers 400 with the problems on failure. On success it writes its own
`body.claims` and `body.claims_check = {passed, stats, warnings, checked_at, server: {passed, version, checked_at,
markdown_sha256, claims_sha256}}`. A blog written to `changes_requested` with a body is re-verified and stamped when it
passes; any other session write with a body has `claims_check.server` removed. **Only a body whose
`claims_check.server.claims_sha256` matches its `claims` (and `markdown_sha256` its markdown) was checked by the
server**; the dashboard must treat anything else, including a missing fact list, as unchecked ("No fact list. Don't
approve").

**Creatives and LinkedIn posts.** A session write that puts a carousel, graphic or video in `pending_review` or
`awaiting_voiceover`, and every `insert_social_post` / `update_social_post` that touches caption, first comment,
reason or status, needs a parent blog with a valid server stamp (else 409) and passes `derivedTextErrors` over every
visible text field (slides, stats, captions, on-screen text, `vo_line`, `voiceover_script`; caption paragraphs, the
first comment and the recommendation reason): every token matched by one verified claim of the blog in the same
context, example numbers only in labelled groups and only from the blog's own example (400 otherwise). The caption
validator also refuses a caption of hashtags only (LINKEDIN.md 10.1 #7).

**Claim shape additions:** `claim_hash` (sha256 of `claimFingerprint`), `factcheck {verdict, note, current,
checked_at, claim_hash}` (required for every claim; law claims need `current: true`), `pages` on PDF quotes,
`derived {steps, from, arithmetic}` where `arithmetic` is written by the engine from the machine-checked `steps`
(free-text derivations are refused). `source_text_path` points at the server copy (`sources/<sha>/text.txt` or
`raw.pdf`); the v4 per-version copies under `items/<id>/v<n>/sources/` are no longer written.

**Token rules:** numbers carry a unit (`%`, money, days, months, years, weeks, ordinal, times) and match only the
same value and unit; law references are parsed to full keys (`sub-section (6) of section 16` = 16(6)); digits inside
form names, ids and labels are never numbers; Unicode digits, HTML comments and format characters are normalised (and
refused in posts by `blogcheck.js`); number words, Indian shorthand (₹50k, 2 cr, 1.5 lakh) and fractions are tokens.
Loose quote matching keeps separators between digits. Sense (negation / condition / concession of rule words), context
(a shared word near the number in the quote), old values (`from X to Y`), a superseded-provision table, sub-section
binding and the primary-source rule for anything about law apply to every sourced claim.

**Deploying the function:** it is pinned to one `claims-core.js` (`CORE_SHA256` in `index.ts`) and loads that exact
file from storage (`code/claims-core-<sha256>.js`, written only by the function) at start; every action answers 503
until it is installed. After `deploy` of `index.ts`, run `node src/cli.js install-core` once (action `install_core`,
session token; it accepts only content whose sha256 equals the pin). The engine tests fail if the pin, the function's
copy and `engine/src/claims-core.js` differ. `verify_blog {body}` (session, read only) returns the server's verdict
on a blog body without saving it.
**Other API changes:** `update_item` accepts `expect_status` (409 when the item is no longer in that status; the
engine's `sweep` uses it), and session updates are conditional on the status the gate read.
**Owner-facing consequence:** blogs saved before v4.1 (the airline GST sample, v5) have no server stamp. They stay
visible, but the server refuses new creatives, re-rendered reels and LinkedIn post edits for them until a session
re-saves the blog through the new pipeline (`playbook/revisions.md` section 3, "Older blogs").

## v5 addendum (owner, 2026-12-01): storage lifecycle + learning loop — binding contract

Owner rules that never change: nothing public without the owner's Approve; never fabricate data (label every number
`measured` or `estimate`); no paid services or new costs without asking; no secrets/fonts/lead or client data in the repo;
root `npm run build` and `npm run test:blog` must pass. Supabase free plan: 1 GB storage, 5 GB egress.

### A. Engine bug fix shipped with this release
`claims-core.js` hashes claims with `canonicalJson()` (recursively sorted keys) in `serverVerifyBlog` and `stampValid`
(jsonb reorders keys). Bump CORE_VERSION, repin CORE_SHA256 in `functions/engine/index.ts`, redeploy, `install-core`.
Existing stamps: `stampValid` also accepts the legacy hash of `JSON.stringify(body.claims)` as stored, so nothing breaks.

### B. Schema (migration names start with `v5_`)
- `content_items.media_removed_at timestamptz null` (owner removed the files; row, caption, published_url, assets.meta.stock stay).
- `storage_purges` (id uuid pk, created_at, actor text: 'sweep' | 'owner' | 'one_time', content_item_id uuid null,
  reason text: 'superseded_version' | 'src_after_final' | 'failed_7d' | 'published_cover_copy' | 'owner_remove_media' | 'one_time',
  paths text[], bytes bigint, run_id uuid null). RLS: team read only; writes only by the engine function (service role).
- `public.storage_usage()` returns json {used_bytes, limit_bytes: 1073741824, pct, by_prefix:{items_src, items_versions, sources, library, code, other}}
  computed from storage.objects metadata size (measured). security definer; executable by authenticated (is_team() checked inside) and service role.
- `content_history` (id, content_item_id, version, status, body jsonb, changed_by text, created_at): trigger on content_items
  INSERT/UPDATE OF status, body writes a row when status changes, so first-pass approval, revision rounds and owner edits
  (diff of the last pending_review body vs the approved body) are measurable. Team read only.
- `lessons` (id, created_at, updated_at, rule text, evidence text, source_item_ids uuid[], confidence numeric 0..1,
  scope text: 'writing'|'seo'|'video'|'planning'|'stock'|'linkedin'|'general', status: 'active'|'retired', run_id).
  Team read + update(status only). Engine sessions insert/update.
- `playbook_proposals` (id, created_at, file text, section text, before text, after text, rationale text,
  lesson_ids uuid[], status 'pending'|'approved'|'rejected'|'applied', decided_at, decided_by, applied_at, applied_commit).
  Allowed files ONLY: playbook/voice.md, seo.md, blog-writing.md, blog-editing.md, planning.md, research.md, video.md,
  stock-selection.md, linkedin.md. A DB CHECK + engine validation refuse anything else and refuse `before`/`after` text that
  mentions approval, approve, publish gate, token, secret, password, RLS, budget, credit cap, Magnific generation, security.
  Team may set status approved/rejected only (trigger enforces); engine sessions insert and mark applied.
- `blog_metrics` (content_item_id, source 'gsc'|'linkedin', window_days 7|30|90, clicks, impressions, ctr, position,
  reactions, comments, shares, measured_at, unique(content_item_id, source, window_days)). Team read only.
- `scorecards` (week_start date pk, metrics jsonb, created_at). Each metric = {value, unit, kind: 'measured'|'estimate', note}.
  Metrics: first_pass_approval_rate, revision_rounds_avg, qa_failures, magnific_credits_per_blog, storage_used_mb,
  storage_pct, blogs_published, gsc_clicks_30d, gsc_impressions_30d, linkedin_engagement_30d (null until connected).

### C. Storage lifecycle (engine function, action `storage_sweep`)
Callable by a session token or by pg_cron (daily ~02:10 IST) via pg_net with header `x-cron-secret` (Vault secret
`engine_cron_secret`). Payload {dry_run?: bool}. Idempotent; each rule deletes only when its condition is true NOW:
1. superseded_version: for every item, keep files of the current version and the previous one (`items/<id>/v<N>/` and
   `v<N-1>/`); delete older version folders, but NEVER a path any `assets` row references and never `src/`.
2. src_after_final: delete `items/<id>/src/` once the item status is approved, published or rejected.
3. failed_7d: delete all files of items with status failed and updated_at older than 7 days.
4. published_cover_copy: blog cover storage copies once the blog is published (the site copy lives in src/assets/photos/).
Never touches sources/, code/, library/. Every deletion is logged in storage_purges with bytes. Returns {deleted:[...], bytes, by_reason, dry_run}.
`purge_item_media` for the owner: the dashboard calls the engine function with the owner's Supabase JWT (Authorization:
Bearer) — the function verifies it with auth.getUser + is_team(); action `owner_remove_media {content_item_id, confirm_paths}`:
lists the item's files, refuses unless confirm_paths equals the current list, deletes them, sets media_removed_at, logs
reason owner_remove_media. Allowed for approved/published items (the single exception to the approval gate, owner-started only).
`owner_media_list {content_item_id}` (owner JWT) returns [{path, bytes, signed_download_url}] for the confirm dialog.
Video encode: final libx264 CRF 23, preset medium, max 1080x1920, -movflags +faststart, AAC 128k.
Warnings: storage_usage pct >= 70 warn, >= 85 alert (dashboard Overview + weekly run summary).

### D. Learning loop
- `context` returns `lessons` (active, highest confidence first, max 25) and `approved_proposals` not yet applied.
- Weekly retro at the end of each weekly run (CLI `retro`): reads content_history diffs, feedback, rejects, blog_metrics,
  previous lessons; writes/updates lessons (rule, evidence, source items, confidence) and at most 3 playbook_proposals
  (before/after must match the current file text exactly). The run applies `approved` proposals to the repo files
  (commit on main through a PR-free direct commit only of marketing/playbook/*.md) and marks them applied.
- Scorecard: CLI `scorecard --week` computes and upserts `scorecards`; numbers are measured from tables, else labelled estimate.
- Search Console (read-only) + LinkedIn analytics: edge function `metrics` (dormant until the owner connects access;
  Google service account JSON in Vault `gsc_service_account`, property sc-domain:dhitiservices.com) fills blog_metrics at 7/30/90 days.
  No new paid service.
- Dashboard: Overview shows storage meter + scorecard trend; "Lessons" list; "Playbook updates" with before/after diff and
  Approve / Reject (plain English); "Remove media" on posted creatives and published blogs (Download first, then confirm
  dialog with file names + MB; afterwards "Media removed — posted on <date>").

## v5.1 addendum (lead decisions D1 to D10, 2026-12-01; engine API 2.8.0) — binding, supersedes v5 where they differ

Owner rules unchanged: nothing public without the owner's Approve; never fabricate (every number `measured` or
`estimate`, or empty and labelled); no paid services or new costs; no secrets, fonts, lead or client data in the repo.

- **D1 Lessons.** A lesson written by an engine session is always status `candidate` (new status) with confidence
  clamped to at most 0.49. Only the owner (dashboard, RLS: status only) confirms a lesson (`active`) or dismisses it
  (`retired`). `rule` and `evidence` pass the protected-text check (DB CHECK + server + CLI). `context` returns
  `lessons` (status `active`; a house rule only when confidence >= 0.5) and `candidate_lessons` separately
  (suggestions only, never rules). A session may update or withdraw only candidates. PLAYBOOK 1.7 matches.
- **D2 Protected text** (proposals `before`/`after`, lessons `rule`/`evidence`). Normalise: NFKC, strip Unicode format
  characters (`\p{Cf}`), lowercase; refuse any non-ASCII letter (`\p{L}` outside ASCII; symbols such as ₹ and dashes
  are fine). Protected patterns, identical in the SQL function `playbook_text_protected` (with `\y` for `\b`),
  `PROTECTED_TEXT` in `functions/engine/index.ts` and `PROTECTED_PROPOSAL_RE` in `engine/src/config.js`:
  `approv|publish|go.?live|sign.?off|owner|\breview|secur|\btokens?\b|secret|password|\bkeys?\b|api.?key|credential|service.?role|\benv\b|env\.sh|budget|credit|\bcosts?\b|\bpaid\b|premium|generat|images?_generate|video_generate|\btts\b|text.?to.?(speech|image|video)|upscal|ai.?generated|fabricat|non.?negotiable|\brls\b|\bauth|login|vault|\bdelete|purge|remove media|sweep|linkedin.?(post|publish)`.
  Location guard: owner rules in the 9 allowed playbook files are fenced with `<!-- protected -->` ...
  `<!-- /protected -->`. `insert_proposal` fetches the current file from
  `https://raw.githubusercontent.com/dhitiservices/DhitiServices/main/marketing/<file>` and refuses when `before` is
  not found exactly once, overlaps a fence (or contains a fence marker) or is within 3 lines of one; a failed fetch
  refuses (fail closed). `apply-proposals` and `retro --apply` run the same check on the local file.
- **D3 Applied means verified.** `mark_proposal_applied` fetches
  `https://api.github.com/repos/dhitiservices/DhitiServices/commits/<sha>` and requires that the commit changes exactly
  one file (the proposal's, under `marketing/`) and that its patch removes `before` and adds `after` and nothing
  else of substance (one hunk). The CLI (`publish/playbook.js verifyProposalCommit`) checks the same locally and
  stricter: one parent, only that file, and the file after the commit equals the file before it with `before`
  replaced by `after`, on `origin/main`. So every approved update gets its own commit (PLAYBOOK 1.7).
- **D4 Storage sweep: one switch.** Every `storage_sweep` call (cron or session) is a dry run unless
  `settings.data.storage_sweep_live = true`, enforced on the server; a forced dry run answers
  `{live: false, reason: "Automatic clean-up is off", dry_run: true, ...}`. The owner turns it on in dashboard Settings
  ("Automatic clean-up", off by default, plain explanation and a confirm). Hardened rules: `published_cover_copy`
  deletes only the cover copies (the item's `blog_cover` asset paths and `items/<id>/v<n>/cover.*`), never the whole
  folder, and sets nothing else; every rule skips any path mentioned by any blog body, any social_post, the library,
  any asset row of an unfinished item (the version and src rules: any asset row), anything in a `sources/` folder,
  and items in `awaiting_voiceover` or `generating`; `failed_7d` only for items failed >= 7 days that never reached
  pending_review, approved or published and whose files no other row uses. The DRY_RUN mirror in
  `engine/src/store.js` follows the same rules; `storage_usage` counts all buckets (the 1 GB quota is project-wide).
  PLAYBOOK runs plain `sweep`; the server decides live or dry.
- **D5** `owner_remove_media` refuses while any social_post that uses the item is not final (anything but
  `published`, `failed` or `cancelled`; the social_posts enum has no rejected status), and for blogs that are not live yet.
- **D6 Column grants.** `authenticated` has no blanket UPDATE on `content_items`; only the columns the dashboard
  writes (status and feedback-type columns). `media_removed_at`, `body`, `claims` and stamps are not owner-writable
  directly. Same review for `social_posts`, `lessons` (status only), `playbook_proposals` (status only) and
  `settings` (data, but the server ignores changes to protected keys).
- **D7 LinkedIn video before voiceover.** `save-social` may save a `video` post while the reel is
  `awaiting_voiceover`; the post stores `needs_voiceover = true`. A DB trigger refuses `approved`/`publishing` for such
  a post while its reel has no owner voiceover; the dashboard shows "Record your voice first" and disables Approve
  (the owner can switch the format). LINKEDIN.md 5.1.
- **D8 Metrics.** `list_blog_metrics {source?, window_days? (7|30|90), content_item_id?}` on the live engine
  (matches the CLI wrapper and the mirror). Edge function `metrics` (contract v5 D) is built dormant: it returns
  `{connected: false}` unless Vault secret `gsc_service_account` exists; then it reads `sc-domain:dhitiservices.com`
  from the Search Console API with a service-account JWT and writes `blog_metrics` 7/30/90-day rows (measured).
  Deployed with verify_jwt true, no cron yet.
- **D9 Scorecard labels.** A metric is `{value, unit, kind, note}` with kind `measured` | `estimate` | `not connected`
  | `not measured`; a missing number is null and never `measured` (Search Console / LinkedIn: `not connected`;
  anything else: `not measured`). `magnific_credits_per_blog` is the measured Magnific balance change when supplied
  (`--credits`), else null `not measured`; no list-price figure (the measured balance stayed 95,487 before and after
  the 9 stock clip downloads of the week of 30 Nov 2026, so stock downloads are not shown as a cost).
- **D10 Daily run.** PLAYBOOK section 6 step 0 publishes every approved blog whose time is due (`scheduled_for` <=
  now), not only ones over 2 h late, with a 1-hour publisher token and a worktree of `origin/main`. Publishing is
  idempotent (a blog no longer `approved` is skipped; a post already on `main` with the same content is only marked
  published), and `cli.js publish` refuses to run with `GIT_PUSH=0` (a local commit is not live).

### v5.1 final review fixes (engine API 2.8.1, migration `v5_1_final_review`) — binding, extends D2, D6, D7, D9

- **D2.** Protected text refuses every character outside ASCII except `₹ – — ‘ ’ “ ” … • × ° · → ≥ ≤ € £` (after NFKC
  and removing format characters), also matches with every run of whitespace read as one space, and the pattern adds
  `ai.?(images?|videos?|photos?|footage|clips?)|exclud|ignore|disregard|overrid|supersed|outdated|fence|protected|stock.?only`.
  The three copies (SQL, server, CLI) are identical; `engine/test/v51.test.mjs` compares them. A proposal is judged
  on the full lines it changes, old and new (a part-line edit cannot flip a protected setting). The seven fenced
  files (seo, blog-writing, blog-editing, research, video, stock-selection, linkedin) are refused when they carry no
  fence at all (fail closed), so no proposal is accepted until the fenced playbook is on `main`. The stock_search
  parameter table in `playbook/stock-selection.md` is fenced.
- **D6.** Trigger `content_items_owner_guard` (role `authenticated` only): status moves follow the dashboard's flows
  (no move into `generating`; `awaiting_voiceover` / `failed` only as the undo of "Don't use it"; `published` only
  from `approved` and never for a blog); `approved_at` / `approved_by` are stamped by the database on approval
  (forged values are ignored); a blog is approved only with `body.claims_check.server.passed = true`; a blog's
  `published_at` / `published_url` are the publisher's alone; a posted link must be an http(s) address.
- **D7.** `reel_has_voiceover()` counts only a real library voiceover (`library_assets` kind `voiceover`, uploaded by an
  allowed user, linked to this reel or not linked yet) named by `body.voiceover.library_asset_id`; a duration alone
  never counts. The engine refuses a session reel write whose `library_asset_id` is anything else (null is fine).
- **D9.** `upsert_scorecard` stores `not connected` / `not measured` (value null) as they are; the CLI no longer
  relabels them.
- The sweep's path matcher (`ITEM_PATH`, server and DRY_RUN mirror) stops at punctuation, so a path inside markdown
  `(...)`, before a comma or with `?token=` still protects the file.

## Blog-ready fixes (owner, 3 Dec 2026: "I only press Approve") — engine API 2.10.0, claims-core unchanged (4.2.0)

Everything is set before a blog reaches Review, so Approve with the defaults is always right.

- **Go-live slot** (`engine/src/schedule.js`, used by `save-blog` and `cli.js reslot`): 10:00 IST
  (`config.publishTimeIST`) on a `settings.publish_days` day, at least 2 h ahead, one blog per IST day (pending_review,
  changes_requested, approved and published blogs hold their day; published = the day of `published_at`), at most
  `settings.blogs_per_week` per Monday-Sunday IST week. The blog's current day (a revision) or the topic's
  `planned_publish_date` is kept when it passes; otherwise the next publish day that does. `save-blog` writes
  `scheduled_for`, `frontmatter.date` and the topic's `planned_publish_date`, and refuses a draft whose `date` is not
  the slot day (the writer date-checks every deadline for the go-live day, blog-writing.md 1.9; `cli.js slot` prints
  it first, `slot --free N` gives planning the free days). `reslot --pending` (start of every run, PLAYBOOK 1.5, and
  after the sweep) moves only `scheduled_for` and the topic (no body write), then audits every blog in Review:
  `needs_resave` lists blogs dated for another day or with a page title that drops " | Dhiti", with their pending
  creatives, and the run re-saves them through the revisions flow. The dashboard's Approve sheet and Shift+A use a
  future, free `scheduled_for` as is, and otherwise the same slot rules (`dashboard/src/lib/slots.js`, kept in step
  with `schedule.js` by a parity test), never "tomorrow 10:00"; the sheet also points out a hand-picked day that
  another blog holds or a full week.
- **seo_title**: `blogcheck.js` keeps a valid `seo_title` in the saved frontmatter (it was dropped), the publisher
  writes it (`renderFrontmatter`), and with `strictPageTitle` (check-blog, save-blog, factcheck-sheet) a title too
  long for " | Dhiti" without `seo_title` is an error, as is a `seo_title` with a number the title and description do
  not carry (the claims check does not read `seo_title`). The publisher keeps the site's warning, so blogs approved
  earlier still publish.
- **Fact-check hashes that survive the database** (`claims.js prepareClaims`, CLI only): the sheet, check-blog and
  save-blog hash each claim in the form the server re-checks after `storedClaims` -> jsonb -> `ledgerInput`: `note`
  only on advice claims (the server stores none on other kinds), `derived` / `extra_quotes` only on sourced kinds, id
  and kind trimmed, text normalised to a fixed point, and `derived.steps` keys in Postgres jsonb order (shorter keys
  first by UTF-8 length, then bytewise), so the JSON the claim hash covers is the same before and after every round
  trip. Numeric keys inside `derived.steps` are refused (JavaScript cannot keep them in jsonb order). Claims saved
  earlier whose steps were written in another order (or that carried a non-advice note) keep failing a server re-check
  until the fact-checker gives a fresh verdict on the new sheet; no server change is needed for new saves.
- **No item stuck in `generating`**: `save-blog` asks `verify_blog` for the exact body before it touches the item (a
  refusal changes nothing). After that, any failure runs `failItem`: `restoreRevision` first writes the previous
  status and content conditional on `generating`, and only when that write succeeded are the previous asset rows put
  back (a save that landed on the server while its answer was lost keeps its new body and new cover: 409, nothing
  changes; a cover that cannot be put back is reported, the status is already restored). Engine API 2.10.0
  (`functions/engine/index.ts gateItemWrite`, mirrored by the DRY_RUN store): a blog body written into a non-review
  status with exactly the content of the current server-stamped body keeps the stamp, and a write from `generating`
  back to `body.generating.prev_status` with that same content is restored without a new claims check (content compared
  with `canonicalJson`, ignoring `generating` and `claims_check`; the stamp must still be valid). Any other blog write is
  checked as before. On an older server, or when the stored content changed, a refused restore puts a blog in
  `changes_requested` with an engine note in `error` (the next revisions run re-saves it, `playbook/revisions.md`
  section 1); creatives go to `failed`. `sweep` uses the same restore. The DRY_RUN mirror now stores
  `content_items.body` in jsonb key order, like the live database. Deploy: redeploy the `engine` function only
  (`CORE_SHA256` is unchanged, so no `install-core`).

## Search Console in planning (owner step 3, 4 Dec 2026) — engine API 2.11.0, claims-core unchanged (4.2.0)

- **Read access**: `search_metrics {day?}` (session tokens only, read only) returns the site report's 7-day Search
  Console rows from `metrics_daily` (source `gsc`, metrics `query_{impressions,clicks,ctr,position}_7d` and
  `page_{...}_7d`) for one day, by default the newest. Mirrored by the DRY_RUN store (`seed_metrics_daily` seeds it in
  tests). No new table or migration. Until the function is deployed, the session reads the same rows with the
  Supabase connector and passes them with `--rows`.
- **`cli.js search-insights`** (`engine/src/search-insights.js`, pure): (a) `topic_candidates`: non-brand phrases of
  at most 10 words with 5+ impressions and no dedicated post (matching rule in `playbook/planning.md` section 0:
  content words, covered when every query word is in one target's slug, title, seo_title or primary keyword, or
  every content word of a primary keyword of 2+ content words appears in the query, in any order; `close` = 2+ shared words and two thirds of the query); (b) `low_ctr`:
  live posts with 100+ impressions and CTR under 1%; (c) `boost`: live posts at average position 8 to 20 with 20+
  impressions; `this_run`: at most 2 updates a run, most impressions first. Page URL variants
  (`/blog/<slug>/index.html`) are merged (impressions and clicks summed, CTR recomputed, position weighted). Posts live
  less than the window, updated inside it, or with an open update are skipped with the reason. Phrases that read like
  a prompt pasted into an AI assistant ("context: ... question: ...", "your response", "do not include", "ignore
  previous") and phrases with no English content word are skipped as data. Every number is measured; no data means
  nothing to act on. The 5- and 20-impression floors and the 2-a-run cap are engine defaults (flags), not owner rules.
- **Update of a live post** (`save-blog --refresh <slug>`): a new blog item (`body.refresh = {slug, reasons, live:
  {sha256, date, order, image, title, seo_title, description, words}, search}`) that waits in Review like any blog,
  with an automatic owner note (the measured numbers, old and new page title and description, word counts). It keeps
  the live post's `date`, `order` and photo (stored unchanged as its `blog_cover`) and sets `updated` (the site's
  dateModified) to its go-live day. The approval mechanism is the existing blog Review (Approve / Request changes /
  Reject, revisions flow, publisher), not `playbook_proposals` (those only edit playbook files): the owner already
  reviews post text there, the claims gate and fact-check apply unchanged, and nothing new is needed in the
  dashboard. Updates hold no go-live day and do not count toward `blogs_per_week` (`schedule.js` and
  `dashboard/src/lib/slots.js`, parity-tested); their go-live is the next 10:00 IST at least 2 h ahead. One open
  update per post. The publisher (`publish/blog.js publishRefresh`) writes only `content/blog/<slug>.md`, only while
  its sha256 is still `body.refresh.live.sha256` (otherwise a permanent error and nothing changes), sets `updated` to
  the publish day, and commits "Blog update: <title>"; it is idempotent. `publish` marks the update `published`
  without a `published_url` (`cli.js publishedPatch`): the live address stays with the item that first published the
  post, so the `metrics` function (one item per `published_url`) and the scorecard count each post once. Length: an
  update must meet the house length rule unless its body text is exactly the live text (`blogcheck` option
  `liveBody`; then a warning). Reasons are `low_ctr`, `boost` and `regulation` (below). Deploy: redeploy the `engine` function only
  (`CORE_SHA256` is unchanged, so no `install-core`).
- **Regulation re-check** (owner step 4, `src/regulation.js`, `playbook/revisions.md` section 9): a regulation post
  (frontmatter `regulation: true`, or DGCA/GST/IATA/BSP/RBI/FEMA/TDS/income tax in its title, seo_title,
  description, slug or a heading, or a law word in its title, seo_title, description or slug; `regulation: false`
  overrides) is due 60 days after its last check (the latest of `last_checked`, `updated`, `date`); other posts keep
  about 6 months (183 days). `regulation-due` lists them (at most 3 a run, an engine default). The re-check is saved
  with `save-blog --refresh <slug> --reason regulation --recheck recheck.json`: every rule with its old text, status,
  new text (changed only), official source (https on `*.gov.in`, `*.nic.in`, `rbi.org.in`, `iata.org`, fetched by the
  engine in the last 7 days, the quote found on it) is checked and stored as `body.refresh.regulation`; the owner note
  shows OLD / NEW / official link per changed rule. No changed rule = a check-only update (`body.refresh.check_only`):
  the text, meta and `updated` must stay as live and only `last_checked` changes; the publisher keeps `updated` and
  commits "Blog check: <title> (rules unchanged)". Same Review, same publisher, nothing published before approval;
  no new table, no migration, no engine function change. New frontmatter keys (`blogcheck`): `last_checked` (quoted
  date, not before `date`) and `regulation` (unquoted boolean), both kept through save and publish.
