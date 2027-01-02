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
| Growth | **Add** | Page, search-phrase and indexing data was collected every day and shown nowhere | `metrics_daily` |
| Weekly brief and three tests | **Add** | Reports described the past and asked for nothing | `growth_tests` (v8.0) |
| Channel posts | **Add** | A live article had no path to LinkedIn, newsletter, carousel or Instagram | `channel_posts` (v8.0), engine `save_channel_pack` |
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
| Floating shapes, unused serif font, agent faces in the sidebar | **Retire** | Decoration only. Code is in git history | none |
| LinkedIn auto-posting | **Keep off** | Never connected, its job is paused. Posting stays by hand | cron `linkedin-publish-due` |
| Storage sweep | **Keep off** | Paused on 14 Dec | cron `engine-storage-sweep` |
| Retention jobs (leads, metrics) | **Keep, untouched** | They run and must run (DPDP Act, GDPR) | crons 3 and 4 |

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

## 4. Two-day checklist

- [x] Audit: live data, workflows, scheduled jobs, branches, articles, live site
- [x] Branch from the newest `main` (has the 1 Jan Visa correction); `dashboard-v7` is fully in `main`; PR 24 is replaced by a later commit on `main`
- [x] Navigation, Today, Content, Calendar, Growth, channel posts, follow-ups
- [x] Migration `v8_0` with synthetic workflow test on a local database
- [x] Engine: pack check and save, reconcile (read only)
- [x] Website: service links, inbound links, dated wording, search titles, escalation table
- [x] Unit tests, browser journeys, contrast, builds, blog and site checks, one real read-only check of the live site
- [ ] Owner decisions in section 5

## 5. Switch-on order (each step needs the owner's yes)

| # | Step | How | Undo |
| --- | --- | --- | --- |
| 1 | Website content | Merge `website-fixes-jan` into `main` (Render deploys) | Revert the merge commit |
| 2 | Studio code | Merge `studio-v8` into `main` | Revert the merge commit |
| 3 | Database part | Apply `supabase/migrations/v8_0_channels_growth_followups.sql` | Rollback lines at the end of that file |
| 4 | Engine | Deploy the `engine` function (adds `save_channel_pack`) | Deploy the previous version |
| 5 | Dashboard | Build from `main`, so the article list matches the live site, then upload to Netlify | Netlify: publish the previous deploy |
| 6 | Late approved posts | Decide each one in Studio before step 7 | They stay as they are until then |
| 7 | Site report | GitHub, Actions, "Site report": enable, run once by hand | Disable it |
| 8 | Publisher | Enable "Marketing publish" only after step 6 | Disable it |
| 9 | Weekly writing run | Turn on the Monday and Thursday scheduled task | Turn it off |

The dashboard works before steps 3 and 4: those parts say "not switched on yet".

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

- Search and visit data stops in early December, because the site report is paused. Growth says how old it is.
- The DGCA refund article cites press reports of the February 2026 rules, with names and dates. The rule text itself was not found online to cite directly.
- 28 of 38 articles have no downloadable checklist; 4 PDFs are served in the plain design.
- `corporate-hotel-rate-loading` and `hotel-rate-audit-price-assurance` are close in topic. Keep their search phrases apart.
- Topic gaps to fill next, beyond hotels: tour operator and DMC operations, OTA content mapping, supplier statement reconciliation outside BSP, a booking quality scorecard, RFP support for TMC sales teams.
- `dhitiservices.com` without www could not be resolved from the test machine, so its redirect was not checked there.
