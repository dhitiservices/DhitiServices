# Blog formats: every post has its own shape (owner rule, 1 January 2027)

**This file wins over every other playbook file on the shape of a blog post.** It applies to posts dated on or after
1 January 2027. Where `blog-writing.md`, `blog-editing.md`, `PLAYBOOK.md` or `seo.md` still ask for 8 sections, a scene
opening, one bold line, a blockquote, a closing CTA section or 1,200 to 1,500 words, that is the rule for updates of
older posts only. The rules on sources, claims, facts about Dhiti, style and the international reader do not change.

## Why this exists

On 1 January 2027 the owner said the blogs all read the same and look made by AI. The audit agreed: all 37 posts had
exactly 8 sections, 21 opened on a weekday or a clock time, nearly all ended with "Dhiti supports ... we would be glad
to help", none had a real person or our own findings, and most covers showed a person at a laptop. In three months they
got 33 clicks from 8,057 impressions. The template caused the sameness, so there is no template any more.

## 1. Before writing: is there a post here?

Finish this sentence first. It becomes `new_here` in the frontmatter:

> Unlike the pages that already answer this, ours has ...

Good endings: our own test with every result; figures nobody else has put together; a real person's experience; a
tool the reader can use; a clear answer to something others leave vague. "More practical", "simpler" and "for travel
companies" are not endings. If there is no honest ending, drop the topic.

Topics are not limited to back-office processes. Good fields: AI in travel and hotels, guest and traveller
experience, new rules, how work and hiring are changing, careers outside big cities, and how real teams are trained.
The reader is still someone who runs a travel or hotel business, or someone who wants to work in one.

## 2. Choose the format

Write it in `format`. Never the same format as the previous post, and at most 2 of any 6 posts in a row.

| `format` | What the post is | Shape it tends to take |
|---|---|---|
| `decision` | The reader has a case in hand and must decide | Answer first, then the cases one by one, then what is unsettled |
| `test` | We tried something and publish the result | Result first, how we tested, all results including dull ones, limits |
| `story` | One real person at Dhiti | Their words carry it, in time order or from the turning point |
| `interview` | A named person answers hard questions | Questions and answers, lightly cut, no smoothing |
| `explainer` | One real change in the industry | What changed, who it touches, dates, what is still unknown |
| `tool` | A calculator, table or template | The tool near the top, short help below |
| `opinion` | One clear position | The claim, the evidence, the best case against it, its limits |
| `howto` | One task, start to finish | The steps are the post |

These are starting points, not outlines. Two posts in the same format must still look different.

## 3. Write it

- **Opening.** Give the reader the real thing in the first two sentences: the answer, the surprising result, the
  person, or the change. No weekday or clock time. No invented office scene.
- **Sections.** As many as the subject has parts, 3 to 12. Headings say what the section says. Sections may be very
  different in length.
- **Length.** 1,000 to 2,000 words, usually about 6 minutes. Stop when it is said.
- **Evidence where it is needed**, not collected in one section. Every source and number rule still applies.
- **Say what you do not know.** An open question stated plainly earns more trust than a neat answer.
- **FAQ** only when readers really ask those questions and the post has not answered them. In the exact form of
  `blog-writing.md` section 6, and never in 3 of 4 posts in a row.
- **Direct answer.** One paragraph of 40 to 60 words near the top that answers the title's question.
- **Dhiti in the post.** Only where it fits, in words written for this post, never the stock closing paragraph. Many
  posts need no mention: the site adds the author box and the contact links.
- **Ending.** End on the subject. No summary of what was just said.
- **Download** (`lead_magnet`) only when a reader would print or reuse it.

**Real people and real results.** The `story` and `interview` formats, and any quote or name, need the person's own
words from the owner (a voice note or text) and the day they agreed, in `people_approved`. Never write, guess or
improve a quote. Never name a client. A `test` is published only if we really ran it: keep the raw results, the date
and the exact method. This is the one exception to "never a named person" in `quality-bar.md` section 1b; the byline
stays the team's.

## 4. Cover

The cover shows **this subject and no other**. In this order:
1. A real Dhiti photo from the owner, when the post is about Dhiti or its people.
2. A graphic made in code from the post's own content (a decision map, a result, a timeline), in Dhiti's colours.
3. A licensed photo of the thing, the place or the moment: a room key, a departure board, a night lobby.

Never a person at a desk, laptop or screen, and never a made-up picture that looks like Dhiti's office, building or
team. `imageAlt` says what is really in the picture.

## 5. What the check does

`npm run check:blog` (and the engine's `check-blog`, `save-blog` and publisher) compares a new post with the 10 before
it and fails it for: a missing or repeated format, no `new_here`, the same number of sections as the last two posts, a
weekday or clock opening, a reused heading or opening, 8 words in a row copied from a recent post, the stock ending, a
FAQ in 3 of 4 posts, or a desk cover. The code is `scripts/blog-variety.mjs`. Passing it is the floor: read the post
next to the last three and ask whether a stranger would think one machine wrote them all. If yes, start again.

**Cover size.** 1770 x 975. The site crops it three ways, so keep everything that matters inside x 190 to 1580 and
y 160 to 815 (the article page cuts the top and bottom, the blog list cuts the sides).
