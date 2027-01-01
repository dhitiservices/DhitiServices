# Blog editing: the managing editor's pass

> **Posts dated from 1 January 2027: read [blog-formats.md](blog-formats.md) first. It replaces lines 2, 3, 4, 7, 8
> (keyword heading, FAQ) and 9 (cover, lead magnet) of the standard below, and the three model posts named next.**
> The engine's review sheet already has the new wording.

A draft never goes to `save-blog` straight from the writer. You now switch roles: you are the managing editor,
demanding, precise and fair. Every post goes out under Dhiti's name to sceptical operations leaders. Make the
draft as good as the best published posts (`hotel-rate-parity`, `corporate-client-collections`,
`agency-debit-memos`).

## Step 1: the 10/10 standard (owner rule, 7 Dec 2026)

Every blog is scored against the 10 lines of the standard by a **fresh reviewer**: a new sub-agent that did not write
the post. Every line must score **9 or 10**, and the average must be **at least 9.5**. Below that, the writer rewrites
(Step 2), the mechanical checks run again (Step 3), and a **new** reviewer scores the new text. At most **3 rounds**. If
round 3 still fails, drop the topic (`topic --status failed --error "10/10 standard: <lines below 9>"`), plan a
replacement from the next-best candidate (`planning.md`), and tell the owner in the run summary which lines failed and
why. `save-blog` refuses a post without a passing `review.json`, and the publisher stops one (`engine/src/standard.js`).

The 10 lines (the reviewer scores each 1 to 10 with a one-line reason):

1. **Topic.** A real, costly problem a travel company feels every week. Fits one Dhiti service. Has search demand. No
   existing post covers the same question. Meets the market rules (`planning.md` section 4).
2. **Opening (first 120 words).** The first sentence starts inside a specific scene with a person, a time or a place,
   and a number. Never a connector, stock opener or example label ("For instance", "For example", "Say",
   "Consider", "Imagine", "Picture this"), and never an opening pattern of the last 10 posts. A made-up scene is the
   reader's own ("Twenty minutes before your 9:30 meeting, ..."); never the word "illustrative". The reader feels "this
   happens to us" by sentence 3. One bold line states the core insight.
3. **Insight.** At least one idea most competing articles miss. The reviewer must state it in one sentence
   (`missed_insight`), or this line scores below 9.
4. **Practical value.** A method the reader can use tomorrow: numbered steps, a log or template with exact fields, an
   owner and a weekly routine.
5. **Evidence.** Every number, date and rule comes from a fetched primary or credible independent source (the claims
   ledger). At most 1 vendor or software-company page. The source is named in the sentence. Nothing invented.
6. **Voice.** Reads like a senior operations person, not AI: short paragraphs, varied sentences, concrete nouns, no
   banned phrases, and no opening, closing line or section title reused from the last 10 posts.
7. **Structure and length.** 1,200 to 1,500 words, 8 sections, skimmable (bold lead-ins, at most 2 tables, 1 callout).
   Legal or background material never comes before the practical part.
8. **SEO.** Primary keyword in the title, `seo_title`, first 100 words and one H2. A 40 to 60 word snippet answer. The
   `## Frequently asked questions` section with `### Question?` headings. 2 to 4 internal links with descriptive
   anchors. Title, `seo_title` and description lengths pass.
9. **Visuals and lead magnet.** A premium licensed Magnific cover that could only belong to this post, with 3 options
   shortlisted (`stock-selection.md`), and a genuinely useful on-brand lead magnet linked in the post and the CTA.
10. **Business result.** The CTA follows naturally from the problem, names the matching Dhiti service, and makes a
    buyer want to talk to us. UTM tags on every link (the site adds them to its own links).

**What the engine checks itself** (`check-blog`, `save-blog` and the publisher fail the post; `standard.js`): the
first sentence (no connector or stock opener, a number, a person, time or place), the bold insight line in the first
120 words, no section title or closing line of the last 10 posts, at most 1 callout, 1,200 to 1,500 words (no
`length_reason` exceptions under the standard), 2 to 4 internal links, the keyword in the title, `seo_title`, first
100 words and one H2, the snippet answer (`meta.json` `snippet`, 40 to 60 words, a paragraph of its own in the opening
or the first section), a description of 130 to 155 characters, `meta.json` `market`, at most 2 India-specific
mentions in a post not marked India-only, no India-only post before 21 December 2026, and the review itself (10
scores, each 9+, average 9.5+, round 1 to 3, the missed insight, the top-5 benchmark with its gaps, bound to the exact
text by its sha256). The reviewer judges what a script cannot: is the insight real, is the method usable, does it read
like a person.

**Run it.** After Step 3 passes, make the sheet (it binds the scores to this exact text):

```bash
source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/cli.js review-sheet --md "$WORK/<slug>/<slug>.md" --meta "$WORK/<slug>/meta.json" --out "$WORK/<slug>/review.json" --round <1|2|3>
```

Spawn a **new** general-purpose sub-agent (never the writer, never the previous round's reviewer). Give it only the
post, `meta.json`, `review.json`, `$WORK/<slug>/benchmark.json` (the writer's top 5 results and what they miss,
`blog-writing.md` section 1 point 0) and the list of the last 10 posts' openings, headings and closing lines (the
command in `blog-writing.md` section 3). Prompt:

```text
You are the managing editor of a B2B blog read by sceptical operations leaders at travel companies in the UK, US,
UAE, Europe, Australia and India. You did not write this post and you have no stake in it passing. Files: the post
<WORK>/<slug>/<slug>.md, its meta <WORK>/<slug>/meta.json, the benchmark <WORK>/<slug>/benchmark.json (the top 5
Google results for the keyword and what they miss), and the last 10 posts' openings, headings and closing lines.
Fill in <WORK>/<slug>/review.json: for each of the 10 lines in "scores", set "score" (an integer 1 to 10, where 10
means nothing important could be better and 9 means one small thing could) and "reason" (one line, specific to this
post, naming the weak sentence when the score is below 10). Set "missed_insight" to the one idea most competing
articles miss, in one sentence of your own; if you cannot name one, line 3 scores below 9. Set "target_market".
Copy "benchmark" from benchmark.json and check that the post really covers each gap. Do not change "text_sha256",
"round" or "words". Be strict: a 9 is earned, not given. Also write <WORK>/<slug>/review-notes.md: for every line
below 10, the exact sentence or section to improve and how.
```

Then, below the pass mark, rewrite what the reviewer named (Step 2), run Step 3, and start the next round with a new
sheet (`--round 2`, then 3) and a new reviewer. Keep each round's average and the lines below 9 in `history`. Record
every round in the run log: average, lines below 9, what changed.

**Any later change to the text** (a fact-check finding in Step 4, an owner fix) changes the text's sha256: the post
needs a new round from a new reviewer before `save-blog` accepts it.

### The writer's own pass before the reviewer

Before Step 3, re-read the draft against the 10 lines yourself and fix what you can see. Also hold it to these house
points: real documents, fields, systems and roles; the opening scene paid off at the end; every number traceable to a
fetched source; the CTA in house form; every item of `blog-writing.md` section 1, points 6 to 10 done and noted (the
superseded-rule search, conditions counted exactly, the scenario's causes walked through the system, every deadline
computed against the go-live day, descriptors quoted exactly). A finance reader who knows the law must find nothing
out of date.

## Step 2: rewrite

Fix every line the reviewer scored below 10, starting with those below 9. Rewrite weak sentences rather than patching words; cut what does not earn its place.
Rules while editing:

- No new statistics, sources or quotes unless you fetch them now with `fetch-source` and add them to
  `claims.json`. Remove or soften any claim whose source does not support it exactly. Every edit to a factual
  sentence means editing its `claim_text` too.
- Keep the slug. You may improve title, description and imageAlt.
- Remove em dashes by rewriting the sentence, not by swapping in a hyphen.
- Read the opening and the last section aloud in your head. If either sounds like a template, rewrite it.

## Step 3: mechanical checks (all must pass)

Run as one Bash call:

```bash
# Lint must print "lint: clean"; check-blog must return "passed": true and claims.passed true (fix every message,
# then read the warnings and fix those that apply).
source ~/dhiti-work/env.sh && D="$WORK/<slug>/<slug>.md" && bash ~/dhiti-work/bin/lint.sh "$D"; cd "$ENGINE" && node src/cli.js check-blog "$D" --claims "$WORK/<slug>/claims.json" --meta "$WORK/<slug>/meta.json"
```

Claims messages and what to do:
- `claim_text not found in the post`: copy the sentence again from the draft (markdown removed).
- `quote is not in the fetched text`: the quote is not verbatim, or it is from another page. Open the `text_file`
  that `fetch-source` printed and copy the passage exactly. Never "fix" a quote to match your sentence.
- `number "x" (a percentage) not in the quote`: quote the passage that states it in the same form, add
  `derived.steps` that compute it (`blog-writing.md` 1b), or change the sentence to what the source says.
- `is in the quote, but in another context`: the quote uses that number for something else. Quote the passage that
  says this about it.
- `comes from a quote that does not name section ...`: start the quote at the sub-section's label ("(4)A registered
  person ...") or cite the passage that names it.
- `the claim says "..." where its quote says "..."`: the claim flips or drops a "not", "unless", "only if" or
  "even when". Write it in the same sense as the source.
- `superseded` / `is the OLD value`: the source still carries old law or an old rate. Cite the current rule.
- `sentence with ... has no claim`: add a claim (sourced, `illustrative` with its paragraph's first sentence
  starting "For example" / "Say" / "Suppose" or written as the reader's own scenario with "your", or `advice` with a
  note), or cut the sentence. `(the part outside the claim changes its meaning)`:
  the claim must cover the "but ..." or "unless ..." too.
- `advice cannot state rules` / `advice cannot carry facts`: split the fact into a sourced claim, or rephrase it as a
  recommendation without numbers.
- `not fetched by the engine` / `not fetched by the engine server`: run `fetch-source` for it; if the server cannot
  fetch it, find another primary source.

The lint script is written during setup (PLAYBOOK.md section 1.4). Lint notes: "journey" and "navigate" are fine only in their literal travel sense ("the traveller's journey from
Pune to Dubai" is acceptable; "the outsourcing journey" is not). Link URLs are ignored by the lint.

Then verify by hand:
- Every external link in the draft appears in `sources.json` and was fetched this run.
- `description` length: `grep '^description:' "$D" | sed 's/^description: "//; s/"$//' | tr -d '\n' | wc -m` is 130 to 155.
- Internal links point to existing files: for each `../x/`, `content/blog/x.md` exists.
- FAQ answers say nothing the body does not support.
- `meta.sources[].title` / `sources.json` titles follow "Publisher: page title (Mon YYYY)", not the anchor text.
- The reader is the travel business (planning filter 5), and the CTA names a buyer type from `quality-bar.md`
  section 1.
- No relative time ("has just closed", "this month") that stops being true after the go-live day (the frontmatter `date`, or `updated` for an update of a live post).
- `meta.json` has `primary_keyword`, `snippet` (the 40 to 60 word answer, copied from the post), and `market`
  (`"international"` unless the post is India-only, `planning.md` section 4).
- Frontmatter holds only the house keys (title, optional seo_title, description, category, image, imageAlt, order,
  date, updated only in an update of a live post, and length_reason only over 1,500 words); a title longer than 57
  characters needs a seo_title (seo.md section 3; `check-blog` fails without it), and so does a low-CTR update of a
  live post whatever the title's length (`revisions.md` section 8); keywords
  and FAQ live in `sources.json` / `meta.json`, never as extra frontmatter keys.
- Every link is inline `[text](https://...)`: no reference-style `[text][1]` links or `[1]: url` lines
  (`check-blog` rejects them, along with any non-https scheme).

Repeat Steps 2 and 3 until `check-blog` passes, then score with Step 1 (at most 3 reviewer rounds). If `check-blog`
still fails after three rounds, read its messages carefully: they are the site's exact rules. Do not save a failing
blog.

<!-- protected -->
## Step 4: independent fact-check (a fresh sub-agent that did not write the post)

The writer cannot check their own facts. First make the sheet the checker fills in:

```bash
source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/cli.js factcheck-sheet --claims "$WORK/<slug>/claims.json" --md "$WORK/<slug>/<slug>.md" --meta "$WORK/<slug>/meta.json" --out "$WORK/<slug>/factcheck-sheet.json"
```

Each row has the claim, its quotes, the engine's worked dates (`derived_working`), any quote that matched only
loosely (`look_closely`) and a `claim_hash` that binds the verdict to exactly this claim: change the claim and the
verdict no longer counts.

Spawn a **new** general-purpose sub-agent with the Agent (Task) tool. Give it only the post, the sheet and the
fetched sources folder; not your notes, not the brief, not this conversation. Prompt (fill in the paths and the
planned publish date):

```text
You are a sceptical fact-checker for a B2B blog that finance and tax readers will scrutinise. You did not write it.
Files: the post <WORK>/<slug>/<slug>.md, the fact-check sheet <WORK>/<slug>/factcheck-sheet.json, and the source
texts the claims cite in <WORK>/sources/ (manifest.json maps each URL to its text_file). The post goes live on <date>
and must stay true for 12 months.
1. For EVERY row, try to refute the claim: read the quote in its source text and its surrounding paragraph. Does the
   source really say what the sentence says, with the same number, unit, sample, date, condition and scope? Is a
   recommendation or proposal written as if it were law? Is an exception or proviso missing? Is derived_working
   right, and does the claim follow from it? Compare every look_closely quote with the source character by character.
2. Check for missing or outdated law: for each rule, search the web for later circulars, notifications, GST Council
   decisions, Finance Acts, GSTN advisories, RBI or DGCA updates (search "<rule> circular <year>", the latest GST
   Council press release and newsletter). Report anything that changes or adds to a rule, with its URL.
3. Check the advice and example (kind `illustrative`) rows: is any of them really a factual claim without a source?
   Is every example clearly an example (its paragraph starts "For example" / "Say" / "Suppose" or is the reader's
   own scenario with "your")? The word "illustrative" never appears in the post.
4. Check for relative dates and for anything that depends on the day the post goes live.
Write <WORK>/<slug>/factcheck.json: a JSON array with one object per row:
  {"id": <row id>, "claim_hash": <row claim_hash, copied>, "verdict": "correct" | "wrong" | "unsure",
   "note": "<what you checked, or what is wrong, with the URL of any newer source>",
   "current": true   (only for law rows, and only after step 2 found nothing newer)}
Be strict: when in doubt, the verdict is "unsure". Also write a short summary in <WORK>/<slug>/factcheck.md.
```

Then, for every verdict that is not "correct": rewrite the sentence and its claim (fetch any newer source with
`fetch-source`, and cite the newer primary document), or drop the sentence. Never argue a finding away and never
edit `factcheck.json` yourself: a changed claim gets a new `claim_hash`, so run the sheet and the fact-check again
for the changed claims (the checker may keep its verdicts for unchanged rows). **Any claim without a "correct"
verdict means the post is not saved** (`save-blog` refuses it). Record in the run log: claims count, findings, what
changed.

If the session has no Agent tool, the post cannot be saved: mark the topic failed with the reason "no independent
fact-check available" (PLAYBOOK.md section F).
<!-- /protected -->
