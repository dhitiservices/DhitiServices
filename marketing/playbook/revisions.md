# Revisions: apply the owner's feedback, render voiceovers

The owner reviews every item in the dashboard. "Request changes" sets the item to `changes_requested` with
`feedback` and queues a `regenerate` job. Uploading a reel voiceover queues a `render_video` job. A revisions run
(daily) and every weekly run work through both.

## 1. Build the worklist

From `$WORK/ctx.json`:
- `revisions`: items with status `changes_requested` (with `feedback`, `body`, `assets`).
- `pending_jobs`: queued or running jobs. Relevant kinds: `regenerate {content_item_id, feedback}`,
  `render_video {content_item_id, library_asset_id}`, `run_weekly {}`. Ignore `publish_now` (GitHub Actions
  publishes).

Claim the jobs you will do now (moves them `queued` to `running`, so no other session picks them up):

```bash
source ~/dhiti-work/env.sh && cd "$ENGINE" && node --input-type=module -e "import {claimJobs} from './src/store.js'; console.log(JSON.stringify(await claimJobs({limit: 25, kinds: ['regenerate','render_video']})))" | tee "$WORK/claimed.json"
```

Only claimed jobs can be finished (`job finish` answers 409 for a job that is not `running`), so always claim
first. Jobs whose worker crashed are re-claimed automatically: `claim_jobs` also returns jobs left `running` past
their lease (3 hours for `regenerate` and `render_video`, 10 hours for `run_weekly`), with an `error` noting the
take-over. Never claim `publish_now` (sessions are refused; GitHub Actions publishes).

Worklist = one entry per content item: every claimed/abandoned `regenerate` job plus every `revisions` item without
a job (dedupe by item id; if several jobs exist for one item, combine their feedback in order and finish all of
them). `render_video` jobs are separate entries.

**A blog the engine sent back** (status `changes_requested`, no `feedback`, `error` starting "revision v" or "The
session ended" and ending "the next revisions run saves it again"): an earlier save failed and the engine server
could not put the previous version back into Review unchecked (an older fact list, or a server before engine
2.10.0). It is not an owner request. Re-save it unchanged through section 3 (rebuild the draft, claims and sources,
full fact-check, save with `--item`), so it returns to Review with a fresh server check, and say so in the run log.

**A blog in Review that is not ready** (an entry in `.needs_resave` of `reslot --pending`, PLAYBOOK sections 1.5
and 6): the owner did not ask for anything, but approving it as it is would be wrong. Each entry lists its
`problems`, the go-live `date` and the `creatives` still waiting for the owner. Revise it through section 3 like an
owner request, with these instructions as the feedback:
- "written and date-checked for <day> but goes live <date>": redo `blog-writing.md` section 1 point 9 for `<date>`
  (every deadline, cut-off and "last chance" against that day; a deadline that has passed by then is written as
  past, with its year, and the next cycle is given), check every relative phrase, set `date: "<date>"`, and edit the
  claims of every sentence you change. `date_warnings` lists the dated lines before the go-live day to re-read;
- "add seo_title": add a `seo_title` of 42 to 57 characters (`blog-writing.md` section 2, `seo.md` section 3);
- then the full check, fact-check of every changed claim, and save with `--item` (section 3 step 5);
- each listed creative: re-read the listed `date_warnings` against `<date>`; revise the creative (section 3, with
  `--publish-date <date>`) when a line is wrong for that day, or when the blog's revision changed a fact it uses.
Say in the run log that the engine sent it back for the go-live day or the page title, not the owner. Never touch an
approved blog: if an approved blog breaks a hard rule (length, lead magnet, page title, FAQ form, opening, vendor
sources; `blogcheck.js` HARD_RULES), the publisher stops it at go-live and it stays approved, unpublished. List it in
the summary as an owner action: it needs the owner to send it back to Review (fixing it always needs re-approval).

For each entry, load the current item and its assets:

```bash
source ~/dhiti-work/env.sh && cd "$ENGINE" && mkdir -p "$WORK/rev/<id>" && node --input-type=module -e "import {getItem} from './src/store.js'; console.log(JSON.stringify(await getItem(process.argv[1]), null, 2))" "<id>" > "$WORK/rev/<id>/item.json"
```

**Never change an item whose status is `approved`, `published` or `rejected`.** If a job targets one, finish the job
as failed with the error "item is <status>; not changed" and move on.

## 2. Read the feedback like an editor

- Feedback may be written in English, Marathi, Hindi or a mix (Hinglish/Minglish), and may be terse ("hook weak",
  "photo badla", "2nd slide jasta text"). Understand it in whatever language; all content stays in English.
- Turn it into a numbered change list in `$WORK/rev/<id>/changes.md`: each point, what you will change, and where.
- Apply every point. Change **only** what the feedback asks for, plus what must change for consistency (for
  example a new headline needs a matching caption line). Keep everything the owner did not mention.
- If a point is ambiguous, choose the interpretation that best serves the reader and the brand, and note it in the
  run log. If a point would break a hard rule (fabricated number, a named client, AI imagery, an em dash), do the
  closest compliant thing and explain in the log.
- All quality rules still apply: run the same lint, checks and visual review as for new items.

### 2b. Record the lesson candidate (every revision the owner asked for)

The owner's feedback is the best signal of what to do better next time. Once the change list is written, ask: does
this feedback hold beyond this one item? If yes, record it as a lesson candidate (the weekly retro reviews every
candidate, merges repeats and proposes playbook updates when a pattern holds):

```bash
source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/cli.js lesson add --rule "<one general rule, e.g. Carousel hooks name the number, not the topic>" --evidence "<the owner's words, short, and what you changed>" --items "<item id>" --scope writing|seo|video|planning|stock|linkedin|general
```

- One rule per pattern, written as an instruction for next time. Keep the owner's own words in `--evidence`
  (translate to English if needed). Never invent a pattern the feedback does not show.
- Write the same rule word for word as an existing lesson in `ctx.lessons` when it is the same point: the engine
  merges it (both items count) and raises its confidence.
- Skip one-off taste notes about a single item ("use another photo of this hotel", "fix the typo in slide 3"). Note
  in the run log either "Lesson candidate: <rule>" or "No lesson: one-off".
- A note about a protected rule (approval, publishing, budgets, credits, security) is never a lesson: log it as an
  owner action instead.

## 3. Blog revisions

1. Rebuild the draft file from the stored body:
   ```bash
   source ~/dhiti-work/env.sh && cd "$ENGINE" && node --input-type=module -e "import fs from 'node:fs'; import {renderFrontmatter} from './src/blogcheck.js'; const it = JSON.parse(fs.readFileSync(process.argv[1],'utf8')); const b = it.body; fs.mkdirSync(process.argv[2],{recursive:true}); fs.writeFileSync(process.argv[2]+'/'+b.slug+'.md', renderFrontmatter(b.frontmatter) + '\n' + b.markdown.trim() + '\n'); console.log(b.slug)" "$WORK/rev/<id>/item.json" "$WORK/rev/<id>"
   ```
   (If the output's first lines are not a `---` frontmatter block, write the frontmatter by hand in the house
   format from `blog-writing.md` section 10.)
2. Rebuild the claims ledger and its sources, then edit the markdown per the change list. Keep the slug, `image`,
   `order` and `date` unless the feedback asks.
   ```bash
   source ~/dhiti-work/env.sh && cd "$ENGINE" && jq '[.body.claims[] | del(.verified, .sha256, .text_sha256, .source_text_path, .match, .fetched_at, .phrase, .pages, .claim_hash, .factcheck) | if .derived then .derived |= {steps, from} else . end | if .extra_quotes then .extra_quotes |= map(del(.sha256, .text_sha256, .source_text_path, .match, .fetched_at, .pages)) else . end]' "$WORK/rev/<id>/item.json" > "$WORK/rev/<id>/claims.json" && node src/cli.js restore-sources --item "<id>"
   ```
   `restore-sources` brings back the exact server-fetched sources the claims were verified against (checked by
   sha256). For every rule the post states, also fetch the source again (`fetch-source`) and search for newer
   circulars or advisories (`blog-writing.md` section 1, point 6): a restored source proves what the page said
   then, not that it is still current. New facts need new sources fetched with `fetch-source` and new claims. Edit
   `claim_text` whenever you edit a factual sentence. Keep `note` only on advice claims: the server stores no note on
   any other kind, so `check-blog` and `factcheck-sheet` drop it (with a warning) before hashing. Verdicts given
   before 3 Dec 2026 can carry a different `claim_hash` for claims with `derived.steps` or a non-advice `note` (the
   engine now hashes the steps in the database's key order): when `check-blog --factcheck` reports "the fact-check
   verdict was given for a different version of this claim", make a new sheet and have the fact-checker check those
   claims again; never copy a hash by hand.
   **Older blogs** (saved before the v4.1 gate: no `body.claims_check.server`, or `restore-sources` fails, or a claim
   has a free-text `derived.arithmetic`): fetch every source again with `fetch-source`, rewrite each derived claim
   with `derived.steps`, and build anything missing from scratch (`blog-writing.md` section 1b). The engine server
   refuses creatives and LinkedIn posts for a blog without its stamp, so re-save such a blog (steps 3 to 5) before
   you revise or re-render any of its creatives, even when only a creative was asked for.
3. Run the full editing pass from `blog-editing.md` (lint, `check-blog --claims`, rubric, and the independent
   fact-check of step 4, which writes `$WORK/rev/<id>/factcheck.json`; every claim needs a "correct" verdict for its
   current text, so the checker re-checks every claim you added or changed).
   The length rule (`blog-writing.md` section 9) applies to every save. A blog written before it (4 Dec 2026) may
   have more than 1,500 words of body text: `save-blog` then refuses it until it carries a `length_reason` (when the
   topic really needs the length) or is trimmed to 1,500. Trim repetition, never a step or a fact, and say in the
   run log that the engine asked for it, not the owner.
4. Cover: if the feedback asks for a different photo, choose one with `stock-selection.md` and write a new
   `stock.json`. Otherwise reuse the current cover: download the item's `blog_cover` asset
   (`assets[].storage_path` where `kind` is `blog_cover`) with `downloadFile` (see `stock-selection.md` section 1)
   and rebuild `stock.json` from `body.cover_stock` and the asset's `meta.stock`. Rebuild `meta.json` from
   `body.meta` (keywords, FAQ) and `body.sources` (titles in "Publisher: page title (Mon YYYY)" form).
5. Save a new version:
   ```bash
   source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/cli.js save-blog --topic "<topic_id>" --md "$WORK/rev/<id>/<slug>.md" --claims "$WORK/rev/<id>/claims.json" --factcheck "$WORK/rev/<id>/factcheck.json" --review "$WORK/rev/<id>/review.json" --cover "<cover file>" --stock "$WORK/rev/<id>/stock.json" --cover-options "$WORK/rev/<id>/cover-options.json" --meta "$WORK/rev/<id>/meta.json" --item "<id>"
   ```
   `save-blog` asks the engine server to check the new version first (`verify_blog`); if the server refuses, nothing
   is changed and the previous version stays in Review: fix what it lists and save again. It keeps the blog's go-live
   day when that is still safe, else the next free slot. The draft's frontmatter `date` must be that day: check it
   first with `node src/cli.js slot --topic "<topic_id>" --item "<id>"` and date-check the post for it
   (`blog-writing.md` section 1 point 9); `save-blog` refuses a draft dated for another day and prints the day.
   Never set `scheduled_for` by hand. An item whose `body.refresh` is set is an update of a live post: save it with
   `--refresh "<body.refresh.slug>" --item "<id>"` instead of `--topic`, and without `--cover` / `--stock` (section 8).
   If a later step fails, the item goes back to its previous status with its previous content and cover
   (never left in `generating`).
6. Consistency: if the revision removed or changed a fact that a derived item (carousel, graphic, reel) of this
   blog still uses, and that derived item is `pending_review` or `awaiting_voiceover`, revise it too (same rules)
   and say so in the run log. Never touch approved derived items; mention the mismatch in the log instead.
   The same goes for the blog's LinkedIn post (`node src/cli.js social list --blog <id>`): if its caption uses a
   changed fact and it is `draft`, `pending_review` or `failed`, save it again with `save-social --item <post id>`
   (`linkedin.md`). An approved post cannot be changed by a session: log an owner action instead.

## 4. Carousel and graphic revisions

1. Rebuild the spec from `item.body` (same fields as `carousel.md` / `graphics.md`).
2. Photos: the stored body references stock metadata, not local files. Re-obtain each photo the new spec keeps:
   library items with `downloadFile`; the parent blog's cover via the parent's `blog_cover` asset (no credits);
   any other Magnific photo by calling `stock_download` for the same id and `cli.js fetch` at once (log the
   credits). Rebuild the spec's `stock` array.
3. Apply the change list, lint, preview, Read every PNG, fix, then save with `--item`:
   ```bash
   # carousel
   source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/cli.js make-carousel --parent "<blog item id>" --spec "$WORK/rev/<id>/carousel.json" --item "<id>"
   # graphic
   source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/cli.js make-graphic --parent "<blog item id>" --spec "$WORK/rev/<id>/graphic.json" --item "<id>"
   ```

## 5. Reel revisions

1. Rebuild the spec from `item.body`. The scene sources were uploaded to `items/<id>/src/`: download each scene's
   stored source with `downloadFile` (the storage path is recorded on the scene or in the item's assets; list them
   with `listAssets` if needed). Use `stock_download` again only for new footage.
2. Apply the change list. If the feedback changes the spoken words, update `vo_line`s and `voiceover_script`
   together.
3. Voiceover:
   - If the item has a recorded voiceover (`body.voiceover.library_asset_id`) **and** the script is unchanged,
     download it and re-render with `--voiceover`.
   - If the script changed, the old recording no longer matches: save without `--voiceover`, so the item returns
     to `awaiting_voiceover`, and say in the run log that the owner needs to record the new script.
4. Preview, extract frames, Read them, fix, then:
   ```bash
   source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/cli.js make-video --parent "<blog item id>" --spec "$WORK/rev/<id>/video.json" --item "<id>" [--voiceover "$WORK/rev/<id>/voiceover.<ext>"]
   ```

## 6. `render_video` jobs (the owner uploaded a voiceover)

1. Load the item (`getItem`) and the voiceover row with the Supabase connector:
   `select id, storage_path, mime, title from public.library_assets where id = '<library_asset_id>';`
2. Download the voiceover (storage path `library/<uuid>/<file>`; `sign_download` accepts library paths):
   ```bash
   source ~/dhiti-work/env.sh && mkdir -p "$WORK/rev/<id>" && cd "$ENGINE" && node --input-type=module -e "import {downloadFile} from './src/store.js'; import fs from 'node:fs'; fs.writeFileSync(process.argv[2], await downloadFile(process.argv[1])); console.log(JSON.stringify({ok:true,out:process.argv[2]}))" "<storage_path>" "$WORK/rev/<id>/voiceover.<ext>"
   ```
3. Check the recording: `ffprobe -v error -show_entries format=duration -of csv=p=0 <file>`. If it is shorter than
   15 s or longer than 40 s, or silent, do not render: finish the job as failed with a clear reason the owner can
   act on (for example "voiceover is 52 s; the reel allows 22 to 35 s, please record the script at a brisker pace").
4. Re-render from the stored sources (no `--spec` needed: the engine downloads every scene source from
   `items/<id>/src/` itself, keeps the saved text, re-times and records `voiceover {library_asset_id, duration}`):
   ```bash
   source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/cli.js make-video --item "<id>" --voiceover "$WORK/rev/<id>/voiceover.<ext>" --voiceover-asset "<library_asset_id>"
   ```
   If it refuses with `no fact list verified by the engine server`, the blog is an older one: re-save the blog first
   (section 3, "Older blogs"), then run this step again. If it refuses with `not backed by the blog's verified
   claims`, the reel's text states something the blog no longer says: fix the scene text (and `vo_line`) with a
   full spec as below, and tell the owner in the run log that the script changed.
   If the owner's feedback also changes the scenes, write a full spec with local paths instead and add
   `--spec "$WORK/rev/<id>/video.json"` to the same command. The engine re-times scenes to the recording
   (proportional to each scene's `vo_line` words), mixes the audio at -14 LUFS with the footage muted, and sets the
   item to `pending_review`.
5. Extract 3 frames and Read them; also confirm the MP4 has an audio stream
   (`ffprobe -v error -select_streams a -show_entries stream=codec_name -of csv=p=0 <mp4>` prints `aac`).
6. Record usage: `update public.library_assets set used_count = used_count + 1, content_item_id = '<item id>' where id = '<library_asset_id>';`

## 7. Close every job

```bash
source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/cli.js job finish --id "<job id>" --status done
# on failure:
source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/cli.js job finish --id "<job id>" --status failed --error "<short, owner-readable reason>"
```

A job is `done` only when the new version is saved. Every claimed job ends `done` or `failed` before the run
finishes; never leave one `running`.

## 8. Updates to a live post (Search Console: low CTR and boost; regulation re-checks use the same path, section 9)

`search-insights` (`planning.md` section 0) lists in `this_run` at most 2 live posts to update this run. An update
is a new blog item that waits in Review like any blog. The live page does not change until the owner approves it
and the publisher puts it live. It keeps the post's address, `date`, `order` and photo; only the text, the page
title, the description and the `updated` date change. Only one update of a post can be open at a time.

1. Start from the live file, not from memory:
   ```bash
   source ~/dhiti-work/env.sh && cd "$ENGINE" && mkdir -p "$WORK/upd/<slug>" && cp "$REPO/content/blog/<slug>.md" "$WORK/upd/<slug>/<slug>.md" && node src/cli.js slot --refresh "<slug>"
   ```
   `slot --refresh` prints the go-live day of the update. Set `updated: "<that day>"` right after `date` in the
   frontmatter. Leave `date`, `order` and `image` exactly as they are.
2. Make the change the list asks for:
   - **`low_ctr`**: write a NEW `seo_title` (42 to 57 characters, the primary keyword first, same promise as the
     title, no new claims) and a NEW `description` (130 to 155 characters: who it is for and what they get, with the
     keyword). Use the search phrases in `covered_queries` that point at this post to see what people searched
     for. Say plainly what the reader gets; no clickbait. This `seo_title` is needed even when the title is 57
     characters or shorter (the one exception to `blog-writing.md` section 10). Leave the post text exactly as it
     is live: then the length rule does not hold the update back (step 3). If a sentence is wrong or out of date,
     fix it, but then the whole post must meet the length rule like a boost.
   - **`boost`**: add a 40 to 60 word direct answer to the post's main question near the top (the first paragraph
     of the first `##` section is the usual place; `facts.first_section_paragraph` shows what is there now), add
     depth where the post is thin (a worked example, a check, a step the reader is missing), and add 1 or 2
     internal links to related posts with descriptive anchor text, up to 4 internal links in all
     (`facts.internal_links` shows how many it has; `facts.link_suggestions` lists candidates; link only where it
     helps the reader). `facts.words` and `facts.words_room` show the room left.
   - A post in both lists gets both changes in one update.
   - **`owner_fix`** (a correction the owner asked for in chat or a PR, for example the hard-rule fixes of 7 Dec 2026):
     `--reason owner_fix --owner-note "<what the owner asked to change>"`, no `--insights`. A change of markup only
     (the FAQ moved into `### Question?` headings under `## Frequently asked questions`, the same words) counts as an
     unchanged body: length, lead magnet, opening and vendor sources are then warnings, the FAQ form is not.
3. The update is checked like a new post, in full:
   - The claims ledger covers every factual sentence of the whole post, not only the new ones. Older posts were
     written before the ledger: build `claims.json` from scratch (`blog-writing.md` section 1b), fetch every
     source again with `fetch-source`, and check that each rule is still current. A sentence you cannot source is
     cut or rewritten.
   - The length rule (`blog-writing.md` section 9): 1,200 to 1,500 words of body text (up to 1,800 with a
     `length_reason`). Many older posts are under 1,200 words; a boost brings them into range with real substance.
     The one exception: an update whose body text is exactly the live text (a low-CTR update that changes only the
     page title and description). `check-blog` and `save-blog` then show the length as a warning, not an error.
     Change any sentence of the body and the whole post must meet the rule.
   - The lead magnet (`blog-writing.md` section 11): keep the live post's `lead_magnet` block as it is, unless a
     step it repeats changed (then change that line the same way). A live post without one gets one in any update
     that changes the body text, built from the post's existing method (owner rule, 7 Dec 2026: the publisher stops
     a post without one). Only an update that leaves the body exactly as live may go without it (a warning).
   - The other hard rules apply to an update that changes the body, exactly as to a new post: the FAQ as
     `## Frequently asked questions` with `### Question?` headings (always, even when the body is unchanged), the
     page title, an opening phrase that none of the last 10 published posts uses, and at most 1 vendor source.
   - The full editing pass from `blog-editing.md`: lint, `check-blog`, the rubric, and the independent fact-check of
     every claim. Run the check with the live post's rules:
     ```bash
     source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/cli.js check-blog "$WORK/upd/<slug>/<slug>.md" --refresh "<slug>" --reason "<low_ctr|boost|low_ctr,boost>" --claims "$WORK/upd/<slug>/claims.json" --meta "$WORK/upd/<slug>/meta.json"
     ```
4. Save it for Review:
   ```bash
   source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/cli.js save-blog --refresh "<slug>" --reason "<low_ctr|boost|low_ctr,boost>" --insights "$WORK/search-insights.json" --md "$WORK/upd/<slug>/<slug>.md" --claims "$WORK/upd/<slug>/claims.json" --factcheck "$WORK/upd/<slug>/factcheck.json" --meta "$WORK/upd/<slug>/meta.json" | tee "$WORK/upd/<slug>/saved.json"
   ```
   No `--cover` or `--stock`: the update keeps the live photo. `save-blog` refuses an update that changes the date,
   order or photo, that changes nothing, a low-CTR update without a new `seo_title` and description, and a second
   open update of the same post. It writes a note the owner reads above the post: that this is an update of a
   live page, the measured numbers, the old and new page title and description, and the word count before and
   after. Add `--owner-note "<text>"` only for something the owner must decide.
5. The owner approves, rejects or asks for changes in Review. A change request is revised like any blog (section
   3), saved with `save-blog --refresh "<slug>" --item "<id>"` (the reasons and numbers stay with the item). The
   publisher writes the approved update over `content/blog/<slug>.md` only if the live file is still the version the
   update was made from. If the post changed in between, the publish is refused and nothing changes: start a new
   update from the current post.

Updates never take a new-post day and do not count toward `blogs_per_week`, and they get no new carousels,
graphics, reels or LinkedIn post. Never edit `content/blog/*.md` on the
website directly for these: an update reaches the site only through Review and the publisher.

## 9. Regulation posts: re-check every 60 days (owner rule, 4 Dec 2026)

Posts about DGCA, GST, IATA/BSP, RBI, data protection (DPDP, GDPR) or any law go out of date when the rule changes. Each one is re-checked 60
days after its last check; every other post keeps the general refresh of about 6 months (`seo.md`). Only the weekly
run does this, after the Search Console updates of section 8.

**Which posts are regulation posts** (`src/regulation.js`, the engine applies it):
- frontmatter `regulation: true` makes a post one, and `regulation: false` makes it not one (this wins over the
  words below; set it when the words get a post wrong, as a normal update in Review);
- otherwise a post is one when DGCA, GST (CGST, IGST, SGST), IATA, BSP, RBI, FEMA, TDS, "income tax", DPDP or GDPR
  is in its title, `seo_title`, description, slug or a `##`/`###` heading, or a law word (law, regulation,
  regulatory, circular, notification, gazette, statute, statutory, "data protection", "privacy law"; "Act" with a
  capital A) is in its title, `seo_title`, description or slug (owner, 7 Dec 2026: data protection posts such as
  the DPDP clean-up post are regulation posts). "Rule" alone does not count: "field rules", "fare rules" and "matching rules" are operations
  words, not law.

**The last check** is the latest of `last_checked` (a re-check), `updated` (an update, which re-verifies every claim)
and `date`.

1. List what is due:
   ```bash
   source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/cli.js regulation-due --out "$WORK/regulation-due.json" | jq '{this_run, waiting, due: [.due[] | {slug, due_on, why}]}'
   ```
   `this_run` is at most 3 posts, the most overdue first (an engine default, `--max`, not an owner rule: each one
   fetches every official source again). The rest wait for next week. A post with an open update is skipped: that
   update re-verifies every claim. `other_posts_due` lists the other posts past about 6 months (the general
   refresh, `seo.md`); write their slugs in the run log, nothing more.
2. For each post in `this_run`, start from the live file (`mkdir -p "$WORK/upd/<slug>" && cp "$REPO/content/blog/<slug>.md" "$WORK/upd/<slug>/<slug>.md"`).
   List every rule the post states (`rule_sentences` is a starting point, not the full list: read the whole post).
   For each rule, find the OFFICIAL page that sets it and fetch it with `fetch-source`: `*.gov.in` and `*.nic.in`
   (DGCA, CBIC and the GST portal, Income Tax, MCA, the Gazette, India Code, MeitY for the DPDP Act and Rules),
   `rbi.org.in`, `iata.org` (BSP), `eur-lex.europa.eu` (the GDPR). A
   news story, a blog, a consultant's summary or a search snippet is never the source for a rule. Read what the page
   says the rule is now.
3. Write `$WORK/upd/<slug>/recheck.json`:
   ```json
   {"slug": "<slug>", "checked_on": "<today>", "live_sha256": "<live_sha256 from regulation-due>",
    "rules": [{"rule": "<short name>", "status": "unchanged", "old_text": "<the sentence exactly as the live post says it>",
               "source_url": "<official page>", "source_title": "<its title>", "quote": "<the words on that page that state the rule now>"},
              {"rule": "<short name>", "status": "changed", "old_text": "<the sentence on the live post>", "new_text": "<the sentence as the update says it>",
               "source_url": "<official page>", "source_title": "<its title>", "quote": "<the words on that page that state the new rule>"}]}
   ```
   Never invent a change. A rule is `changed` only when the official page, fetched in this run, says something
   different from the post, and the `quote` shows it. If the official page cannot be fetched or does not settle it,
   the rule is not changed: write in the run log which rule could not be checked and why, and tell the owner. The
   engine refuses a source that is not official, not fetched in the last 7 days, or without the quote on it, and an
   `old_text` that is not on the live page.
4. Build the claims ledger for the whole post and run the full editing pass, exactly as section 8 step 3 (fetch every
   source again, the independent fact-check of every claim). Then:
   - **A rule changed**: rewrite each changed sentence (the `new_text`, word for word), and anything else the change
     makes wrong. Set `updated` to the day `slot --refresh "<slug>"` prints and `last_checked: "<checked_on>"`. Keep
     `date`, `order`, `image` and `regulation` as they are live.
   - **Nothing changed**: change nothing in the post except `last_checked: "<checked_on>"` (no `updated`: the text
     did not change). This is a check-only update.
5. Check and save it for Review (add `boost` or `low_ctr` and `--insights` only when section 8 also lists the post;
   then it is one update, never a check-only one):
   ```bash
   source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/cli.js check-blog "$WORK/upd/<slug>/<slug>.md" --refresh "<slug>" --reason regulation --recheck "$WORK/upd/<slug>/recheck.json" --claims "$WORK/upd/<slug>/claims.json" --meta "$WORK/upd/<slug>/meta.json"
   source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/cli.js save-blog --refresh "<slug>" --reason regulation --recheck "$WORK/upd/<slug>/recheck.json" --md "$WORK/upd/<slug>/<slug>.md" --claims "$WORK/upd/<slug>/claims.json" --factcheck "$WORK/upd/<slug>/factcheck.json" --meta "$WORK/upd/<slug>/meta.json" | tee "$WORK/upd/<slug>/saved.json"
   ```
   The owner note says what the owner is approving: for each changed rule, the OLD text, the NEW text and the
   official link; for a check-only update, the rules checked and their links. `save-blog` refuses an update where a
   `new_text` is not in the post, an `old_text` is still in it, or `last_checked` is not the re-check day, and a
   check-only update that changes anything but `last_checked`.
6. The owner approves, rejects or asks for changes in Review, as in section 8 step 5 (a revision with `--item`
   keeps the re-check record). Nothing reaches the site before approval. The publisher writes the approved file:
   a rule update also sets `updated`; a check-only update changes only `last_checked` (commit "Blog check: ...").
   A rejected re-check makes the post due again next week.
