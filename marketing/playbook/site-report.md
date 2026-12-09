# Website & SEO report (Module 2)

Owner rules (3 Dec 2026). Load this file when a run handles website fix requests, or when asked about the site
report.

## 1. What collects the data (not the session)

The read-only GitHub Action `.github/workflows/site-report.yml` runs `marketing/engine/src/site/collect.js` every
Monday at 08:07 IST (weekly since 3 Dec 2026, owner: keep usage low; it reads 16 days of Google data, so the daily
charts stay complete) (`permissions: contents: read`). Deterministic scripts, no AI:

- **Crawl checks** (`src/site/crawl.js`): robots.txt, the sitemap, every sitemap page (status, response time,
  title, meta description, one h1, canonical, noindex, Open Graph, image alt, lang, text in the HTML), internal links
  and files (broken, redirects, chains), mixed content, duplicate titles and descriptions, a made-up address must
  return 404, and the domain variants (http, no www) must redirect to https://www.dhitiservices.com/. Each check has a
  stable key and severity (`CHECKS` in crawl.js, with the plain-English "what to do").
- **Uptime**: home, /services/, /contact/, /blog/.
- **PageSpeed Insights**: home plus the top 3 Search Console pages (or /services/, /contact/, /blog/), mobile and
  desktop.
- **Search Console and GA4** through a read-only service account (owner setup: `marketing/GOOGLE-ACCESS.md`).
- **Indexing** with the same read-only key: the sitemaps Search Console knows (`sitemaps_known`, `sitemap_submitted`,
  `sitemap_errors`, `sitemap_warnings`, `sitemap_downloaded_days_ago`) and Google's URL Inspection for every sitemap
  page that answered 200 (`index_inspected`, `index_indexed`, `index_not_indexed`; per page `url_indexed` 1/0,
  `url_coverage` with Google's own coverage words such as "Discovered - currently not indexed", and
  `url_last_crawl_days`). Stored as `gsc` rows on the run day. GA4 cannot show indexing; this is the source for it.

Results go to the `site` edge function: `site_runs`, `metrics_daily`, `site_issues`, and on Mondays `site_reports`.
Every number is MEASURED. A source that is not set up or failed is `not_connected` or `error` and the dashboard
shows it as UNAVAILABLE. Never fill a gap with an estimate, in the report, the dashboard or a reply to the owner.
An issue is marked fixed only by the collector, when the check passes again on the live site.
GA4 rows also include sessions by country (`country_sessions_7d`) and by channel (`channel_sessions_7d`) for the
same 7 days as the landing pages; the dashboard's Website page reads them from `metrics_daily`. These two reports
run last and on their own: if Google refuses one (quota, timeout), only its rows are missing, GA4 stays `ok` and its
detail ends with "sessions by country (reason) unavailable". The daily, landing-page and weekly numbers are kept.
Lead magnet downloads (`blog-writing.md` section 11) are `lead_magnet_downloads_7d` rows, one per PDF (dimension
`/resources/<slug>.pdf`), for the same 7 days: GA4's own `file_download` events (enhanced measurement, on by
default), so only a file path and a count are stored, never anything about the person. If Google refuses that report,
only these rows are missing and the GA4 detail says "lead magnet downloads unavailable". The post pages also push a
`lead_magnet_download` event (post slug and link placement only) to GTM, for a GA4 key event if the owner wants one.

**Leads per blog** (owner step 9, Dec 2026: "visits, downloads, leads" per blog in the weekly digest):

| Link | utm_source | utm_medium | utm_campaign | Where it is set |
|---|---|---|---|---|
| Contact/CTA links on a post (header "Let's talk", the CTA button, the footer link) | `blog` | `cta` | post slug | `scripts/build-site.mjs`, on post pages only |
| The link back to the post inside its lead magnet PDF | `blog` | `pdf` | post slug | `scripts/lead-magnet.mjs` (the printed address stays clean) |
| The blog link in a LinkedIn first comment | `linkedin` | `social` | post slug | the `linkedin` function (`LINKEDIN.md` 5.4) |
| Dhiti links in a reel's caption (the YouTube Shorts description) | `youtube` | `video` | post slug | `cli.js make-video` |

One helper builds them all: `scripts/utm.mjs` (the engine keeps a byte-for-byte copy in `engine/src/utm.js`; a test
fails if they differ). The blog never uses `utm_medium=organic`: GA4 files that under Organic Search. Article,
navigation and related-post links never carry tags, and every canonical address stays clean, so search engines see one
address per page. A tagged contact link does start a new GA4 session with source `blog`; that is expected. Site
`check-blog` and the engine's `check-blog` warn when a contact link typed into a post has no tags; `verify-site.mjs`
fails a build whose post pages have an untagged contact link, or tags on any other internal link.

How a lead is attributed: `public/site.js` keeps the first page of a visit that names a source (a `/blog/<slug>/` page,
or `utm_*` tags) in `sessionStorage` for that tab only: the blog slug and the four `utm_*` values, nothing else, no
cookie, no identifier, cleared when the tab closes (the privacy notice says so). When Web3Forms confirms an enquiry,
the email carries the same fields, and the site adds one row to `public.lead_sources` (migration
`v6_6_leads_per_blog.sql`): the form (business enquiry or training application), the slug, the `utm_*` values and
the day. Never a name, email, phone, company, message, IP address or time of day. The website may only INSERT those
columns (publishable key, RLS); nobody reads the rows through the API. `blog_numbers(start, end)` turns them into
counts for the team only (`is_team()`), and `digest_numbers()` carries them as `blogs`:
`{rows: [{slug, visits, downloads, leads}], leads_without_blog}`. Visits are `landing_sessions_7d` for
`/blog/<slug>/` (GA4's top 25 landing pages), downloads `lead_magnet_downloads_7d`, both only for a Monday-to-Sunday
week whose 7-day rows end on its Sunday; leads count business enquiries only. A value that is not available is null
and shown as "—", never 0 and never estimated. The counts are what browsers report (anyone can send a row), so read
them as indicative, never as a precise funnel. Never copy enquiry details (names, emails, messages) into Studio,
git, logs, tests or the digest.

**Live panel**: the Website page also shows "Live now" (visitors in the last 30 minutes) and "Today so far", read
straight from GA4 by the `site-live` edge function every minute while the page is open (owner setup: section D of
`marketing/GOOGLE-ACCESS.md`). It is MEASURED or UNAVAILABLE with the reason, never estimated, and nothing is stored.

The weekly planning run reads the 7-day Search Console rows (`query_*_7d` and `page_*_7d`, newest day) through the
engine's read-only `search_metrics` action and turns them into topic candidates and updates of live posts
(`planning.md` section 0, `node src/cli.js search-insights`). It never writes to these tables.

Run it locally (no Supabase write): `cd marketing/engine && node src/site/collect.js --dry-run --base <url>`
(`--report` builds the weekly report, `--out body.json` saves the ingest body).

## 2. Fix requests (the only website changes a session may make, and only as a pull request)

The owner can press "Ask for a fix" on an issue (status `fix_requested`). Once per session, after section R of
`PLAYBOOK.md`:

1. List them with the session token:
   ```bash
   source ~/dhiti-work/env.sh && PK=sb_publishable_eggopcLFltAS1Q3nTmGecQ_dUMTCIhR && curl -sS --max-time 30 -X POST https://yexxrcgxhwsopssfyylo.supabase.co/functions/v1/site -H 'content-type: application/json' -H "apikey: $PK" -H "Authorization: Bearer $PK" -H "x-engine-token: $ENGINE_TOKEN" -d '{"action":"fix_requests"}' > "$WORK/fix-requests.json" && jq '[.issues[] | {id, check_key, url, severity, detail, owner_note, fix_pr_url}]' "$WORK/fix-requests.json"
   ```
   Skip an issue that already has a `fix_pr_url` (its PR is waiting for the owner).
2. For each remaining issue, make the fix on a **new branch from `origin/main`**, in a separate clone so the
   session's own checkout stays untouched. Never push to `main`, never merge, never force-push.
   ```bash
   source ~/dhiti-work/env.sh && rm -rf ~/dhiti-work/site-fix && git clone -q https://github.com/dhitiservices/DhitiServices ~/dhiti-work/site-fix && cd ~/dhiti-work/site-fix && git switch -c "site-fix/<check_key>-<first 8 chars of the issue id>" origin/main
   ```
   Most fixes are in `scripts/build-site.mjs` (marketing pages, navigation, sitemap, 404), `scripts/build-blog.mjs`
   (blog templates, robots.txt, RSS), `scripts/site-content.mjs` (service copy) or `content/blog/*.md` (an
   article's title or description). Change only what the issue needs. Copy changes follow `quality-bar.md` and
   `voice.md`; a title or description change keeps the page's meaning and its URL. If the fix needs an owner
   decision (wording, removing a page, hosting settings such as Render redirects), do not guess: leave it and
   say so in the run notes.
3. Build and test, then confirm the issue is gone on the built site:
   ```bash
   source ~/dhiti-work/env.sh && cd ~/dhiti-work/site-fix && npm ci --no-audit --no-fund && npm run build && npm run test:blog && (python3 -m http.server 4173 -d dist >/dev/null 2>&1 & echo $! > "$WORK/http.pid") && sleep 1 && (cd marketing/engine && node src/site/collect.js --dry-run --base http://127.0.0.1:4173 --out "$WORK/fix-check.json") ; kill "$(cat "$WORK/http.pid")"; jq '[.issues[] | select(.check_key == "<check_key>")]' "$WORK/fix-check.json"
   ```
   The issue (same check key and URL) must no longer be listed, and no new issue may appear. Domain and https
   checks only run against the live site, so they cannot be confirmed locally; say so in the PR.
4. Commit, push the branch and open a pull request for the owner:
   ```bash
   source ~/dhiti-work/env.sh && cd ~/dhiti-work/site-fix && git add -A -- scripts content src public && git -c user.name="Dhiti Marketing Bot" -c user.email="marketing-bot@dhitiservices.com" commit -m "Site fix: <check_key> on <path>" && git push -u origin HEAD && gh pr create --base main --title "Site fix: <check_key> on <path>" --body "<issue detail; what changed; build and test:blog passed; local crawl no longer reports it>"
   ```
5. Record the PR on the issue (the PR URL printed by `gh pr create`):
   ```bash
   source ~/dhiti-work/env.sh && PK=sb_publishable_eggopcLFltAS1Q3nTmGecQ_dUMTCIhR && curl -sS --max-time 30 -X POST https://yexxrcgxhwsopssfyylo.supabase.co/functions/v1/site -H 'content-type: application/json' -H "apikey: $PK" -H "Authorization: Bearer $PK" -H "x-engine-token: $ENGINE_TOKEN" -d '{"action":"set_fix_pr","id":"<issue id>","pr_url":"<https://github.com/dhitiservices/DhitiServices/pull/N>"}'
   ```
6. The owner reviews and merges the PR. Render deploys `main`. The next Monday collector run (or one started by hand) checks the live site
   and marks the issue fixed when the check passes; the session never marks an issue fixed.

One issue per branch and PR. Delete `~/dhiti-work/site-fix` at the end of the run.
