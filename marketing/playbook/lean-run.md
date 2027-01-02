# Lean run: one job per session, the 10/10 standard at the lowest cost (owner, 9 Dec 2026)

Read this before any run on a plan with tighter usage limits. The quality rules do not change: every post still passes
the claims ledger, the independent fact-check and the fresh 10/10 review. What changes is who does each step and how
much each step reads.

## 0. Start and end of every session (2 Jan 2027)

1. `node src/cli.js next-job` first. It is plain code, no model: it answers **skip** (stop here, read nothing else) or
   **one** job, its target, and the only playbook sections to read. Order: a post the owner sent back, a channel post
   sent back, a live post without channel posts, the next post in `editorial/YYYY-MM.json`, a new plan.
2. It skips when 3 posts already wait for the owner, when 2 new posts were written in the last 7 days, or when the next
   planned post is more than 10 days away. Do not work around a skip.
3. Do that one job within the limits it prints: 3 review rounds, 2 sub-agents, each source fetched once.
4. Finish with `node src/cli.js session-usage --since <start time> > usage.json` and
   `run finish --id <id> --status succeeded --usage usage.json`. Settings, History then shows the real tokens, helpers
   and minutes. If the transcript can't be read it says "not recorded". Never fill in an estimate.

Works on any plan: nothing here needs a special model, parallel agents or a session that stays open. Website checks,
sums, search titles, dates and duplicates are all checked by code, not by the model.

## 1. What a run costs (measured on 9 Dec 2026)

Multi-agent workflows that gave every step its own sub-agent cost about 1.2 million sub-agent tokens per new post
(3 posts: 23 agents, 3.59 million) and about 1.3 million per live-post update (2 updates: 21 agents, 2.66 million).
Most of it went on writers and fact-checkers re-reading whole playbooks and re-fetching sources, and on extra rounds
caused by the fact-check failures listed in `blog-writing.md` section 1b.

One channel pack for four channels, from a live article, 2 Jan 2027: 3 model answers, about 3,600 tokens written, 84,000
read, 30 seconds, passed on the first check. A full new post in the lean way has not been measured yet.

## 2. Rules

1. **One job per session:** one new post, or one live-post update, or one site PR. Never several in parallel.
2. **The main session is the writer.** It researches, drafts, builds `claims.json` and makes every fix itself.
   Never start a sub-agent to change fewer than about 10 sentences.
3. **Only two kinds of sub-agent**, because the standard needs independent eyes:
   - the **fact-checker** (`blog-editing.md` step 4): reads the post, `claims.json`, `meta.json` and the sources
     already fetched in `$WORK/sources`; on a re-check it checks only rows whose `claim_hash` changed;
   - the **fresh reviewer** (`blog-editing.md` step 1): reads only the post, `meta.json`, `review.json` and
     `benchmark.json`.
4. **Pass on the first round.** Before the first review, the writer scores the draft against the 10 lines and the
   failure list in `blog-writing.md` section 1b, and fixes every line it would score below 10.
5. **Fetch each source once** with `fetch-source`; everyone reuses `$WORK/sources`.
6. **Cover last.** Choose the photo only after the review passes; shortlist 3 on free previews (zoom every area for
   text), buy only the chosen one (150 Magnific credits).
7. **Read only the sections the step needs:**

   | Step | Read |
   | --- | --- |
   | Plan | `planning.md` sections 0-4, `quality-bar.md` section 1 |
   | Write | `blog-writing.md` sections 1-11, `voice.md` |
   | Fact-check | `blog-editing.md` step 4 |
   | Review | `blog-editing.md` step 1 |
   | Cover | `stock-selection.md` section 4 |
   | Live-post update | `revisions.md` section 8 |

8. **Shell setup:** after `source ~/dhiti-work/env.sh`, export the run's own `WORK` again if the run uses a new
   folder; otherwise `check-blog` looks for sources in an older run's manifest.

## 3. Weekly rhythm

| Day | Job |
| --- | --- |
| Monday | When switched on, the site report runs by itself (08:07 IST); read the scorecard. The month's posts are already in `editorial/` |
| Monday and Thursday | One session, one job (`next-job`); 2 new posts a week, then the owner approves in Review |
| Any day | A travel news item that changes the reader's daily work may replace a planned topic (`planning.md` section 2) |
| After approval | When switched on, the publisher puts approved blogs live, checking every 30 minutes |

## 4. Channel pack: one article, four channels (Studio v8, 2 Jan 2027)

Once an article is live (not before: the links must open), the same session writes its channel pack from the article
alone. No new claims, no new numbers, no second research round.

| Part | Content |
| --- | --- |
| `linkedin` | `text` for the company page, `first_comment` (Studio adds the tagged link) |
| `newsletter` | One Groundwork issue, only when the article teaches a routine: `title`, `subtitle`, `intro`, `sections`, `closing` |
| `carousel` | `text`, `slides`, and `assets`: what each picture shows and where we get it |
| `instagram` | `caption` and `reel`: hook, shots with seconds, what to show, what to say, and what is needed |

0. Start with `node src/cli.js pack list`: posts the owner sent back, each with the note. Rewrite only those channels,
   following the note, and save them the same way. They return to "Ready for you".
1. Write `pack.json`, then `node src/cli.js pack check --file pack.json`. It refuses a number the article does not have,
   banned words, unknown picture sources and bad lengths.
2. `node src/cli.js pack save --file pack.json` puts it in Studio as "Ready for you". Saving the same pack again changes
   nothing. A posted or approved text is never overwritten.
3. The owner approves each channel on its own. Posting is done by hand: copy, post, paste the link. Nothing here posts.

Before any run after a pause, run `node src/cli.js reconcile`: it lists every approved post that is stale, already live or
past its date. Ask the owner about each one. Never publish them in bulk.
