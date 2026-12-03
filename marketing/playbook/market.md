# Market & Competitor Intelligence (Module 3, "Scout")

Owner rules (3 Dec 2026). Load this file for competitor proposals, the Monday market brief, queued opportunities and
the monthly competitor review.

## 1. What Scout does

- Keeps a short list of **3 to 8 competitors** that the owner confirmed.
- Watches a few public pages of each one (at most 6 per competitor) for changes, with a script, not with AI.
- Writes a **weekly market brief** every Monday: at most 5 items that matter to Dhiti, each with a source.
- Turns the brief into **opportunities**: a blog topic or a lead search. The owner queues or dismisses each one.
- Writes a **monthly competitor review** on the 1st: strengths, weaknesses and gaps for Dhiti, each with sources.

Scout never contacts a competitor, never signs up for anything, never posts anything and never changes a website.

## 2. Hard rules

- **Never invent data.** Every fact has an https source URL, the published date (when the source shows one) and the
  date you checked it (`verified_on`). Every quote is copied exactly from the source page. Every number in a title or
  "why it matters" is in the quote. If a number is not published, it is UNAVAILABLE; never estimate it.
- **Labels.** Facts from a source are what the source says. Our own counts are MEASURED. There are no ESTIMATE values
  in Scout's work today. Anything we could not get is UNAVAILABLE.
- **No LinkedIn.** Never open, scrape or cite LinkedIn, and never watch a LinkedIn page.
- **"Nothing material".** When nothing new matters this week, the brief has 0 items and the summary says
  "nothing material". That is a good result, not a failure. Do not pad the brief.
- **Token-light.** The Monday session reads ONLY the stored changes (changed lines, not whole pages) and does at most
  5 web searches. Open only the pages you will cite.
- **Cost.** Only the Claude usage of the scheduled session, plus free GitHub Action minutes (the repo is public). No
  paid tools, no paid data.
- **Run the checks first.** `src/intel/brief.js` must pass before anything is posted. There is no override.

## 3. How the data is collected (not the session)

The read-only GitHub Action `.github/workflows/competitor-watch.yml` runs `marketing/engine/src/intel/watch.js`
every **Sunday at 07:17 IST** (`permissions: contents: read`):

1. It gets the watch list from the `intel` function: the pages of **confirmed** competitors only.
2. It fetches each page politely: it follows robots.txt, sends one request at a time, waits 2 seconds between
   requests to the same site, stops after 30 seconds or 2 MB, follows redirects only to https pages, never opens
   LinkedIn, and says who it is (user agent `DhitiStudioWatch/1.0 (+https://www.dhitiservices.com)`).
3. It keeps the visible text (no menus, footers, cookie banners or scripts) and sends it to `intel`.
4. The server keeps the first copy as a **baseline**. Later, it stores only the lines that were added or removed
   (`competitor_changes`).

The Action log shows counts only (pages, baseline, unchanged, changed, errors, skipped). It never shows page text,
URLs or names, because the repo and its logs are public.

Try it locally (nothing is sent): `cd marketing/engine && node src/intel/watch.js --dry-run --url https://<page>`.

## 4. Calling `intel` from the session

All calls use the session token from `~/dhiti-work/env.sh`. Keep request and answer files in `$WORK/intel/`:

```bash
source ~/dhiti-work/env.sh && mkdir -p "$WORK/intel/pages" && PK=sb_publishable_eggopcLFltAS1Q3nTmGecQ_dUMTCIhR && curl -sS --max-time 60 -X POST https://yexxrcgxhwsopssfyylo.supabase.co/functions/v1/intel -H 'content-type: application/json' -H "apikey: $PK" -H "Authorization: Bearer $PK" -H "x-engine-token: $ENGINE_TOKEN" -d '{"action":"changes"}' > "$WORK/intel/changes.json" && jq '{changes: (.changes | length)}' "$WORK/intel/changes.json"
```

For other actions, write the body to a file and send it with `-d @"$WORK/intel/<file>.json"` in the same command.
An answer `{"error": ...}` means nothing was saved: fix the problem and send it again.

## 5. Choosing competitors (once, then when the owner asks)

Do this when fewer than 3 competitors are confirmed (Supabase: `select name, status from competitors`).

1. Find 3 to 8 companies that sell what Dhiti sells (`quality-bar.md` section 1) to the same travel audiences:
   travel back-office, BPO and support firms, in India and abroad (the UK, US, Gulf, Europe, Philippines and
   other outsourcing hubs), because Dhiti competes for international clients too. Use their own websites and trade news.
2. For each one write `{name, website, why, quote, evidence_url, pages:[{url, label}]}` in
   `$WORK/intel/proposals.json` as `{"competitors": [...]}`:
   - `why`: one or two plain sentences on why they compete with Dhiti (10 to 600 characters).
   - `quote`: the exact words on `evidence_url` that back `why`.
   - `pages`: up to 6 public pages on their own site worth watching (services, pricing, industries, news or blog,
     careers). No login pages, no LinkedIn.
3. Check, then propose:
   ```bash
   source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/intel/brief.js check-competitors --file "$WORK/intel/proposals.json" --pages "$WORK/intel/pages"
   ```
   When it passes, send the same file with `"action":"propose_competitors"` added.
4. The owner confirms or rejects each one in the dashboard. Only confirmed competitors are watched. Never change a
   competitor's status yourself.

## 6. The Monday market brief

Run it in the Monday session, after setup (`PLAYBOOK.md` section 1) and before planning.

1. **Read the changes** (section 4): `changes.json` holds each changed page's added and removed lines. Note which
   changes matter to Dhiti's buyers: a new service, a new market, a new price model, a new client type, a big hire.
   Menu, date, cookie and job-post noise does not matter.
2. **Search the market** (at most 5 searches): news from the last 30 days on travel back-office, travel BPO and
   outsourcing, and rules that affect travel companies' back offices worldwide and in India (tax, invoicing, refunds,
   data protection). Keep at least 2 of the 5 items about markets outside India when there is solid news. Prefer government pages and established trade news.
3. **Write `$WORK/intel/brief.json`**: the `save_brief` body:
   ```json
   {"week_start": "<this Monday>", "summary": "<one or two sentences>", "changes_read": <number of changes read>,
    "items": [{"kind": "market|competitor|regulation|customer|technology", "title": "...", "why_it_matters": "...",
      "quote": "<exact words from the source>", "source_url": "https://...", "source_title": "...",
      "published_date": "YYYY-MM-DD or null", "verified_on": "<today>", "competitor_id": "<uuid, for a competitor item>"}],
    "opportunities": [{"kind": "blog_topic|lead_search", "title": "...", "rationale": "...",
      "service": "<one of the six services>", "audience": "<one of the four audiences>", "item_refs": [0]}]}
   ```
   - At most 5 items. Pick what changes a buyer's decision, not what is merely new.
   - A competitor item uses the competitor's page as `source_url` and quotes an added line.
   - Nothing older than 30 days before `week_start`. No item that was in an earlier brief.
   - Opportunities point to the items they come from (`item_refs`, 0-based). Use the exact service and audience names
     from `leads.md`. A lead search names an audience.
   - Nothing new: `"items": []`, `"opportunities": []` and a summary that says "nothing material".
4. **Check it.** First save the earlier items (Supabase: `select title, source_url, week_start from market_items
   where week_start > current_date - 120`) as a JSON list in `$WORK/intel/previous.json`. Then:
   ```bash
   source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/intel/brief.js check-brief --file "$WORK/intel/brief.json" --pages "$WORK/intel/pages" --previous "$WORK/intel/previous.json"
   ```
   It checks the item count, https and non-LinkedIn sources, real dates (verified on or after `week_start`, not in
   the future), quotes found on the fetched pages, numbers backed by quotes, facts not older than 30 days, no repeats,
   and that opportunities point to items and use the exact names. Fix every error and run it again.
5. **Save it** with `"action":"save_brief"` added to the same file. To redo this week's brief, add `"replace": true`
   (refused once the owner acted on an opportunity).
6. **Mark the changes reviewed**: `{"action":"mark_changes_reviewed","ids":[<every change id you read>],"note":"brief <week_start>"}`.
   If `changes` returned 100 rows, read it again after marking: more were waiting.

## 7. Opportunities the owner queued

The owner presses Queue or Dismiss on each opportunity in the dashboard. Read the queued ones with
`{"action":"queued_opportunities"}`.

- **`blog_topic`**: the next weekly planning (`planning.md`) adds it as one of the week's topics (it still has to pass
  the normal SERP and topic checks; if it fails them, say why in the run notes and leave it queued). After
  `save-topics`, send `{"action":"mark_opportunity_used","id":"<opportunity id>","used_ref":"topic <topic id>"}`.
- **`lead_search`**: the lead researcher (`leads.md`) uses its title, rationale, service and audience as the search
  brief for the next batch. After the batch is loaded, send `mark_opportunity_used` with
  `"used_ref":"lead batch <batch name>"`.

Only a queued opportunity can be marked used. Never queue or dismiss one yourself.

## 8. Monthly competitor review (the 1st of each month)

1. For each confirmed competitor, read its watched pages and the month's changes, and at most 2 other public sources.
2. Write `$WORK/intel/review.json`, the `save_review` body. `month` is the 1st of the current month:
   ```json
   {"month": "YYYY-MM-01", "data": {"summary": "<two or three sentences>", "competitors": [{"competitor_id": "<uuid>",
     "name": "...", "strengths": ["... [1]"], "weaknesses": ["... [2]"], "gaps_for_dhiti": ["... [1]"],
     "sources": [{"url": "https://...", "title": "...", "verified_on": "<today>", "quote": "<exact words>"}]}]}}
   ```
   Every strength, weakness and gap is one short sentence that cites its sources as `[n]` (1-based). A weakness
   can be something the competitor's own pages do not show; say "does not show" or "does not mention", not "lacks".
   A gap is a place where Dhiti can offer something the competitor does not show, using only facts from
   `quality-bar.md`.
3. Check, then save with `"action":"save_review"` added:
   ```bash
   source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/intel/brief.js check-review --file "$WORK/intel/review.json" --pages "$WORK/intel/pages"
   ```

## 9. Clean-up

Delete `$WORK/intel/pages` at the end of the run. The page copies are only for the quote checks.
