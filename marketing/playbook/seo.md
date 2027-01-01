# SEO: every blog must earn rankings and organic traffic (owner rule, binding)

Read with planning.md, blog-writing.md and voice.md. Accuracy and human voice come first; SEO never justifies a weaker or less true sentence.

## 1. Pick topics people actually search
- Every topic targets ONE primary keyword with real search demand (Google suggestions, "People also ask", related searches, several ranking pages) plus 3-6 secondary/long-tail variants. Prefer specific, buyer-intent long-tail phrases a small site can win ("ADM dispute process for travel agencies", "hotel rate parity check checklist") over broad head terms.
- Check the live SERP before writing: what intent wins (guide, checklist, definition, comparison), what the top 5 cover, and what they miss. Write it down as `benchmark.json` (`blog-writing.md` section 1 point 0); the fresh reviewer checks the post covers every gap (`blog-editing.md` step 1). Our post must be the most specific, most useful answer for that intent. If the top results are tools, portals or government pages for a navigational query, pick another keyword.
- Never target a keyword an existing Dhiti post already targets (cannibalisation). Check content/blog and context.recent_topics.

## 2. Topic clusters (six services x four audiences)
- Build clusters around the six services (quality-bar.md). Each new post links to 2 to 4 related existing posts (a boost update of a live post up to 4, `revisions.md` section 8) with descriptive anchor text (not "click here"), and names the matching service naturally in the CTA section.
<!-- protected -->
- When a new post fits an older post, the revisions run may add one natural link from the older post to the new one (only if the older post is not locked/approved-pending and the sentence stays true).
<!-- /protected -->

## 3. On-page checklist (check-blog enforces part of this)
- Title 50-60 characters ideal (max 80): primary keyword near the start, a clear benefit or number, no clickbait. Description 140-155 characters: who it is for + what they get, includes the keyword.
- Page title (the `<title>` Google shows): the site renders `<seo_title or title> | Dhiti` and it must be 30-65 characters. If `title` is longer than 57 characters, add `seo_title` (42-57 characters): primary keyword first, same promise as the title, no new claims. The H1 always shows `title`. Without a `seo_title` the page title would drop " | Dhiti", so `check-blog` and `save-blog` fail until you add one (a blog never reaches Review with a broken page title). The `seo_title` may only repeat numbers that the title or description carry (it is not in the claims check), and it is saved and published with the post.
- Slug: 3-6 words from the primary keyword. H1 = title. Primary keyword in the title, the `seo_title`, the first 100 words and one H2 (`check-blog` fails a post that misses one; `meta.json` `primary_keyword`). H2s answer real sub-questions (use People also ask wording where natural).
- A 40-60 word direct answer to the main question early in the post (featured-snippet paragraph), then depth. It is its own paragraph in the opening or section 1, copied word for word into `meta.json` `snippet`; `check-blog` fails it if missing, the wrong length or not in the post.
- Steps as numbered lists, so Google can show them. A comparison, or a list of checks or errors, may be a simple markdown table: at most 2 tables per post, 2 to 4 columns, short cells (`blog-writing.md` section 5 has the rules; `check-blog` enforces them). Google can show a clean table as a snippet. Everything else stays as prose or lists.
- "## Frequently asked questions" section (exactly that heading) with 3-5 "### Question?" headings and short, complete answers. The site turns only this form into FAQPage structured data; `check-blog`, `save-blog` and the publisher fail a custom FAQ heading or bold-line questions (owner rule, 7 Dec 2026).
- Sources: primary or independent sources rank and earn trust; at most 1 software vendor page per post, never as the main source (`quality-bar.md` section 4 point 8).
- Cover image: descriptive file name from the slug, alt text that describes the image and context (not keyword stuffing).
- Posts from 1 January 2027: length, FAQ and headings follow `blog-formats.md`. Older posts:
- Length: 1,200 to 1,500 words of body text (about a 6-minute read); up to 1,800 only when the topic needs it and the frontmatter `length_reason` says why (`blog-writing.md` section 9 defines body text and reading time; `check-blog` enforces it). Depth comes from specifics, not padding. Freshness: absolute dates, "As of <month year>" where rules change.
<!-- protected -->
- E-E-A-T: show first-hand operating detail, cite primary sources (claims ledger), name Dhiti's real process; no invented credentials or client results.
<!-- /protected -->

## 4. After publishing
- Indexing is automatic (owner step 7). The build puts every post in `sitemap.xml` with `lastmod` (its `updated`
  date, else its published date) at its one canonical address `https://www.dhitiservices.com/blog/<slug>/`; the
  canonical tag and og:url use the same form, never `.../index.html` (`verify-built-blog.mjs` checks all three).
  After the publish Action puts a post live it runs `cli.js index-published`: it waits until the page answers 200
  with the new date, then pings IndexNow (Bing and the other IndexNow engines) with the key file
  `public/a6e6cd44b2f1128d96e52eb38346b67e.txt` (public by design; never rename it without changing
  `INDEXNOW_KEY` in `marketing/engine/src/publish/indexing.js`). An IndexNow failure is only a warning.
- Google: the owner presses **Request indexing** on the Search Console URL-inspection page of each new or updated
  post. The link (`https://search.google.com/search-console/inspect?resource_id=sc-domain%3Adhitiservices.com&id=<encoded post URL>`,
  property from the `GSC_PROPERTY` variable as in site-report) is in the "Marketing publish" job summary
  ("Indexing" table), in the publish JSON (`search_console_url`) and in the dashboard (More menu on a published blog,
  "Request indexing in Google").
- The LinkedIn post links to the blog in the first comment (UTM tagged) to bring early visits.
- Every week, before planning, `search-insights` reads Google Search Console (`planning.md` section 0): searches
  with impressions and no dedicated post become topic candidates; a post with 100+ impressions and a CTR under 1%
  gets a new `seo_title` and description; a post at position 8 to 20 gets a boost (a 40 to 60 word direct answer
  near the top, more depth, more internal links). Each change is an update of the live post that the owner approves
  in Review (`revisions.md` section 8). Only measured numbers; nothing is guessed when Search Console has no data.
- Regulation posts (DGCA, GST, IATA/BSP, RBI or any law; the rule is in `revisions.md` section 9) are re-checked every 60 days after their last check: every weekly run runs `regulation-due` and re-checks up to 3 due posts against the official sources only. A changed rule becomes an update in Review with the old text, the new text and the official link; no change is a check-only update that sets only `last_checked`. Nothing is published before the owner approves it.
- Every other post keeps the general refresh: every 4 weeks the planning run lists posts older than about 6 months whose numbers may have changed (`regulation-due` lists them under `other_posts_due`) and queues a refresh (re-verify claims, update the "As of" date and the `updated` frontmatter date, which the site uses as dateModified).
