# Dhiti Creative Design System — brief (owner, binding for carousel, graphics and reels)

Owner: current creatives are "too basic". Target: world-class, Apple x Stripe x Linear, top YouTube motion-designer level
(kinetic typography, smooth easing, purposeful motion), built ONCE as a reusable system so each weekly blog costs little Claude usage:
Claude only writes text and picks layout/preset names; the engine does all design and animation in code.

## Principles
- One idea per frame. Big confident type, generous space, strict 8 pt grid, max 2 type sizes per frame plus one accent.
- Restraint: Dhiti red (#EE0800 / deep #C20600 / bright #FF3322) as accent and premium gradient, warm ink (#161110 / #4A403E / #857A77), off-white #FAF7F2, deep warm black #120C0B. Grain + soft light to avoid flat digital look.
- Inter (creatives) with tight tracking on display sizes (-0.03 to -0.045em), tabular numbers for stats.
- Every number becomes a visual: big counter, bar, ring, before/after split, timeline.
- Continuity: carousel slides share a continuous line/shape that flows across slide edges when swiped.

## Carousel layout library (12, each a named template with text slots and safe limits)
cover-photo, cover-type (no photo, giant headline + gradient), big-stat (counter + qualifier + source), compare (before/after split),
steps-list (numbered with icons), checklist, quote (pull quote, editorial), timeline (dates on a line), diagram (simple flow 3-4 nodes),
myth-fact, table-mini (3x3 max), cta-end (brand gradient, logo, next action). Instagram 1080x1350 + LinkedIn PDF.

## Motion presets for reels (8, deterministic, 30 fps, rendered frame-by-frame from HTML/CSS/WAAPI in Chromium, composited over stock with ffmpeg)
1. word-rise: words rise 24px with blur 8->0 and opacity, 40 ms stagger, ease cubic-bezier(.2,.8,.2,1).
2. counter: number counts up with easing, unit slides in, underline draws.
3. highlight-sweep: red marker sweeps behind a key phrase.
4. line-draw: SVG stroke draws a path / arrow / timeline.
5. mask-wipe: scene change by a soft-edged diagonal mask or brand-red bar sweep.
6. push-zoom: slow Ken Burns on footage with parallax on the text layer (1.00 -> 1.06).
7. card-stack: UI-like cards (invoice, GSTR-2B row, checklist) slide in with soft shadow, Apple style.
8. logo-outro: logo mark builds from strokes, tagline word-rise, URL.
Rules: every motion lasts 300-700 ms, holds long enough to read (≈ 0.35 s per word + 0.8 s), sync beats to voiceover line starts, captions burned in (word-by-word active highlight), safe zones for Reels/LinkedIn, no more than 2 animated elements at once, cut on action, subtle whoosh-free (silent until owner voiceover).

## Quality bar
Each template is screenshot/frame-checked at phone size; text never overflows (auto-fit with min sizes); contrast AA on footage (adaptive scrim); looks like a premium brand's motion package, not a template app.

## Reference direction (owner): josephswork, Tom Lulofs, top SaaS launch-film motion designers
Style = premium SaaS product-launch motion, adapted to Dhiti's travel-operations stories:
- Abstracted UI: simplified, beautiful versions of real artefacts (airline invoice, GSTR-2B row, booking profile, reconciliation sheet, email) built as HTML cards, animated in and assembled like a product demo.
- Depth: subtle 3D perspective tilt (rotateX/Y 6-12deg), soft layered shadows, depth-of-field blur on background layers, glass panels, grain, glow from a Dhiti-red gradient light source.
- Camera: virtual camera moves across one big canvas (pan, push-in, zoom-through a card into the next scene) instead of plain cuts.
- Kinetic type: large stacked headlines, word/line masks, weight and colour emphasis, tight tracking; numbers that count and morph.
- Cursor and interaction cues: an animated pointer clicks, toggles, ticks a checklist, highlights a row.
- Spring physics easing (overshoot 3-6%) and expo-out curves; motion on beats; holds long enough to read.
- Backgrounds: off-white or deep warm black with a faint grid, soft red gradient orbs moving slowly.
- Stock footage used sparingly as texture/b-roll inside masks or cards, not as the main visual.
To match taste exactly, the owner will send screen recordings; extract frames with ffmpeg (1-2 fps + scene-change frames) and study timing, easing, type scale and transitions before building.

## House visual language (owner screenshot of the new website service cards, 2026-11-28)
The creatives must feel like the new website: abstracted UI cards on a soft Dhiti-red gradient with a faint dot grid.
- White rounded cards (radius ~20px), soft red-tinted shadow, a small header ("Supplier statement", "Monthly client report", "Second check") with a grey "Example" pill.
- Rows with status pills: green "Matched/Verified/Done", red "Flagged/Merged", amber dot for in-progress; red check-circle ticks for completed steps; stacked offset chips for checklists; chat bubbles for support; a red area-line chart for reporting.
- Icon tile in a soft red rounded square, numbered "01..06" in light grey, bold tight headline, grey body, red text link with chevron.
These card types become reusable components for carousel slides, graphics and reel scenes (animated in like a product demo).
Each service has its own signature card: Back-office = checklist chips; Accounts = statement rows Matched/Flagged; Reporting = chart card; Customer support = chat bubbles; Sales = lead/CRM rows with avatars; Quality = "Second check" verification list.

## Reel direction update (owner, 2026-11-28)
Blog-promotion reels are FOOTAGE-LED: about 30 s (22-35 s), 1080x1920, 30 fps, built mainly from the best Magnific stock footage
(authentic, cinematic, Indian/South Asian people where people appear, real offices/airports/hotels/desks, no AI-generated clips),
4-6 shots that tell the blog's story (hook problem -> cause -> fix -> payoff -> CTA). Motion graphics (kinetic type, UI cards,
counters, highlight sweeps, word-by-word captions) sit ON TOP of the footage and never hide it; one UI card moment max.
The voiceover script is written for the owner to record (ElevenLabs voice "Anika" or own voice); later this step may be automated
through the owner's own ElevenLabs account (never Magnific generation).

## Video plan v2 (owner: video for EVERY blog, best possible) — to implement with the design system
Every blog gets one hero reel (always), plus cut-downs from the same render. Video is the primary social asset.
1. Story arc, about 30 s, cut every 2-4 s on the voice's beats:
   0-2.5 s HOOK: a bold, specific line on striking footage ("11 flights. ₹0 tax credit."), text visible from frame 0, no logo.
   2.5-8 s PROBLEM: the real moment (desk, inbox, airport counter) the reader recognises.
   8-14 s WHY: the hidden cause, one UI card or counter animates in over footage.
   14-24 s FIX: 3 fast steps, each a shot + one short line (numbered chips).
   24-28 s PAYOFF: what changes (time saved, credit kept, fewer errors), stated only if sourced or clearly illustrative.
   28-32 s CTA end card: Dhiti logo build, "Read the full guide" + blog URL, loops cleanly back to the hook.
2. Footage quality bar: 4K/HD sources, no watermark, varied shot sizes (wide, medium, close-up of hands/documents/screens), consistent light and motion direction, Indian/South Asian people where people appear, never AI-generated. One consistent warm "Dhiti grade" LUT applied to every clip (ffmpeg) so all reels look like one brand.
3. Captions: word-by-word burned-in captions synced to the owner's voiceover (forced alignment from the script + audio), key words in Dhiti red, inside platform safe zones; also export an .srt file for LinkedIn/YouTube.
4. Sound: owner voiceover at -14 LUFS; optional licensed stock music bed ducked under the voice (owner to confirm music source; never generated); subtle stock UI clicks on card animations.
5. Outputs per blog from one render: 9:16 1080x1920 (Reels, Shorts, LinkedIn), 4:5 1080x1350 and 1:1 1080x1080 smart crops for feeds, a 16:9 1920x1080 version for YouTube/blog embed, a cover frame (thumbnail) with the hook text, and the .srt.
6. Blog embed: the 16:9 version is placed near the top of the blog post with VideoObject structured data (helps SEO and time on page) once hosting is decided (YouTube unlisted/public is the simplest).
7. Quality gate before review: frame sheet + safe-zone sheet checked, no text overflow, every on-screen number covered by the claims ledger, hook readable in under 1.5 s.

## Video plan v2.1 (owner, 2026-11-28) — overrides v2 where different
- ONLY 9:16, 1080x1920, 30 fps. No 4:5, 1:1 or 16:9 versions.
- Frame 0 to 0.30 s: a designed THUMBNAIL frame (bold hook text + best still from the footage, Dhiti style) so the platform cover and the first impression are premium; then cut straight into the hook.
- Each stock footage shot stays on screen 3-4 s at most (often 1.5-3 s). Between shots, short branded motion-graphic moments (0.8-2 s: kinetic headline, number counter, UI card, highlight sweep, mask wipe transition) keep it engaging.
- Engaging pacing: something changes every 1-2 s (cut, text beat, zoom, card).
- Background music: a licensed music bed chosen per mood (energetic/confident/calm), ducked under the voice (voice -14 LUFS, music about -28 LUFS under speech, swell at hook and CTA). Source: owner-licensed tracks uploaded once to the Media Library under "music" (Magnific stock has no music; never generated). Until tracks exist, render without music.
- SFX: subtle whoosh on transitions, soft click/pop on card and chip animations, riser into the CTA. Made procedurally in code with ffmpeg (filtered noise sweeps, short tones), so no licence issue and no AI generation; kept quiet (about -30 LUFS).
- Magnific stock "motion_graphics" clips may be used sparingly as textures/backgrounds, never as the main message.

## Reel rules v5.1 (independent review fixes, 2026-12-01) — overrides earlier reel notes where different
- **Captions carry only what is not on screen.** The headline is the sound-off caption. Word-by-word captions are
  burned in only with the owner's voiceover, and only for scenes whose spoken words are mostly not already on
  screen (the .srt keeps every spoken line). No red pill or band on captions: the active word is marked by opacity
  (earlier words dim to 68 %); red is reserved for at most one key word per scene. Spoken numbers show as the
  on-screen digits ("fourteen" -> "14").
- **Numbers are never shown untrue.** A counter shows the final value with its unit from its first frame (clean
  reveal: rise, de-blur, underline draw). Digits count up only with `count: true` for a measured quantity, linearly,
  so no in-between value holds for more than 2 frames; never for deadlines, days or legal values.
- **One continuous highlight band per phrase per line**: the phrase span's own background with
  `box-decoration-break: clone`, sweeping in by `background-size`; it never breaks into word blocks, never runs into
  a trailing space and never clips a glyph (fit boxes in the reel do not clip). Punctuation after a highlight joins
  it. A render check compares the band boxes with the glyph boxes and the line above.
- **The wordmark keeps one corner for the whole reel** (thumbnail, hook, every footage scene); it never jumps sides.
- **Clean transitions**: the outgoing headline fades out in the last 0.16 s before the next scene's text rises in
  (rise 24 px, blur 4 px, 440 ms), so a frame never holds two ghosted texts.
- **Phone-readable cards**: row text 46 px, title 52 px, status pills and the "Example" label 32 px at 1080 wide;
  at most 4 rows; the card is ~81 % of the frame width, centred in the safe band, and its content arrives with it
  (never an empty white card).
- **Interlude frames use the whole frame**: light interludes sit on the soft Dhiti-red gradient that deepens toward
  the bottom; dark ones carry a red glow low in the frame.
- **Thumbnail**: at most 3 balanced lines (124 px, stepping down until it fits), a strong scrim under the text
  block, no decorative inset border.
- **End card**: CTA 66 px (never under 52 px), the article URL (from the caption's blog link) at 38 px in the red
  pill, never the blog index.

## Monthly reel styles; December 2026 = film (owner, 2026-12-02)
The reel style changes every month: the engine picks it from the planned publish month (`reelStyleByMonth` in
`engine/src/config.js`, style library `engine/src/render/reel-styles.js`); a month without an entry uses the default
(`classic`). Each month's style is proposed to the owner before the 1st and added only once approved
(`playbook/video.md` section 8).

### Film style (owner reference film): the December 2026 style
The owner's own launch film set this look: calm, premium, Apple x Stripe. Built once in the engine
(`src/render/film*.js`, `templates/film/`), spec fields in `playbook/video.md` section 9.
- Type: SF Pro Display only (Regular/Medium/Bold), headlines 92-104 px Medium with -0.028em tracking, word-by-word rise
  with de-blur (about 0.1 s per word), one red key word per scene; text leaves with a quick zoom-up blur.
- World: cream to peach to coral gradient with slow-drifting soft light and fine grain; white product cards (radius 44,
  soft red-tinted shadow) with numbered section titles; frosted-glass cards over short footage moments.
- Motion: expo-out entrances (0.5-0.65 s), cards swipe left with blur and a slight 3D turn, glass card grows into a
  white sheet that becomes the gradient, footage revealed through a growing rounded window, cards fly into a stack and
  collapse into the red dot that becomes the logo's leaf, digit roll with heavy motion blur, ticks drawn on pills,
  dark end card rising from the bottom with a red glow. Something changes every 1-2 s.
- Thumbnail: the hook's fully built frame for 0-0.30 s, then a blur dissolve and the live build.
- Sound: original music composed in code per film (no samples, no generation) plus procedural UI SFX, mastered to
  about -16 LUFS; the owner's voice on top with the music ducked.
