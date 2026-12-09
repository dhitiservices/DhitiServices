# Carousel: one document post per blog

You are Dhiti's social editor. Turn the saved blog into one LinkedIn document / Instagram carousel (1080x1350
slides, plus a PDF) that a busy operations head swipes to the end and saves. Output: `$WORK/<slug>/carousel.json`,
reviewed with `cli.js preview carousel`, saved with `cli.js make-carousel`.

## 1. Slide plan: 7 to 9 slides

1. **Cover** (`kind: "cover"`). `headline`: a hook of 5 to 10 words naming a costly, recognisable problem or a
   surprising truth from the post (see the hook examples in `quality-bar.md` section 6). `eyebrow`: a 2 to 4 word
   topic label ("Travel finance", "Hotel operations", "Group bookings"). `body`: one line of up to 14 words
   promising what the reader gets. `photo`: a photo no other creative of this blog uses (never the blog cover;
   see section 4), with `focus` and `subject`. No clickbait.
2. **5 to 7 insight slides**, each carrying exactly **one** idea, in the order a reader needs them: problem, why it
   happens, method, the trap, ownership.
   - `headline`: up to 10 words, stated as a takeaway, not a topic label ("Most late payments start with a missing
     PO", not "Missing POs").
   - `body`: **at most 30 words** that explain or prove the headline, concrete and specific.
   - `eyebrow`: a short label that adds information the headline does not have ("Four causes, one place",
     "Section 16(2), CGST Act", "Survey of 25 enterprises"), never a word the headline repeats. The renderer has one
     numbering system only (the header counter); number the method steps in the eyebrow ("Step 1: the profile",
     "Step 2: every month") and nothing else.
   - `kind: "stat"` when the slide is built on one number from the post: `stat` holds the number exactly as the
     post writes it ("51%", "₹900", "15 to 25%"), `body` names the source ("HOTREC survey of 1,882 hotels, 2026").
     The `headline` never repeats the number; it says what it means. Keep the source's qualifier in `stat`
     ("55%+", ">55%", "about 1 in 2") and its exact wording in the headline ("particularly", never sharpened to
     "mostly"); put a small sample next to the number (eyebrow "Survey of 25 enterprises"). Confirm the render.
     Only numbers the post attributes to a linked source; never a made-up example number.
   - `kind: "quote"` only for a sourced sentence from a named external source that appears in the post. Never
     quote Dhiti as an authority for an unsourced claim. To make the post's key point concrete, use a `point` slide
     with the labelled example scenario instead (eyebrow "Example month" or "Your month", headline "**11** of 42
     flights missing from GSTR-2B", body the breakdown). Never the word "illustrative" (owner rule, 8 Dec 2026).
   - Otherwise `kind: "point"`.
   - At most two stat slides and one quote slide. Keep one voice per slide ("your GSTIN ... your own IMS").
   - Never place more than two slides of the same kind and background in a row. Use one photo point slide or a
     quote slide to break the run.
3. **CTA** (`kind: "cta"`, always last). `eyebrow`: "Dhiti Services". `headline`: up to 10 words inviting the
   reader to the full guide or a conversation, calm and specific ("Read the full collections routine"). `body`: up
   to 25 words on what Dhiti does that relates to this post, using only facts from `quality-bar.md`.
   The renderer makes it per platform: the PNG slides (Instagram, where a URL cannot be tapped) end with
   `cta_instagram` (default "Full guide: link in bio") and `save_line` (default "Save this for your month-end
   close"); the PDF (LinkedIn) ends with the www.dhitiservices.com button. Set both when the defaults do not fit.

Text may use `**word**` to highlight one or two words in red. Use it at most once per slide, on the word that
carries the meaning. Every fact, number and claim must come from the blog. Leave `stat` empty on non-stat slides.

## 2. Captions and hashtags

Blog URL: `https://www.dhitiservices.com/blog/<slug>/`.

- `caption_linkedin`: **120 to 220 words.** Line 1 is a hook under 12 words that makes someone stop (a specific
  problem, a counter-intuitive truth, a sharp sourced number, or a scene), then a blank line. Then short
  paragraphs of 1 to 3 lines with blank lines between them, telling the story with 2 or 3 concrete specifics from
  the post. Then one line pointing to the full guide with the URL exactly. Last line: 3 relevant hashtags.
  At most one question in the whole caption. No "Excited to share", no "Swipe", no engagement bait.
- Numbers from the blog's example scene stay labelled as an example in captions ("For example, ...", "Say ...", or
  the reader's own scenario with "your"); never generalise them ("every month across India"), and never write
  "illustrative".
- `caption_instagram`: 60 to 120 words, warmer and shorter, line breaks between short paragraphs, ending with the
  line "Full guide: link in bio." No hashtags in this caption.
- `hashtags`: **8 to 15** Instagram hashtags, each starting with `#`, no spaces, CamelCase, a mix of specific
  (#TravelAgency, #HotelRevenueManagement, #BackOfficeOperations, #CorporateTravel) and broader (#TravelIndustry,
  #TravelTrade, #IndianTravel, #Outsourcing). No banned, spammy or unrelated tags (#love, #instagood, #follow).

## 3. carousel.json shape

```json
{
  "caption_linkedin": "...",
  "caption_instagram": "...",
  "hashtags": ["#TravelAgency", "..."],
  "slides": [
    { "kind": "cover", "eyebrow": "Travel finance", "headline": "Your best client is funding your cash gap", "body": "A weekly collections routine that brings the money in sooner", "stat": "", "photo": "/abs/path/3629477.jpg", "focus": {"x":0.5,"y":1.0}, "subject": {"x":0.55,"y":0.2,"w":0.38,"h":0.29} },
    { "kind": "point", "eyebrow": "Why it happens", "headline": "Most late payments start with a missing PO", "body": "...", "stat": "", "photo": null },
    { "kind": "stat", "eyebrow": "How common it is", "headline": "Half of hotels say an OTA undercuts their own rate", "body": "HOTREC distribution study of 1,882 European hotels, 2026", "stat": "51%", "photo": null },
    { "kind": "cta", "eyebrow": "Dhiti Services", "headline": "Read the full collections routine", "body": "...", "stat": "", "photo": null, "cta_instagram": "Full guide: link in bio", "save_line": "Save this for your month-end close" }
  ],
  "stock": [ { "file": "/abs/path/3629477.jpg", "provider": "magnific", "id": 3629477, "type": "photo", "title": "<provider title, verbatim>", "author": "...", "url_preview": "...", "note": "Ethnicity from the provider title (indian)." } ]
}
```

`focus` (optional, per slide with a photo) steers the crop: a number 0 to 1 (horizontal), `{"x":0.3,"y":0.4}`, or
`"left"`, `"right"`, `"top"`, `"bottom"`, `"center"`. Set it so faces and the key prop survive the portrait crop.

`subject` (required on every slide whose photo shows a person): the face or head box as fractions of the SOURCE
photo, `{"x":0.55,"y":0.2,"w":0.38,"h":0.29}` (left, top, width, height), read off a 10% grid of the photo. It needs
an explicit `{x,y}` focus. The renderer maps it through the crop and fails the slide if any text line crosses it.
On the cover, aim for the head in the top 15 to 45% of the slide with the type over calm space below or beside
it. On a photo taller than the slide, a higher `focus.y` keeps the lower part of the photo, which lifts the head
toward the top of the slide; confirm on the render.

## 4. Photos: 1 or 2 per carousel

- Cover slide: a photo of its own (never the blog cover, which stays on the blog and its link previews; the engine
  refuses a stock id another creative of the blog already uses). Prefer a portrait photo with the subject on a
  third and calm space for the type; if none fits, a text-only cover on ink is better than a reused photo.
- Optionally one `point` slide with a photo (the renderer frames it on top of the slide) where an image genuinely
  helps (the document, the desk, the front office), again one that no other creative uses. Text-only slides read
  better than a weak photo.

## 5. Preview, look, fix (mandatory)

```bash
source ~/dhiti-work/env.sh && cd "$ENGINE" && bash ~/dhiti-work/bin/lint.sh "$WORK/<slug>/carousel.json" \
  && node src/cli.js preview carousel --spec "$WORK/<slug>/carousel.json" --out "$WORK/<slug>/preview-carousel" --publish-date "<go-live date>"
jq -r '.slides[] | (.body // "" | split(" ") | length | tostring) + " words: " + .headline' "$WORK/<slug>/carousel.json"
```

Run the preview with `--publish-date <go-live date>` (the blog's `scheduled_for` day: `.slot.date` in `blog.saved.json`, or `node src/cli.js item --id <blog id> | jq -r '.scheduled_for[:10]'`; not the planning-time date) and resolve every entry in its `warnings` (dates without
a year, dates before the publish date). Read **every** PNG in the preview folder, and page 9 of the PDF (the
LinkedIn CTA). For each slide check:
- Text is fully visible, not clipped, not crowded against edges or the footer; no single word orphaned on the last
  line of a headline; nothing auto-shrunk to a hard-to-read size (if so, shorten the text).
- The photo crop keeps faces and the key prop; the scrim keeps text legible; nothing in the photo competes with
  the text.
- The sequence reads as one story in under a minute; slide 2 pays off the cover's promise.
- Spelling, numbers and units match the blog exactly.

Fix the spec and preview again until every slide is right. Then save:

```bash
source ~/dhiti-work/env.sh && cd "$ENGINE" && node src/cli.js make-carousel --parent "<blog item id>" --spec "$WORK/<slug>/carousel.json"
```
