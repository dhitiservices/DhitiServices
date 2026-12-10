# Lean run: one job per session, the 10/10 standard at the lowest cost (owner, 9 Dec 2026)

Read this before any run on a plan with tighter usage limits. The quality rules do not change: every post still passes
the claims ledger, the independent fact-check and the fresh 10/10 review. What changes is who does each step and how
much each step reads.

## 1. What a run costs (measured on 9 Dec 2026)

Multi-agent workflows that gave every step its own sub-agent cost about 1.2 million sub-agent tokens per new post
(3 posts: 23 agents, 3.59 million) and about 1.3 million per live-post update (2 updates: 21 agents, 2.66 million).
Most of it went on writers and fact-checkers re-reading whole playbooks and re-fetching sources, and on extra rounds
caused by the fact-check failures listed in `blog-writing.md` section 1b.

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
| Monday | Site report runs by itself (08:07 IST); read the scorecard, plan the week's 3 topics in one session |
| Tuesday to Friday | One session per post, then the owner approves in Review |
| Any day | A travel news item that changes the reader's daily work may replace a planned topic (`planning.md` section 2) |
| After approval | The publisher posts approved blogs by itself every 30 minutes |
