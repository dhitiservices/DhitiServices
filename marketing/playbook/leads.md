# Leads (Module 1, Sales Intelligence)

Owner rules (3 Dec 2026). Load only this file for lead work.

## 1. What a lead is

A travel business that may need one of Dhiti's six services (quality-bar.md section 1), backed by dated public
evidence. A lead is not pipeline and has no revenue value. The owner decides who is contacted, and Sales does the
contacting. Studio never sends an email or a LinkedIn message.

## 2. Safety and data protection

- **Data stays in Supabase.** The repo is public. Lead files, contacts and SQL live in a scratch folder outside the
  repo and are deleted after loading. Nothing goes in git, commits, logs or chat.
- **Business contacts only.** Use a decision-maker's name and title only when a news article, the company's own
  site, a public filing or a licensed source names them, and record that source.
- **No guessed contact details.** There is no email or phone column. Never guess an email.
- **No LinkedIn.** Do not open, scrape or cite LinkedIn.
- **Retention.** Leads that never convert are deleted automatically after 12 months, by the `lead-retention-purge`
  cron job. A booked meeting keeps the lead for 24 months.
- **Deletion on request.** The owner can delete a company or a single contact from the Leads page. The RPC
  `lead_delete` logs only the company slug and the reason.

## 3. Research (one session, token-light)

- **Scope.** Find candidates from trade news (ETTravelWorld, Skift, TTR Weekly and similar) and company sites. Look
  for signals from the last 6 months: funding, expansion, hiring, new offices or markets, new contracts, and
  operational pain stated in public.
- **Balance.** Spread leads across the six services, the four audiences, and the markets. Dhiti wants international
  clients as much as Indian ones (owner, 3 Dec 2026): in every batch at least half the companies are outside India
  (UK, US, UAE and the Gulf, Europe, Australia, Canada, Singapore). Use international trade news too (Skift,
  PhocusWire, Travel Weekly, TTG, Business Travel News, Arabian Business, Breaking Travel News).
- **Format.** Write one JSON file per company in the research format: company, evidence[], pain_hypothesis,
  service_match, contacts[], approach, confidence. Evidence refs are 0-based in these files.
- **Evidence.** Each item has a claim, an exact quote from the page (300 characters or fewer), source_url,
  published_date and verified_on.
- **Likely pain.** Label it HYPOTHESIS unless a source states it outright.
- **Outreach draft.** 120 words or fewer. Use only quality-bar.md facts about Dhiti. No em dash, no "!", no hype words.
- **Unknown values.** Never guess. Leave website, size and country empty when no source states them. The checks will
  warn about the gap.
- **Batch rules.** Dedupe against the database before research: `select slug, name, domain from companies`. If a
  run finds nothing new, write "nothing material".

## 4. Checks, score and load (scripts, no AI)

```
cd marketing/engine
node src/leads/cli.js check --dir <lead files> --pages <page cache> --existing <existing.json>
node src/leads/cli.js sql   --dir <lead files> --pages <page cache> --existing <existing.json> --batch <name> --out <scratch>/load.sql
```

**Checks** (`src/leads/checks.js`). Each quote must appear on its saved source page. Dates must be real and not in
the future. Service and audience must use the exact names. Every evidence ref must exist. Each contact must be named
on its source page, and contacts must have no LinkedIn source, email or phone. The draft must pass the word count and
the banned-word list. There must be no duplicates against the batch and the database. A failed check blocks the lead.

**Score** (`src/leads/score.js`, 0 to 100):

| Part | Points | What earns them |
|---|---|---|
| ICP fit | 30 | Audience 10, market 10, size band 10 |
| Need | 25 | Sourced facts behind the likely pain |
| Service fit | 20 | Sourced facts cited in the reason for the service |
| Timing | 15 | Age of the newest dated fact |
| Data confidence | 10 | Contact, website, HQ, size, all quotes matched |

Hypotheses earn nothing. `score_breakdown` stores every part, so the page can explain it.

**Load.** Run the SQL file through Supabase, then delete the scratch files.

## 5. Status flow (dashboard, RPC `lead_set_status`)

New → Reviewed by me → Handed to Sales → Sales feedback: accepted, rejected (with a reason) or meeting booked.

- The owner can dismiss a lead at New or Reviewed. A reason is required.
- A rejected or dismissed lead can be moved back to Reviewed.
- Every move is logged in `lead_activity`.

## 6. Learning loop

- **Planning.** Weekly planning reads `lead_feedback_signals`: counts by service and audience, and the reasons leads
  were rejected. A service or audience where Sales accepts leads or books meetings gets a blog topic sooner. A rejection
  reason seen twice or more becomes a lesson candidate, for example "too small" or "already has an outsourcing
  partner". Use `lesson add --scope planning`.
- **Scorecard.** The weekly scorecard reads `leads_weekly`: generated, reviewed, handed to Sales, accepted, rejected,
  meetings booked, dismissed. All of these are MEASURED counts. Generated leads are never pipeline.
