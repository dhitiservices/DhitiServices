# Dhiti Studio: UI audit and redesign spec (v5.1, with the v6 Apple redesign in part V6)

> **v6 (3 Dec 2026): read part V6 first.** It overrides the colour, radius, elevation and navigation parts of C, D and E
> (warm cream canvas, ink as the action colour, flat page lists). Everything else in this file still holds.

Owner brief: "make it much better, think like the best UI designer in the world". Apple x Stripe x Notion, SF Pro
Display only, very simple English, easy flow, great on iPhone, owner-only app, nothing decorative that does not work.

This file is binding for the next dashboard build, together with `marketing/ARCHITECTURE.md` (v3.2 language rules,
v5 and v5.1 addenda). Where this spec and the contract differ, the contract wins and this file is fixed.

- Part A: what the app looks like today, measured (audit).
- Part B: design principles.
- Part C: tokens (type, spacing, radii, colour, elevation, motion).
- Part D: components.
- Part E: screens, with layout and exact copy.
- Part F: copy changes (old to new).
- Part G: where every review finding and lead decision lands.
- Part H: build order and acceptance checks.

**Evidence.** Every screen and state was shot from the demo build (`VITE_DEMO=1`, served with the exact CSP from
`netlify.toml`) at 1440x900 and iPhone 14 Pro (393x852 @3x), light and dark: 255 screenshots plus the remove-media and
lessons flow set (`flow/`). They live in the session scratchpad (`v51/ui/before/`, not committed: they are working
evidence, and the build that made them uses the licensed fonts). File names are cited below as `before/<name>`.
The tour script (`v51/ui/shoot.mjs`) also measured every visible tap target and every rendered font size per screen.
The older flow script (axe-core, WCAG 2.2 AA) reports **0 violations on all 26 checked states**, so accessibility of
colour contrast and labels is a strength to keep, not a problem to fix.

---

## A. Audit (honest, measured)

### A.1 What is already good (keep it)

- The owner's words are used almost everywhere ("Ready for you", "Needs your voice", "Sent back", "Live").
- Safety: the approve gate, the remove-media confirm with file names and MB, idle lock, undo toasts on reversible
  actions, focus starts on the safe button in confirms, no page errors and no CSP violations in the whole tour.
- Real, honest numbers: storage and scorecard carry "Measured" / "Estimate" labels.
- Desktop keyboard flow (J/K, A, R, U, E, Cmd+K) is fast.
- Bottom sheets on phone really do drag to close (`Sheet.jsx` uses drag controls), so the grab handle earns its place.
- Dark mode is complete; nothing breaks in dark.

### A.2 Real bugs found in the tour (fix first, they are visible to the owner)

| # | Bug | Evidence | Cause |
|---|---|---|---|
| B1 | On desktop the sticky day header in the Review list paints over the row under it ("Wed, 9 Dec · Hotel operations" on top of "Reel / Ready for you"). | `before/desktop-light-037-…-scrolled.png`, `before/desktop-light-048-…-live-.png` | `Review.jsx` group header uses `lg:bg-transparent lg:backdrop-blur-none` while staying sticky. |
| B2 | iPhone reel viewer: the "More" (…) button is cut off the right edge, because "Upload your voice" is wider than the space. | `before/iphone-light-036-item-04-reel-needs-your-voice-.png` | Action bar has fixed button widths and no wrap rule. |
| B3 | Script hint reads "Best length: 22 to 35 seconds (15 to 40 works)". "works" is a typo and the numbers in brackets are seconds the render accepts, not words. | `before/desktop-light-036-…` | `VideoViewer.jsx` line 210. |
| B4 | Sign-in card says "We'll email you a 6-digit code. No password needed." directly above a password field (production). | `pages/Auth.jsx` line 295 vs 318 | Text not updated when password sign-in came back. |
| B5 | Home hero says "1 blog is ready for you" while the Review badge says 6. Both are true, but the owner sees two numbers for "what needs me". | `before/desktop-light-004-home-full.png` | Hero counts blogs, badge counts every piece. |
| B6 | Storage card says "Nothing to do. We clear old copies every night." With D4 the nightly clean-up is off by default, so this is untrue. | `before/desktop-light-004-…` | Copy predates D4. |
| B7 | Scorecard shows "Stock credits per blog 520 · Estimate". D9 removes list-price figures (the measured balance did not move for stock downloads). An odd cell count leaves an empty bottom-right cell. | `before/desktop-light-004-…` | Fixture + `METRICS` list. |
| B8 | A live blog still shows "Check before approving" (48 words, minimum 1,000...), "No fact list ... before you approve" and an Edit button. It makes the owner think something broken went out. | `before/desktop-light-048-item-10-…-live-.png` | Approval panels are not hidden for approved, published and posted items. |
| B9 | iPhone tab bar: page text shows through it ("Coming up", "Ready for you" ghosting behind the labels). | `before/iphone-light-003-home.png`, `before/iphone-light-024-review-list-foryou.png` | Glass at 93% alpha over high-contrast text. |
| B10 | iPhone Review list keeps a grey "selected" background on the last opened row after going back. | `before/iphone-light-024-…` | Desktop "active" style leaks to phone. |
| B11 | "Free up space" card squeezes its text to 3 to 4 words per line in the desktop viewer column. | `before/flow/desktop-07-blog-media-card.png` | `sm:flex-row` reads the viewport, not the column. |
| B12 | "You haven't downloaded a copy yet" shows even after the owner downloaded (separate sheets reset the flag). | review 2, finding 1 | `downloaded` is sheet-local state. |

### A.3 Hierarchy

- Home has five equal-weight blocks under the hero (Coming up, Storage, This week's numbers, This week's research,
  Recently). Nothing says which matters. On iPhone the hero alone fills the first screen (`before/iphone-light-003-home.png`):
  the owner sees one task and four pill buttons, then must scroll past Storage and Numbers to see the week.
- "Also waiting" is a row of pills at 32 px height. They are the second most important thing on the screen and they
  look like tags.
- The Review viewer at 1440 px is four columns: sidebar 252, queue 360, article ~460, details 340
  (`before/desktop-light-028-…`). The thing being reviewed gets the narrowest column. A 34 px article title wraps to
  two lines in it.
- On the reel waiting for a voice, the script fills the first screen; the reel itself is not visible until the owner
  scrolls. The owner is asked to record before they have watched (`before/iphone-light-036-…`).

### A.4 Typography

- Measured: **20 different font sizes** on screen (10, 10.5, 11, 11.5, 12, 12.5, 12.6, 13, 13.5, 14, 14.5, 15, 17, 19,
  21, 22, 28, 30, 34, 36 px). The config has a 7-step scale, but most components use arbitrary `text-[12.5px]` values.
- Body text on iPhone is 15 px. iOS body is 17 pt; the owner reads long blogs on the phone.
- Lots of 10 to 11.5 px text: tab labels 10.5, chips 11, timestamps 11, eyebrows 11 uppercase, kbd 10.5.
- Uppercase letter-spaced eyebrows ("GOES LIVE", "WEBSITE CHECKS", "YOUR VOICE") are used as section labels in the
  viewer. They read as shouting next to SF Pro and are hard to scan.
- Weight: Medium (500) stands in for Semibold, so headings, labels, buttons, chips and nav all sit at 500. There is
  almost no contrast between a label and a heading except size.

### A.5 Spacing and rhythm

- Card paddings vary: 12, 14, 16, 20, 24, 28 px. Section gaps vary from 24 to 48. The eye cannot find a rhythm.
- Settings is one 2,950 px page (`before/desktop-light-022-page-settings-full.png`): 9 sections, no index, no
  grouping by how often the owner needs them.
- Ready to post on desktop uses one 270 px card per row and leaves 70% of the width empty
  (`before/desktop-light-012-page-ready-full.png`).

### A.6 Colour

- Brand red is used for at least 9 different meanings: primary button, "Ready for you" chip, "Needs your voice" chip,
  "Needs your OK" chip, review badge, links ("Calendar", "See all"), category labels, the "Planned" legend dot, the
  "Remove 3.5 MB" delete button, errors. When everything is red, nothing is urgent.
- The delete button (`Remove 3.5 MB`, `before/flow/iphone-12-carousel-confirm.png`) is the same filled red as
  Approve and Review now. Review 2 rates this high.
- Coming up rows carry five small chips each with a coloured dot (`before/desktop-light-004-…`): 15 dots in one card.

### A.7 Density and targets

- Measured on iPhone: Review filter segments 89x28, viewer Previous/Next 32x32, "Download 2" / "Copy text" / "I posted
  it" 32 px tall, time chips in Approve 87x28, Library filters 32 px, Search 36x36, "Pause LinkedIn posting" switch
  44x26, Calendar content chips 40x24. Rule for touch is 44x44.
- Desktop: nav rows 34 px, most buttons 32 or 36 px (fine with a mouse, but the same sizes ship to the phone).

### A.8 Motion

- Good: springs on press, enter-only page transition, reduced motion respected.
- Not earning its place: login aurora blobs drift for 26 to 38 s, an 18 s "sheen" sweeps the Home hero, a breathing
  halo on the splash, grain overlays. They run on the owner's battery and say nothing.

### A.9 Empty, loading, error states

- Present and mostly well written (LoadError, "You're all caught up", offline badge). Gaps: storage card when usage is
  unknown, scorecard when no week exists, Lessons with zero candidates, Ready with nothing to post.

### A.10 Copy

- Internal words still visible: "Playbook updates", "playbook", "Magnific" (Settings rules, cover photo note "A stock
  photo we paid for on Magnific"), "IST" (Approve sheet), "Media" ("Remove media", "Media removed").
- Sign-in sells the app to its owner ("Your marketing, on autopilot. Approved by you.", feature list). The owner
  already owns it; this is decoration.
- Ambiguous numbers: "75% ↗ from 57%" (from when?), "Rounds of changes per piece 0.4", "934 MB of 1 GB used · 91.2%"
  (1 GB is 1,024 MB here; 934/1000 is 93.4%).
- Undo copy on approving a guide change points to "reject a future suggestion or ask us" (wrong and unclear).

### A.11 Navigation

- 9 destinations in two sidebar groups ("Work", "Your input"). The Lessons badge (2) counts guide changes, not lessons.
- iPhone: 4 tabs + More. Lessons (which needs the owner's OK) is hidden in More, behind a badge on "More" that does not
  say what it is.
- iPhone top bar is a 52 px strip holding only the app mark and a search button; the page title appears in it only
  after scrolling. About 100 px of the most valuable screen space shows nothing useful.
- Viewer on iPhone puts Previous/Next chevrons at the top right: the hardest place for a thumb to reach.

### A.12 The daily owner flow, timed by taps (iPhone, today)

Open app -> Home hero "Review now" (1) -> blog opens (fact banner + article) -> scroll -> Approve (2) -> Approve
sheet: day + time + LinkedIn toggle + carousel warning -> Approve (3) -> app jumps to the next item (carousel) ->
swipe pages -> Approve (4) -> graphics x2 (5, 6) -> reel waiting for voice: script first, reel not seen -> Copy script
-> leave app to record -> come back -> find the reel again (Home pill or Review) -> Upload your voice (7+) -> file
picker -> done. There is no "You're done for today" moment, and the step the owner most often forgets (the voice) is
the one most buried.

---

## B. Design principles

1. **One screen, one question.** Every screen answers "What do I need to do now?" first. Everything else sits below,
   quieter.
2. **One count everywhere.** "Needs you" is one number, computed once (`needsYouCount`), shown on the app badge, the
   Review tab, the Today headline and the document title. It counts things the owner must act on: pieces ready for
   review, reels waiting for a voice, LinkedIn posts waiting for an OK, guide changes, suggested lessons.
3. **Ink acts, red warns.** The primary action is warm ink (black in light, warm white in dark). Dhiti red appears
   in three places only: the logo, the "needs you" badge, and danger (errors, delete). A filled red button always
   means "this deletes something for good". Never anything else.
4. **Thumb first.** On a phone every primary action sits in the bottom 40% of the screen, every target is at least
   44x44, and Next / Previous are swipes plus a bottom button, never top-corner chevrons.
5. **Honest numbers.** Every number says where it came from (Measured / Estimate / Not connected / Not measured), what
   it compares to ("last week"), and uses whole words when a decimal confuses ("2 of 5 pieces needed changes").
6. **Nothing decorative that does not work.** No drifting blobs, sheens, grain, tilted photo cards, unlabelled
   dots. A gradient is allowed only on the one "Needs you" card, where it marks the single most important surface.
7. **Calm density.** Fewer, larger elements. One accent per card. Generous, rhythmic space (8 pt grid).
8. **The owner's words.** Very simple English. No internal words (see F).

---

## C. Tokens

Implement as CSS variables in `src/index.css` (`:root` light, `:root[data-theme="dark"]` dark) and map them in
`tailwind.config.js`. Remove every arbitrary `text-[..px]`, `rounded-[..px]`, `h-[..px]` that duplicates a token.

### C.1 Type (SF Pro Display only; 400, 500, 700)

The licensed faces are Regular, Medium and Bold. Keep the `semibold -> 500` remap. Use **700 for titles and big
numbers, 500 for labels and buttons, 400 for reading text.** Display cut at small sizes runs tight, so small sizes get
slightly positive tracking.

| Token | Size / line | Tracking | Weight | Use |
|---|---|---|---|---|
| `display` | 40 / 46 | -0.026em | 700 | Today headline on desktop only |
| `title-l` | 34 / 40 | -0.022em | 700 | Page title (large title) |
| `title-1` | 28 / 34 | -0.020em | 700 | Today headline on phone, sheet titles on desktop |
| `title-2` | 22 / 28 | -0.016em | 700 | Card titles, sheet titles on phone, section titles |
| `title-3` | 19 / 25 | -0.010em | 500 | Sub-section titles, row titles in big lists |
| `headline` | 17 / 22 | -0.006em | 500 | Row titles, button labels (lg), nav |
| `body` | 17 / 25 phone, 15 / 22 desktop (>=1024) | -0.004em | 400 | All reading text in the app |
| `callout` | 15 / 20 | 0 | 400 / 500 | Secondary lines, button labels (md) |
| `footnote` | 13 / 18 | +0.004em | 400 / 500 | Meta lines, timestamps, hints, chips |
| `caption` | 12 / 16 | +0.012em | 500 | Tab bar labels, legends. **Nothing renders below 12 px.** |
| `number-l` | 34 / 38 | -0.02em | 700, `tnum` | Meter and scorecard values |
| `article` | 18 / 30 phone, 19 / 32 desktop | -0.008em | 400 | Blog preview body; h2 26/32 700, h3 21/28 700 |

Rules: no uppercase eyebrows (use `footnote` 500 in `ink-3`, sentence case). `tnum` on every number in a list,
meter, table or timer. `text-wrap: balance` on titles, `pretty` on paragraphs (already there). Max line length for
reading text 68ch.

### C.2 Spacing (8 pt grid, 4 pt half-steps)

`space-1` 4, `space-2` 8, `space-3` 12, `space-4` 16, `space-5` 20, `space-6` 24, `space-8` 32, `space-10` 40,
`space-12` 48, `space-16` 64.

| Use | Phone (<768) | Tablet (768 to 1023) | Desktop (>=1024) |
|---|---|---|---|
| Page side gutter | 16 (+ `env(safe-area-inset-left/right)`) | 24 | 40 |
| Page top (below bar) | 8 | 16 | 40 |
| Section gap | 32 | 40 | 48 |
| Card padding | 16 | 20 | 24 |
| Gap between cards in a stack | 12 | 16 | 16 |
| List row height (min) | 56 single line, 68 two lines | same | 48 single, 60 two |
| Row inner gap (icon to text) | 12 | 12 | 12 |
| Content max width | 100% | 720 | reading 680, pages 1040 |
| Bottom space above tab bar | 84 + safe-area-bottom | same | 48 |

### C.3 Radii

`r-xs` 6 (kbd, tiny tags), `r-sm` 10 (chips, small buttons, inputs inside cards), `r-md` 12 (buttons, inputs,
segmented), `r-lg` 16 (cards, thumbnails), `r-xl` 22 (hero card, media frames), `r-sheet` 14 on phone sheets' top
corners (iOS), 20 on desktop dialogs, `r-full` 999 (pills, avatar, badges). Nested radius = outer minus padding
(a 16 radius card with 12 inset holds 4 radius children; round up to 6).

### C.4 Colour

All pairs below were checked for WCAG contrast (ratio in brackets, text on the given background).

**Light**

| Token | Value | Use |
|---|---|---|
| `canvas` | `#FAF7F2` | App background |
| `surface` | `#FFFFFF` | Cards, sheets, lists |
| `surface-2` | `#F3EFE8` | Grouped background, sunken wells, quote boxes |
| `fill` | `rgb(22 17 16 / 0.05)` | Control backgrounds (segmented, secondary button) |
| `fill-strong` | `rgb(22 17 16 / 0.09)` | Pressed state |
| `hairline` | `rgb(22 17 16 / 0.08)` | Card outline, row separators |
| `separator` | `rgb(22 17 16 / 0.14)` | Input outline, strong dividers |
| `ink` | `#161110` | Titles, primary text (17.5:1 on canvas) |
| `ink-2` | `#4A403E` | Body secondary (9.4:1) |
| `ink-3` | `#6B605D` | Meta, hints (5.7:1 canvas, 5.3:1 surface-2) |
| `ink-4` | `#8F8481` | Placeholder, disabled, icons only (3.4:1, never for text people must read) |
| `accent` | `#161110` | Primary button fill, selected states, focus ring |
| `on-accent` | `#FFFFFF` | Text on accent (18.7:1) |
| `brand` | `#EE0800` | Logo, needs-you dot, meter fill when full |
| `badge` | `#C20600` | Needs-you count badge background, white text (6.3:1) |
| `danger` | `#C20600` | Danger text and icons (5.9:1 canvas), danger button fill (white 6.3:1) |
| `danger-tint` | `#FDECEA` | Danger notice background (danger text 5.5:1) |
| `ok` / `ok-tint` | `#0B6A3E` / `#E7F3EC` | Approved, done (5.9:1) |
| `warn` / `warn-tint` | `#864E00` / `#FBF1E1` | Sent back, check this (6.1:1) |
| `info` / `info-tint` | `#1C5CC8` / `#E8EFFB` | Live, scheduled, links (5.3:1) |

**Dark**

| Token | Value | Use |
|---|---|---|
| `canvas` | `#100C0C` | App background |
| `surface` | `#1A1514` | Cards, lists |
| `surface-2` | `#221C1B` | Raised rows, wells |
| `surface-3` | `#2B2423` | Sheets, dialogs, menus (elevation by lightness, not shadow) |
| `fill` / `fill-strong` | `rgb(255 240 235 / 0.07)` / `/ 0.12` | Controls |
| `hairline` / `separator` | `rgb(255 240 235 / 0.08)` / `/ 0.14` | Lines |
| `ink` | `#F6F1EC` | (17.3:1 on canvas) |
| `ink-2` | `#CEC5C0` | (10.7:1 on surface) |
| `ink-3` | `#A0968F` | (6.3:1 surface, 5.3:1 surface-3) |
| `ink-4` | `#7A706C` | Placeholder, disabled, icons only |
| `accent` / `on-accent` | `#F6F1EC` / `#161110` | Primary button (16.7:1) |
| `brand` | `#FF3322` | Logo, needs-you dot |
| `badge` | `#D92314` | Count badge, white text (5.0:1) |
| `danger` | `#FF5A48` text (5.9:1 on surface); fill `#D92314` with white (5.0:1) |
| `danger-tint` | `#3C1210` | (danger-text `#FF705E` on it 6.0:1) |
| `ok` / `ok-tint` | `#34C77B` / `#15301F` | (6.5:1) |
| `warn` / `warn-tint` | `#FFB340` / `#3A2A10` | (7.8:1) |
| `info` / `info-tint` | `#6EA8FF` / `#142340` | (6.5:1) |

Brand-coloured text (`brand-ink` today) is retired: links are `info` in body copy and `ink` with an arrow in
navigation ("See all ->"). Category labels are `ink-3`.

`theme-color` meta: light `#FAF7F2`, dark `#100C0C` (unchanged).

### C.5 Elevation

| Level | Light | Dark | Use |
|---|---|---|---|
| 0 flat | none | none | Rows inside a card |
| 1 card | `0 0 0 1px hairline, 0 1px 2px rgb(46 26 20 / .04)` | `0 0 0 1px hairline` on `surface` | Cards |
| 2 raised | `0 0 0 1px separator, 0 8px 24px -8px rgb(46 26 20 / .18)` | `surface-2` + hairline | Menus, popovers, toasts |
| 3 modal | `0 0 0 1px separator, 0 24px 64px -16px rgb(46 26 20 / .32)` | `surface-3` + separator | Sheets, dialogs, palette |
| Scrim | `rgb(22 17 16 / .32)` + 8 px backdrop blur | `rgb(0 0 0 / .56)` | Behind level 3 |

Glass (backdrop blur) only on the phone top bar and tab bar, at **97% alpha in light and 96% in dark** with
`saturate(180%) blur(24px)`, and a hairline. This fixes B9 (no readable text through the bar).

### C.6 Motion

| Token | Duration | Easing | Use |
|---|---|---|---|
| `press` | 100 ms | `cubic-bezier(.2, 0, 0, 1)` | Scale 0.97 on buttons, 0.98 on rows |
| `quick` | 160 ms | `cubic-bezier(.2, 0, 0, 1)` | Hover, colour, chip, toggle |
| `standard` | 240 ms | `cubic-bezier(.2, 0, 0, 1)` | Page enter (opacity + 8 px), segmented thumb |
| `sheet` | 380 ms in / 240 ms out | spring `stiffness 380, damping 38` in; `cubic-bezier(.4, 0, 1, 1)` out | Sheets, dialogs, phone viewer push |
| `success` | 600 ms | spring | Check mark draw on Approve, then the row leaves |
| `progress` | linear | | Upload, meter fill on first paint (600 ms, once) |

Rules: animate only `transform` and `opacity`. Nothing loops except a spinner, an upload bar or the "Making it" dot
(1.6 s pulse). Remove `aurora-blob` drift, `mesh-sheen`, `splash-halo`, `grain`, `aurora-grid`. Under
`prefers-reduced-motion: reduce` every transform becomes a 120 ms crossfade.

Haptics: none available on iOS Safari web; do not fake them with sound.

### C.7 Icons

lucide-react, 20 px in rows and buttons (18 px in md buttons, 24 px in tab bar), stroke 1.75 (2 at 18 px and below).
An icon never appears without a text label except Search, Close, More (…), Back, Play, and each has an `aria-label`.

---

## D. Components

Each component lists sizes, states and the exact rules. "Phone" means `(pointer: coarse)` or width < 1024.

### D.1 Buttons

| Variant | Look (light / dark) | Use |
|---|---|---|
| `primary` | `accent` fill, `on-accent` text, no gradient, no glow | The one main action on a screen or sheet: Approve, Review now, Upload your voice, Save |
| `secondary` | `fill` background, `ink` text | Ask for changes, Copy text, Download, Cancel (in sheets) |
| `plain` | no background, `ink` text, `fill` on hover/press | Tertiary: See all, Show more, Back |
| `danger-quiet` | `surface` background, 1px `danger` at 40% outline, `danger` text, trash icon | Opens a delete flow: "Delete files..." |
| `danger` | `danger` fill, white text, trash icon | **Only** the final button inside a Delete sheet, after the gate (D.10) |

Sizes:

| Size | Height | Padding x | Radius | Label | Icon |
|---|---|---|---|---|---|
| `lg` (phone default) | 50 | 20 | 14 | `headline` 17/500 | 20 |
| `md` (desktop default) | 40 | 16 | 12 | `callout` 15/500 | 18 |
| `sm` (desktop only, in dense rows) | 32 | 12 | 10 | `footnote` 13/500 | 16 |

On phone, `md` and `sm` render as `lg`, or keep their visual size with an invisible hit area of at least 44x44
(`::after { inset: -6px }`). States: hover (desktop) darkens fill 6%; pressed scales 0.97; focus-visible shows a 2 px
`accent` ring with 2 px offset; disabled is 40% opacity with `cursor: not-allowed` and **always a reason nearby**
(e.g. under a disabled Approve: "Record your voice first"). Loading replaces the icon with a spinner and keeps the
label ("Approving..."). Keyboard hints (`Kbd`) show only on desktop and only on `primary`/`secondary` md.

Approve has one special touch: on success the check icon draws (`success`), the label becomes "Approved", then the
viewer moves on after 450 ms.

### D.2 Cards

`surface`, `r-lg`, elevation 1, padding per C.2. Header: title `title-2` (or `headline` in dense cards) + optional
right-side `plain` button. One accent per card: either a status chip or a coloured icon tile, never both in the same
header. Cards never nest cards; inside a card use rows and wells (`surface-2`, `r-sm`).

Container rule (fixes B11): cards that sit in the viewer column use CSS container queries (`container-type:
inline-size` on the column; plain CSS in `index.css`, no new dependency). Buttons sit beside text only when the
container is at least 560 px wide; otherwise they stack under the text, full width on phone.

### D.3 Lists (inset grouped, iOS style)

A list is a card with rows separated by a hairline that starts at the text (inset 16 + icon 32 + 12 = 60 px), not at
the card edge. Row anatomy: leading (icon tile 32x32 `r-sm` `fill`, or thumbnail 44x44 / 56x40 for blogs), title
`headline`, subtitle `footnote ink-3`, trailing (chip, value or chevron). Whole row is the target; min heights per
C.2. Pressed state `fill`. Selected state (desktop only): `fill-strong` + 3 px `accent` bar on the left, inside the
radius. Phone rows have no persistent selected state (fixes B10).

Sticky section headers (Review queue, Calendar) are opaque (`canvas` at 100% with a bottom hairline when stuck) on
every breakpoint (fixes B1).

### D.4 Status chips (pills)

Height 24 (phone 26), padding 10, `r-full`, `footnote` 500, a 6 px dot before the label. Background is the tint,
text is the tone colour. One chip per row.

| Status (data) | Label | Tone |
|---|---|---|
| `pending_review` | Ready for you | **neutral with brand dot**: `fill` bg, `ink` text, `brand` dot |
| `awaiting_voiceover` | Needs your voice | neutral with brand dot |
| social post `pending_review` | Needs your OK | neutral with brand dot |
| `generating` | Making it | neutral, `ink-3` text, pulsing `ink-3` dot |
| `changes_requested` | Sent back | warn |
| `approved` | Approved | ok |
| `approved` + `scheduled_for` | Goes live Mon 7 Dec | ok |
| `published` | Live | info |
| `rejected` | Not used | neutral, no dot |
| `failed` | Something went wrong | danger (the only red chip) |
| media removed | Files deleted | neutral, no dot |
| lesson `candidate` | Suggested | neutral with brand dot |
| lesson `active` | Following | ok |
| lesson `retired` | Not used | neutral |
| proposal `pending` | Needs your OK | neutral with brand dot |
| proposal `applied` | In the guide | info |
| social post `needs_voiceover` | Record your voice first | warn |

### D.5 Count badge

Min 20x20, `r-full`, `caption` 700, `tnum`, `badge` background, white text, 2 px ring in the surface colour.
Shown only for the needs-you count (Review tab, Today tab on phone, app title). Other counts (Ready to post, Guide
changes) use a neutral badge (`fill-strong`, `ink-2`).

### D.6 Segmented control

Height 36 desktop, 40 phone (segments are the full height, so 44 hit area with 2 px outer padding), `fill` track,
`surface` thumb with elevation 1, `callout` 500, counts in `ink-3` after the label. Max 4 segments on phone; if the
labels do not fit at 393 px, it scrolls horizontally with 16 px edge fade.

### D.7 Sheets and dialogs

- **Phone:** bottom sheet, `surface` (dark `surface-3`), top radius 14, grab handle 36x5 `ink-4` (drag to close works
  today; keep). Two heights: `medium` (content up to 60% of the viewport) and `large` (92%, then content scrolls). The
  footer is sticky: hairline on top, padding 12 16 + `safe-area-inset-bottom`, primary button full width on the
  right half or full width alone, secondary on the left. Title `title-2`, description `callout ink-3`.
- **Desktop:** centred dialog 520 wide (`wide` 720 for diff and Approve), `r-sheet` 20, elevation 3, close button
  top right, footer right-aligned (secondary then primary), Esc closes, Enter triggers primary only when focus is
  not in a textarea.
- Focus moves to the first field, or to the safe button in a destructive sheet. Background scroll is locked (iOS:
  `overflow: hidden` on html and body plus `overscroll-behavior: contain` on the sheet).

### D.8 Toasts

Phone: bottom centre, 12 px above the tab bar or the action bar; desktop: bottom right, 24 px in. `surface-2`
(elevation 2), `r-md`, max width 420, icon + one line title + optional one line description + optional action
("Undo"). Duration 4 s; 6 s with Undo; errors stay until closed. At most 2 visible on desktop and 1 on a phone,
where title and description share one short block (two lines at most); newest on top. Toasts of the same kind merge
(`group`): "2 graphics approved" with one Undo that undoes both. Announced with
`role="status"` (errors `role="alert"`).

### D.9 Storage meter

- Bar 8 px high, `r-full`, track `fill`, fill `ok` below 70%, `warn` 70 to 84.9%, `danger` at 85% and up.
- Two tick marks at 70% and 85%, labelled underneath in `caption ink-3`: "Warning" and "Almost full" (fixes the
  unexplained "70% / 85%").
- Headline line: `number-l` value + unit: "412 MB used". Second line (`callout ink-3`): "About 612 MB left of
  1,024 MB". Both numbers use 1 MB = 1,048,576 bytes and say "1,024 MB", so the arithmetic the owner does matches
  (fixes "934 MB of 1 GB · 91.2%"). No decimal percent anywhere.
- Label chip: "Measured" with the time ("Measured 10:42"). If the call fails: "Couldn't check storage" + Try again,
  never a zero bar.
- Breakdown (tap "What uses the space" to expand): one row per prefix with MB and a tiny proportional bar, biggest
  first, in plain words (Reel clips, Older versions, Fact-check sources, Your library, Website code copies, Other).

### D.10 Delete (destructive) flow pattern

One sheet, two steps, used for "Free up space" and anything else that deletes files.

1. **Save a copy** step: file list with a Save button per file (see E.9), progress "3 of 5 saved".
2. **Delete** step: the sheet gets a 3 px `danger` top border and a `danger` trash icon next to the title. Title names
   the object and the amount: "Delete 5 files (3.5 MB) for good?". The body says what stays. A gate row: checkbox
   "I understand these files can't be brought back" (unchecked by default). The `danger` button "Delete 3.5 MB" is
   disabled until the box is checked. Secondary "Back" has focus first. No other screen in the app has a filled red
   button.

Reversible actions (stop following a lesson, reject a guide change, sign out) never use danger styles: they use
`secondary` and an Undo toast or a neutral confirm.

### D.11 Diff view (guide changes)

- Tokenise words with their trailing whitespace; run LCS on tokens; then **merge** any del/add runs separated only by
  whitespace into one span; never render a whitespace-only span highlighted; drop trailing newline tokens.
- If more than 50% of the tokens changed, show plain "Now" and "After the change" text with no highlights and a note
  "Most of this text changes".
- Layout: desktop two columns (Now | After the change), phone stacked. Deleted text: `danger-tint` background,
  `danger` text, strikethrough 1 px; added text: `ok-tint` background, `ok` text, no underline. Radius 4, padding 0 2,
  `box-decoration-break: clone`.
- Decided proposals (approved, applied, rejected) show plain text, muted (`ink-3`), no colour.

### D.12 Empty states

Centred in the card or column, max width 360: 48 px icon tile (`fill`, `ink-3` icon), `title-3` title, `callout
ink-3` one-line reason, optional one `secondary` button. Never a party popper. Copy per screen in E.

### D.13 Loading

Skeletons match the final layout exactly (same row heights), `fill` blocks, shimmer 1.4 s (kept; it is the one loop
that tells the owner something is coming). After 8 s show "Still loading..." under the skeleton. Never show zero
counts before data arrives (rule already in the code; keep).

### D.14 Phone chrome

- **Top bar:** height 44 + `safe-area-inset-top`. At rest it is transparent and shows nothing but the trailing
  actions (Search 44x44). The page's large title (`title-l`) sits directly under it in the content. When the large
  title scrolls under the bar, the bar turns opaque glass (C.5) and shows the title centred in `headline`. No app
  mark (fixes the empty 100 px; the app icon is on the home screen already).
- **Tab bar:** height 49 + `safe-area-inset-bottom`, 5 tabs, icon 24 + `caption` label, active `accent` (ink), inactive
  `ink-3`. Count badge above and to the right of the icon, never over the glyph, always opaque (the neutral badge is
  `fill-strong` layered on `canvas`, class `.badge-neutral`), with a 2 px ring in the bar colour. No pill highlight
  behind the active icon (it was decoration).
- **Action bar** (viewer): sticky bottom, height 50 + 12 + 12 + safe-area-bottom, `surface` 97% glass with a top
  hairline. Layout grid: `[secondary 1fr] [primary 1.4fr] [more 50]`, gap 8, 16 px side gutters. Labels are short
  enough to fit at 320 px (see E.4): never more than 2 words + icon. Fixes B2.

### D.15 Desktop chrome

Sidebar 240 wide, `canvas` (not glass), hairline right. Logo row 56 high. Search field 36 high. Nav rows 36 high,
`headline`-sized label at 15/500, icon 20, active row `surface` with elevation 1 and `ink` text and icon (no red).
Footer: sync state, theme switch (3 icons, 32x32 each), account row. Keyboard: Cmd/Ctrl+K palette (keep).

### D.16 Media frames

Blog cover 16:9, `r-xl`, no inset hairline border (review 2: decorative). Carousel and graphic frames sit on
`surface-2` wells, `r-lg`. Reel player 9:16, max height `min(72vh, 720px)` on desktop, full width minus gutters on
phone, `r-xl`, native controls hidden, custom: big Play/Pause (56), scrubber (44 hit area), sound toggle, time
`tnum`. A "Silent preview" label (`caption` on a 60% ink pill, top left) when the reel has no voice yet.

---

## E. Screens

Breakpoints: phone < 768, tablet 768 to 1023 (phone layout, wider gutters, 2 columns where noted), desktop >= 1024,
wide >= 1600. All copy below is final unless it shows a placeholder in angle brackets.

### E.0 Navigation and names

| Today | Desktop sidebar | Phone tab bar |
|---|---|---|
| Home | **Today** | Today |
| Review | Review (needs-you badge) | Review (badge) |
| Calendar | Calendar | Calendar |
| Lessons | **Guides & lessons** (neutral badge = suggestions waiting) | **Guides** (neutral badge) |
| Ready to post | **To post** (neutral badge) | More (neutral badge) |
| Live | Live | More |
| Research | Research | More |
| Library | Library | More |
| Settings | Settings | More |

Sidebar groups: no group headers ("Work", "Your input" go). A single 16 px gap separates the first four (the places
that can need the owner) from the last five. The phone tab bar is Today · Review · Calendar · Guides · More (round 3:
the page that needs the owner gets a tab; To post, which is optional by-hand posting, moves into More). The More tab
shows a neutral badge only when To post has something to post by hand, and the More row says "To post · 2 waiting".

The needs-you count (principle 2) =
`pieces in pending_review + reels in awaiting_voiceover (not rendering) + social posts in pending_review (not
needs_voiceover, not waiting for their carousel) + suggestions (guide changes pending + candidate lessons that no
pending guide change carries)`. One function (`lib/needs.js`) builds it for Today and the Review done screen. Review's badge shows only the first two (that is what
Review holds); Today shows the total, split in words.

### E.1 Sign in

Purpose: get in fast. The owner already owns the app; no marketing.

Layout (all sizes): `canvas` with one static soft brand gradient at the top (no animation, no grid, no grain).
Centred column, max width 400, vertically centred on desktop, top-aligned with 72 px top space on phone.

1. App icon 64 (the real `app-icon-180.png`), 24 px gap.
2. `title-1` "Sign in to Studio".
3. `callout ink-3`: "Use your password, or leave it empty and we'll email you a code."
4. Email field (50 high, 16 px text, `autocomplete="email"`), 12 gap, Password field (50 high, placeholder
   "Password (optional)", show/hide eye button 44x44).
5. Primary `lg` full width: "Sign in" when a password is typed, else "Email me a code".
6. Footer `footnote ink-3` with lock icon: "Private workspace. Only approved accounts can sign in."
7. Demo builds only: a `secondary` button "Explore with sample data", and inside demo a quiet line "Sample data · the
   code is 123456 · Leave demo".

Code step: `title-1` "Check your email", `callout`: "We sent a 6-digit code to <email>. It works for 10 minutes."
Six boxes 48x56 (phone 46x56), gap 8, `title-2` digits, paste-aware, auto-submit. Below: "Resend code" (`plain`,
disabled with countdown "Resend in 0:42"), "Use a different email" (`plain`). Errors in a `danger-tint` notice:
"That code didn't work. Check the newest email and try again."

Remove: left marketing column, feature list, "Your marketing, on autopilot", aurora blobs, grid, grain, the
"Magnific" mention.

### E.2 Today (was Home)

Question it answers: "What needs me, and is everything else fine?"

**Phone layout (393 wide)**

```
[top bar: transparent | Search]
Tuesday 1 December                      <- footnote ink-3
Good afternoon                          <- title-1
                                         (gap 16)
+--------------------------------------+  <- Needs-you card (the only gradient)
| 6 things need you                    |  title-1, white
| About 15 minutes                     |  callout, white 72%
|                                      |
| (o) 1 blog to read            >      |  rows: 56 high, white text,
| (o) 4 pictures and reels      >      |  white 12% separators,
| (o) 1 reel needs your voice   >      |  icon 20 in a 32 tile (white 12%)
| (o) 2 guide changes           >      |
|                                      |
| [ Start with the blog  ->          ] |  primary lg, inverted: white fill,
+--------------------------------------+  ink text, full width
                                         (gap 32)
This week                     Calendar ->   <- title-2 + plain
[ Mon 7  A second-check desk for...   ]     <- list card, 3 rows (68 high):
[        Ready for you · 1 of 5 done  ]        date tile 44, title headline 1 line,
[ Wed 9  Group rooming lists...       ]        footnote "Approved · goes live 10:00",
[ Fri 11 Support quality without...   ]        chip trailing
                                         (gap 32)
Storage                                     <- title-2
[ meter card, D.9 ]
                                         (gap 32)
This week so far              30 Nov – 6 Dec   <- titled by the scorecard's week, with its dates
[ 2-column grid of 6 tiles, see below ]
                                         (gap 32)
Latest research                              <- line: "For blogs going live 7–13 Dec"
[ 1 card: week, 2-line summary, "Read it ->" ]
                                         (gap 24)
[ plain: "See what Studio did lately ->" ]  <- opens Settings > History
[84 px + safe area]
[tab bar]
```

Needs-you card rules:
- Background: `.mesh-ink` (ink to Dhiti red, static; delete `.mesh-sheen`), `r-xl`, padding 20 (desktop 28),
  elevation 2. The only gradient in the app after login.
- Headline is the needs-you total: "1 thing needs you" / "6 things need you". Subline is an honest estimate from
  counts: blog 5 min each, picture 1 min, reel 2 min plus recording ("About 15 minutes"). Label it nowhere as measured.
- Rows only for non-zero groups, in this fixed order: blogs to read, pictures and reels to check, reels that need your
  voice, LinkedIn posts to OK, guide changes, suggested lessons, storage almost full (only at >= 85%), something went
  wrong (failed runs or posts; danger icon). Each row navigates to the exact place (Review filtered to that type,
  first item open; Guides & lessons tab; Live with the Free up space filter).
- Button label names the first row: "Start with the blog", "Record your voice", "Check the pictures". It sits
  directly under the headline and the minutes line (above the rows), so it is on the first phone screen (round 2).
- "Something went wrong" is not a row: it is a separate `danger-tint` notice above the card ("1 thing went wrong >")
  that opens the problem with `?focus=problem`. The numbered rows always add up to the headline (round 2).
- Remove the tilted photo card (decorative). Remove the "Also waiting" pills.

All-clear state (count 0): the card turns `surface` (no gradient), check icon tile `ok-tint`, `title-2` "You're
done for today", `callout ink-3` "Next: <weekday>'s blog goes live at <time>." or "New blogs arrive on Monday
morning." One `secondary` button "Make this week's blogs now" appears only when no blogs exist for the coming week
and no weekly run is queued (it inserts `run_weekly {source:'dashboard'}`; confirm sheet: "Make this week's blogs
now?" / "Studio starts the weekly work now. New blogs show up here in about an hour." / Cancel, Start).

**This week** rows: one per topic for the next 7 days. Subline counts pieces in words: "Ready for you · 1 of 5
approved". Tap opens Review at the blog. No per-piece chips on Today (they move to Calendar).

**Numbers tiles** (2 columns phone, 3 desktop; always an even/complete grid: 6 tiles):

| Tile | Value | Change line | Kind |
|---|---|---|---|
| Approved the first time | "3 of 4" when the scorecard note carries the counts, else "75%" | "Last week: 2 of 4" / "Last week: 57%" | Measured |
| Changes asked per piece | "0.4 on average" | "Last week: 0.9" | Measured |
| Pieces that went wrong | "0" | "Last week: 1" | Measured |
| Blogs that went live | "3" | "Last week: 2" | Measured |
| Google clicks, 30 days | "—" | "Not connected yet" | Not connected |
| LinkedIn reactions, 30 days | "46" or "—" | "Last week: 31" / "Not connected yet" | Measured / Not connected |

Never invent a count the scorecard does not store: whole-number wording is used only when the metric's `note` or a
measured table gives both numbers. Tile anatomy: label `footnote 500 ink-3` (2 lines max), value `number-l`, change line `footnote ink-3` with a
12 px arrow coloured `ok` when better, `warn` when worse (never red), kind chip `caption` neutral ("Measured",
"Estimate", "Not connected", "Not measured"). Tap a tile: popover/sheet with the metric `note` in plain words.
Stock credits: shown only when the metric has `kind: measured` (`--credits` supplied); label "Stock credits used
this week", note "Measured from the account balance before and after". Otherwise the tile is not shown at all
(D9; not a fake 520).

**Desktop (1440):** page max width 1040, centred in the content area. Row 1: Needs-you card full width (rows in two
columns inside the card when 4 or more). Row 2: two columns 7/5: left "This week" + "Last week's numbers", right
Storage + Research. Activity link at the bottom. Greeting `display` 40.

States: loading = skeleton of the card + 3 rows; error = LoadError (keep copy); offline = top banner (E.14).

### E.3 Review list

Question: "What's left to check?"

- Large title "Review". Under it a segmented control: **For you (6) · In progress (3) · Done (4) · All**. In progress (subline "Studio is working on these.") holds
sent-back pieces (chip "Sent back"), pieces being made ("Making it"), a reel getting the voice ("Adding your voice")
and failures ("Something went wrong"). ("Approved"
  becomes "Done" to fit 393 px at 40 high; "Done" includes approved.)
- Groups by blog: sticky header (opaque, D.3) "Mon 7 Dec · A second-check desk for airline ADMs" (`footnote 500`,
  `ink-2`, truncate). Rows: thumbnail (blog 56x40 `r-sm`; carousel and reel 40x50; graphic 44x44), title `headline`
  ("Blog", "Carousel · 6 pages", "Number graphic", "Tip graphic", "Reel · 28 s"), chip on the second line, time
  `footnote ink-4` trailing ("2 h"). The blog row shows the blog's title instead of "Blog".
- For you is empty: empty state, icon check, "You're done for today", "New blogs arrive on Monday morning."
- Desktop: queue column 320 wide; the viewer takes the rest (E.4).

### E.4 Viewer (one piece)

**Desktop (>= 1024):** two columns only: queue 320 | viewer. Viewer top bar 60 high: back-less; title
(`headline`) + chip; right side: Ask for changes (`secondary md`, kbd R), primary (`md`, kbd A), More (…). The
content column is max 680, centred. Details (Goes live, Google, Website checks, Files, Caption, History) move into a
**Details panel**: at >= 1600 a 340 px right column; below 1600 a toggle button "Details" (kbd I) in the top bar
that slides the panel in over the content (elevation 3, 380 wide). Result at 1440: the article gets 680 px instead
of 460.

**Phone:** full-screen push from the right (`sheet` spring). Top bar 44 + safe area: Back (44x44, chevron + nothing),
centred type + position ("Blog · 1 of 6"), More (…) 44x44. Content scrolls. Bottom action bar (D.14). Swipe left /
right on the bar area or the header moves to next / previous; Previous/Next chevrons at the top are removed. After an
action the viewer moves to the next item that needs the owner; after the last one it shows the done screen (E.4.7).

Action labels (max 2 words, fits at 320 px with icons):

| Item state | Secondary | Primary | In More (…) |
|---|---|---|---|
| Blog, ready | Changes | Approve | Put it live now, Edit text, Don't use it, Copy link |
| Carousel / graphic, ready | Changes | Approve | Download, Don't use it |
| Reel, needs voice | Changes | Add voice | Download silent preview, Don't use it |
| Reel, ready (voiced) | Changes | Approve | Download, Don't use it |
| LinkedIn post, ready | Edit | Approve (disabled with reason when `needs_voiceover`) | Change format, Don't post it |
| Sent back | (none) | (none); quiet state "Nothing to do until the fix is back" | Show my note, Cancel my change request (confirm; a blog opens the approve sheet) |
| Approved, not live | Changes | Change time (`secondary`); one-line `ok` chip "Goes live Mon 7 Dec, 10:00 am" above the bar | Put it live now |
| Live blog whose LinkedIn post or comment failed | (none) | Try again (comment) / Fix the post | See it live, Copy link |
| Live / posted | (none) | See it live | Save a copy and delete files (only when D5 allows), Copy link |

"Changes" opens the Ask for changes sheet (E.6). The full phrase "Ask for changes" is used on desktop.

#### E.4.1 Blog

Order (phone and desktop):
1. **Fact check card** (only while ready or sent back): one line summary, collapsed by default. Ok tone when every
   fact has a quote: "8 facts checked against their sources" + chevron. Expanded: the existing Facts list. Warn tone
   when something needs a look: "2 facts need your eye". Hide entirely on approved, live and posted items (fixes B8).
   **Before you approve** (owner step 8, Dec 2026; above the fact check card, under any failing website check; only
   while ready or sent back; `components/viewers/BeforeApprove.jsx`, logic in `lib/approval.js`): a card titled
   "Before you approve". First the red-flag line, `danger-tint` with the count ("3 red flags: a regulation, a money
   amount or a claim about Dhiti. Read each one against its source."; `ok-tint` "No red flags" when none) and the
   flagged sentences, each with `danger-tint` tags (Regulation / Money / Dhiti claim), the numbers found and its source
   link (ink with an arrow) or "No source" in `danger`. Then rows: Length (words · min read, `warn` with the reason when
   outside 1,200 to 1,500, or 1,800 with a length_reason), Main search words, Written for (India only / International
   from `body.meta.market`; "Not set" otherwise, never guessed), Same topic check (`body.topic_check` from save-blog;
   "Not run" when absent), Flagged by the fact check (facts not checked or changed after an edit, and the claims
   check's warnings, `warn` tags), then every other sentence with a number or date and its source. The flags never
   block Approve: while the website checks pass, the action bar shows "N red flags to read" (`danger` text) next to
   Approve.
2. Cover (16:9, `r-xl`), with a small `secondary` "Save" button on the image (top right, 36 high with 44 hit area).
3. Category · read time (`footnote ink-3`), title (`title-l`), description (`title-3` 400 `ink-2`).
4. Article (C.1 `article`).
5. Website checks: shown only while ready or sent back and only when a check fails, as a warn card **above the
   Approve button area** on phone ("Fix before approving: The website needs at least 1,000 words (this has 948).").
   Round 2: the card moved to the **top** of the blog (before the fact card), warn tone, title "1 thing to fix before
   this goes live", plain messages ("The blog needs a link to at least one source."), a `secondary` "Ask Studio to
   fix it" that opens Ask for changes with the text filled in. Approve is disabled while a check fails, with the
   reason next to it ("Fix the thing at the top first"); the words "Fix before approving" never sit next to an
   enabled Approve.
   Approve stays enabled only when the server rules allow it (unchanged logic).
6. Details (desktop panel / phone section at the end): "Goes live", "On Google" (web address, summary with counter),
   "Cover photo" ("Stock photo, licensed. Source: <title>" — no vendor name), "History" (plain events with dates).

Edit (desktop E, phone More > Edit text): the article becomes an editable textarea with the same type; top bar
shows "Cancel" and "Save changes" (primary). Not offered on approved/live items (fixes B8).

#### E.4.2 Carousel

Pages in a horizontal snap scroller, 4:5 frames, page dots (8 px, `ink-4`, active `ink`) and "Page 2 of 6" `footnote`.
The app tracks which pages were seen; the Approve sheet for the blog keeps its "look at every page first" rule but the
copy becomes: "Swipe through all 6 pages before you post this on LinkedIn. You've seen 1."

#### E.4.3 Graphic

Square and wide variants in a segmented control ("Square · Wide"), frame on a `surface-2` well. Caption below with
Copy.

#### E.4.4 Reel: the voice flow (the core of the daily flow)

Order changes so the owner **watches first, then records**. Phone screen, top to bottom:

1. **Step header** (`footnote 500 ink-3`): "Step 1 of 2 · Watch the reel".
2. Reel player (D.16) with "Silent preview" label and captions burned in. Below it `callout ink-3`: "28 seconds.
   Your voice replaces the silence."
3. **Step 2 card** ("Step 2 of 2 · Read it aloud and add your voice"):
   - Script in a well, `title-3` 400 at 21/32 (phone 20/30), max 6 lines visible, "Show all" if longer.
   - Line under it: "64 words · about 28 seconds at a normal pace."
   - Buttons row: `secondary` "Copy script", `secondary` "Big text" (opens a full-screen reading view: script at
     28/40 on `canvas`, auto-dim off, "Done" top right — for reading aloud while recording on another device).
   - Hint (`footnote ink-3`): "Record in your usual app. Recordings between 15 and 40 seconds work." (fixes B3)
4. Action bar primary: **Add voice** (mic icon). It opens the file picker (`accept="audio/*,.m4a,.mp3,.wav"`). On
   iPhone the picker offers Files and Voice Memos exports.

After choosing a file:
- Inline card shows the file name, duration (`tnum`), a Play button, and a thin upload bar. Checks before upload:
  duration 15 to 40 s, else warn notice: "This recording is 52 seconds. Reels need 15 to 40 seconds. Record it a
  little faster." with "Choose another" (`secondary`).
- Round 2: once a file is chosen its card scrolls to the middle of the screen and the action bar primary becomes
  **Send voice** (it uploads). The card has no button of its own (one primary on screen), only "Choose another".
- Success: one toast "Voice added · The reel comes back for your OK by tomorrow." and the viewer moves to the next
  item. Coming back to the reel shows "Your voice is next" in the card.
- While rendering, the action bar primary is disabled with the reason "Adding your voice..." and More offers
  "Replace the recording".

Desktop: same order in the 680 column; the player sits left (max 300 wide) and Step 2 right when the column is at
least 640 wide (container query), else stacked.

#### E.4.5 LinkedIn post (in Review and To post)

Preview card styled like LinkedIn (keep), then "Post as" format choice (Carousel / Reel / Graphic), each an option
row 56 high with radio, label, one-line reason, "Best" tag on the recommended one.

**D7 state** (`social_posts.needs_voiceover = true`, format `video`):
- Chip on the post: "Record your voice first" (warn).
- Warn notice above the action bar: icon mic, title "Record your voice first", body "This post uses the reel, and the
  reel has no voice yet. Add your voice to the reel, or post it as a carousel instead." Buttons: `secondary` "Open the
  reel" (navigates to the reel viewer), `plain` "Use the carousel" (changes format; then the notice disappears).
- Approve is disabled (`aria-disabled`, reason text visible under the button: "Record your voice first"). If the server
  still refuses (the trigger), toast: "Record your voice first. This post can't be approved until the reel has your
  voice."

#### E.4.6 Live and posted items

Header chip "Live" (info) + `footnote` "Live since Mon 30 Nov". No approval panels, no fact banner, no Edit. A
"Free up space" card at the end (container rules, D.2): icon tile, `headline` "Free up space", `callout ink-3`
"Posted 26 Nov. Save a copy, then delete the files to free 3.5 MB." Buttons (stacked under the text below 560 px):
`secondary` "Save a copy" and `danger-quiet` "Delete files...". Both open the one two-step sheet (E.9).

Shown only when D5 allows it (blog live; no social post using the item in draft, pending_review, approved or
publishing). When a post still uses the files, the card is replaced by a `footnote ink-3` line: "Files stay until the
LinkedIn post is done."

After deletion: the media area shows a `surface-2` placeholder with icon and "Files deleted · posted on 26 Nov 2026"
(replaces "Media removed — posted on ...").

#### E.4.7 Done screen (phone and desktop viewer when the queue empties)

Only when the needs-you total is 0: check icon, `title-1` "All done for today", `callout ink-3` "Next: Monday's blog
goes live at 10:00." Buttons: `primary` "Back to Today", `plain` "Review something else". Otherwise: "Pieces done",
"3 suggestions from your reviews still need you." (or "4 things still need you: …"), `primary` named after the next
need ("Check the LinkedIn post", "Look at the suggestions"), `plain` "Back to Today". The desktop queue column shows
"Nothing left in For you." No confetti.

### E.5 Approve a blog (sheet)

Desktop `wide` dialog; phone `large` sheet.

1. Title "Approve this blog", description "Pick when it goes live on dhitiservices.com."
2. "Day": 2-week strip (7 per row), each day 44x56 min, `title-3` number, `caption` weekday; today labelled "Today";
   go-live days have an `ok` dot; the planned day has an `accent` ring. Legend under it in `caption ink-3`: "Green dot:
   a go-live day". (The red "Planned" dot goes.)
3. "Time (India)": segmented "9:00 · 10:00 · 12:00 · Other" (Other opens a native time input).
4. Summary well: "Goes live Mon 7 Dec at 10:00 am (India time)." The sheet opens on the blog's `scheduled_for` when it
   is ahead and its day is free; otherwise on the engine's slot rules (`src/lib/slots.js`, same as
   `engine/src/schedule.js`: 10:00 on the next publish day that no other blog waiting, sent back, approved or live
   holds, at most `blogs_per_week` a week). Shift+A uses the same default. A hand-picked day that another blog holds,
   or a full week, shows a `warn-tint` note under the summary ("\"<title>\" already goes live on this day. Two blogs on
   one day compete with each other. Pick another day, or approve anyway."); it never blocks Approve.
5. LinkedIn row (only when connected): switch row "Also post on LinkedIn after it goes live", subline "As a carousel,
   with the blog link in the first comment." Approve is never disabled by the carousel (round 3). One `fill` note in the
   same place whatever the switch says (the sheet never jumps): switch off "Only the blog is approved. The LinkedIn
   post waits for you on Today."; unseen pages "The post waits for the carousel: you've seen 1 of 6 pages. Approving
   the carousel next approves the post too." + "Show the pages" (collapsed). Approve then approves the blog and keeps
   the owner's yes for the post in this browser; the carousel's own Approve approves the post with that exact text.
6. Footer: Cancel · **Approve** (primary, kbd Enter on desktop).

### E.6 Ask for changes (sheet)

`medium` sheet. Title "What should change?", textarea (min 4 lines, 17 px, counter `footnote` "0 / 4,000" shown after
3,500), 3 quick chips that insert text ("Shorter", "Simpler words", "Different photo"). Footer: Cancel · Send
(primary). After send: toast "Sent back · The fix comes back by tomorrow." with Undo (6 s). Description: "Studio
fixes it and sends it back by tomorrow." (no "run").

### E.7 Calendar

- Desktop: week view, 7 columns but weekend columns 50% width when empty. Each blog is a card: category `footnote
  ink-3`, title `headline` 3 lines max, chip, then **labelled** piece rows instead of icon dots: "Blog · Carousel ·
  2 graphics · Reel" with a single summary line "3 of 5 approved". Week switcher: "This week" `secondary`, prev/next
  44x44.
- Phone: agenda list by day (only days with something), same card content, full width.
- Empty week: "Nothing planned this week. New blogs arrive on Monday morning."

### E.8 To post (was Ready to post)

Question: "What do I post by hand, and what posts by itself?"

- Round 2: one line at the top, "Approved LinkedIn posts go out by themselves after the blog is live." Section 1
  "Post these yourself" holds only pieces whose blog has no LinkedIn post; pieces whose blog already posts on
  LinkedIn go in "Optional: post by hand" and are **not** counted in the To post badge.
- Section 1 "Post these yourself" (only if any). Desktop grid: cards 320 wide, as many columns as fit (2 at 1440 with
  sidebar). Card: media frame, `headline` "Quote graphic", `footnote` "For: <blog title>", caption text (3 lines,
  "Show all"), buttons `lg` on phone / `md` desktop: "Save" (downloads or shares, see E.9 rules), "Copy text",
  then primary full width "I posted it" (opens a small sheet asking for the post link, optional).
- The info note becomes one line: "This blog also posts on LinkedIn by itself. Post this only if you want a second
  post."
- Section 2 "Posts by itself on LinkedIn": list rows (thumb, format, blog title, chip "After the blog is live" or
  "Record your voice first" for D7).
- Empty: "Nothing to post by hand. Approved LinkedIn posts go out by themselves."

### E.9 Save a copy and delete files (one sheet, two steps)

Replaces `RemoveMediaSheet` + `MediaCard` two-sheet flow (fixes B12 and review findings on Download all).

State: a per-item map in the data store, `savedCopies[item.id] = { savedPaths: Set, at: Date }`, kept in memory and
mirrored to `sessionStorage` (wrapped in try/catch). It is set **per file only when the owner taps Save on that file
and the download or share starts without an error**. The sheet opens on step 1 when nothing is saved, on step 2 when
every file is saved.

**Step 1: Save a copy**
- Title "Save a copy first", description "These files are on our storage. Save them to your phone or computer before
  you delete them."
- File rows (56 high): type icon, file name (`headline`, shortened: "Slide 1", "Carousel PDF", "Cover photo",
  "Reel video"), size `tnum` trailing, then a Save button (`secondary sm`, 44 hit area) that turns into "Saved" with
  a check (`ok`).
- iPhone / iPad (`navigator.canShare?.({ files })` true): Save fetches the file and calls `navigator.share({ files:
  [file] })`, so videos and photos can go to Photos. Otherwise an `<a download>` click. Desktop also offers a "Save
  all" `secondary` button that saves one by one with a 450 ms gap; on iPhone "Save all" is not shown and a
  `footnote` says "On iPhone, save each file."
- Signed links: refresh the list (`owner_media_list`) before a Save when the list is older than 8 minutes.
- Progress line: "3 of 5 saved". Footer: Close · **Next** (primary; enabled always, but when not everything is saved
  the next step shows the warning).

**Step 2: Delete** (danger pattern D.10)
- Title "Delete 5 files (3.5 MB) for good?" with danger icon; top border `danger`.
- Body: "The post stays where you posted it. The text, caption and link stay in Studio." (blog: "The blog stays live
  on the website.")
- File list (read only) and a Total row.
- Saved state line: all saved = `ok` "You saved a copy at 10:42."; some = warn notice "You saved 3 of 5 files. The
  other 2 will be gone for good." with "Save the rest" (`secondary`, goes to step 1).
- Gate checkbox "I understand these files can't be brought back".
- Footer: Back (focus first) · **Delete 3.5 MB** (`danger`, disabled until checked).
- Result: toast "Files deleted. 3.5 MB freed." (no Undo; it cannot be undone). The item shows the deleted state.
- Server refusal (D5): toast with the server's plain message, e.g. "A LinkedIn post still uses these files. Delete
  them after it's posted."

### E.10 Live

Segmented "Blogs · Social posts". Rows: cover thumb, title, "Live since 30 Nov", trailing "Open" (44x44 external
link icon, `aria-label="See it live on dhitiservices.com"`). Storage hint at the top only when storage >= 70%: warn
card "Storage is filling up. Save a copy and delete files from older posts." with filter chip "Show posts with files"
(sorts by size). Rows whose files were deleted show the neutral chip "Files deleted".

### E.11 Guides & lessons (was Lessons)

Large title "Guides & lessons", subtitle "How Studio learns from your reviews. Nothing changes until you say yes."
Reading width (680, same left edge as every page). No tabs (round 3).

**How this works** card: open on the first visit on a desktop, closed on a phone; the owner's choice is remembered per
browser. Text as before, with the lock line "Rules about safety, approval, costs and stock photos can never be
changed here."

1. **"Suggestions from your reviews (n)"**: pending guide changes and suggested lessons (`candidate`) in one list,
   oldest first, each with `secondary` "No thanks" · `primary` "Approve". A suggested lesson that a pending guide
   change carries (`lesson_ids`) is not listed: the owner's answer to the change is applied to that lesson too
   (Approve: `active`; No thanks: `retired`).
   - Guide change card: `headline` "Blog writing guide: Openings", meta "Change to a guide · suggested 20 hours
     ago", "Why", diff (D.11), "From your reviews: “…”". Approve has the neutral confirm; No thanks has an Undo toast.
   - Lesson card: rule (`headline`), one meta line "Lesson · Google search · Seen in 1 blog · not sure yet" (never a
     percent; candidates are capped below 0.5), the evidence, source chips. No "How sure" and no repeated "Seen in".
2. **"Studio follows these (n)"** = `active`; meta "Writing · approved 28 Nov · Seen in 3 blogs"; `plain` "Stop
   following".
3. Disclosures: "Earlier guide changes (n)" (muted, chip on the meta line on a phone) and "Lessons not used (n)".
- Badge rule: the nav badge counts the suggestions list, and the More row says
  "Guides & lessons · 3 waiting".

### E.12 Research

List of weeks (segmented chips "7 Dec · 30 Nov" become a list on phone). Week page: summary (`body`), "What's
happening" cards (title, detail, source links as `info` text links with external icon), "Sources" list. No change in
structure; apply tokens.

### E.13 Library

Large title "Library", primary `md` "Upload" (phone: in the top bar as "+" 44x44 with label "Upload"). Segmented
"All · Photos · Videos · Voice" (counts). Search field 44 high. Grid: photos/videos 2 columns phone, 4 desktop,
`r-lg` tiles with title under; voice recordings as list rows with Play (44x44), title, duration. Upload sheet: drop
zone (desktop) / "Choose files" (phone), then per-file rows with type picker and title field. Empty: "Your photos,
videos and voice recordings live here. Studio prefers your photos over stock."

### E.14 Settings

Phone: iOS-style grouped list, each section opens its own page (push). Desktop: two columns, a 200 px section index on
the left (sticky), sections on the right, max 720.

Sections, in this order (most used first):

1. **Each week**: Blogs per week (stepper), Carousels, Graphics, Reels per blog, total line "Every week you review 15
   pieces". Go-live days (7 toggles 44x44 min, selected = `accent` fill, not red outline), "Blogs go live at 10:00 am
   India time on these days."
2. **Who we write for**: Readers, Topics to avoid (tags), Notes for the writer. Save is automatic with a "Saved" toast
   after 800 ms idle; errors keep the text and show "Couldn't save. Try again."
3. **LinkedIn**: connection card (status, "Works for 52 more days"), warnings, Pause switch, setup steps.
   "Disconnect" is `danger-quiet` with a neutral confirm sheet ("Disconnect LinkedIn?" / "Nothing posts until you
   connect again." / Cancel · Disconnect). It does not delete anything, so its final button is `primary`, not
   `danger`.
4. **Storage and clean-up** (new, D4): see E.14.1.
5. **Our rules** (read only, lock icons): "Only real stock photos and videos, and your own", "No AI pictures, videos or
   voices", "Nothing goes out without you". No vendor names.
6. **Account and security**: email, Sign out, Password (set/change), "Signs out by itself", Extra safety switch,
   "Sign out everywhere" (`secondary`, confirm sheet; not red).
7. **Look**: Light · Dark · Auto. Desktop also keeps the 3-icon switch in the sidebar footer; the phone More sheet no
   longer has one.
8. **History**: runs list (keep), "Show more".

Saving rule (all sections): `updateSettings` must merge into the **current** `settings.data` read fresh from the row
(`{...current, ...changes}`), never replace it from a stale copy, so keys the page does not show
(`storage_sweep_live`, `require_email_code`, future keys) are never dropped.

#### E.14.1 Storage and clean-up (D4)

```
Storage                                       <- section title
[ meter (D.9) ]

[ Automatic clean-up                   (switch, off) ]
[ Off. Studio deletes nothing by itself.            ]   <- footnote ink-3, changes with the switch
[ What it would delete >                             ]   <- disclosure

Last clean-up: 28 Nov, 46 MB freed                     <- only when storage_purges has actor 'sweep' rows
```

- Switch reads `settings.data.storage_sweep_live === true`; default off.
- Off subline: "Off. Studio deletes nothing by itself." On subline: "On. Every night Studio deletes old copies it no
  longer needs."
- "What it would delete" (disclosure, plain list): "Versions older than the last two", "Reel clips once the reel is
  approved, live or not used", "Website cover copies once the blog is live (the website keeps its own copy)",
  "Work that failed more than 7 days ago and was never approved". Then "Never deleted": "Your library", "Fact-check
  sources", "Anything a blog or LinkedIn post still uses", "Reels waiting for your voice", "Anything being made".
- Turning **on** opens a confirm sheet (neutral styling, the deletion happens later and is limited by the rules):
  title "Turn on automatic clean-up?", body "Every night Studio will delete old copies it no longer needs, using the
  rules above. Deleted files can't be brought back. You can turn this off at any time.", buttons Cancel · "Turn on".
  On success toast "Automatic clean-up is on."
- Turning **off**: no confirm; toast "Automatic clean-up is off. Nothing is deleted by itself."
- The server decides (forced dry run answers `{live:false, reason:"Automatic clean-up is off"}`); the UI never claims
  more than the switch state and the logged purges. The Today storage card copy follows the switch:
  - calm + on: "Plenty of space. Studio clears old copies every night."
  - calm + off: "Plenty of space. Automatic clean-up is off."
  - warn: "Storage is filling up. Save a copy, then delete files from older posts." + "Free up space ->" (to Live).
    If off, add "Or turn on automatic clean-up in Settings."
  - alert (>= 85%): "Storage is almost full. Save a copy, then delete files from live posts. When it's full, new
    blogs and reels can't be saved." + primary-tinted link "Free up space ->". (Keeps "save a copy" in the most urgent
    state; fixes review 2.)

### E.15 Search (desktop palette, phone sheet)

Desktop palette 640 wide, elevation 3, input 52 high `title-3`, results grouped "Go to", "Pieces", "Actions", rows 44
high with kbd hints. Phone: Search button opens a `large` sheet with the same content and the keyboard up.

### E.16 More sheet (phone)

`medium` sheet, title "More". Inset list: Live, Research, Library, Guides & lessons (with "3 waiting" neutral badge),
Settings. Account row at the bottom: avatar, email, sync state, `secondary` "Sign out". Theme switch removed (it is in
Settings > Look).

### E.17 System states

- **Offline / stale data:** a 36 px banner under the top bar, `warn-tint`: "You're offline. Showing what was loaded at
  10:42." It replaces the sidebar "Offline" pill.
- **Load error:** keep `LoadError`; button labels "Try again", "Sign out".
- **Idle lock warning (60 s before):** `medium` sheet "Still there?" / "Studio signs out in 0:59 to keep your work
  safe." / "Sign out" (`secondary`) · "Stay signed in" (`primary`).
- **Error boundary:** "Something went wrong on this screen. Your work is safe." + "Reload".
- **Demo mode:** a 28 px neutral strip at the very top: "Sample data. Nothing here is real." + "Leave demo".

---

## F. Copy changes (old -> new)

| Where | Old | New |
|---|---|---|
| Nav | Home | Today |
| Nav | Ready to post | To post |
| Nav, page | Lessons | Guides & lessons |
| Lessons tab, Home pill | Playbook updates / 2 playbook updates | Guide changes / 2 guide changes |
| Hero | 1 blog is ready for you | 6 things need you |
| Hero | Also waiting: ... | (rows inside the card) |
| Storage calm | Nothing to do. We clear old copies every night. | Plenty of space. Automatic clean-up is off. (or "...Studio clears old copies every night." when on) |
| Storage alert | ...Remove media from live posts now. | Save a copy, then delete files from live posts. |
| Meter | 934 MB of 1 GB used · 91.2% | 934 MB used · About 90 MB left of 1,024 MB |
| Meter ticks | 70% / 85% | Warning / Almost full |
| Scorecard | 75% ↗ from 57% | 75% · Last week: 57% (or "3 of 4" when the counts are stored) |
| Scorecard | Rounds of changes per piece 0.4 | Changes asked per piece: 0.4 on average · Last week: 0.9 |
| Scorecard | Stock credits per blog 520 · Estimate | (tile hidden unless measured) |
| Media card | Free up space / It went out on 26 Nov 2026, so its files are no longer needed here. Download a copy first, then remove them. | Free up space / Posted 26 Nov. Save a copy, then delete the files to free 3.5 MB. |
| Media buttons | Download / Remove media | Save a copy / Delete files... |
| Confirm | Remove 5 files? / Remove 3.5 MB | Delete 5 files (3.5 MB) for good? / Delete 3.5 MB |
| Confirm | You haven't downloaded a copy yet. | You saved 3 of 5 files. The other 2 will be gone for good. |
| Removed | Media removed — posted on ... | Files deleted · posted on ... |
| Voice | Read at a normal pace. Best length: 22 to 35 seconds (15 to 40 works). | Record in your usual app. Recordings between 15 and 40 seconds work. |
| Voice button | Upload your voice | Add voice |
| Sign in | We'll email you a 6-digit code. No password needed. | Use your password, or leave it empty and we'll email you a code. |
| Sign in | Your marketing, on autopilot... (left column) | (removed) |
| Settings rule | Only real, paid-for photos / Photos and videos come from Magnific stock... | Only real stock photos and videos, and your own / We keep the licence for every file. |
| Cover photo | A stock photo we paid for on Magnific: "manager.jpg". | Stock photo, licensed: "manager.jpg". |
| Approve sheet | Time (IST) | Time (India) |
| Approve sheet | Look at every page of the carousel first. You have not looked at pages 2 to 6. | Swipe through all 6 pages first. You've seen 1. |
| Guide change confirm | To change it back later, reject a future suggestion or ask us to undo it. | You can undo it later from Earlier changes. |
| Lessons tab | We follow these in every weekly run, most certain first. | Suggested · not used yet / Following / Not used |
| Lesson | How sure: High (86%) · Estimate | Seen in 2 blogs · How sure: Low (estimate) (candidates only) |
| Lesson button | Stop using | Stop following |
| Empty Review | You're all caught up / New blogs show up here after Monday morning. | You're done for today / New blogs arrive on Monday morning. |
| Review filter | Approved | Done |
| Viewer (phone) | Ask for changes | Changes (desktop keeps "Ask for changes") |

Words never shown: item, asset, job, run, revision, slug, playbook, Magnific, media, sweep, purge, candidate,
pending_review, awaiting_voiceover, status codes, UUIDs, percent decimals.

---

## G0. Round 2 (independent UI critique 1), what changed

- Hover styles only where hover exists (`future.hoverOnlyWhenSupported` in `tailwind.config.js`), so tapped rows
  never stay grey on iPhone.
- Phone buttons: `md` and `sm` render 44 px high below 1024 px (40 and 32 on desktop); chips and rows that act as
  targets are 44 px on phones.
- Today: "Coming up" lists today through the Sunday of next week (the whole next go-live week). Score tiles reserve
  two label lines so values line up. The tile "Pieces that went wrong" is "Pieces that failed to make".
- Review list: rows in "For you" show only exception chips (e.g. "Needs your voice") and no age; every thumbnail is a
  56x56 tile with a hairline; groups are in date order and dated by when the blog went live, else goes live, else the
  planned day. The viewer counts from where the visit started ("2 of 6").
- Viewer (desktop): Details is a quiet icon toggle; order Details · Ask for changes · More · primary (far right).
- Approve a blog: the LinkedIn switch is on by default (the blog page says the post is approved with the blog). With
  unseen carousel pages, one warn line ("Swipe through all 6 pages first. You've seen 1. Or turn this off to approve
  only the blog.") and the pages; Approve waits until every page was seen or the switch is off.
- LinkedIn card: passing checks collapse to one green line ("Post text looks good", "Comment looks good"); the blog
  link shows as "dhitiservices.com/blog/…/" without the tracking part.
- Reel: the script shows once (Step 2 card); scenes are one collapsed list in the details; the "Your voice" row shows
  only while the voice is being added or failed. Files buttons are equal `secondary` pairs ("Reel video" · "Cover",
  "Slides (PDF)" · "6 pictures", "Square" · "Wide").
- Decisions use one layout: secondary left, primary right, two equal columns on a phone (guide changes, lessons).
- Guides & lessons: both tabs count what waits for you (pending changes, suggested lessons); the status chip sits on
  the meta line so the lesson takes the full width. "Not tied to a piece" -> "From your general feedback".
- Calendar: no search keyword on cards; the week switcher says "This week · 30 Nov – 6 Dec" / "Next week · 7–13 Dec";
  "Go to this week" shows only on another week.
- Library: the drop zone is hidden on touch screens; the filter row scrolls with a 16 px edge fade; the audio group is
  named like its filter ("Voice recordings").
- Settings on a phone: a grouped index; each section opens on its own page (`/settings?s=week`, Back returns).
  Steppers and switches sit inline on the right.
- Search on a phone: a `large` bottom sheet with the keyboard up, "Cancel" instead of "esc", no key hints.
- Demo strip: 28 px on every screen.
- Copy: no "run" in the app ("by tomorrow", "on Monday, with the new blogs", "from now on"); "Stock photo, licensed";
  "Caption" everywhere.

## G1. Round 3 (independent UI critique 2), what changed

- One needs-you count everywhere: Today and the Review done screen use `lib/needs.js`. "All done for today" only at 0.
- Approve a blog is never blocked by unseen carousel pages (E.5). A post waiting for its carousel is not counted as
  "LinkedIn post to OK"; its card says "Waiting for the carousel".
- Review filter "Sent back" is "In progress" (E.3); one chip "Adding your voice" for the whole voice step; the sent-back
  bar has no main button ("Cancel my change request" is in More, with a confirm).
- Phone tabs: Today · Review · Calendar · Guides · More; To post is in More. Optional by-hand cards use a `secondary`
  "I posted it". To post lists a video post that needs the voice under "Waiting for your voice", first.
- Today: Coming up rows have no trailing chip; two title lines; the subline's first word is the status in its tone. A
  failure is the first row of the needs-you card (white tile, danger icon, "The LinkedIn comment didn't go out" /
  "Try again"), not counted in the headline, and the card's gradient is plain ink while it shows. Score tiles: the
  kind label only when not Measured (one line above the tiles says so), "Better than last week (0.9)" / "Worse than
  last week" in `ok` / `warn` instead of arrows, "Pieces Studio couldn't make", the 30-day tiles under "Last 30 days".
  Guide changes and lessons are one row, "3 suggestions from your reviews", CTA "Look at the suggestions".
- Search rows: the title is what the piece is ("Carousel · 6 pages"), the line below is "Blog title · Status".
- Live: rows open a Live viewer at `/published/:id` (back to Live, no counter, Live stays selected); each row shows the
  measured size of its stored files (storage list) and a chevron; a "Free up space" chip lists posts that still keep
  files, biggest first.
- One page frame (`.page`: max 1040, centred, 40 px gutters on desktop); reading pages use `.page-read` (680) at the
  same left edge.
- Toasts read as two sentences on a phone ("2 graphics approved. Find them in To post."); "To post" never breaks.
- Desktop Review fills `100dvh - strip` so the document never scrolls; the voice card scrolls into view with `nearest`.
- History is in date order; "Fixed after your note" replaces the vague "Changed".
- Nothing decorative that looks interactive: no Like / Comment / Repost / Send row in the LinkedIn preview, hashtags as
  plain text, no Google-summary meter on a live blog, a link icon instead of a letter tile for sources, one page counter
  on a carousel ("Page 1 of 6") and in the LinkedIn document preview.

## G. Where every finding lands

### G.1 Review 2 (UI and media reviewer)

| Finding | Severity | Spec |
|---|---|---|
| "You haven't downloaded a copy" wrong after download | high | E.9 (per-item saved map, one sheet, "You saved a copy at 10:42") |
| Destructive delete looks like Approve | high | Principle 3, D.1 (`danger` only in the delete step), D.10, E.9; "Stop using it" becomes `plain` + Undo (E.11) |
| Reel captions repeat headline, red pill on every word | high | Not dashboard (engine reel renderer; owned by the reel agent). The dashboard shows "Silent preview" honestly (D.16). |
| Counter interlude shows 11 -> 14 | medium | Not dashboard (reel renderer). |
| Card interlude text too small | medium | Not dashboard (reel renderer). |
| Highlight band breaks / clips | medium | Not dashboard (reel renderer). |
| Download all unreliable on iPhone, marks downloaded even when it failed | medium | E.9 (per-file Save, `navigator.share`, refresh links after 8 min, "3 of 5 saved") |
| Playbook diff noisy, stray red mark | medium | D.11 (merge runs, no whitespace highlight, >50% plain, decided muted) |
| Low-confidence lessons followed every run | medium | E.11 + D1 (candidates are suggestions; confirmed = Following; word only, sample size) |
| Free up space text squeezed on desktop | medium | D.2 container rule, E.4.6 copy (fixes B11) |
| Red storage alert drops "download first"; numbers look inconsistent | medium | D.9, E.14.1 alert copy |
| Approve confirm explains undo confusingly | low | E.11 approve confirm copy |
| "Playbook" jargon; nav badge hides what it counts | low | E.0, E.11, F |
| Scorecard needs "last week" and the reason for Estimate | low | E.2 numbers tiles (change line "Last week:", note on tap, whole-number wording, full grid) |
| Decorative elements (hero outline, thumbnail hairline, drag handle) | low | E.2 (tilted card removed), D.16 (no hairline), D.7 (handle kept: drag to close works) |
| Reel logo jumps sides / ghosted transitions | low | Not dashboard (reel renderer). |
| Thumbnail and end card typography | low | Not dashboard (reel renderer). |
| Live item still shows "Check before approving" | low | E.4.1 step 1 and 5, E.4.6 (fixes B8) |

### G.2 Dashboard parts of reviews 0 and 1

| Finding | Spec |
|---|---|
| Sweep live/dry policy disagrees; dashboard "We clear old copies every night" untrue; Settings save may drop `storage_sweep_live` | E.14 saving rule, E.14.1 (switch + honest copy) |
| "Download all" may start only the first file on iPhone | E.9 |
| owner_remove_media can break a LinkedIn post not yet approved | E.4.6 (card hidden while a post uses the files; server message shown) |
| Missing scorecard numbers labelled "measured" | E.2 tiles: kind chips "Not connected" / "Not measured" |
| Lessons are an unchecked instruction channel | E.11 (candidates never shown as rules; Confirm is the only way in) |
| Test rows in production content_items | Not UI. The UI must never hide real failures to look tidy; the "Something went wrong" row on Today stays. |

### G.3 Lead decisions with a UI part

- **D1:** E.11 Lessons groups, Confirm / Dismiss, Following, Not used; badge counts suggested lessons; Today row
  "1 suggested lesson".
- **D4:** E.14.1 "Automatic clean-up" (off by default, plain explanation, confirm on turning on), Today storage copy
  per switch state, settings merge rule.
- **D5:** E.4.6 Free up space only when allowed; server refusal message in a toast.
- **D6:** The dashboard writes only: `content_items` status/feedback-type columns and `scheduled_for` (via the
  existing actions), `lessons.status`, `playbook_proposals.status`, `settings.data` (merged), `social_posts` fields
  already used. No new write paths in this redesign; blog text edits keep going through the existing allowed path.
- **D7:** E.4.5 and E.8: "Record your voice first" chip and notice, Approve disabled with the reason, "Open the reel"
  and "Use the carousel".
- **D9:** E.2 numbers tiles (no list-price credits; kinds shown as chips).

---

## H. Build order and acceptance checks

### H.1 Order (each step ships on its own)

1. Bugs B1 to B12 and the copy in F (small, high value).
2. Tokens (C) in `index.css` and `tailwind.config.js`; Button, Chip, Badge, Segmented, Sheet footer, Toast, List row
   (D.1 to D.8). Delete decorative CSS (C.6 list).
3. Phone chrome (D.14) and desktop sidebar (D.15), nav names (E.0), needs-you count.
4. Today (E.2) and storage meter (D.9).
5. Viewer: two-column desktop + Details panel, phone action bar, reel voice flow, live items (E.4), done screen.
6. Save-and-delete sheet (E.9) and Free up space card.
7. Guides & lessons (E.11) with D1 states and the diff (D.11).
8. Settings regrouping and Automatic clean-up (E.14, E.14.1).
9. Calendar, To post (D7), Live, Library, Research, Sign in (E.1, E.7, E.8, E.10, E.12, E.13).

No new runtime dependencies are needed: container queries and `navigator.share` are platform features; the diff merge
is a few lines in `lib/learning.js`.

### H.2 Acceptance checks (extend the screenshot tour, `v51/ui/shoot.mjs`)

Run on the demo build with the production CSP, desktop 1440x900 and iPhone 14 Pro, light and dark:

1. **Type scale:** every rendered text node's computed font size is one of 12, 13, 15, 17, 18, 19, 20, 21, 22, 26,
   28, 34, 40 px (article sizes included). Fails on any other value.
2. **Targets:** with a coarse pointer (iPhone context), every visible button, link, radio, switch and input is at least
   44x44 (hit area via `elementFromPoint` sampling at the 44 box edges is acceptable for `sm` visuals).
3. **Red discipline:** no element with computed background equal to the `danger`/`badge` colour is a `button`, except
   the final button in the delete step and count badges (`aria-hidden` digits next to a labelled tab).
4. **One count:** the Review tab badge, the Today headline number (minus guide changes and lessons) and the document
   title agree.
5. **No clipping:** at 320, 375 and 393 px widths no element overflows the viewport horizontally (`scrollWidth ===
   clientWidth`), and the viewer action bar shows all its buttons fully (fixes B2).
6. **Sticky headers:** at any scroll position no sticky header overlaps a row's text (bounding-box check; B1).
7. **Live items:** a live blog shows no "Check before", no fact banner, no Edit (B8).
8. **Save-and-delete:** Save on 3 of 5 files shows "3 of 5 saved"; reopening the sheet keeps the count; the delete
   button stays disabled until the checkbox is ticked; the delete step has the danger border.
9. **Automatic clean-up:** off by default; turning on shows the confirm; saving any other setting keeps
   `storage_sweep_live` in `settings.data` (demo backend asserts the merge).
10. **D7:** a video post with `needs_voiceover` shows "Record your voice first" and a disabled Approve with the reason.
11. **D1:** a candidate lesson shows Approve / No thanks and no percent; approving moves it to "Studio follows these"
    with an Undo toast.
12. **axe-core** WCAG 2.2 AA: 0 violations on every state above (today's level; must not regress).
13. **Reduced motion:** with `reducedMotion: "reduce"`, no element has a running CSS animation except spinners and
    progress bars.
14. **Root checks:** root `npm run build` and `npm run test:blog` pass; dashboard `npm run build` emits no demo chunk.


## V6. Apple redesign (3 Dec 2026)

Owner brief: "app la Apple UI ne redesign mast". The app now follows Apple's own apps: iOS Settings, Notes and Health on
iPhone; macOS System Settings on a desktop. Plain, very simple English. SF Pro Display only (owner OTFs in
`public/fonts/`, gitignored), then `-apple-system`, `system-ui`.

### V6.1 Tokens (`src/index.css`, `tailwind.config.js`)

| Token | Light | Dark | Use |
|---|---|---|---|
| `canvas` | `#F2F2F7` (grouped background) | `#000000` (true black) | page background |
| `surface` | `#FFFFFF` | `#1C1C1E` | grouped cells, cards, sheets (dark) |
| `surface-raised` / `-3` | `#FFFFFF` | `#2C2C2E` | menus, cells inside a dark sheet, raised controls |
| `sidebar` | `#E8E8ED` | `#161618` | desktop sidebar |
| `ink` / `ink-soft` | `#1D1D1F` / `#3A3A3C` | `#F5F5F7` / `#D1D1D6` | text |
| `ink-mute` | `#58585D` | `#A1A1A6` | secondary text (4.5:1+ on fills too) |
| `ink-icon` | `#8E8E93` | `#6E6E73` | chevrons, icons, placeholders only |
| `accent` | `#D10700` | `#D92314` | **tint fill** (Dhiti red): primary buttons, selected sidebar row, today, chosen days. White text 5.0:1+ |
| `tint` | `#D10700` | `#FF6352` | tint as text and icons: back buttons, the active tab, plain buttons, search |
| `danger` | `#C20600` | `#FF5A48` | something went wrong, delete |
| `fill` / `fill-strong` | `rgb(118 118 128 / .12 / .20)` | `/ .24 / .32` | iOS system fills: segmented track, secondary buttons, pressed rows |
| `--hairline` / `--separator` | `rgb(60 60 67 / .16 / .20)` | `rgb(84 84 88 / .5 / .65)` | separators (drawn at 0.5 px in lists) |
| `switch-on` | `#34C759` | `#30D158` | the switch only (non-text) |
| `glass` | `rgb(249 249 251 / .8)` | `rgb(22 22 24 / .8)` | bar material, `saturate(180%) blur(20px)` |

Radii: `rounded-xl` 10 px (controls, buttons), `rounded-2xl` 12 px (grouped cells, cards), `rounded-3xl` 16 px (media),
sheets 16 px top corners, dialogs 20 px. Cards have no outline or shadow: white on grey (light), `#1C1C1E` on black
(dark), exactly like an inset grouped list. Red is the tint: Approve, Save and the chosen row are red; destructive rows
are red text, and the final delete button keeps the danger top border on its sheet so the two never look the same.

Motion: springs from `src/lib/motion.js` (`spring`, `softSpring`), `ease-spring` = `cubic-bezier(.32,.72,0,1)` for CSS.
Only transform and opacity move. `MotionConfig reducedMotion="user"` and the `prefers-reduced-motion` block in
`index.css` turn movement off.

### V6.2 Chrome

- **TopBar** (`components/Shell.jsx`, was MobileHeader): the iOS navigation bar. See-through at the top while the page
  shows its large title (34 px bold, `PageHeader`); bar material and a 0.5 px separator as soon as content goes under
  it; the small centred title fades in once the large title has scrolled away (40 px phone, 72 px desktop). On a
  desktop it overlays the content column, takes no space and no clicks; it is off on the full-height Review and Live
  viewers. Search (tint) is on the right on phones. Safe-area insets on top.
- **Tab bar** (phone, < 1024 px): Today, Review, Calendar, Guides, More. Bar material, 50 px + safe area, the active
  tab in the tint. Badges: red for the needs-you count, neutral otherwise.
- **More sheet**: a grouped bottom sheet (grabber, drag down to close) with the other places as `ListRow`s in their
  NAV groups, then the account and a red "Sign out" row.
- **Sidebar** (desktop, 256 px): macOS System Settings. Grey sidebar, a rounded search field, rows of a 24 px coloured
  `IconTile` + label, the chosen row filled with the tint and white text, four groups separated by space.

NAV (`Shell.jsx`) has four groups: 0 Today, **AI Team**, Review, Calendar, Guides & lessons; 1 To post, Live;
2 **Leads**, Research, **Website**, **Market**, **Reports**; 3 Library, Settings. Each entry has a `tile` colour
(Market teal `Radar`, Reports yellow `Newspaper`). Leads, Website, Market, Reports and AI Team appear in the sidebar,
the More sheet (AI Team is not a tab; the tab bar stays Today, Review, Calendar, Guides, More) and search.

### V6.3 Components (`components/List.jsx`, `components/ui.jsx`)

- `List({ header, footer, children })`: an inset grouped section. Grey header text above, grey footer text below,
  rows on one 12 px rounded white (dark `#1C1C1E`; `#2C2C2E` inside a sheet) card.
- `ListRow({ icon, tile, leading, title, subtitle, detail, accessory, to, onClick, chevron, destructive, disabled })`:
  44 px minimum (52 px with a subtitle). A link (`to`), a button (`onClick`) or static text. The separator is inset to
  the text, 0.5 px. A chevron shows by itself on a row that navigates and has no accessory. `destructive` makes the
  title red. Every interactive row must change real state or navigate.
- `IconTile({ icon, tile, size })`: a lucide line icon (stroke 2) in white on a coloured rounded square, like iOS
  Settings. Colours: red, orange, yellow, green, teal, blue, indigo, purple, pink, gray (`TILE`). Size 28 in lists,
  24 in the sidebar, 22 in the desktop Settings index.
- `Segmented`: the iOS segmented control. Grey 10 px track, white (dark `#636366`) thumb with a soft shadow that springs
  between segments, hairline dividers between unselected segments, 44 px on phones, 32 px on a desktop.
- `Switch`: iOS green when on. `EmptyState`: a 56 px grey icon square, a bold title, one or two short sentences.
- `Sheet`: bottom sheet with grabber on phones, centred dialog on a desktop; `grouped` gives it the grey grouped
  background so `List`s inside look like an iOS settings sheet.
- `Button`: `primary` = tint fill, `secondary` = grey fill, `plain` = tint text, `destructive` = red fill (final delete
  step only). 44 px high on phones.

### V6.4 Patterns

- Page = `PageHeader` (large title, one sentence) + `List`s or `Card`s on the grey canvas. Phone Settings is an index
  of three `List` groups with coloured tiles, each section opening on its own page with a tint "< Settings" back button.
- The phone Review queue is one inset grouped card per blog, separators inset past the thumbnail.
- Back buttons and plain text buttons are tint coloured, never ink.
- 44 px touch targets everywhere (`hit` class where the visual is smaller). No horizontal page scroll on an iPhone.

### V6.5 Website page (v6.5 build, Module 2 "Website & SEO weekly report")

Route `/website` (`pages/Website.jsx`, lazy). NAV group 2 after Research (tile green, `Gauge`), so it is in the sidebar,
the More sheet and search. Helpers in `lib/site.js`, the chart in `components/TrendChart.jsx`. Data:
`backend.fetchSite()` reads `site_runs` (latest 30), `site_issues`, `site_reports` (latest 12) and `metrics_daily`
(last 63 days, paged 1000 rows at a time: site totals with `dimension = ''` plus the PageSpeed rows per page), only
when the page opens, never in the shared load. `backend.siteIssueSet(id, status, note)` calls the RPC
`site_issue_set(p_issue, p_status, p_note)`; the page then reloads from the database. Demo twins in `demo/backend.js`.

- **Report shape.** `site_reports.data` is written by the collector, `marketing/engine/src/site/report.js` (the source
  of truth): `headline[]` `{key, label, source, unit: count|percent|position|score|boolean|ms, status:
  MEASURED|UNAVAILABLE, value, period, previous, change, change_pct, change_note, reason: "UNAVAILABLE: ..."}`;
  `summary` ("nothing material" when nothing crossed a threshold), `nothing_material`, `issues {status, reason, open,
  high, medium, low, new, fixed}`, `top_issues[] {check_key, url, severity, detail, what_to_do, new}`, `psi {status,
  mobile, desktop, by_page}`, `search {status, period, top_pages, top_queries}`, `sources`, `cannot_measure[]`
  (strings), `thresholds`. The readers in `lib/site.js` are defensive: any field may be missing, older shapes
  (headline as an object, `kind` instead of `status`) still read, unknown fields are ignored.
- **Header.** `PageHeader` "Website" and a week button (secondary, calendar icon) when there is more than one report;
  it opens a sheet of checkmark rows, one per report week with its summary. No `Segmented` inside sheets.
- **Weekly report.** "Weekly report · 23–29 Nov" and "Built 3 days ago". A summary card: the collector's one line, or
  "Nothing material this week."; under it "Issues: 6 open (2 high) · 2 new · 1 fixed" (new and fixed only when the
  collector compared with an earlier week), or "Issues: not checked that week" with the reason.
- **8 tiles** (2 columns on a phone, 4 on a desktop): Search clicks, Shown in Google, Average position (Search
  Console); Visits, Visitors, Key events (GA4); Phone speed score (PageSpeed, home page); Uptime (share of the daily
  checks of four key pages). Each tile shows its value and a **MEASURED** chip, or "–", **UNAVAILABLE** and why ("Not
  connected yet" when the source is not connected, else the collector's reason without its "UNAVAILABLE:" prefix). A
  caption names the days when they are not the report week (Search Console lags about 3 days: "21 Nov – 27 Nov";
  PageSpeed is one day's test: "Home page · On 30 Nov"). The arrow (up, down, "Same") shows only when both weeks were
  measured; when the collector says there is no measured week before (`change: null` / `change_note`), no other report
  is used to make one. Counts change in percent; position, scores and percentages in points.
- **Other numbers in this report.** Every other headline item, generically: its label, value in its unit (percent,
  "Yes"/"No", "383 ms", "27 of 28"), the days, and its chip. Then PageSpeed this week (phone and computer: speed,
  accessibility, best practices, SEO, main content time; MEASURED, averaged over the pages tested) or "Not tested that
  week"; Top issues this week (plain title, path, detail, what to do, severity chip, "New" chip); Top pages in Google
  and Top searches that found the site (clicks, times shown, position; MEASURED, Search Console's week).
- **Sources.** One `List`, "Sources · 4 of 5 connected": Search Console, Google Analytics (GA4), PageSpeed, Site check,
  Uptime, each with a status chip (Connected, Not connected, Error, Not checked yet) and the last check time. A source
  that is connected is static text. One that is not opens a help sheet: for Google, give read-only access (create a
  service account, add it as a **Restricted** user in Search Console and as a **Viewer** in GA4, add its key as the
  GitHub secret `GOOGLE_SA_JSON`; never paste the key in a chat or an email; full steps in
  `marketing/GOOGLE-ACCESS.md`); for the others, "No access needed" and what the error said.
- **Issues.** `Segmented` Open / Fix requested / Ignored / Fixed with counts (the tab is remembered for the session),
  grouped High, Medium, Low. A row: the plain-English title (`checkWords`, one entry per collector check key in
  `engine/src/site/crawl.js` CHECKS; an unknown key falls back to the key in words), path, detail, "What to do", first
  seen; the owner's note or "Why ignored"; the pull request link when `fix_pr_url` is set. Actions follow
  `ISSUE_MOVES`: Open -> **Ask for a fix** (sheet, verbatim: "Studio will prepare the change on a separate branch and
  open a pull request for you to approve. Nothing changes on the live site until you approve it."; optional note) or
  **Ignore** (sheet; a reason of at least 2 characters is needed, 500 max); Fix requested and Ignored -> **Reopen**.
  Fixed is set only by the daily check when the problem is gone, so it has no buttons. PageSpeed never raises issues.
- **Trends.** "Last 8 weeks, day by day": Search clicks, Visits and Phone speed score full size, then Accessibility,
  Best practices and SEO as a compact row of three. One series per chart (no legend; the title names it), a 2 px info
  line, recessive grid, the top and bottom values labelled, a gap for a day without a number (never drawn as zero), a
  dot for a lone day, crosshair and tooltip on hover or touch, a screen-reader table. A source with no rows shows why
  ("Google Analytics is not connected yet.").
- **What we cannot measure yet.** The report's `cannot_measure` items (a trailing "(reason)" becomes the subtitle),
  then any source that is not connected or failed and is not already named, each with an **UNAVAILABLE** chip. Footer:
  "These numbers are left out, never guessed."
- **Empty state** (no runs yet): "No checks yet", then two rows: "Merge the pull request for the daily check" (it adds
  a read-only GitHub Action; the first report comes on the Monday after) and "Give Google read-only access" (opens the
  help sheet).
- **Never.** Nothing is published, sent or changed on the site from this page; no number is estimated.
- **Demo.** A made-up site on example.com (`?demo=1`), 45 days of made-up rows, Google Analytics connected since v6.12
  (`&site=ga4off` shows it not connected), one PageSpeed error, two reports in the collector's shape, 10 issues (one with a made-up check key to show the fallback,
  one with a pull request on github.com/example). `&site=none` shows the empty state; `&site=data` brings it back.

### V6.6 AI Team (v6.6 build: every AI helper in one place)

Route `/team` and `/team/:id` (`pages/Team.jsx`, lazy). NAV group 0 right after Today (tile red, `Bot`): in the sidebar
on a desktop and in the More sheet on a phone. Registry in `lib/agents.js` (code, not data): key, name, icon, what it
does, when it runs, what it reads, planned status and module. `useTeam` adds `backend.fetchTeam()` (companies,
lead_activity, site_runs, site_issues, storage_purges; each part may fail on its own) to the shared load, only when the
page or the Today card opens. `agentView(agent, ctx)` turns the rows into the status, note, last run, "Waiting for you",
facts, activity and cost.

- **Helpers.** Blog writer, Publisher, Lead researcher (Sales Intelligence), Website & SEO monitor, Storage clean-up,
  Video, graphics and carousel maker, LinkedIn poster, Market & competitor watch ("Scout", Module 3, live since v6.10)
  and Weekly digest & monthly leadership report ("Strategist", Module 4, live since v6.11). The nickname shows after
  the name in the list ("Market & competitor watch · Scout") and above it on the detail page.
- **Status chips.** Working (green), Waiting for you (tint), Waiting for setup (amber), Paused (grey), Planned (blue),
  Needs attention (red). Rules: a failed last run or a failed source -> Needs attention; something for the owner ->
  Waiting for you; not started (no run yet, LinkedIn not connected) -> Waiting for setup ("Starts after you merge the
  pull request..."); paused by the owner (blogs only, the storage sweep not live, LinkedIn paused) -> Paused, with the
  reason; a registry entry with no live view -> Planned, with no numbers (none since v6.11).
- **List.** A summary card (Active, Waiting for you, Need attention). One `List`; a row = icon tile, name (a stretched
  link to the detail), what it does, then the status chip and its note, last run or schedule. "Waiting for you: N" is
  a badge link straight to where the owner acts: Review (blogs, pieces), Leads (new leads), Website (open issues), Live
  with files (storage), Market (suggested competitors + new opportunities). On a phone the badges are also a "Waiting for you" list at the top.
- **Detail.** "< AI Team" back (tint). Name, status chip and note; facts (each count with a **MEASURED** chip, or
  **UNAVAILABLE** with why); "How it works" (what it does, when, what it reads); the last 10 runs or events (time,
  what happened, links where the owner can act); **What it costs**: only from runs that recorded a cost or token use
  (MEASURED), else **UNAVAILABLE** "Not recorded yet". Never guessed.
- **Today.** An "AI Team" card after Latest research: "N things waiting for you across the team · X needs attention" or
  "No problems", one row to the team page.
- **Never.** No button on these pages publishes, sends or starts a helper; they only show state and link to the page
  where the owner decides.

### V6.7 Paused formats (blogs only)

`settings.formats_paused` (an array of `video`, `graphic`, `carousel`; read from the normal settings load into
`useData().paused`, a Set, and `isPaused(type)`) hides everything that makes, voices or uploads those formats:

- Today and the Review badge: their pieces and failures never count or show (`reviewItems`, `needs.js`).
- Review: left out of For you and In progress (still in Done and All). A paused piece shows "Reels are paused. Only
  blogs for now." in its bar; Approve, Ask for changes, Add voice, Send voice, Try again and Bring it back are hidden
  and their keys (A, Shift+A, R) show the same note instead; U does nothing. "Don't use it" stays.
- Reel viewer: no voice step (no script card, no drop zone); the silent preview can still be watched and downloaded.
- To post: paused pieces are not offered for posting and never ask for a voice; the empty state says which are paused.
- Settings > Each week: the carousel, graphic and reel steppers are hidden, a "Paused · Blogs only" row explains it,
  and "Every week you review" counts blogs only. Saving never touches `formats_paused` (it is not a form field).
- Library: photos only (the file picker, drop zone, kind filter and copy), with one line saying why.
- Demo: paused like the live row; `?demo=1&formats=all` shows the old all-formats state.

### V6.8 Leads page (v6.4 build, Module 1 "Sales Intelligence")

Replaces the first `/leads` stub (an `EmptyState` and a static "How it will work" list). `pages/Leads.jsx` (list and `/leads/:id`), helpers in `lib/leads.js`, data through
`backend.fetchLeads / fetchLeadActivity / leadSetStatus / leadAddNote / leadDelete` (`lib/backend.js`, demo twins in
`demo/backend.js`). Reads `companies`, `contacts`, `lead_evidence`, `lead_activity` and the `leads_weekly` view with the
signed-in team member's RLS; every change is one of the three RPCs, then the page reloads from the database.

- **List.** `PageHeader` + Export CSV. A "This week" strip (`leads_weekly`, chip **MEASURED**, **UNAVAILABLE** when the
  view fails; Found, Reviewed, To Sales, Dismissed, Accepted, Meetings, Rejected). Status `Segmented` New / Reviewed /
  With Sales / Feedback (accepted, rejected, meeting booked) / All, with counts (scrolls inside itself on a phone, never
  the page). Search (company, domain, place, service, contact names). Filters sheet (grouped checkmark rows: service,
  audience, country, confidence); active filters show as removable pills. Sort `Segmented`: Score (default), Newest
  fact, Name. One `List`; a row = score + a 5-part bar (one bar per score part, points / max), company, service ·
  country, status chip (under the text on a phone).
- **CSV.** Exactly the rows on screen, in their order: company, website, country, service, audience, score, status,
  status_reason, top contact name / title / source, newest fact date, first evidence URL. Built in the browser, every
  cell quoted (quotes doubled; a leading = + - @ gets a `'`), UTF-8 BOM, `leads-YYYY-MM-DD.csv` (IST date).
- **Detail.** "< Leads" back (tint). Category, name, status chip, summary. **Next step** card: the 4-step line
  (New, Reviewed, With Sales, Feedback) and only the moves `lead_set_status` allows from the current status
  (`LEAD_MOVES`). Rejected and Dismissed open a reason sheet (required, 500 max). Then: warnings from
  `checks.warnings`; About (website, or "From search result, not opened", or "Website not found"; head office; regions;
  category; size or "Size: not available"); **Score (computed by script)** with each part's points/max and its reason;
  "Why they may need Dhiti" with a **HYPOTHESIS** / **EVIDENCED** pill and links to the cited facts; What to offer
  (service, audience, why with `[n]` turned into links to fact n); Facts found (claim, quote block, source title +
  domain link, published date, "Checked on", quote check chip); Who to talk to (name, title, checked on, source link,
  delete; footer: no email or phone is stored, never guess one); How to approach; First message draft with Copy ("Never
  sent from here"); How sure we are; History (+ Add a note, from Me or Sales); Delete on request.
- **Delete on request.** A company (with everything) or one contact, behind a danger sheet with "My decision" /
  "They asked us" (`owner_request` / `subject_request`) and a red "Delete for good".
- **Words.** No "pipeline", no money. Leads are not sales. Choices inside sheets use checkmark rows (`Choice`), not
  `Segmented`: a Segmented thumb that just moved stops a sheet's exit animation and leaves a dead overlay.
- **Demo.** Eight made-up leads across every status (Example Tours Ltd, Asha Example, example.com / .org / .net).
  Real lead data is never in git.
- **Checks.** `scratchpad/v6/ui-v6/flows3.cjs`: filter, sort, search, CSV, open a lead, Reviewed, Hand to Sales,
  Rejected with reason, note, delete a contact and a company, iPhone and desktop; list and detail screenshots, light
  and dark, in `ui-v6/leads/`. `qa.cjs` also checks the lead detail.

### V6.10 Market page (v6.10 build, Module 3 "Market & Competitor Intelligence", helper "Scout")

Route `/market` (`pages/Market.jsx`, lazy). NAV group 2 after Website (tile teal, `Radar`): sidebar, More sheet,
search. Helpers in `lib/market.js`. Data: `backend.fetchMarket()` reads `market_briefs` (latest 26), `market_items`
(last 12 weeks), `opportunities` (latest 300), `competitors`, `competitor_pages` (**only** the granted columns `id,
competitor_id, url, label, last_checked, last_changed, last_error`; never `*`, `last_text` and `last_hash` stay
server-side), `competitor_changes` (last 45 days) and `competitor_reviews` (latest 12), only when the page opens. Writes:
`backend.competitorSetStatus(id, status, note)` (RPC `competitor_set_status`) and `backend.opportunityAct(id, action,
note)` (RPC `opportunity_act`); after each the page reloads from the database and a toast says what changed. Server
errors are put in plain words (`friendlyError`): "at most 8 competitors can be watched" -> "You already watch 8
competitors. That is the most Scout watches. Stop watching one first, then confirm this one."

- **Header.** `PageHeader` "Market" and a week button (secondary, calendar icon) when there is more than one week; its
  sheet lists this week (always) and every week with a brief, as checkmark rows ("No brief yet", "Nothing material",
  "5 items").
- **This week's brief.** "This week's brief · 30 Nov – 6 Dec" and "Written 3 days ago". A summary card ("5 items ·
  3 competitor changes read"), then at most 5 item cards: kind chip (Market, Competitor, Rules, Customers,
  Technology) and the competitor's name when there is one; title; "Why it matters: ..."; the quote in quote style
  (3 px left rule, curly quotes); the source link (title · domain, new tab, `rel=noopener noreferrer`, `safeHref`);
  "Published 25 Nov 2026 · Verified 30 Nov 2026" ("Publish date not given" when there is none).
  `nothing_material` -> a calm card with a green check: "Nothing material this week." and "Scout read N competitor
  changes and found nothing that changes what Dhiti should do." No brief for the week -> empty state "No brief for this
  week yet": "Scout writes the brief every Monday, from the competitor changes and the news of the week before", with a
  button to the latest brief when there is one.
- **Opportunities.** `Segmented` New / Queued / Used / Dismissed with counts (remembered for the session). A row: kind
  chip (Blog topic, Lead search), title, rationale, "For: service · audience", "From the brief of 30 Nov – 6 Dec:
  "<item title>"". Buttons follow `canAct` (the RPC's rules): New -> **Use as blog topic** or **Use for lead search**
  (both `queue`; toast "Queued as a blog topic" / "Queued for a lead search") and **Dismiss**; Queued -> **Bring back**
  (`reopen`) and **Dismiss**; Dismissed -> **Bring back**; Used is final ("Used: <used_ref>", no buttons). Dismiss
  opens a sheet with a reason that is needed (2 to 500 characters). Footer: a blog topic goes into next week's blog
  plan, a lead search to the lead researcher; nothing is published or sent.
- **Competitors** (`#competitors`). A dot meter "6 of 8 watched". **Suggested by Scout** on top: name and website,
  "Why: ...", the evidence link, the pages Scout would watch, **Confirm** (primary) and **Reject** (sheet, reason
  optional). At 8 watched a line says "You watch 8 of 8. Stop watching one before you confirm another."; Confirm stays
  on, and the server's refusal shows as the plain-words toast. **Watched**: one card each with why, a summary row
  "3 watched pages · checked 5 hours ago · 1 error" that opens the pages (label, path link, "Checked ... · Changed ..."
  or "No change seen yet", the last error in red), and **Stop watching** (sheet, reason optional) -> rejected.
  **Not watched · N** is folded (a disclosure, `aria-expanded`); each shows "Your reason" and **Bring back** -> proposed.
- **Recent changes · last 30 days.** Newest first: competitor, page label, how long ago, "+2 −1" (green, red), a chip
  Reviewed / Not reviewed yet. A row opens (disclosure) to the page link and the lines: added on green tint with "+",
  removed on red tint, struck through, with "−". **Text only**: lines are React text nodes, never HTML.
- **Monthly review.** "Monthly review · December 2026" and "Pick a month" (sheet) when there is more than one. The
  summary, then a card per competitor: Strengths, Weaknesses, Gaps Dhiti can fill (green tint). Each point is one
  sentence citing a source as `[n]`; `[n]` becomes a small superscript link to source n (new tab). Then "Sources", a
  numbered list: title (or path) · domain link, the quote in quote style, "Verified 1 Dec". All text, never HTML.
- **Never.** Nothing is published, sent or changed on any site from this page. LinkedIn is never watched.
- **Demo.** Fictional competitors on example.com / .org / .net (Example Back Office Co, Sample Travel Ops Ltd, ...): 6
  watched, 3 suggested, 1 not watched; this week's brief with 5 items, last week "nothing material", an older one with
  2; opportunities in every status; 6 changes (one older than 30 days); reviews for this month and the last.
  `&market=none` shows every empty state (also on Reports and the AI Team); `&market=data` brings the data back;
  `&inject=1` adds HTML-looking text to a digest and a change (it must show as text).

### V6.11 Reports page (v6.11 build, Module 4 "weekly digest and monthly leadership report", helper "Strategist")

Route `/reports` (`pages/Reports.jsx`, lazy; `?kind=weekly|monthly`). NAV group 2 after Market (tile yellow,
`Newspaper`). Data: `backend.fetchReports(kind)` reads `digests` of one kind, newest first; `backend.fetchDigestNumbers
(start, end)` calls `digest_numbers(p_start, p_end)`. Read only: Strategist writes digests through the `intel`
function, which recomputes the numbers itself. The table and tiles are `components/Numbers.jsx`.

- **Live numbers** (top). "Live numbers · 30 Nov – 6 Dec" and an info chip "Live, counted now": `digest_numbers` for
  this week, Monday to Sunday IST, as 6 tiles (Blogs published, Blogs approved, Leads found, Handed to Sales, Website
  issues fixed, Competitor changes), each with **MEASURED**; "Show every number" opens the full table. If the call
  fails: a line saying so and "Try again"; nothing is shown as 0.
- **Weekly / Monthly.** `Segmented` with counts, then a `List` of periods ("Week of 23–29 Nov" / "November 2026",
  "Written 3 days ago", checkmark on the chosen one; 6 shown, "Show N older").
- **A digest.** Title "Weekly digest · 23–29 Nov". First the **Marathi summary** card (info tint, label "Marathi
  summary", `lang="mr-Latn"`, one paragraph per line, at most 5 lines). Then the English report in a card,
  markdown-lite parsed into React elements (`parseReport`, `inlineParts`): `#` -> h3, `##`/`###` -> h4, `- ` / `* `
  bullets, paragraphs, `**bold**`, `[text](https://...)` links through `safeHref` (new tab). Never HTML: tags in the
  text show as text. Then **Numbers**: every key of `numbers.measured` in plain English, grouped Blogs / Leads (found,
  not pipeline) / Website / Market / Studio (`NUMBER_GROUPS`; "leads_generated" is "Leads found (not pipeline)"; a key
  counted at that moment, like "Blogs waiting for review", says so); an unknown key falls back to its words. Each row
  has its value and **MEASURED** (or **UNAVAILABLE** when missing). "Google and the website": Search clicks and Website
  visits, **MEASURED** with the value or **UNAVAILABLE** with the reason ("GA4 not connected or no data"). Estimates:
  each with **ESTIMATE** and its basis, or "Estimates: none". Then the rules in small text, and "Counted when the
  digest was written. They never change afterwards."
- **Empty.** Weekly: "No weekly digest yet. Strategist writes the first one on Monday, from last week's numbers."
  Monthly: "... on the 1st of the month, from last month's numbers."
- **Words.** Leads are "found", never pipeline; no money, revenue or potential revenue anywhere.
- **Results** (owner brief 4 Dec 2026, the monthly "nikal" report; `?kind=results`, `components/Results.jsx`,
  `lib/results.js`). A third segment beside Weekly / Monthly. `backend.fetchResults("YYYY-MM-01")` calls
  `results_month(p_month)` (migrations `v6_4_results_month.sql`, `v6_5_results_lead_history.sql`; team only, read
  only): the chosen month and the one before, India time. The Live numbers block is not shown on Results. Header: the
  month (a polite live region) with the two 44 px arrows on the same row, the "counted now" line under it. The arrows
  go from this month back to Nov 2026; at either end an arrow is `aria-disabled` (not `disabled`), so keyboard focus
  stays on it. Five steps joined by a hairline:
  1 Blogs that went live (count, then the titles with live date and a link), 2 Seen and clicked on Google (Search
  Console daily site totals only, never the `_7d` or page/query rows; "Clicks on Studio's blogs" from the latest 7-day
  page rows matched by URL, else `blog_metrics`, else "Not measured yet"), 3 Visits (GA4 daily sessions, visitors
  added up by day, engaged visits), 4 "Key actions on the website (Google Analytics key events)" (never inquiries or
  deals), 5 Leads (companies found; distinct companies first reviewed (new to reviewed) / handed to Sales / meeting
  booked, plus accepted, rejected, dismissed and "Still waiting for review now", which is today's status). Lead counts
  come from `lead_history`, a copy of every found and status row kept after a lead is deleted, so a past month never
  shrinks. Every step has a coverage note ("Dec: so far, 1 Dec to 4 Dec · Nov: measured from 17 Nov"; one day reads
  "1 Dec only"; days missing in between are counted and named). Blogs and leads cover a month from the day their
  records started. Google lines say Google's days are US Pacific time; Analytics days are its own time zone. Each tile: the figure and last month ("Up 4 from 18 in Nov"); a
  month in progress or a source measured on part of a month shows only last month's figure ("Nov: 18") and the note
  says "Not a like-for-like comparison". A source with no rows says "Not measured yet", a record before it started
  "Not started yet"; never a 0 for missing data, never an estimate. No red. Demo: counted from the demo rows, with
  "Sample numbers for the demo."

### V6.12 Website: Live now + where visitors come from (v6.12 build)

The Website page opens with who is on the site now, then the weekly report. Files: `components/LiveNow.jsx` (the card
and `useLive`), `components/BarList.jsx` (ranked rows with a soft bar), `lib/site.js` (`readLive`, `breakdown`,
`landingPages`, `flagOf`, `channelWords`, `DEVICES`, `GA4_BREAKDOWN_METRICS`).

- **Data.** `backend.siteLive()` POSTs `{}` to the Edge Function `site-live` (owner JWT + anon key, like
  `backend.linkedin`; a 404 "function not found" becomes `UNAVAILABLE`, "Live analytics is not switched on yet on the
  server."). It returns `{status: ok | not_connected | error, detail, fetched_at, cached, realtime, today}`:
  `realtime` = GA4 realtime `active_users` (last 30 minutes), `by_minute` (30 entries, minutes_ago 0..29), `by_country`
  (top 8), `by_page` (top 6, page title), `by_device`; `today` = `date`, `sessions`, `users`, `engaged_sessions`,
  `key_events`, `by_country`, `by_channel` (top 6). The function holds the service-account key (`GOOGLE_SA_JSON`,
  `GA4_PROPERTY_ID` as Supabase secrets) and caches 45 s; the dashboard never sees a Google key.
- **Live now card** (status ok). A pulsing green dot (iOS green, a soft ring every 2 s) and "Live now"; on the right
  "Updated just now" and a refresh icon button. The count of people on the site in the last 30 minutes, 64 px bold,
  counting up in 0.7 s; "people on the site in the last 30 minutes". 30 bars, one per minute, oldest left ("30 min
  ago") to newest right ("now"), one series in the info blue (the current minute full, the others at 60%), 2 px gaps,
  4 px rounded tops, a faint base for a minute with nobody, a tooltip just above the bar on hover or tap ("3 people,
  3 min ago", "1 person this minute"; on touch it stays until a tap outside the bars), a screen-reader table (inside
  a `div.sr-only`, as a table ignores the 1 px width and would widen the page on a phone). Then
  three panels (one column on a phone): **Where they are** (country with its flag, from a small name-to-ISO list; no
  flag for a name not on it), **Pages they are on** (page titles), **Devices** (a thin segmented bar, Computer / Phone /
  Tablet in a fixed order and fixed colours, dataviz categorical slots 1-3, legend with count and share). Then
  **Today so far** (from midnight in the property's time zone): Visits, Visitors, Engaged visits, Key events, and "How
  they found the site today" (GA4 channel names, each with a plain line: "Organic Search: Found the site in Google or
  another search engine"). Under the card: **MEASURED** and the function's detail ("Live from Google Analytics") plus
  "It refreshes every minute while this page is open."
- **Refresh.** Every 60 s while `document.visibilityState` is visible; paused when hidden; refreshed on coming back
  when the last load is a minute old; the refresh button loads now. A failed refresh keeps the numbers on screen and
  says "Couldn't refresh. Numbers from 2 minutes ago" (warn colour, grey dot). A failed first load keeps trying every
  minute too (a network blip or a server error can come right on its own). Polling stops only for not connected,
  `UNAVAILABLE`, `UNAUTHORIZED` and `FORBIDDEN`.
- **Not connected** (a secret is missing, or the function is not deployed): a compact card, grey tile, "Live
  visitors: not connected yet", the reason, and **How to connect**, which opens the Google help sheet for GA4 (it now
  has a fifth step, "For Live now, save it in Supabase too": `GOOGLE_SA_JSON` and `GA4_PROPERTY_ID` under Edge
  Functions, Secrets; part D of `marketing/GOOGLE-ACCESS.md`). **Error** (Google said no): a compact card, orange tile,
  "Live visitors: couldn't load", Google's reason in plain words, **Try again**. **Partial** (status ok, `realtime`
  null: only the live calls failed): the same compact card with the function's detail as the reason, and **Today so
  far** under it when `today` came back, with **MEASURED**. **Loading**: a skeleton. A number is
  never shown unless Google sent it.
- **Where visitors come from** (after the weekly report). From the collector's 7-day rows in `metrics_daily` (source
  `ga4`, day = the last of the 7 days, latest day only; `fetchSite` reads them for the last 10 days): "Top countries
  (last 7 days)" (`country_sessions_7d`, top 8, flag, visits, share), "How people found the site"
  (`channel_sessions_7d`, top 6, with the plain line), and "Top landing pages" (`landing_sessions_7d` with
  `landing_engaged_sessions_7d` and `landing_key_events_7d`, top 8). Header "Where visitors come from · 26 Nov – 2 Dec"
  with **MEASURED**. A block with no rows is left out; GA4 connected but no rows yet: "Countries, channels and landing
  pages come with the next daily check."; GA4 not connected: the section is left out ("What we cannot measure yet"
  says why).
- **Motion.** Transform and opacity only: the bars slide up (translateY) and the row bars slide in (translateX) with
  the spring curve; the ring and the count-up stop with reduced motion.
- **Demo.** `?site=data` (default): Google Analytics connected, 45 days of made-up GA4 rows, the weekly GA4 tiles
  MEASURED with a change, the 7-day breakdowns (India, United States, United Kingdom, United Arab Emirates, Australia,
  Canada, Singapore, Germany; example.com paths), and Live now with 6 to 16 made-up people that move gently each minute
  (stable within a minute), labelled "Sample numbers for the demo (made up)". Today's totals grow through the IST day
  from the same daily average (Key events at least 1 once there are more than 10 visits). `?site=ga4off`: GA4 not connected (tiles UNAVAILABLE, no breakdowns, Live now not
  connected). `?site=none`: before the first check. `?live=ok|not_connected|error|unavailable|slow|partial|down` (down: the first request fails, as a
  network blip would, and later ones answer) forces the Live now
  answer for checks (`?live=auto` goes back). The demo "This week so far" Website visits is MEASURED from the demo GA4
  rows when GA4 is connected.

### V6.10/V6.11 on Today and the AI Team

- **Today.** Left column: **This week so far** (6 tiles from `digest_numbers` for this week, all MEASURED, "Counted now,
  30 Nov – 6 Dec. Leads found are not pipeline.", a "Reports" link); the scorecard below it is now titled "Scorecard
  this week" / "Last week's scorecard". Right column, before AI Team: **Market**, one row per thing Scout left: "3 new
  opportunities" -> /market, "1 suggested competitor" -> /market#competitors (the page scrolls there), or "Nothing new
  from Scout". Today and the AI Team card share one `useTeam` load.
- **AI Team.** `fetchTeam` also reads `competitors`, `opportunities`, `market_briefs` and `digests` (each may fail on its
  own). Scout: Waiting for you = suggested competitors + new opportunities (link /market); last run = the latest brief's
  `created_at`; facts "Competitors watched 6 of 8", suggested, new, queued (MEASURED), last brief; activity = briefs and
  suggestions. Nothing yet -> Waiting for setup. Strategist: no "Waiting for you"; last run = the newest digest; facts
  "Last week's digest: Written / Not written yet", last monthly report, counts; activity rows open /reports. When last
  week's digest is missing: on Monday "Last week's digest is written today." (Working); from Tuesday Needs attention,
  "Not written yet: last week's digest (23–29 Nov)". No digests at all -> Waiting for setup.

### V6.9 Checks

`scratchpad/v6/ui-v6/shoot.cjs` serves `dist-demo`, signs in to the demo and shoots login, every page, a review item,
the More sheet (phone) and search (desktop) at iPhone 15 (393x852) and 1440x900, light and dark, at device scale 1.
It fails on console errors, horizontal scroll on the iPhone and axe-core serious or critical violations.
`qa.cjs` covers every page in the NAV, including `/team`, `/team/website-monitor`, `/team/market-watch`, `/website`,
`/market` and `/reports`; it counts a stretched
link (`::after` absolute, inset 0) as the size of its row. The page-specific flows: `flows.cjs` / `flows2.cjs`
(Today, Review, paused formats), `flows3.cjs` (Leads, V6.8), `flows4.cjs` (Website and AI Team, V6.5 and V6.6),
`flows5.cjs` (Market and Reports, V6.10 and V6.11: every button on both pages, the limit of 8, reasons, digest render,
no HTML injection with `&inject=1`, empty states with `&market=none`, axe and tap targets on the opened states, Today
and AI Team; screenshots light and dark in `ui-v6/module3/`).

Numbering note: sections V6.5 to V6.9 were renumbered on 3 Dec 2026 (there were two V6.4s and a V6.6 stub). Code
comments cite them by name and number: "V6.5 Website page", "V6.6 AI Team", "V6.8 Leads page", "V6.10 Market page",
"V6.11 Reports page". V6.10 and V6.11 come before V6.9 so the checks stay last.
