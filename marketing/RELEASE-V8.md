# Studio V8 release

Each numbered step needs the owner's yes for that step. Nothing here switches on a schedule, the publisher, LinkedIn or
email, and no step changes, moves or withdraws an old post.

## Done

| What | Evidence |
| --- | --- |
| Website article fixes, 2 Jan 2027 | `main` moved from `27d5250` to `fc40fc9`, one commit, 35 article files. All 50 pages of the sitemap, `sitemap.xml` and `robots.txt` were byte for byte the reviewed build. Undo: `git revert fc40fc9` |
| Cost article, example sums, 2 Jan 2027 | `main` at `c03777b`, one file. Live page shows $1,200, $6,225 and $2,325; all 50 pages, sitemap and robots are the reviewed build. Undo: `git revert c03777b` |
| Dashboard, without the database part, 2 Jan 2027 | `main` at `061406e` (3 commits, only `marketing/dashboard`, the content map and the January plan). Netlify `dhiti-studio`, deploy `6b38f7f65223d0555e9915c9`, 2 redirect and 3 header rules, team sign-in still needed for every deploy. The 52 website addresses and every row of the database were the same before and after. Undo: Netlify, Deploys, `6b16c9dbf5906e0072832d5c` (7 Dec), "Publish deploy" |
| Dashboard, second update, 2 Jan 2027 | `main` moved from `061406e` to `562eb22`, 13 files, all in `marketing/dashboard`. Netlify `dhiti-studio`, deploy `6b39044d0fc6801bd378d551`, READY 14:06 UTC, `index.html` of the package `0fc28eb0bfdc`, 2 redirect and 3 header rules, no functions, team sign-in still needed for every deploy. The 52 website addresses, and the write counters of every database table, were the same before and after; no workflow started. Undo: Netlify, Deploys, `6b38f7f65223d0555e9915c9`, "Publish deploy" |
| January goal | `settings.data.search_goal` (month, impressions, clicks; the values stay in the database). Only this key was added. Undo: `update settings set data = data - 'search_goal' where id = 1;` |

## The order: dashboard first, database later

The first part changes no database at all, so it needs no backup and its undo is one click. The second part waits until
a real backup exists.

| # | Step | Needs | Undo |
| --- | --- | --- | --- |
| 1 to 3 | **Done:** the dashboard, from the narrow branch `studio-v8-dashboard` | – | See above |
| 4 | **Done, by the owner, 2 Jan 2027:** the main screens were opened on the real address, signed in, nothing saved. Channel posts are off, as meant | 3 | – |
| 4b | **Done, 2 Jan 2027:** the second small dashboard update, from branch `studio-v8-dashboard-2` (in the table above) | 4 | See above |
| 4c | **Done, by the owner, 2 Jan 2027:** seen live, signed in, after a refresh: Today "1 more", the historical scorecard on Reports, January "1 went live, 2 updated, 14 planned", the cost article first live 29 Dec and updated 2 Jan. (17 planned in the tests was sample data.) | 4b | – |
| 4d | Two small dashboard fixes wait on `studio-v8`, not urgent: an update made by hand is not hidden by a later Studio update, and a waiting "Publish now" says that the publisher is not running. They go out with step 7 | – | – |
| 5 | Backup of the database, by the owner, one command that also proves it (below) | – | – |
| 6 | Database: `v8_0_channels_growth_followups.sql`, in one transaction (below) | 4, 5 | `supabase/tests/soft-off.sql` (deletes nothing), or the full rollback |
| 7 | Merge `studio-v8` into `main` (database file and engine; the website does not change), then engine function 2.12.0 and the dashboard from `main` | 6 | Deploy `marketing/supabase/functions/engine` of `fc40fc9` (version 2.11.0, the code that is live today) |
| 8 | Smoke test again; the three parts now open | 7 | – |

The dashboard can stay as it is for as long as wanted. There is no Netlify preview: the upload available here always
publishes the site it goes to and starts a Netlify build, and a draft deploy needs a Netlify token that is not here.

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

The command was checked against the Netlify tool's own options, not run: uploading is the step that needs a yes, and it
needs the owner's Netlify sign-in.

## The database step, exactly

**Adds:** 4 empty tables (`channel_posts`, `channel_post_events`, `growth_tests`, `lead_followups`), 3 indexes beside
their primary keys, 1 trigger on `channel_posts`, 4 read policies (team only) and 8 functions.

**Changes to what exists:** none. No existing table, column, row, policy, grant, function, trigger or scheduled job. It
deletes nothing.

**Impact:** `lead_followups` points to `companies`, so writing to `companies` waits for a moment while it is created. No
downtime. Nothing calls `channel_post_claim` or `channel_post_result`, so nothing can post by itself. Signed-in team
members read the tables and change them only through the functions; visitors have no access. Deleting a lead also deletes
its follow-up.

**Backup:** none exists today, and none can be made from a Claude session: the free plan has no automatic backups, a full
copy needs the database password, and lead and contact rows must not pass through a chat. So the owner makes it, on the
owner's own computer. It is a backup only if it can be restored, so the script proves that itself.

- **Windows:** `supabase/WINDOWS-BACKUP.md`, step by step. Double click `owner-backup.cmd`.
- **Mac or Linux:** PostgreSQL 17 with its server (Mac: postgresapp.com) and the Supabase certificate, then:

```bash
bash marketing/supabase/owner-backup.sh
```

Both read the database, restore the copy into a throwaway database on the same computer, compare every table, rule, right
and function with the original, and lock one file (AES-256). Good is: 38 tables the same in the restored copy. If anything
differs they say which part, keep nothing, and the database step must wait. Only the "ok" or "STOPPED" lines are needed in
the chat. What the file holds and does not hold, a later check, and a real restore: `WINDOWS-BACKUP.md`. To open it by hand:

```bash
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -in <file>.dump.enc -out dhiti.dump
```

Faults of the first version, found and fixed on 2 Jan 2027: a good copy was refused when a table had decimal numbers; the
server was not proved before the password was sent; and a backup made after the v8_0 step would not have compared its four
new tables. An independent review passed the first backup; its eight notes are fixed. Tested on made-up data on Linux
(`tests/owner-backup-test.sh`, `tests/owner-backup-windows-test.py`), not on a real Mac or Windows computer, and not
against the live database.

**Apply:** the whole file in one transaction. If any line fails, nothing of it stays. Run `supabase/tests/fingerprint.sql`
(read only, hashes and counts) just before and just after: the two results must be identical. Keep them out of this
public repository.

**Soft way back, first choice:** `supabase/tests/soft-off.sql` and the old dashboard. It switches the new parts off and
deletes nothing; `soft-on.sql` switches them on again.

**Full rollback:** the last three statements of the migration file. They remove only these 4 tables and 8 functions, with
what was saved in them. Tested locally: after one run, a second run and the rollback, everything that existed before is
identical (`bash marketing/supabase/tests/run.sh`).

**What no way back undoes:** each saved follow-up also adds one line to that lead's history (`lead_activity`), as every
lead action does. Those lines stay. Anything else saved after the backup is not in the backup, so restoring it is the
last resort, into a new project, never over the live one.

**Rehearsed** on made-up data (`bash marketing/supabase/tests/restore-drill.sh`): a dump restored into a new database is
identical to before the step; a run that fails at its last line leaves nothing; the soft way back keeps the saved rows.
The same has not been done with the live data.

## Smoke test, signed in

The review copy has made-up data and saves nothing, so there every button may be pressed. The real address uses the real
database: press only what is listed. Nothing in the list saves, publishes or sends.

1. Sign in with the password or the 6-digit code. Today opens. In the review copy: sign out under Settings, then use the address and code in its top bar.
2. Today: at most three actions; the paused jobs say "Nothing since … Dec 2026", not "working".
3. Growth: a note that the last data is weeks old, missing and not zero. The January goal shows both targets and "No data".
4. Growth: switch the table between Searches, Pages and Visits, and filter. Do not press "Start this test".
5. Content, Live: search "BSP" and open the article. It shows its numbers with dates, its path and a Channels part.
6. Content: a post marked "Past its date": press "Give it a new date", then Esc. Nothing changes. Do not press "Take it back".
7. Review: open a waiting post, if there is one, and read it. Do not approve it or send it back.
8. Calendar: one month back and forward again; click a live post.
9. Leads: open one lead. If a Follow-up card is there: "Add a next step", then Cancel.
10. More tools: Website checks, Reports, Research, Market and Automations each say "Not running now" with the last date. "Live visitors" does not work in the review copy.
11. Settings, History: the last runs are from early December. Do not save.
12. Steps 2, 3 and 5 on a phone; reload the page while an article is open. Then sign out.

**Passed** when every page opens, nothing says 0 where data is missing, and no paused job looks active. **Failed** when a
page does not open, sign-in loops, or a post or setting changed without a press: stop, undo the last step and note the page.
