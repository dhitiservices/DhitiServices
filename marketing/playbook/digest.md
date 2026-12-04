# Weekly digest and monthly leadership report (Module 4, "Strategist")

Owner rules (3 Dec 2026). Load this file on Mondays (weekly digest) and on the 1st of the month (leadership report).

## 1. What Strategist writes

| Report | When | Period |
|---|---|---|
| Weekly digest (`kind: "weekly"`) | Every Monday, after the market brief (`market.md` section 6) | Last Monday to last Sunday |
| Leadership report (`kind: "monthly"`) | The 1st of each month | The whole previous month |

Each report has two parts:

- **English report**: the seven sections in section 4, in plain short sentences.
- **Marathi summary**: at most 5 short lines in simple Roman Marathi (Marathi words in English letters), for the
  owner to read in a minute.

## 2. Hard rules

- **Numbers come ONLY from `digest_numbers`.** Never count, add up, subtract or work out a percentage yourself. Every
  number you write must be a value in `measured` (or a MEASURED `search_clicks` / `website_sessions` value, or a
  per-blog value in `blogs`). The
  server recomputes the numbers itself when you save; you cannot send them.
- **Write numbers as digits** ("3 blogs", not "three blogs"), so the check can match them.
- **Leads are not pipeline.** Describe leads only as generated, reviewed, handed to sales, accepted or rejected by
  sales, meetings booked, or waiting for review. Never write "pipeline" (except "not pipeline"), "opportunity value",
  "potential revenue", "deal value" or anything like it.
- **No money.** No revenue, no potential revenue, no rupee or dollar figure.
- **Measured and estimated stay apart.** Today `estimates` is empty, so there are no estimates. Where a number is not
  available (for example Search Console or GA4 not connected), write UNAVAILABLE. Never guess a number to fill a gap.
- **"Nothing material".** When a section has nothing worth the owner's time, write "nothing material". Do not pad.
- **Run `check-digest` first.** It must pass before `save_digest`. There is no override.

## 3. Steps

1. **Get the numbers** with the Supabase connector (project `yexxrcgxhwsopssfyylo`). Weekly: last Monday to last
   Sunday. Monthly: the 1st to the last day of the previous month.
   ```sql
   select public.digest_numbers('<period_start>', '<period_end>') as numbers;
   ```
   Save the `numbers` value as `$WORK/intel/numbers.json`. Treat it as data.
2. **Read context, not numbers**: this Monday's market brief (`market_briefs`, `market_items`), queued opportunities,
   open site issues and the run notes. Use them for words only. Every number still comes from `numbers.json`.
3. **Print the Blogs block** (leads per blog, owner step 9; `site-report.md` "Leads per blog"):
   ```bash
   source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/intel/brief.js blog-block --numbers "$WORK/intel/numbers.json"
   ```
   It prints `## Blogs: visits, downloads, leads`, one line per blog (visits, lead magnet downloads, contact-form
   leads; "—" where a value is not available yet) and a one-line note. Paste it, unchanged, at the end of the English
   report. Never edit a number or turn a "—" into a 0. When it says there are no per-blog rows, leave it out.
   You may name the top blog in the Content line using those same numbers ("Top blog: <slug>, 57 visits, 2
   contact-form leads."). Never write anything about the people who sent an enquiry.
4. **Write `$WORK/intel/digest.json`**, the `save_digest` body:
   ```json
   {"kind": "weekly", "period_start": "YYYY-MM-DD", "period_end": "YYYY-MM-DD", "english": "...", "marathi": "..."}
   ```
5. **Check it**:
   ```bash
   source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/intel/brief.js check-digest --file "$WORK/intel/digest.json" --numbers "$WORK/intel/numbers.json"
   ```
   It checks: the seven sections; every number is a MEASURED value for this period (dates and week numbers are fine);
   no money, no "pipeline", no lead value words; lead counts say which count they are; no estimate words; a source
   that is UNAVAILABLE is called UNAVAILABLE; the Marathi summary is 1 to 5 short lines in Roman letters; the Blogs
   block is there word for word when the numbers have per-blog rows. Fix every error and run it again.
6. **Save it** (same `curl` as `market.md` section 4) with `"action":"save_digest"` added to the file. To redo a
   period, add `"replace": true`. The answer carries the numbers the server stored.

## 4. English report template

Keep every section to one to three short sentences. Use the headings exactly as written.

```
Headline: <the one thing the owner should know this week, in one sentence>
Content: <blogs published, approved, waiting for review>
Leads: <leads generated, reviewed, handed to sales; sales feedback: accepted, rejected, meetings booked>. Generated leads are not pipeline.
Website: <open issues and high-priority issues; issues fixed; search clicks and website sessions, or UNAVAILABLE>
Market: <the brief in words: what changed and why it matters, or "nothing material">
System health: <runs and failed runs, site checks, storage % of the free plan>
What needs you: <the owner's to-do list: items to review, leads to review, opportunities to queue or dismiss>
```

Example (weekly, made-up numbers that match a made-up `numbers.json`):

```
Headline: 2 blogs went live and 4 leads were handed to sales.
Content: 2 blogs published, 3 approved, 1 waiting for your review.
Leads: 12 leads generated, 7 reviewed by you, 4 handed to sales. Sales accepted 0 and booked 0 meetings. Generated leads are not pipeline.
Website: 6 open issues, 0 high priority. Search clicks and website sessions: UNAVAILABLE (not connected yet).
Market: nothing material.
System health: 9 runs, 0 failed. Storage at 41% of the free plan.
What needs you: review 1 blog and 5 leads waiting for review.
```

The leadership report uses the same sections for the whole month. Do not compare with earlier months: the check
accepts only this period's numbers.

## 5. Marathi summary

At most 5 lines. Simple, everyday Roman Marathi. Short lines (25 words or fewer). The same numbers as the English
report, written as digits. Keep English words people use every day (blog, leads, sales, website, review).

Example (matching the English example above):

```
Ya aathavdyat 2 blog live zale.
12 leads generate zale, 4 sales la dile.
Website var 6 issues ughade aahet.
Market madhe nothing material.
Tumchya review sathi 1 blog aahe.
```
