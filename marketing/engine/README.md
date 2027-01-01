# Dhiti marketing engine

The command-line toolbox behind the weekly marketing run: it checks blog drafts against the website's rules,
renders the carousels, graphics and reels, uploads everything for review in the dashboard, and publishes approved
blogs to `main`. The research and writing are done by the scheduled Claude Code session that follows
`marketing/PLAYBOOK.md`. **The engine never calls an AI API and never needs an Anthropic key.** Every photo and clip is
licensed **Magnific stock** (`stock_search` with `ai_generated: "excluded"`, then `stock_download`). Nothing is
AI-generated. The binding contract is `marketing/ARCHITECTURE.md`.

## Setup

```bash
cd marketing/engine
npm ci                                   # Node 20+
export CHROMIUM_PATH=/opt/pw-browsers/chromium   # optional: any Playwright Chromium build
```

| env | meaning |
|---|---|
| `ENGINE_TOKEN` | engine API token (required unless `DRY_RUN=1`). In a Claude session use the Supabase connector: `select public.issue_engine_token('session', 8, 'weekly run');` |
| `ENGINE_URL` | defaults to `https://yexxrcgxhwsopssfyylo.supabase.co/functions/v1/engine` |
| `DRY_RUN=1` | local JSON backend in `out/` (`out/db.json`, `out/storage/`): no network, no push |
| `REPO_ROOT` | website checkout used by `check-blog`, `context` and `publish` (default: this repo) |
| `GIT_PUSH=0` | `publish` refuses to run (a commit that is not pushed is not live; v5.1). In `DRY_RUN` nothing is pushed unless `GIT_PUSH=1`, and `publish` commits locally only |
| `OUT_DIR`, `LOG_QUIET=1` | where the dry-run store and work files go, and how to silence stderr logs |
| `RUN_ID` | the run id from `run start` (kept in `env.sh`); new and revised items record it in `body.generating` so `sweep` never fails another live run's items |
| `SOURCES_DIR` | where `fetch-source` saves sources and the claims ledger looks for them (default `$WORK/sources`, else `out/work/sources`) |

Every command prints **one JSON value on stdout** and writes logs to stderr. Exit code 0 means ok, 1 means an error
(`{"ok":false,"error":"..."}`), and 2 means `check-blog` found problems.

## Commands (`node src/cli.js <command>`)

| command | what it does |
|---|---|
| `context` | settings, brand (colours, voice rules and samples, existing posts, categories, `nextOrder`), suggested publish dates, recent topics, pending jobs, revisions, `lessons` (confirmed by the owner, highest confidence first, max 25; house rules at confidence 0.5+), `candidate_lessons` (the runs' suggestions, never rules) and `approved_proposals` (owner-approved playbook updates not yet applied) |
| `fetch <url> --out <file>` | downloads a stock file immediately. Magnific links expire after about 5 min (video) or 15 min (photo). It rejects HTML or JSON error pages and adds the file extension |
| `fetch library/<uuid>/<file> --out <file>` | downloads owner library media (photo, clip, voiceover) from the `marketing` bucket |
| `run start --kind weekly` / `run finish --id X --status succeeded [--log file]` | run bookkeeping |
| `save-brief brief.json [--run id]` | inserts the research brief and returns `{id}` |
| `save-topics topics.json` | inserts the topics and returns `[{id,title,planned_publish_date}]` |
| `fetch-source <url> [<url> ...] [--dir D]` | asks the engine SERVER to fetch a source page or PDF (`fetch_source`: bytes, sha256 and text under storage `sources/<sha256>/`, where no session can write), then downloads that exact copy into `$SOURCES_DIR` (default `$WORK/sources`): raw file named by its sha256, extracted text (`<sha>.txt`; PDFs via unpdf, page by page), `manifest.json` entry |
| `restore-sources --item B [--dir D]` | for revisions: downloads the server-fetched sources a saved blog was verified against (checked by sha256) into `$SOURCES_DIR` |
| `check-blog draft.md [--claims claims.json --meta meta.json] [--factcheck factcheck.json]` | the website's exact rules plus extra checks (no HTML comments, invisible characters or non-ASCII digits; a title too long for " \| Dhiti" without `seo_title` fails; a `seo_title` may not add numbers; the house length of 1,200 to 1,500 words of body text, up to 1,800 with a `length_reason`), and with `--claims` the full claims ledger (hashed in the form the server stores: `prepareClaims` drops `note` on non-advice claims and orders `derived.steps` keys like Postgres jsonb, with warnings) (FAQ from meta.json, else the frontmatter, as in save-blog), giving `{passed,messages,warnings,words,sections,tables,minutes,claims}` (`words` = body text, `minutes` = reading time at 250 words a minute) |
| `install-core` | after deploying the engine function: installs the `claims-core.js` it is pinned to (`CORE_SHA256` in `index.ts`); until then every action answers 503 |
| `factcheck-sheet --claims claims.json --out sheet.json [--md draft.md --meta meta.json]` | the sheet the independent fact-checker fills in: one row per claim with its `claim_hash` (the verdict counts only for exactly that claim), the engine's worked dates and any loosely matched quote |
| `save-blog --topic T --md draft.md --claims claims.json --factcheck factcheck.json --review review.json --cover photo.jpg --stock stock.json --cover-options cover-options.json [--meta meta.json] [--owner-note "..."] [--item I] [--focus x,y] [--sources-dir D]` | refuses (exit 1, nothing saved) unless the claims ledger passes with a "correct" fact-check verdict for every claim and every source was fetched by the server; then the engine function re-runs the same checks (`claims-core.js`) with its own copies of the sources and stores its own `body.claims` and stamp (`claims_check.server`), or refuses with 400. It also checks the draft (including link safety: only https/mailto/#/relative links, no reference-style definitions; a page title over 65 characters without `seo_title` fails), builds a 2400x1350 WebP cover (q85, attention crop) from a premium file of at least 4000 px on the long edge, and stores the 3 premium `--cover-options` the owner sees on the approval screen (the chosen cover among them), asks the server to check the exact body first (`verify_blog`: a refusal changes nothing), then uploads it and creates the blog item, or a new version of it, as `pending_review`. The frontmatter keeps a valid `seo_title`. `scheduled_for` (and the topic's `planned_publish_date`, and `frontmatter.date`) is a safe go-live slot (`src/schedule.js`): the blog's current day or the topic's planned day at 10:00 IST when it is at least 2 h ahead, free (one blog a day: other pending, changes-requested, approved and published blogs hold their days) and its Monday-Sunday week has fewer than `settings.blogs_per_week` blogs; otherwise the next publish day (`settings.publish_days`) that is. The draft's frontmatter `date` must be that slot day (the writer date-checks the post for it, `slot` prints it first): a draft dated for another day is refused before anything is written, with the day. Output `slot: {date, moved, reason, planned}`, `date_warnings` (dated lines before the go-live day) and, for a revision whose day changed, `creatives_to_recheck`. If a revision fails after the item moved to `generating`, its previous status and content are put back first (`restoreRevision`, conditional on `generating`), and only then its previous cover rows; when the final save landed on the server but its answer was lost, the item keeps the new version and its new cover (409, nothing is changed) |
| `make-carousel --parent B --spec carousel.json [--item I]` | 1080x1350 PNG slides and a PDF |
| `make-graphic --parent B --spec graphic.json [--item I]` | 1080x1080 and 1200x627 PNGs |
| `make-video --parent B --spec video.json [--item I] [--voiceover vo.mp3 --voiceover-asset id]` | 1080x1920 H.264 reel and a JPEG poster. With `voiceover_script` and no voiceover, the item waits in `awaiting_voiceover` |
| `make-video --item I --voiceover vo.mp3 [--voiceover-asset id]` | re-renders from the stored sources (no spec and no re-download needed). Scenes are re-timed to the recording in proportion to each scene's `vo_line` word count (lead 0.25 s, tail 0.45 s, minimum 1.5 s per scene, up to 90 s); the voiceover is loudness-normalised to -14 LUFS (true peak -1.5 dB) and replaces the silent track; clip audio is always muted. The item returns to `pending_review` |
| reel styles (monthly) | the reel style follows the planned publish month (`config.reelStyleByMonth`, library `src/render/reel-styles.js`; default `classic`; the saved body keeps `style` for re-renders). December 2026 = `film`: the launch-film style (`src/render/film*.js`, `templates/film/`; spec in `playbook/video.md` section 9): kinetic type and UI cards on the warm gradient, glass cards over 1 to 3 short footage moments, logo reveal, end card, an original music bed and UI SFX composed in code, mastered to about -16 LUFS (the voice re-times scenes the same way and ducks the music). Needs SF Pro Display in `templates/fonts/private/` (gitignored) or `FILM_FONT_DIR`. `preview video --spec f.json --out d --at 0.1,12` renders only those moments as PNGs |
| `preview carousel\|graphic\|video --spec f --out dir [--publish-date YYYY-MM-DD]` / `preview cover --cover photo --out dir [--md draft.md]` | renders locally without uploading, for self-review. Prints `warnings` (dates without a year, dates before the publish date); video previews also write `safe-zone-sheet.jpg` (one frame per scene with the platform UI zones shaded) |
| `save-social --blog B --format carousel\|video\|graphic --source-item C --caption caption.txt --first-comment comment.txt --reason "..." [--item P] [--draft]` | the blog's LinkedIn post (`social_posts`, LINKEDIN.md 2.5/5): checks the caption (link, domain, em dash, hashtags on the last line, hook in the first 200 characters, emoji, @mentions, the claims rule) and the first comment (one line, no link, the claims rule; the UTM link is shown in `first_comment_preview`), and that the source item is the blog's newest creative of that format. The reason is checked by the claims rule too, and the engine server repeats the claims rule. Saved as `pending_review`; only the owner approves. A `video` post may be saved while the reel is `awaiting_voiceover`: it returns `needs_voiceover: true` and cannot be approved until the voiced reel exists (LINKEDIN.md 5.1); a reel with no voiceover that is not waiting for one is refused |
| `social list [--blog B]` · `social get --id P` | read LinkedIn posts |
| `slot --topic T [--item I]` / `slot --free N` | read-only: the go-live day `save-blog` will give this blog (write and date-check the draft for it), or the next N free go-live days after today for planning (publish days, one blog a day, the weekly cap, counting blogs that hold a day and planned topics) |
| `reslot --pending [--dry-run]` / `reslot --item I [--dry-run]` | every `pending_review` blog gets a safe go-live slot (same rules as save-blog; blogs whose slot is still good keep it, earliest first; the others move to the next free slot). Writes only `scheduled_for` (conditional on `pending_review`, so nothing is re-checked) and the topic's `planned_publish_date`. Then audits every blog in Review: `needs_resave` lists each one that is not safe to approve as it is (frontmatter `date` is not its go-live day, so it was date-checked for another day; or a page title that drops " \| Dhiti"), with its `problems`, `date_warnings` and the `creatives` still waiting for the owner. Output `{moved, kept, items: [{id, title, from, date, scheduled_for, moved, reason, date_warnings}], needs_resave}`. Run at the start of every run (PLAYBOOK 1.5) and after `sweep` (section 6 step 1); each `needs_resave` entry goes through the revisions flow |
| `sweep [--dry-run] [--run R] [--hours 2] [--items-only]` | marks stuck `generating` items failed (revisions go back to their previous status and content; never an item whose run, `body.generating.run_id` from `RUN_ID`, is still running), then runs the storage clean-up (`storage_sweep`) and reports the storage meter. The server deletes only when the owner turned on "Automatic clean-up" (`settings.storage_sweep_live`); otherwise it answers `live: false, reason: "Automatic clean-up is off"` and only lists. `--dry-run` (or the old `--dry-list`) changes nothing and lists what would happen; `--items-only` skips the storage part. Output: `{failed, kept, storage: {live, reason?, files, mb, by_reason, paths, message}, usage: {used_mb, pct, level, message}}` |
| `storage` | storage used in every bucket of the project (measured from the stored objects; the 1 GB quota is project-wide), percent of the 1 GB free plan, `level` `ok`, `warn` (70% or more) or `alert` (85% or more), and a plain-English `message` |
| `lesson add --rule "..." --evidence "..." --items I[,I] --scope S [--confidence C]` · `lesson retire --id L` | records a lesson **candidate** (v5.1 D1: a run never writes a rule; confidence 0.3 for 1 item, 0.4 for 2, 0.45 for 3, at most 0.49; only the owner confirms). A rule with the same words as a candidate is merged into it (items joined, evidence appended); one that matches an owner-confirmed lesson is left alone. Rule and evidence must pass the protected-text check (no owner, approval, publishing, security, money or generation subjects; ASCII letters only). `retire` withdraws a candidate; a confirmed lesson is retired only by the owner |
| `retro --week YYYY-MM-DD [--out F]` | the week's evidence pack (written to `--out`, default `$WORK/retro-<week>.json`): owner edits (last `pending_review` body vs the approved body, line by line), feedback (from `regenerate` jobs), rejects, revision rounds, failures, `blog_metrics`, confirmed lessons and candidates, the allowed playbook files and a `plan_template` |
| `retro --week W --apply plan.json [--dry-run]` | saves the session's plan: lesson candidates (insert, merge, withdraw) and at most 3 playbook proposals. All or nothing: a proposal must name an allowed file, copy `before` exactly as it appears once in the current file and at least 3 lines away from any `<!-- protected -->` block, link its lessons, and never touch protected text (`config.js` `PROTECTED_PROPOSAL_RE`, after NFKC normalisation and with no non-ASCII letters). Proposals wait for the owner |
| `apply-proposals [--check]` | first records approved proposals that are already on `main` (finds the exact commit and verifies it), then applies ONE owner-approved proposal to `marketing/playbook/*.md` in `REPO_ROOT` (only where `before` still matches once, outside the protected blocks); prints `applied_id`, `files_changed`, `recorded` and per proposal `applied_now`, `already_in_file`, `applied_uncommitted`, `waiting`, `conflict` or `refused` (exit 1 when any could not be applied). It never commits |
| `apply-proposals --commit SHA [--id P]` | after the run committed and pushed that one file: verifies the commit is on `origin/main`, has one parent, changes only that proposal's file, and that the file after it is the file before it with exactly `before` replaced by `after` (v5.1 D3); then marks that proposal applied with the full sha. The server checks the commit on GitHub too |
| `scorecard --week YYYY-MM-DD [--credits N] [--dry-run]` | computes and upserts the week's `scorecards` row: first-pass approval rate, revision rounds, QA failures (from `content_history`), Magnific credits per blog (the measured balance change with `--credits`, else null `not measured`; no list-price guess), storage MB and %, blogs published, Search Console clicks and impressions and LinkedIn engagement over 30 days (`blog_metrics`). Every metric is `{value, unit, kind, note}` with kind `measured`, `estimate`, or, for a missing (null) number, `not connected` / `not measured` (never `measured`) |
| `topic --id T --status ready` · `job claim [--kinds regenerate]` · `job finish --id J --status done` · `item --id I` | bookkeeping |
| `publish [--dry-list]` | publishes the approved blogs that are due (`scheduled_for` <= now) or have a `publish_now` job. Needs a publisher token, `REPO_ROOT` on `main` and pushing on (refuses `GIT_PUSH=0` outside `DRY_RUN`). Idempotent: an item no longer `approved` is skipped, a post already on `main` is only marked published |

`--item` revises an item: it first moves it to `generating` (the server refuses once a person approved it, and the
dashboard hides Approve meanwhile), bumps `version`, uploads under `items/<id>/v<version>/`, inserts the new asset
rows and only then deletes the old ones, sets the status back to `pending_review` and clears `feedback`. A failed
revision restores the previous status and keeps the previous assets. Approved, published or rejected items cannot be
revised.

`--meta meta.json` (`{primary_keyword, secondary_keywords, faq, sources:[{title,url}]}`) fills `body.meta` and gives
`body.sources` their "Publisher: page title (Mon YYYY)" titles. `--owner-note` stores `body.owner_note`, shown as a
warning above the post in the dashboard (for example "UNVERIFIED SOURCES: ...").

`publish` refuses to push unless `REPO_ROOT` is on `main` (or detached at `origin/main`); use a separate worktree of
main, or `GIT_PUSH=0`. It re-reads each item right before the push and aborts (undoing the local commit) if a
person changed or un-approved it. Pull/push retries stop after a 6-minute budget per post, and no new post starts
after `PUBLISH_BUDGET_MS` (default 12 min). A failure of the website check in another post is transient.

### Draft and spec formats

**Blog draft**: the same frontmatter as `content/blog/*.md`, with every value a quoted string except `order`:
`title, description (<=160), category, image ("<slug>.webp"), imageAlt, order, date ("YYYY-MM-DD")`. The slug is
taken from `image`. Keywords and FAQ belong in `--meta meta.json` (extra frontmatter keys `primary_keyword`,
`secondary_keywords` and `faq` are still read as a fallback and never published). Optional keys: `seo_title` (right
after `title`), `length_reason` (after `date`, a sentence; required over 1,500 words of body text) and `lead_magnet`
(last; `{title, type, items}`, required for a new post in check-blog and save-blog, playbook/blog-writing.md section 11). The body needs
(posts dated from 1 January 2027 follow `scripts/blog-variety.mjs` instead: no fixed shape) **1,200 to 1,500 words of body text** (up to 1,800 with `length_reason`; never more; the site's own floor is 1,000;
body text and the 250 words-a-minute reading time are defined once in `scripts/reading-time.mjs`, copied in
`blogcheck.js`; `playbook/blog-writing.md` section 9) and **exactly 8 `##` sections**, because
`npm run test:blog` asserts eight. It may not contain an em dash, raw HTML, a `#` H1 or inline images, and it
needs at least one `](https://...)` source. It may hold at most 2 simple GFM pipe tables (2 to 4 columns, one cell
per column in every row, no empty or merged cells, cells of at most 100 characters, not inside a list or quote);
`check-blog` and `save-blog` fail anything else (tables and length), while the publisher only warns, so an approved blog still publishes. Link related posts as `../<slug>/`, and those posts must exist.

**Stock metadata** (`--stock`, or `"stock"` next to every `photo`/`clip` in a spec):
`{"id":"<magnific id>","title":"<provider title, verbatim>","url_preview":"...","author":"...","license":"...","note":"<editorial note>"}`.
It is stored in `assets.meta.stock` (on every asset that embeds the file, carousel slides included) and in the body
as the licence trail. Entries marked AI-generated are refused.

**Set rules enforced by `make-*` (v3.2):** a creative may not use a stock id that the blog cover or another
creative of the same blog already uses (`UsageError`, nothing is saved). The JSON result carries `warnings` for
dates in the copy that have no year or fall before the blog's `scheduled_for`.

**Spec fields added in v3.2** (all optional; older specs render as before except where noted):
- Every photo/clip with a person: `subject` `{x,y,w,h}` (fractions of the source photo or clip frame, the face box)
  plus an explicit `{x,y}` `focus`. The render fails if any text line crosses the mapped box (carousel slides,
  graphics, reel scenes). Reel highlight boxes are checked against the glyphs of the line above.
- Carousel: no big numerals (one numbering system: the header counter; eyebrows may say "Step 1"); non-cover slides
  are top-anchored at a fixed y. CTA slides render per platform: PNGs (Instagram) end with `cta_instagram` (default
  "Full guide: link in bio") and `save_line`; the PDF (LinkedIn) keeps the URL button.
- Graphic: stat `compare` `[{label, value, active?}]` (2 or 3 cells); tip `chips` (up to 10 short labels).
- Video: scene `zoom` (1 to 3, punch into a clip around `focus`), scene `logo` ("left"/"right"; default: the calmer
  top corner, or away from the subject), body `outro_text` (verb-led end-card line) and `outro_vo_line` (spoken over
  the end card; with a voiceover the card takes its share of the recording). Default `transition` is `cut`: hard
  cuts between scenes and one fade to black into the end card. The hook's text is visible from frame 0 (only its
  highlight animates in); text sits in the band y 770 to 1240, clear of the bottom 35% platform UI.

**Specs** follow the `content_items.body` shapes in ARCHITECTURE.md. `photo`/`clip` are local paths, resolved
relative to the spec file. The engine uploads each source to `items/<id>/src/` (photos at 2560 px or less; clips
re-encoded only above 45 MB). In the saved body each path becomes `null`, with `stock` and `source` (the storage path)
in its place, so the database never holds local paths.

### Claims ledger (`claims.json`)

Shape and rules: `marketing/playbook/blog-writing.md` section 1b and `src/claims-core.js` (pure rules, shared with
the engine function, which runs an exact copy at `supabase/functions/engine/claims-core.js`; `src/claims.js` adds the
local source cache and PDF extraction). Each entry is
`{id, kind, claim_text, source_url, source_title, quote, extra_quotes?, derived?: {steps, from?}, note?, factcheck}`
with `kind` one of `fact, law, stat, date, quote` (sourced), `dhiti` (owner-approved proof points), `illustrative`
(labelled example), `advice` (recommendation, needs `note`). The engine checks: claim_text is in the post (or its
title, description, image alt or FAQ); the source was fetched by the server (sha256-bound); the 8 to 60 word quote
is in the fetched text (normalised; a loose match keeps digit separators, so a number can never change); every
number, date, financial year, section and document number of the claim is matched by a token of the same type and
unit in the quotes (no digits from form names or labels), in the same context, or produced by `derived.steps` (a
machine-checked date / FY / sum / count derivation); rule words keep their sense (negation, conditions); superseded
provisions and old values ("from X to Y") are refused as current; a claim naming a sub-section takes its numbers
from that sub-section's text; anything about law cites a government source first; made-up examples (kind
`illustrative`) are labelled by their paragraph's first sentence ("For example", "For instance", "Say", "Suppose",
"Imagine" at the start, or the reader's own scenario with "your"; never the word "illustrative", which `check-blog`
fails anywhere in a post) and carry no law, %, money or FY; advice carries no facts or rule words; no factual-looking
sentence (digits or number words, rule words, dates) is uncovered anywhere; no relative dates; every claim has the
fact-checker's "correct" verdict bound to its `claim_hash`. Creatives (`make-*`) and LinkedIn posts (`save-social`)
may only state facts the blog's verified claims state (`derivedTextErrors`), and the server checks that too.

### Storage lifecycle and learning loop (v5)

`storage_sweep` (engine function; also run daily by pg_cron) is a dry run unless the owner turned on "Automatic
clean-up" (`settings.storage_sweep_live`, v5.1 D4; the server enforces it for every caller). When on, it deletes
only what a rule allows now: versions older than the current and previous one, `items/<id>/src/` once the item is
approved, published or rejected (neither ever a path an `assets` row uses), the files of an item that failed over 7
days ago and never reached review, and a published blog's cover copies only (the website keeps its own cover). Every
rule skips paths a blog body or a LinkedIn post mentions, `sources/` folders, and reels waiting for the owner's voice.
It never touches `sources/`, `code/` or `library/`, and logs every deletion with its bytes in `storage_purges`. The weekly run reports the meter and warns at 70% and alerts at 85% of the 1 GB plan.

The learning loop: `context.lessons` (owner-confirmed) are applied at the start of each run and
`context.candidate_lessons` are hints only; the revisions playbook records the owner's feedback as lesson candidates
(`lesson add`); the weekly run ends with `sweep`, `scorecard` and `retro`; the owner confirms lessons and approves or
rejects playbook proposals in the dashboard; the next weekly run applies the approved ones (`apply-proposals`, one
verified single-file commit per proposal on `main`) and marks them applied.

In `DRY_RUN` the local store mirrors all of it: `content_history` rows are written on every insert and status
change, the four sweep rules run over `out/storage/`, and two test-only actions stand in for the dashboard and the
metrics function: `decideProposal(id, 'approved')` and `seedBlogMetric({...})` (both refuse outside `DRY_RUN`).
v5.1 adds DRY_RUN-only `decide_lesson` (the owner's Confirm / Dismiss), `decide_social_post` (the owner's Approve,
with the "Record your voice first" trigger rule) and `dry_set_settings` (the Settings save, e.g.
`{storage_sweep_live: true}`), all through `store.engineCall(...)`. `mark_proposal_applied` in the mirror verifies
the commit with git in `REPO_ROOT`; `insert_proposal` reads the playbook file from `REPO_ROOT` (the server reads
GitHub `main`).

## Module scripts (separate CLIs, no AI)

| script | what it does |
|---|---|
| `src/leads/cli.js check\|payload\|sql` | Module 1 lead checks, score and load body (`playbook/leads.md`) |
| `src/site/collect.js [--dry-run] [--report]` | Module 2 read-only website collector, run daily by `.github/workflows/site-report.yml` (`playbook/site-report.md`) |
| `src/intel/watch.js [--dry-run --url U] [--out F]` | Module 3 read-only competitor page watcher, run every Sunday by `.github/workflows/competitor-watch.yml`: gets the watch list (confirmed competitors only) from the `intel` function, fetches each page politely (robots.txt, one request at a time, 2 s per host, 30 s, 2 MB, https only, never LinkedIn, UA `DhitiStudioWatch/1.0`) and sends the visible text as `snapshots` (60 per request). Prints counts only. Without `ENGINE_TOKEN` it exits 0 with a warning (`playbook/market.md`) |
| `src/intel/brief.js check-brief\|check-competitors\|check-review\|check-digest` | Module 3 and 4 checks the session runs before `save_brief`, `propose_competitors`, `save_review` and `save_digest`: quotes found on the fetched source pages, dates, 30-day freshness, no repeats, exact service and audience names; digest numbers only from `digest_numbers` MEASURED values, no money, no pipeline, Roman Marathi of 5 lines or fewer. Exit 1 on any failure (`playbook/market.md`, `playbook/digest.md`) |

## Publishing

`.github/workflows/marketing-publish.yml` runs every 30 minutes and can also be started by hand. First, a quick
`curl` check asks the API for approved blogs that are due, plus a read-only `list_jobs` peek at `publish_now` jobs. If
that action is not available, any approved blog counts as a possible publish-now. Only then does the workflow install
dependencies (`npm ci --ignore-scripts`) and run `cli.js publish`, which for each item:

1. downloads the cover and refuses to overwrite a different existing post or photo (identical content counts as already published);
2. writes `content/blog/<slug>.md` (date = today IST, `order` bumped if taken) and `src/assets/photos/<slug>.webp`;
3. runs `node scripts/check-blog.mjs` (`npm ci` first if needed) and reverts the files if it fails;
4. commits `Blog: <title>` as `Dhiti Marketing Bot <marketing-bot@dhitiservices.com>`, then pulls with rebase and pushes `main`, with retries;
5. marks the item `published` with `https://www.dhitiservices.com/blog/<slug>/`, and finishes its `publish_now` job.

Content problems (failed check, slug collision) set the item to `failed` with the reason. Network or push problems
keep it `approved` with an `error` note, and the next run tries again. Render deploys `main` as usual.

**One-time setup:** create the publisher token and store it as the GitHub secret `DHITI_ENGINE_TOKEN`:
`select public.issue_engine_token('publisher', 24*365, 'github publisher');`. If `main` is protected, allow
`github-actions[bot]` to push. Scheduled workflows run only from the default branch, so the workflow file has to be on `main`.

## Local testing

```bash
export DRY_RUN=1 OUT_DIR=/tmp/dhiti-out CHROMIUM_PATH=/opt/pw-browsers/chromium
node src/cli.js check-blog draft.md
node src/cli.js preview carousel --spec carousel.json --out /tmp/preview
node --test test/*.test.mjs   # v5.1 guards: protected text, fences, commit checks, sweep switch, lessons, scorecard labels
# publish against a throwaway checkout, never the real one:
git worktree add --detach /tmp/wt && REPO_ROOT=/tmp/wt GIT_PUSH=0 node src/cli.js publish
git worktree remove --force /tmp/wt
```

In `DRY_RUN` the local store accepts every status, so you can approve an item for a test:
`node -e 'import("./src/store.js").then(s=>s.updateItem("<id>",{status:"approved"}))'`.

## Modules

`cli.js` (commands), `blogcheck.js` (site rules for one file, using the website's own gray-matter and marked
when they are installed), `brand.js` (`getBrandContext()`), `publish/blog.js` (git publishing), `store.js` (edge
function or dry-run backend), `render/*` (Playwright and ffmpeg; Inter for creatives), `config.js`, `log.js`, `util.js`.
