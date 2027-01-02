# Studio v8: what changed, why, and how to switch it on

Owner brief of 2 Jan 2027. Working branch `studio-v8`; website content alone on `website-fixes-jan` (already merged into
`studio-v8`). Nothing in this file is live until the owner approves the step in section 5. This repository is public: no
analytics, lead or client figures are written here.

## 1. Every feature: keep, improve, add, or hide

Evidence = what the database, the code and the live site showed on 2 Jan 2027.

| Feature | Decision | Evidence and reason | What it depends on |
| --- | --- | --- | --- |
| Today | **Improve** (rewritten) | It said "You're done" while approved posts were weeks late and every job had stopped | `lib/studio.js` |
| Review | **Keep** | The one place for yes or no; exact-text approval works. Decoration removed | `content_items` |
| Content list and post page | **Add** | One post was spread over Research, Calendar, Review and Live; posts published outside Studio were missing | article index, `content-map.json` |
| Calendar | **Improve** (rewritten) | Showed one week of planned topics only; now a month with history, live posts and channel posts | `lib/studio.js` |
| Growth | **Add** | Page and search-phrase data stood deep in Website, and indexing data was collected and shown nowhere | `metrics_daily` |
| Weekly brief and three tests | **Add** | Reports described the past and asked for nothing | `growth_tests` (v8.0) |
| Channel posts | **Add** | A live article had no path to LinkedIn, newsletter, carousel or Instagram | `channel_posts` (v8.0), engine `save_channel_pack` |
| January search goal | **Add** | The owner's monthly target had no place. Shows month to date, last full day, a like-for-like week, the gap and the click rate the two targets imply. Missing days are missing, not zero | `settings.search_goal` |
| Editorial plan and coverage | **Add** | Live posts were uneven: some kinds of work had 8 posts, marketing operations had none | `editorial/YYYY-MM.json`, `content-map.json` |
| Next-job check and measured usage | **Add** | A run could start with nothing to do, and its use was never recorded | engine `next-job`, `session-usage` |
| Leads | **Keep** | Works; sourced companies with reasons | `companies` |
| Lead follow-ups | **Add** | No lead had a next step, an owner or a date | `lead_followups` (v8.0) |
| Settings | **Keep** | Rules, security, run history | `settings`, `runs` |
| Website checks | **Hide** in More tools | Useful for the builder, too long for daily use; its findings now reach Growth | `site_issues` |
| Reports | **Hide** in More tools | Few reports; Growth answers the same question live | `digests`, `site_reports` |
| Guides & lessons | **Hide** in More tools | No lessons yet; its badge still shows when something waits | `lessons` |
| Research, Market | **Hide** in More tools | Input for the weekly run, not for the owner; rarely updated | `research_briefs`, `market_*` |
| AI Team, now "Automations" | **Hide** in More tools | Agent faces and activity did not help a decision; run status is on Today | `runs` |
| Library | **Hide** in More tools | Empty | `library` |
| Live files | **Hide** in More tools | Content shows the live posts; this page still holds the files | storage |
| To post | **Hide** in More tools | Old format packs (formats are paused); channel posts replace it | `social_posts` |
| Floating shapes, the serif font of the titles, agent faces in the sidebar | **Retire** | Decoration only. Code is in git history | none |
| LinkedIn auto-posting | **Keep off** | Never connected, its job is paused. Posting stays by hand | cron `linkedin-publish-due` |
| Storage sweep | **Keep off** | Paused on 14 Dec | cron `engine-storage-sweep` |
| Retention jobs (leads, metrics) | **Keep, untouched** | They run and must run (DPDP Act, GDPR) | crons 3 and 4 |

Every old feature, one by one, with what came back and what was retired: `FEATURE-LEDGER-V8.md`.

No row, file or page was deleted from the data. Every hidden page still opens at its old address.

## 2. One path for every post

Idea, research, draft with sources, quality review, preview, approval, schedule, publish, verify, measure, improve. The
post page shows where it stands and the evidence for each step. A step with no record says "not recorded".

## 3. Safety rules built in

- A yes is tied to the fingerprint of the exact text on screen. Changed text needs a new yes.
- An approved update written from an older version can't get a new date. It can only be taken back. The publisher refuses it too.
- One active post per article and channel. Marking as posted needs a link and works once.
- A failed post is tried at most three times, with the same job key, so a lost answer can't post twice. (No automatic poster exists yet; this is the database rule one would have to follow.)
- Missing data is shown as missing, with the date of the last data. Search and visits are never added together. A change on a small base is shown as a number, not a percentage.
- Each database action is kept in a history table.

- Review can't approve an update written from an older version, or a post that is already live.
- Every screen says when a job last ran and what its rule is. Nothing promises a date while the job is not running.

### The editorial plan

`editorial/2027-01.json` holds 11 posts from 8 January to 12 February (two a week, Monday and Friday) and 10 channel
campaigns. A test keeps it honest: all eight kinds of work are in it, never the same one twice in a row, at most a third
about hotels, no search phrase a live post already has, at least two sources each, and a story about a person needs that
person's written consent first. Sources are candidates: the writer opens each one. The plan shows in Content (Ideas) and
in Calendar as "Idea". The handover article in two campaigns is the approved late post, so it is not planned twice.
A second reader checked every row: no live phrase is
repeated, and wrong or weak facts were corrected in `check_first`. One topic (duplicate hotel records) needs the owner's yes
first, so `next-job` passes over it. Graphics, carousels and videos are marked paused. Sales support and marketing operations rest on the owner's decision; no service page names them yet.

## 4. Two-day checklist

- [x] Audit: live data, workflows, scheduled jobs, branches, articles, live site
- [x] Branch from the newest `main` (has the 1 Jan Visa correction); `dashboard-v7` is fully in `main`; PR 24 is replaced by a later commit on `main`
- [x] Navigation, Today, Content, Calendar, Growth, channel posts, follow-ups
- [x] Migration `v8_0` with synthetic workflow test on a local database
- [x] Engine: pack check and save, reconcile (read only)
- [x] Website: service links, inbound links, dated wording, search titles, escalation table
- [x] Unit tests, browser journeys, contrast, builds, blog and site checks, one real read-only check of the live site
- [x] Independent review: 15 findings fixed; old screens now say what is not running
- [x] Second check of the old screens: 12 findings fixed; no button promises a time any more, and Today, Settings, Review and Content read one publisher rule
- [x] January goal, editorial plan, coverage, next-job check, measured usage
- [x] One small real run: next-job and reconcile on live data (read only), one channel pack written and checked, usage measured. Nothing saved or posted
- [x] Website fixes live and checked; January goal set; independent release check, its findings fixed; release command, before/after database check and smoke test
- [ ] Owner decisions in section 5

## 5. Switch-on order (each step needs the owner's yes)

`RELEASE-V8.md` has the exact steps, the database change, the undo and the signed-in smoke test.

| # | Step | How | Undo |
| --- | --- | --- | --- |
| 1 | Website content | **Live since 2 Jan 2027** (`fc40fc9`) | `git revert fc40fc9` |
| 2 | January goal | **Set 2 Jan 2027** | Remove `search_goal` from settings |
| 3 | Studio V8: review copy, code, dashboard; then backup, database, engine | `RELEASE-V8.md`, steps 1 to 8 | There, step by step |
| 4 | Late approved posts | Decide each one in Studio before step 6 | They stay as they are until then |
| 5 | Site report | GitHub, Actions, "Site report": enable, then run once by hand with `days` = 45, so December and January have no gap | Disable it |
| 6 | Publisher | Enable "Marketing publish" only after step 4 | Disable it |
| 7 | Weekly writing run | Turn on the Monday and Thursday scheduled task | Turn it off |

The dashboard works before the database and engine steps: those parts say "not switched on yet".

## 6. Checks

```bash
cd marketing/engine && node --test test/*.test.mjs
```

```bash
cd marketing/dashboard && npm test && npm run check:contrast && npm run build:demo
```

```bash
cd marketing/dashboard && (npx vite preview --outDir dist-demo --port 4801 --host 127.0.0.1 &) && sleep 2 && node scripts/journey.cjs
```

```bash
bash marketing/supabase/tests/run.sh
```

```bash
npm run build:preview && npm run test:blog
```

## 7. Known gaps

- Search and visit data stops in early December, because the site report is paused. Growth says how old it is. The report normally looks back 16 days; `days` (up to 90) fills the gap once.
- The DGCA refund article cites press reports of the February 2026 rules, with names and dates. The rule text itself was not found online to cite directly.
- 28 of 38 articles have no downloadable checklist; 4 PDFs are served in the plain design.
- `corporate-hotel-rate-loading` and `hotel-rate-audit-price-assurance` are close in topic. Keep their search phrases apart.
- No search volumes: Studio has no keyword tool, so the plan says "not known". Topic gaps after this plan: supplier statement reconciliation outside BSP, a booking quality scorecard, and service pages for sales support and marketing operations.
- `dhitiservices.com` without www: the owner checked in a browser that it goes to `https://www.dhitiservices.com/` (2 Jan 2027). The test machine cannot reach it, so its health check lists that address as not answering.
