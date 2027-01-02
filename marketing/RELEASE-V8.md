# Studio V8 release

Each numbered step needs the owner's yes for that step. Nothing here switches on a schedule, the publisher, LinkedIn or
email, and no step changes, moves or withdraws an old post.

## Done

| What | Evidence |
| --- | --- |
| Website article fixes, 2 Jan 2027 | `main` moved from `27d5250` to `fc40fc9`, one commit, 35 article files. All 50 pages of the sitemap, `sitemap.xml` and `robots.txt` were byte for byte the reviewed build. Undo: `git revert fc40fc9` |
| Cost article, example sums, 2 Jan 2027 | `main` at `c03777b`, one file. Live page shows $1,200, $6,225 and $2,325; all 50 pages, sitemap and robots are the reviewed build. Undo: `git revert c03777b` |
| January goal | `settings.data.search_goal` (month, impressions, clicks; the values stay in the database). Only this key was added. Undo: `update settings set data = data - 'search_goal' where id = 1;` |

## The order

| # | Step | Needs | Undo |
| --- | --- | --- | --- |
| 1 | Private preview: `npm run release -- --preview`, upload `release/` to the preview site (team sign-in only) | nothing | Publish its previous deploy |
| 2 | Owner's smoke test on the preview (below) | 1 | – |
| 3 | Merge `studio-v8` into `main` with a merge commit. Render rebuilds the website; its pages do not change | 2 | `git revert -m 1 <merge>` |
| 4 | Database: `v8_0_channels_growth_followups.sql` (below) | 3 | The rollback lines at the end of that file |
| 5 | Engine function 2.12.0, from `main` | 4 | Deploy `marketing/supabase/functions/engine` of `fc40fc9` (version 2.11.0, the code that is live today) |
| 6 | Dashboard: in a fresh checkout of `main`, `npm ci && npm run release`, upload `release/` to `dhiti-studio` | 4 | Netlify, Deploys, `6b16c9db` (7 Dec), "Publish deploy" |
| 7 | Smoke test again on the real address | 6 | – |

Later and separately: decide the late approved posts, then the site report, then the publisher, then the writing run
(`STUDIO-V8.md`, section 5).

Every state in between works. The new dashboard without the database part says "not switched on yet" for channel posts,
tests and follow-ups. The old dashboard ignores the new tables. The old engine still serves the new dashboard.

## Upload the release folder, never the source folder

`npm run release` stops unless the checkout is clean and is the newest `main`, builds, checks that every live article is
in the build and that no demo or secret key is, and writes `release/` with `netlify.toml` (security headers, no-index,
page fallback) set to "do not build". After the upload the deploy summary must say 2 redirect rules and 3 header rules.
If it does not, publish the previous deploy.

```bash
cd marketing/dashboard/release && npx netlify deploy --prod --no-build --dir . --site <site id>
```

The command was checked against the Netlify tool's own options, not run: uploading is the step that needs a yes.

## The database step, exactly

**Adds:** 4 empty tables (`channel_posts`, `channel_post_events`, `growth_tests`, `lead_followups`), 3 indexes beside
their primary keys, 1 trigger on `channel_posts`, 4 read policies (team only) and 8 functions.

**Changes to what exists:** none. No existing table, column, row, policy, grant, function, trigger or scheduled job. It
deletes nothing.

**Impact:** `lead_followups` points to `companies`, so writing to `companies` waits for a moment while it is created. No
downtime. Nothing calls `channel_post_claim` or `channel_post_result`, so nothing can post by itself. Signed-in team
members read the tables and change them only through the functions; visitors have no access. Deleting a lead also deletes
its follow-up.

**Backup:** the project is on the free plan, which has no automatic backups. Run `supabase/tests/fingerprint.sql` (read
only, hashes and counts) just before and just after: the two results must be identical. If they are not, run the rollback
and look at the difference. Keep the result out of this public repository.

**Rollback:** the last three statements of the migration file. They remove only these 4 tables and 8 functions, with
what was saved in them. Tested locally: after one run, a second run and the rollback, everything that existed before is
identical (`bash marketing/supabase/tests/run.sh`).

## Smoke test, signed in

It uses the real database, so press only what is listed. Nothing here saves, publishes or sends.

1. Open the preview and sign in with the password or the 6-digit code, not with the link in the email (it may open the live site). Today opens.
2. Today: at most three actions; the paused jobs say "Nothing since … Dec 2026", not "working".
3. Growth: a note that the last data is weeks old, missing and not zero. The January goal shows both targets and "No data".
4. Growth: switch the table between Searches, Pages and Visits, and filter. Do not press "Start this test".
5. Content, Live: search "BSP" and open the article. It shows its numbers with dates, its path and a Channels part.
6. Content: a post marked "Past its date": press "Give it a new date", then Esc. Nothing changes. Do not press "Take it back".
7. Review: open a waiting post, if there is one, and read it. Do not approve it or send it back.
8. Calendar: one month back and forward again; click a live post.
9. Leads: open one lead. If a Follow-up card is there: "Add a next step", then Cancel.
10. More tools: Website checks, Reports, Research, Market and Automations each say "Not running now" with the last date. "Live visitors" may fail on a preview address, which that service does not accept.
11. Settings, History: the last runs are from early December. Do not save.
12. Steps 2, 3 and 5 on a phone; reload the page while an article is open. Then sign out.

**Passed** when every page opens, nothing says 0 where data is missing, and no paused job looks active. **Failed** when a
page does not open, sign-in loops, or a post or setting changed without a press: stop, undo the last step and note the page.
