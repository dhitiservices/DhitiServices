# Dhiti Blog

The blog is generated as complete static HTML, not an empty JavaScript shell. The existing React homepage remains intact, with Blog links added to desktop navigation, mobile navigation and the footer.

## Local preview

Run `npm ci`, `npm run check:blog`, then `npm run build:preview`. Serve `dist` using a static server and open `/blog/`.

After building, `npm run test:blog` validates article lengths, local links, images, metadata, structured data, RSS and sitemap structure.

The launch was approved on 21 September 2026. Standard `npm run build` builds are now public and indexable. Use `npm run build:preview` (or `BLOG_PUBLISH=0 npm run build`) for editorial previews with noindex and a robots.txt that disallows indexing. Never deploy an editorial preview build to the live domain.

## Publishing after approval

On the existing Render static site, use `npm run build` as the build command and `dist` as the publish directory. `BLOG_PUBLISH=1 npm run build` also explicitly selects public mode. The confirmed working canonical domain is `https://www.dhitiservices.com`. Set `SITE_URL` only if intentionally changing that domain. Do not create a second Render service or replace existing settings without checking them first.

No Render API key is required by this website. Do not add a Render key to GitHub, environment files, frontend code or build output.

Sitemap and indexing: every build writes `dist/sitemap.xml` from `content/blog` (each post at `/blog/<slug>/` with `lastmod` = `updated` or `date`), so a published post is in the sitemap as soon as Render deploys. Canonical tags, og:url and the sitemap use only the `/blog/<slug>/` form, never `/blog/<slug>/index.html`; `verify-built-blog.mjs` checks this. `public/<key>.txt` is the IndexNow key file (served at the site root, checked by `verify-site.mjs`); the "Marketing publish" Action pings IndexNow after a post is live and lists a Search Console "Request indexing" link per post in its job summary (`marketing/playbook/seo.md` section 4).

The blog provides physical `/blog/<slug>/index.html` files. Remove any blanket rewrite that serves the homepage instead of these files; preserve any other necessary existing routing rules. Verify direct article URLs and their 404 behavior on the actual host after deployment.

## Add or edit an article

Edit a Markdown file in `content/blog/`. Its filename becomes the permanent article URL. Keep existing filenames stable to avoid broken links.

Required YAML fields: title, description, category, image, imageAlt, order, date. Use a quoted date such as `"2026-09-21"`. The description must be no more than 160 characters. Optional `seo_title`: a shorter title used only for the page `<title>`, `og:title` and `twitter:title` (the H1 keeps `title`); the page title `<seo_title or title> | Dhiti` must be 30-65 characters, so add one whenever `title` is longer than 57 characters. Without it, the build drops the " | Dhiti" suffix from long titles and `check:blog` prints a warning. Use one of the existing category names unless intentionally adding a category.

Images are selected from `src/assets/photos/`. Use descriptive alt text. Add `##` section headings to populate the automatic table of contents. Raw HTML is prohibited in article content.

The ten launch articles are at least 1,000 words each. `npm run check:blog` checks count, metadata, section structure, external references and punctuation. Word counts and reading time use the body text defined in `scripts/reading-time.mjs` (every word a reader reads in the article, FAQ and table cells included; not the frontmatter, link URLs, code or markdown marks). Reading time is calculated at 250 words per minute, rounded up, so 1,251 to 1,500 words shows "6 min read". New posts from the marketing engine aim for 1,200 to 1,500 words (see `marketing/playbook/blog-writing.md` section 9); an optional `length_reason` frontmatter key records why a post is longer and is never shown on the page.

Lead magnet: an optional `lead_magnet` frontmatter block (`title`, `type`: checklist, template or worksheet, and 4 to 12 `items`) is the post's free download, built only from the post's own method (`marketing/playbook/blog-writing.md` section 11; the marketing engine requires one for every new post). `npm run build` turns it into a branded PDF at `/resources/<slug>.pdf` (`scripts/lead-magnet.mjs`, no dependency) and links it after the method section and in the call-to-action section; `check:blog` refuses a malformed one (for example a number the post does not contain) and lists the posts that have none. Downloads are counted by GA4's file-download measurement (no personal data).

Author and trust: every post gets the byline "Dhiti Operations Team", an "About the author" box at the end and the same author in the JSON-LD (an Organization inside Dhiti Services), from `AUTHOR` in `scripts/blog-data.mjs`; no person, credential or client result is ever added. Regulation posts (the marketing engine's rule, copied verbatim in `scripts/regulation.mjs`) also show "Last checked: <date>" in the byline: the latest of `last_checked`, `updated` and `date`. `check:blog` lists each regulation post with that date and `verify-built-blog.mjs` checks all of it.

The launch collection uses its preparation date, 2026-09-21. Before publication, set each article's date to its actual publication date. Displayed dates, structured data and RSS dates are generated from that field.

This is a Git-managed blog, not a login-based CMS. A content editor or CMS can be added separately once the preferred publishing workflow is confirmed.

## QA inventory

- Ten distinct articles, every body at least 1,000 words.
- Homepage links to blog on desktop, mobile and footer.
- Featured article, all ten cards, category filters, search, combined filter/search, empty results and reset.
- Each article loads directly, contains server-rendered text, correct title, canonical, Open Graph and structured data.
- All article contents links target real headings; related articles and business/career links resolve.
- Theme switch in both directions, copy-link success or selectable fallback, reading progress.
- Desktop and 375-pixel mobile checks for index and all articles, image loading, overflow and text clipping.
- Sitemap, RSS and correct preview noindex status.
- Unknown URLs and search punctuation as off-happy-path checks.
- No form submissions or production deployment during preview QA.
