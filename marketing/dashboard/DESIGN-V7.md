# Dhiti Studio v7: design system and page plan

Status: design lead spec for branch `dashboard-v7`, 3 Dec 2026, **revision 2** (after the principal designer review the
same day; what was accepted, changed or rejected is in section 9). Buildable as written: every value is a hex, px, ms
or a named file, and every contrast ratio was computed (`scratchpad/v7/cr.js`, `cr2.js`, `cr3.js`). Where this file and `UI-SPEC.md` disagree on **looks** (colour, type, radius, elevation, motion, chrome),
this file wins. Where they disagree on **behaviour, copy, data, routes or accessibility**, `UI-SPEC.md` wins: v7 is a
visual redesign, not a rewrite.

Evidence (session scratchpad, not committed):

- Before shots, every route, desktop 1440x900 and iPhone 13, light and dark:
  `scratchpad/v7/before/{desk,phone}-{light,dark}-NN-<route>.png` (110 files, script `v7/scripts/shoot-before.cjs`).
- Brand site: `scratchpad/v7/brand/{desk,phone}-home(-full).png`. Measured there: Fraunces (variable, automatic
  optical size, `opsz 9..144`) at **weight 500** for headings (`.dh-h1`, `.dh-h2s`, `.dh-cta h2` in the site's
  `src/index.css`) with -0.02em tracking, Plus Jakarta Sans for everything else, red `#C80D07` buttons with 4 px radius, warm
  cream canvas `#FEFBF9`, alternate band `#F6F1EC`, warm ink `oklch(0.22 0.012 35)`, uppercase tracked red eyebrows,
  one warm-ink band section, the last word of the hero in red ("Better **operations.**").
- Owner's reference video frames: `scratchpad/v6/demo-video/ref/*.jpg`: frosted glass cards, soft spheres and
  rounded 3D tokens floating on a pale gradient, a cursor that leads the motion, one pill search field.

---

## 0. What the audit found (v6, measured)

Good and kept: the information architecture, the one "needs you" count, honest number labels (MEASURED /
UNAVAILABLE), 44 px targets, axe clean, inset grouped lists, the sticky large title, the iOS sheet behaviour.

Why it does not yet read as "Apple / Stripe level, Dhiti":

1. **It is not Dhiti.** Cool iOS greys (`#F2F2F7`, true black), SF Pro, a sidebar of ten rainbow icon tiles. Nothing
   connects it to dhitiservices.com (cream, Fraunces, warm ink, one red).
2. **Red is everywhere, so it means nothing.** Selected nav row, back links, links in cards, segmented "chosen" days,
   search icon, primary buttons and danger all share the same red. On Settings five red blocks compete on one screen.
3. **Flat and same-weight.** Every page is title + white rectangles on grey. No hero moment, no depth, no material
   change between chrome, cards and the one surface that matters. Today's ink card is the only exception.
4. **Numbers are plain text.** Big numbers use the UI face at bold weight; there is no numeral voice, no motion when
   a number lands, no small trend shapes. Dashboard pages (Website, Reports, Leads) look like settings pages.
5. **AI Team has no identity.** Nine helpers are nine coloured tiles that look like Settings rows.
6. **Weight.** First load pulls 141.7 KB gzip of `index` (it carries the whole Review stack, `marked`, `dompurify`)
   and, on any machine without SF Pro installed, three OTF files: **969 KB** of fonts.

---

## 1. Principles (five)

1. **Warm calm first, one red moment per screen.** Cream and warm ink carry the UI. Dhiti red is only: the logo, the
   needs-you count, the one primary action, and on Today and sign-in one typographic detail (the red full stop).
   Active nav, selected rows, links, eyebrows and chosen options are **ink**. A failure gets red because it is the
   problem. If two red things compete on a screen, one of them is wrong. The allowed reds per screen are listed in 8.1
   and checked. Not counted: the keyboard focus ring (only on keyboard use) and the deep ember glow `#5C0A06` (it
   reads as warm dark, not as red).
2. **Depth means importance.** Four materials, used by rank: canvas (flat) < card (hairline + soft shadow) < raised
   (layered shadow) < hero (warm ink, cream or fake glass). One hero per page (list in 3.2). Real `backdrop-filter`
   only where something with detail sits behind it (bars over scrolling content, the sign-in card over its orbs).
3. **Three voices, each with one job.** Fraunces speaks: page titles, sign-in, done and caught-up states, reading
   titles; **at most one Fraunces element per viewport** outside reading views. Plus Jakarta Sans works: every
   control, paragraph and sentence, including numbers inside sentences, tables and badges (`tnum`). Space Grotesk
   counts: standalone figures of 22 px and up, timers and `kbd`, nothing else.
4. **Motion explains, then stops.** Things arrive (fade + 8 px rise), numbers settle, a soft light follows the cursor
   on the Today hero. Working cards never tilt; only the sign-in card does, by 1.5 deg. Nothing loops except "live"
   pulses and the sign-in shapes, and those stop for reduced motion and off-screen. Transform and opacity only.
5. **Light as a feather.** No new runtime dependency. Total JS never above the v6 baseline after **any** step (5.1).
   Real blur at most twice on a phone screen. Three font files.

"Apple / Stripe level" here means, concretely: an 8 px rhythm with no stray values; no text below 12 px; type set
with optical tracking per size; layered shadows tinted warm, never grey; one accent; every number tabular; every UI
transition at or under 420 ms with a named easing (number settle 480 ms); 0.5 px hairlines on 2x screens and 1 px on
1x; identical behaviour in light and dark because dark is designed, not inverted; and first paint with no font swap.

---

## 2. Tokens

All tokens live as CSS variables in `src/index.css` (`:root` light, `:root[data-theme="dark"]` dark; the existing
`theme-init.js` sets `data-theme` before paint) and map in `tailwind.config.js` with the existing
`rgb(var(--x) / <alpha-value>)` pattern. Keep the existing Tailwind colour **names** (`canvas`, `surface`,
`surface-raised`, `surface-sunken`, `ink`, `ink-soft`, `ink-mute`, `ink-faint`, `ink-icon`, `accent`, `on-accent`,
`tint`, `badge`, `danger`, `ok`, `warn`, `info`, `line`, `fill`, `seg-thumb`, `switch-on`, `sidebar`) so pages keep
compiling; change their **values**. New names are additive.

### 2.1 Colour: brand scale (both modes)

| Token | Hex | Role |
|---|---|---|
| `red-50` (blush) | `#FFF1EF` | needs-you chip background, red tint wells (light) |
| `red-100` | `#FFE0DB` | hover on blush |
| `red-200` | `#FFC2B8` | decorative only |
| `red-300` (coral) | `#FF8A7C` | glows, ambient orbs, dark-mode eyebrow text |
| `red-400` (bright) | `#FF3322` | dark-mode dots, glow cores |
| `red-500` (Dhiti red) | `#EE0800` | logo, needs-you dot, focus ring (light), Website "now" bar, red full stop |
| `red-550` | `#D3120B` | primary gradient top (light): white text 5.44:1 |
| `red-600` | `#D90700` | needs-you badge fill: white text 5.28:1 |
| `red-650` (site red) | `#C80D07` | `accent` flat fill, the website's button red: white 5.97:1 |
| `red-700` (deep) | `#C20600` | primary gradient bottom, red text on light (5.73:1 canvas, 5.75 blush), destructive fill (white 6.33:1), Calendar today date |
| `red-750` | `#B00B06` | primary hover fill (white 7.25:1) |
| `red-800` | `#9A0500` | pressed primary |
| `red-900` (ember) | `#5C0A06` | hero ember glow, dark ambient glow |
| `red-950` | `#2A1715` | danger tint (dark) |
| `cream` | `#F5EAE2` | brand cream: hero wash, empty-state tokens, research card |

**Red text rule (measured):** `red-500 #EE0800` is 3.80:1 on cream, 4.07 on canvas, 4.09 on blush and 4.50 on white,
so it is **never text below 24 px regular / 18.7 px bold**. Red text at any smaller size is `red-700` (`tint`). The
red full stop (34 px and up, decorative, `aria-hidden`) is fine in `red-500`.

### 2.2 Colour: semantic

Contrast ratios computed (WCAG 2.x) for text on the surface named.

| Token | Light | Dark | Notes |
|---|---|---|---|
| `canvas` (bg) | `#F7F3EF` | `#131012` | app background under the ambient layer |
| `surface` | `#FFFFFF` | `#1F1A1A` | cards, lists (dark: every card also gets `inset 0 1px 0 rgb(255 255 255 / .05)`) |
| `surface-raised` | `#FFFFFF` + shadow-md | `#2A2322` | menus, popovers, selected row, sheets (dark) |
| `surface-sunken` | `#EFE8E1` | `#0E0C0D` | wells, quote boxes, code, track of meters |
| `surface-3` | `#FFFFFF` | `#322A29` | cells inside a dark sheet |
| `glass` (fake glass, no blur) | `rgb(255 255 255 / .72)` | `rgb(42 35 34 / .72)` | AI Team and Website hero cards (2.6) |
| `glass-blur` | `rgb(255 255 255 / .62)` | `rgb(42 35 34 / .58)` | sign-in card on desktop only (real blur) |
| `glass-bar` | `rgb(251 248 245 / .78)` | `rgb(19 16 18 / .72)` | top bar, tab bar, viewer toolbar |
| `sidebar` | `rgb(255 255 255 / .55)` | `rgb(31 26 26 / .62)` | desktop sidebar, **no blur** (nothing scrolls under it) |
| `border` (`--hairline`) | `rgb(21 22 26 / .08)` | `rgb(255 255 255 / .10)` | card outline, separators |
| `border-strong` (`--separator`) | `rgb(21 22 26 / .14)` | `rgb(255 255 255 / .14)` | strong dividers, secondary button outline |
| `input-border` | `rgb(21 22 26 / .48)` (3.23:1 on white, 3.15 canvas); hover `/.62` | `rgb(255 255 255 / .34)` (3.12 surface, 3.08 canvas); hover `/.46` | text inputs, selects, code boxes: WCAG 1.4.11 needs 3:1 for an input's edge |
| `fill` | `rgb(21 22 26 / .05)` | `rgb(255 255 255 / .06)` | control tracks, secondary hover |
| `fill-strong` | `rgb(21 22 26 / .09)` | `rgb(255 255 255 / .11)` | pressed |
| `ink` | `#15161A` | `#F6F1EC` | 16.4:1 / 16.9:1 |
| `ink-soft` | `#3A3D45` | `#D5CEC8` | 9.8:1 / 11.3:1 |
| `ink-mute` | `#61656F` | `#A39A94` | secondary text: 5.28:1 canvas, 4.8:1 sunken, 5.83 white, 5.69 on fake glass / 6.23 surface, 5.59 raised, 5.08 surface-3 |
| `ink-faint` | `#8A8E98` | `#756C67` | icons and chevrons only (3.28:1 on white): **never text, never placeholder** |
| `placeholder` | `#61656F` (= `ink-mute`) | `#A39A94` | input placeholder: 5.83 on white |
| `accent` (flat primary fill) | `#C80D07` | `#D3140C` | white text 5.97 / 5.42; buttons use the `primary` gradient (2.7) |
| `on-accent` | `#FFFFFF` | `#FFFFFF` | |
| `tint` (red text, icons) | `#C20600` | `#FF6A5C` | red text 5.73 / 6.12; use rarely (allowed list 8.1) |
| `focus` | `#EE0800` | `#FF6A5C` | ring, 4.07:1+ against canvas; on red fills the ring is ink (2.10) |
| `badge` | `#D90700` | `#D3140C` | needs-you count, white text |
| `danger` / `danger-tint` | `#C20600` / `#FFF1EF` | `#FF6A5C` / `#2A1715` | 5.75 / 6.06 |
| `danger-fill` | `#C20600` | `#C21A10` | final delete button only, white 6.33 / 6.09 |
| `ok` / `ok-tint` | `#0B7A4B` / `#E9F5EE` | `#3DD68C` / `#12291D` | 5.4 (4.8 on tint) / 9.4 |
| `warn` / `warn-tint` | `#8A5300` / `#FDF1DE` | `#FFB547` / `#33250F` | 6.3 / 10.0 |
| `info` / `info-tint` | `#1F5FD1` / `#EAF0FC` | `#7AAEFF` / `#14223D` | 5.8 / 7.8 |
| `switch-on` | `#248A3D` (4.40:1 on white) | `#30D158` (8.51 on surface) | non-text, needs 3:1; iOS `#34C759` is only 2.22 on white |
| `seg-thumb` | `#FFFFFF` + `shadow-sm` | `#4A4142` + `inset 0 1px 0 rgb(255 255 255 / .08)` + hairline `/.10` | chosen option of Segmented |

Rules: `ink-mute` is the lowest text colour. Text on `surface-sunken` is `ink-soft` or `ink-mute`, never `ink-faint`.
Links inside cards and navigation are **ink with an arrow**, not red (v6 made them red; that ends). Back buttons are
`ink-soft` with a chevron. Selected states (segmented thumb, chosen day, active filter) are **neutral**: a white raised
thumb (light) or `#4A4142` thumb (dark) with ink text, never a red fill. The thumb is never the only cue: the chosen
label is also 600 `ink` against 500 `ink-soft` (the old dark thumb `#3A3335` was 1.21:1 against its track and barely
visible). `theme-color` meta: light `#F7F3EF`, dark
`#131012` (update `index.html` and `applyTheme()` in `Shell.jsx`).

### 2.3 Colour: chart palette (validated)

Validated with the dataviz validator (`validate_palette.js`): all checks pass in both modes; the first three slots
pass `--pairs all` in both modes (worst CVD Delta E 12.5, normal-vision 22.8 light). Red is **not** a data colour: it
reads as "danger" and is the brand accent. The one exception is the Website "Live now" current bar
(`chart-highlight`); sparkline last points are `chart-1`. `chart-5` changed after validation (3.14:1 was too close to
3:1), so re-run `validate_palette.js` with the new value at the start of part 2 and record the result here.
`chart-2` and `chart-3` (3.51:1 on white) are for marks only, never for text.

| Slot | Hue | Light (on `#FFFFFF`) | Dark (validated on `#1C1819`; re-check on the new `#1F1A1A` with `chart-5`) |
|---|---|---|---|
| `chart-1` | blue | `#2F6BE0` | `#4A82EC` |
| `chart-2` | orange | `#D9690B` | `#E0701C` |
| `chart-3` | teal | `#0F9A85` | `#10A088` |
| `chart-4` | violet | `#7B5BD6` | `#8E72E6` |
| `chart-5` | gold | `#A67C00` (3.82:1) | `#C49408` |
| `chart-grid` | | `rgb(21 22 26 / .07)` | `rgb(255 255 255 / .07)` |
| `chart-highlight` | | `#EE0800` | `#FF3322` |

Single-series charts use `chart-1`. Scatter-like or all-pairs forms cap at three series. Replace the existing
`--series-1/2/3` values with `chart-1/2/3` (Website device split). Every chart keeps its screen-reader table.

### 2.4 Radius

Five steps plus one hero size, under **new semantic names**. The Tailwind names `rounded-xl/2xl/3xl` are **not** given
new values: v6 remapped them to 10 / 12 / 16 and `src/` has 172 uses of them (87 `xl`, 76 `2xl`, 9 `3xl`) plus 30 of
`md`/`lg`; giving the old names v7 values would silently double about 200 radii.

| Name (Tailwind `rounded-*`) | px | Use |
|---|---|---|
| `tag` | 8 | kbd, KindChip, tiny tags, 48 px thumbnails, sparkline tooltips |
| `control` | 12 | buttons, inputs, segmented track, nav items, icon tiles, toasts' inner controls |
| `card` | 16 | cards (plain **and** raised), list groups, media, popovers, toasts, EmptyState token, drop zone |
| `sheet` | 24 | sheets, dialogs, phone hero, sidebar presence card |
| `hero` | 28 | desktop hero card and the sign-in card only |
| `full` | 9999 | chips, badges, avatars (people), pills, the tab bar capsule |

Nested radius = outer minus inset (a 12 px control inside a 16 px card with 4 px inset). Raised cards stay at 16: a 16
and a 20 side by side reads as a mistake.

Codemod in **one step** (part 1, step 1), by explicit table, then delete the v6 `borderRadius` remap from
`tailwind.config.js` so a missed class fails visibly in the radius diff (8):

| v6 class (v6 value) | v7 class (value) |
|---|---|
| `rounded-md` (6), `rounded-lg` (8), `rounded-[6px]`, `rounded-[8px]` | `rounded-tag` (8) |
| `rounded-xl` (10), `rounded-2xl` (12), `rounded-[10px]`, `rounded-[14px]` | `rounded-control` (12) |
| `rounded-3xl` (16), `rounded-[16px]`, `rounded-[20px]` | `rounded-card` (16) |
| `rounded` (4), `rounded-[4px]`, `rounded-full`, `rounded-[inherit]` | unchanged |

Side variants (`rounded-t-*`, `rounded-b-*`) follow the same table. Components that v7 deliberately makes rounder
(cards in `ui.jsx`, sheets, heroes) are changed by hand in their own step, not by the codemod. The other arbitrary
`text-[..]` / `shadow-[..]` values are swept as each file is touched.

### 2.5 Spacing

4 pt base, 8 pt rhythm: `1` 4 · `2` 8 · `3` 12 · `4` 16 · `5` 20 · `6` 24 · `8` 32 · `10` 40 · `12` 48 · `14` 56 ·
`16` 64 · `20` 80.

| Use | Phone < 768 | Tablet 768 to 1023 | Desktop >= 1024 |
|---|---|---|---|
| Page gutter | 16 + safe-area | 24 | 48 |
| Page top (below bar) | 8 | 16 | 48 |
| Page max width | 100% | 720 | 1120 (reading 680) |
| Header to first content | 24 | 32 | 40 |
| Section gap | 40 | 48 | 56 |
| Card padding | 16 | 20 | 24 (hero 32) |
| Gap between cards | 12 | 16 | 16 (bento 20) |
| Row min height | 52 / 64 with subtitle | same | 44 / 56 |
| Bottom space for tab bar | `calc(84px + max(8px, var(--safe-bottom) - 12px))` | same | 56 |

### 2.6 Elevation, blur, glass

Shadow colour is warm (`40 24 20`), never neutral grey. Each level stacks a contact shadow and an ambient shadow.

| Token | Light | Dark |
|---|---|---|
| `shadow-xs` | `0 1px 2px rgb(40 24 20 / .06)` | `0 1px 2px rgb(0 0 0 / .4)` |
| `shadow-sm` | `0 1px 2px rgb(40 24 20 / .06), 0 2px 6px -2px rgb(40 24 20 / .08)` | `0 1px 2px rgb(0 0 0 / .4), inset 0 1px 0 rgb(255 255 255 / .04)` |
| `shadow-md` | `0 1px 2px rgb(40 24 20 / .05), 0 4px 12px -4px rgb(40 24 20 / .10), 0 12px 32px -12px rgb(40 24 20 / .14)` | `inset 0 1px 0 rgb(255 255 255 / .05), 0 12px 32px -12px rgb(0 0 0 / .6)` |
| `shadow-lg` | `0 2px 4px rgb(40 24 20 / .04), 0 12px 24px -8px rgb(40 24 20 / .14), 0 32px 64px -24px rgb(40 24 20 / .22)` | `inset 0 1px 0 rgb(255 255 255 / .06), 0 24px 56px -16px rgb(0 0 0 / .7)` |
| `shadow-xl` (sheets) | `0 0 0 1px rgb(21 22 26 / .06), 0 24px 80px -16px rgb(40 24 20 / .32)` | `0 0 0 1px rgb(255 255 255 / .08), 0 24px 80px -16px rgb(0 0 0 / .8)` |
| `glow-red` | `0 6px 16px -8px rgb(238 8 0 / .28)` | `0 6px 18px -8px rgb(255 51 34 / .32)` |

`glow-red` is deliberately faint: a .45 red glow reads as a startup app, not Apple or Stripe.

Cards: `surface` + `0 0 0 1px var(--hairline)` + `shadow-xs` (light); `surface` + hairline `/.10` +
`inset 0 1px 0 rgb(255 255 255 / .05)` (dark; elevation by lightness, the top highlight is what reads as premium).
Hover on interactive cards: a pre-rendered `shadow-md` on a `::after` layer whose **opacity** goes 0 to 1 (160 ms)
plus `translateY(-1px)`; never animate `box-shadow` itself. Only hero cards get `shadow-lg`.

Hairlines: `0.5px` only inside `@media (min-resolution: 2dppx)`; `1px` otherwise (Chrome at 1x rounds 0.5 px to 0 or
1 unpredictably).

Blur levels (the only three). `backdrop-filter` over the static, smooth ambient gradient looks exactly like a
translucent fill, so it is used only where something with detail sits behind. **At most 2 blur layers on any phone
screen** (top bar + tab bar), at most 3 on desktop.

| Level | Value | Where | Fallback (`@supports not (backdrop-filter)`) |
|---|---|---|---|
| `blur-bar` | `saturate(180%) blur(20px)` | phone top bar (after scroll), phone tab bar, desktop top bar (after scroll), Review/Live viewer toolbars | `glass-bar` alpha .97 |
| `blur-glass` | `saturate(160%) blur(24px)` | the sign-in card on desktop only (the drifting orbs are behind it) | solid `surface` at .96 + same border |
| `blur-scrim` | `blur(8px)` | sheet and palette scrim, desktop only | phone scrim `rgb(21 22 26 / .40)` light, `rgb(0 0 0 / .60)` dark, no blur |

Fake glass (`.glass-card`, no blur; AI Team and Website hero cards): background `glass` (`rgb(255 255 255 / .72)`
light, `rgb(42 35 34 / .72)` dark); border `1px solid rgb(255 255 255 / .7)` light, `rgb(255 255 255 / .10)` dark;
`inset 0 1px 0 rgb(255 255 255 / .8)` top highlight light (`/.08` dark); `shadow-lg`; `isolation: isolate`. Over the
ambient gradient it is indistinguishable from real glass and costs nothing. Never on a list that scrolls, never nested,
never two on screen.

Real glass (`.glass-blur`, sign-in card on desktop only): background `glass-blur`, same border and highlight,
`blur-glass`, `shadow-lg`.

### 2.7 Gradients

| Token | Light | Dark | Use |
|---|---|---|---|
| `ambient` | base `#F7F3EF`; `radial-gradient(1100px 620px at 88% -12%, rgb(255 138 124 / .20), transparent 62%)`, `radial-gradient(900px 560px at -8% 8%, rgb(245 234 226 / .95), transparent 60%)`, `radial-gradient(800px 500px at 50% 115%, rgb(255 241 239 / .7), transparent 60%)` | base `#131012`; ember corner `radial-gradient(1000px 600px at 90% -15%, rgb(92 10 6 / .35) 0, rgb(92 10 6 / .22) 25%, rgb(92 10 6 / .10) 45%, rgb(92 10 6 / .03) 62%, transparent 75%)`, coral `radial-gradient(800px 520px at -10% 110%, rgb(255 138 124 / .06) 0, rgb(255 138 124 / .035) 35%, transparent 70%)` | one fixed layer behind the whole app (`App.jsx`, `position: fixed; inset: 0; z-index: -1; pointer-events: none; contain: strict; transform: translateZ(0)` so iOS composites it once and never repaints it on scroll). Static. Dark uses ember, not red: a red glow on every dark page reads as an alert. |
| `hero-ink` | `#15161A` + ember `radial-gradient(560px 340px at 100% 0%, rgb(92 10 6 / .85), transparent 64%)`, `radial-gradient(420px 300px at 8% 120%, rgb(255 138 124 / .16), transparent 60%)`, `linear-gradient(180deg, #1C1D22, #121317)` | `linear-gradient(180deg, #241D1D, #1A1515)` + ember at `.9` (same geometry, eased stops below) + coral `.12`; border `1px solid rgb(255 255 255 / .10)`, `inset 0 1px 0 rgb(255 255 255 / .08)` | the Today "needs you" hero (replaces `.mesh-ink`), in **every** state including a failure row: the warm ember is not alarming, so the failure icon stays the only red. In dark mode the plain ink hero would vanish into the canvas, hence the lifted brown-charcoal. |
| `hero-cream` | `linear-gradient(160deg, #FFF8F3 0%, #F5EAE2 100%)` + `radial-gradient(360px 220px at 100% 0%, rgb(255 138 124 / .14), transparent 60%)` | `linear-gradient(160deg, #221B1A, #1A1516)` + ember glow `.35` top right | calm heroes: all-caught-up, Done, research, Market brief, Reports Marathi summary, EmptyState token |
| `primary` | `linear-gradient(180deg, #D3120B, #C20600)` (white 5.44 at the top); hover: a `#B00B06` overlay layer, opacity 0 to 1 | `linear-gradient(180deg, #E0140A, #C9120B)`; hover overlay `#B5100A` | primary button fill (the website's buttons are `#C80D07`) |

Text on heroes: on `hero-cream`, meta and body text is `ink-soft` (`ink-mute` drops to 4.18:1 where the coral glow
sits) and eyebrows sit top left, out of the glow corner. On `hero-ink`, secondary text is `rgb(246 241 236 / .78)`
(8.2:1 on the ember core; .70 was 4.63 over the old red glow).

Banding: every large radial gradient in dark mode uses eased stops, never a single stop:
`rgb(c / a) 0, rgb(c / a*.63) 25%, rgb(c / a*.29) 45%, rgb(c / a*.09) 62%, transparent 75%`.

Floating shapes (`<AmbientShapes variant="auth|still" />`, CSS only, no images, no `filter`): soft orbs drawn as
`radial-gradient(circle at 35% 30%, #fff 0, <hue> 38%, transparent 70%)` discs in coral `#FF8A7C`, blush `#FFC2B8`,
cream `#F5EAE2` and one warm stone `#D8CBC1` (**no red orb**: a red sphere reads as a drop or a balloon), plus one
glass squircle token (64 px, `glass` background, border, top highlight, the Dhiti mark inside). 3 to 5 shapes, 40 to
220 px. `auth` drifts: `translate3d` over 18, 22 and 26 s, `ease-in-out`, `alternate`, `infinite`, amplitude 16 to
28 px, paused by an IntersectionObserver when out of view, removed under `prefers-reduced-motion: reduce`; phones max
2 orbs, no squircle. `still` is the same shapes with no animation, used only on empty and done states. No shapes inside
any working card or hero.

### 2.8 Typography

Families (self-hosted, see 5.2):

- `--font-display`: `"Fraunces Display", "Fraunces Fallback", "Iowan Old Style", Georgia, serif`. One static instance
  of the variable font at **opsz 72, wght 500** (the site's heading weight), `font-synthesis: none`. Not the
  fontsource static `fraunces-latin-400-normal.woff2`: that is the opsz 9 text cut (glyph widths match opsz 9 within
  0.5%) and looks wide, heavy and flat at 34 to 60 px. See 5.2.
- `--font-sans`: `"Plus Jakarta Sans Variable", "Jakarta Fallback", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`. Weights 400, 500, 600, 700.
- `--font-num`: `"Space Grotesk Variable", "Grotesk Fallback", ui-monospace, "SF Mono", monospace`. Weight 500 only. Always `font-variant-numeric: tabular-nums` (the `tnum` feature is confirmed in the variable file). **Only** for standalone figures 22 px and up, timers and `kbd`. Numbers inside sentences ("1 of 1", "Last week: 31"), tables, chart labels, badges, list details and dates in rows stay in Jakarta with `tnum`, otherwise baselines and x-heights look uneven.

Drop the v6 `fontWeight.semibold: 500` remap: `font-semibold` is 600 again (the remap existed only because the v6 SF
Pro licence covered 400/500/700). This makes the 276 existing `font-semibold` uses heavier, so part 1 shoots before
and after on every route and moves any that read heavy to `font-medium` one by one. The same before/after check covers
the type tokens whose **values** change under existing names (`title-1` 28 to 24, `title-2` 22 to 20, `title-3` 19
to 17, `headline` 17 to 15): those changes are intended.

| Token | Family | Size / line | Tracking | Weight | Use |
|---|---|---|---|---|---|
| `display-xl` | Fraunces | 60 / 64 | -0.03em | 500 | sign-in title desktop only |
| `display-l` | Fraunces | 44 / 50 | -0.025em | 500 | page title desktop, Today greeting desktop, blog title in the Review viewer |
| `display-m` | Fraunces | 34 / 40 | -0.02em | 500 | page title phone, Today greeting phone, sign-in title phone, Research brief title |
| `display-s` | Fraunces | 26 / 32 | -0.015em | 500 | Done / All caught up, digest title, article h2 on phones |
| `hero-line` | Jakarta | 22 / 28 | -0.015em | 600 | the sentence next to a hero number ("things need you") |
| `title-1` | Jakarta | 24 / 30 | -0.02em | 600 | sheet titles desktop, agent detail name, lead company name, Market brief headline |
| `title-2` | Jakarta | 20 / 26 | -0.015em | 600 | section titles, card titles, sheet titles phone |
| `title-3` | Jakarta | 17 / 24 | -0.01em | 600 | sub-sections, row titles in big lists |
| `headline` | Jakarta | 15 / 22 | -0.006em | 600 | row titles, nav (desktop 14/20 500), lg button label |
| `body` | Jakarta | 16 / 24 phone, 15 / 23 desktop | -0.003em | 400 | all reading text (inputs stay >= 16 on phones) |
| `callout` | Jakarta | 14 / 20 | 0 | 500 | md button label, secondary lines |
| `footnote` | Jakarta | 13 / 18 | 0.003em | 400 / 500 | meta, timestamps, hints, chips |
| `caption` | Jakarta | 12 / 16 | 0.01em | 500 / 600 | tab labels, legends, nav group labels. **Floor: nothing below 12 px.** |
| `eyebrow` | Jakarta | 12 / 16 | 0.12em, uppercase (CSS, see 6.17) | 600 | `ink-mute`. Only where it carries information (date, week, module, brief range); never forced onto a page. Red (`tint`, 5.73:1) only on sign-in ("DHITI STUDIO"), the website's signature. Overrides UI-SPEC "no uppercase eyebrows" for these cases only |
| `num-hero` | Space Grotesk | 72 / 72 desktop, 48 / 48 phone | -0.03em | 500 | the hero number (Today count, Live now) |
| `num-xl` | Space Grotesk | 44 / 48 | -0.025em | 500 | headline stat (AI Team summary, storage) |
| `num-l` | Space Grotesk | 32 / 36 | -0.02em | 500 | stat tiles |
| `num-m` | Space Grotesk | 22 / 28 | -0.01em | 500 | standalone inline stats (Leads strip, Calendar dates) |
| `num-s` | Space Grotesk | 13 / 18 | 0 | 500 | timers and `kbd` only |
| `tnum` | Jakarta | inherits | inherits | inherits | every other number: tables, chart labels, badges (12/16 700), list details, counters in sentences, dates in rows |
| `kind` | Jakarta | 12 / 16 | 0.04em | 600 | MEASURED / ESTIMATE / UNAVAILABLE chips; the uppercase is **literal text** (tests match it), no `text-transform` |
| `article` | Jakarta body, Fraunces headings | 18 / 30 phone, 19 / 32 desktop; h2 Fraunces 30/36 500, h3 Jakarta 21/28 600 | | | blog preview: headings match the live website |

Tabular digits collide when tracked tighter than about -0.03em, hence the looser number tracking.

The red full stop: Today's greeting and the sign-in title end with a period in `red-500` ("Good evening." / "Sign in
to Studio."), the one typographic nod to the website's red last word. It is a separate `<span aria-hidden="true">`
inside the heading, so the accessible name and `textContent` gain only a "." (listed in 6.17). Nowhere else.

Metric fallbacks (no layout shift if the 900 ms font wait times out), tuned in part 1 by screenshot diff against the
real faces: `"Jakarta Fallback"` = `local("Arial")`, `size-adjust: 104%; ascent-override: 96%; descent-override: 24%`;
`"Fraunces Fallback"` = `local("Georgia")`, `size-adjust: 92%; ascent-override: 95%`; `"Grotesk Fallback"` =
`local("Arial")`, `size-adjust: 100%` (tune).

### 2.9 Motion

Tokens in `src/lib/motion.js` (JS) and as CSS variables (`--ease-*`, `--dur-*`).

| Token | Value | Use |
|---|---|---|
| `dur-press` | 100 ms | press scale 0.97 (buttons), 0.985 (rows, cards) |
| `dur-quick` | 160 ms | hover layers, colour, chips, toggles |
| `dur-standard` | 240 ms | page enter (opacity 0 to 1, y 8 to 0), segmented thumb, tab underline |
| `dur-emphasis` | 320 ms | sheet out, toast in, card reveal |
| `dur-hero` | 420 ms | hero enter (y 12 to 0, scale .985 to 1) |
| `dur-settle` | 480 ms (cap) | number digits settle, meter fill (once) |
| `ease-standard` | `cubic-bezier(.2, 0, 0, 1)` | default |
| `ease-decel` | `cubic-bezier(.05, .7, .1, 1)` | entrances |
| `ease-accel` | `cubic-bezier(.3, 0, .8, .15)` | exits |
| `ease-spring` | `cubic-bezier(.32, .72, 0, 1)` | CSS stand-in for the spring |
| `spring` (snappy) | stiffness 520, damping 42, mass .9 | nav pill, segmented, switch (existing) |
| `softSpring` | 380 / 38 / 1 | sheets, dialogs, viewer push (existing) |
| `gentleSpring` | 240 / 30 / 1 | hero, toasts |
| `stagger` | 30 ms per child, max 8 children, then 0 | lists, bento tiles, hero rows (40 ms) |

Cursor-led motion (desktop, `(hover: hover) and (pointer: fine)`, not reduced motion):

- **Today hero: light only, no tilt.** A 480 px soft highlight (`radial-gradient` on a `::before` layer, opacity .10
  light / .14 dark, moved with `translate3d`) follows the pointer. A 3D-transformed layer full of text and buttons
  renders soft in Chromium and Safari, and a card that moves while you aim at its rows feels unstable.
- **Sign-in card: tilt + light.** Max **1.5 deg** `rotateX/rotateY` (`perspective: 1200px`) plus the same highlight.
  At rest (pointer outside, after the 420 ms `ease-spring` return) the card is set to `transform: none` so its text
  is sharp; `will-change: transform` only while the pointer is over it.
- One `pointermove` listener per surface, rAF-throttled, writes two CSS variables; no React state.

First sight on Today (once per session, flag in `sessionStorage` inside `try/catch`; total under 900 ms): greeting
fade at 0 ms (240 ms); hero rises y 12 to 0 over 420 ms `ease-decel` starting at 80 ms; hero number settles at 200 ms
(`dur-settle`); bento tiles stagger 30 ms each from 320 ms (max 8). Later visits in the same session: the standard
240 ms page fade only. Reduced motion: a 120 ms fade, nothing else.

Reduced motion: `MotionConfig reducedMotion="user"` stays; the CSS block turns every transform animation into a
120 ms opacity fade; ambient shapes, tilt, highlight, digit roll, shimmer and pulses are off (a live dot stays solid).

### 2.10 Focus ring

`:focus-visible { outline: 2px solid rgb(var(--focus)); outline-offset: 2px; border-radius: inherit }`. On red fills
(primary, destructive, the needs-you badge when focusable) the ring is **ink**: `outline: 2px solid #15161A` light /
`#F6F1EC` dark, offset 2 (a red ring next to a red button cannot be seen; ink is 16:1 against the canvas around it).
Inside clipping containers the existing inset rule stays (`outline-offset: -2px`). Inputs use their own ring (3.5).
Never remove a ring, never replace it with a shadow-only ring.

---

## 3. Components

File targets: `components/ui.jsx`, `components/List.jsx`, `components/Sheet.jsx`, `components/Toast.jsx`, new
`components/Agent.jsx` (avatar, status dot, presence), new `components/Figures.jsx` (AnimatedNumber, StatTile,
Sparkline, MiniBars), `components/Shell.jsx`. Public props and names of existing exports **do not change**
(`Button`, `IconButton`, `Chip`, `StatusChip`, `KindChip`, `CountBadge`, `Skeleton`, `EmptyState`, `Segmented`,
`Card`, `SectionTitle`, `Field`, `Counter` (the n/max character counter), `Switch`, `Stepper`, `CopyButton`, `Avatar`,
`Logo`, `AppMark`, `List`, `ListRow`, `IconTile`, `Sheet`, `Confirm`, `PageHeader`). Variants are added, not renamed.

### 3.1 Button

| Variant | Light | Dark | Notes |
|---|---|---|---|
| `primary` | `primary` gradient (`#D3120B` to `#C20600`), white, `inset 0 1px 0 rgb(255 255 255 / .22)`, `0 1px 2px rgb(194 6 0 / .25)`; hover: a `#B00B06` fill layer and the faint `glow-red` layer, both opacity 0 to 1; focus: ink ring (2.10) | dark gradient, hover `#B5100A` | one per screen or sheet: Approve, Save, Review now, Email me a code |
| `secondary` | `surface`, ink, `0 0 0 1px var(--separator)` + `shadow-xs`; hover `fill` overlay | `rgb(255 255 255 / .06)`, ink, hairline | Ask for changes, Cancel, Export |
| `plain` (alias `ghost`, `tinted` stays mapped to `secondary`) | transparent, `ink-soft`; hover `fill` | same | See all, Back, Show more. **Ink, not red** |
| `inverse` | `#FFFFFF`, `#15161A`; hover `#F5EAE2` | same | on the ink hero only |
| `danger` (opens a delete flow) | `surface`, `danger` text, `0 0 0 1px rgb(var(--danger) / .35)` | same | unchanged role |
| `destructive` | flat `danger-fill`, white, trash icon, **no gradient, no glow** | same | final delete step only; flat + icon is what separates it from `primary` |

Sizes: `sm` 32 desktop / 44 phone, px 12, `rounded-control`, 13/18 600; `md` 40 / 44, px 16, `rounded-control`,
14/20 600; `lg` 52, px 20, `rounded-control`, 15/22 600. Icons 16 (sm), 18 (md), 20 (lg), stroke 2 / 1.75 (lg). Press scale .97 / 100 ms. Disabled
opacity .4, no shadow. Loading: spinner replaces the icon, label stays (width stable). `kbd` hint unchanged.

`IconButton`: 40 x 40 desktop, 44 x 44 phone, `rounded-control`, `ink-soft`, hover `fill`, active `fill-strong`, icon 20 /
stroke 1.75, `aria-label` required (unchanged).

### 3.2 Card

| Variant (`<Card variant>`) | Spec |
|---|---|
| `plain` (default, class `.card`) | `surface`, `rounded-card` 16, hairline + `shadow-xs` (light) / hairline + inset highlight (dark) |
| `raised` | `surface-raised`, `rounded-card` 16, `shadow-md` |
| `glass` | fake glass `.glass-card` (2.6), **no blur**, `rounded-hero` 28 desktop / `rounded-sheet` 24 phone |
| `hero` | `hero-ink` or `hero-cream`, `rounded-hero` 28 desktop / `rounded-sheet` 24 phone, padding 32 / 20, `shadow-lg`, `overflow: hidden`, `isolation: isolate`. No ambient shapes inside |
| `interactive` modifier | hover lift (2.6), press .985, focus ring |

**One hero per page**, and only these: Today `hero-ink`; AI Team `glass`; Website (Live now) `glass`; Market brief,
Research, Reports (Marathi summary) and the Done / All caught up states `hero-cream`. Every other page has no hero.
Nothing else gets `shadow-lg` (sheets use `shadow-xl`).

### 3.3 Chip and badge

Chip: h 24 (26 phone), px 10, `rounded-full`, `footnote` 600 Jakarta, optional 6 px dot.

| Tone | Light | Dark |
|---|---|---|
| `neutral` / `active` | `fill` + `ink-soft` | `fill` + `ink-soft` |
| `brand` (needs you) | `red-50` + `red-700` text + `red-500` dot | `red-950` + `#FF8A7C` text + `red-400` dot |
| `ok` / `warn` / `danger` / `info` | tint + tone text + tone dot | same tokens dark |

`KindChip`: h 22, px 8, `rounded-tag`, `kind` type (Jakarta 12/16 600, tracking .04em; the literal text
"MEASURED" / "ESTIMATE" / "UNAVAILABLE" stays exactly as now because tests match it). Jakarta instead of the mono face:
same text, less technical-looking for a non-technical owner. MEASURED `info` tint; ESTIMATE `warn`; UNAVAILABLE `fill`
+ `ink-mute`. `CountBadge`: min 20 x 20, px 6, `rounded-full`, Jakarta 12/16 700 `tnum`; urgent `badge` + white;
neutral opaque `fill-strong` over `canvas` (keep the `.badge-neutral` trick).

"Waiting for you: N" (AI Team cards and summary): a **neutral** chip (`fill` + `ink-soft`) with a 6 px `red-500` dot.
Red text only on the one summary number in the AI Team hero.

### 3.4 Segmented and Tabs

`Segmented` (unchanged semantics: `radiogroup` / `radio`, roving focus, arrow keys): track `fill`, `rounded-control`,
padding 3; thumb `seg-thumb` (`#FFFFFF` light + `shadow-sm`; `#4A4142` dark + inset highlight `/.08` + hairline
`/.10`), radius 9 (12 minus the 3 px inset), springs (`spring`). Height 44 phone / 34 desktop (`sm` 32). Labels 14/20
500 `ink-soft`, chosen 600 `ink`; counts in Jakarta `tnum`.

`Tabs` (new, a visual variant of `Segmented`, **same props and same ARIA**, so tests that look for `radiogroup` keep
working): no track; labels 15/22 500 `ink-mute`, chosen 600 `ink`; a 2 px `ink` underline (not red) that slides with
`translateX` + `scaleX` (`spring`). Use for page-level views with 4+ options on desktop (Leads states, Reports
weekly/monthly, Website issue states); phones keep `Segmented` (scrolls with `.edge-fade`).

### 3.5 Input

Height 44 phone (16 px text) / 40 desktop, `lg` 52; `rounded-control`; `surface` (dark `rgb(255 255 255 / .04)`);
border `0 0 0 1px` `input-border` (`rgb(21 22 26 / .48)` light, 3.23:1 on white; `rgb(255 255 255 / .34)` dark);
hover `/.62` light, `/.46` dark; focus `0 0 0 1px rgb(var(--focus))` + `0 0 0 4px rgb(238 8 0 / .14)` (dark
`rgb(255 106 92 / .18)`); invalid `danger` same shape. Placeholder `placeholder` token (= `ink-mute`, 5.83:1), never
`ink-faint`. Label (`Field`) 13/18 600 `ink-soft`, hint 13/18 `ink-mute`. A placeholder is never the only label: the
sign-in email field gets a visible "Email" label (6.1). Code boxes on sign-in: 52 x 60 (phone 46 x 56),
`rounded-control`, `input-border`, Space Grotesk 28/32 500.

### 3.6 List rows

`List`: optional header (13/18 600 `ink-mute`, px 16), one `rounded-card` card (`surface`, hairline, `shadow-xs`),
optional footer. `ListRow`: min height 52 / 64 (phone), 44 / 56 (desktop); padding x 16; title `body` (desktop 15/22
500), subtitle 13/18 `ink-mute`; detail Jakarta 14/20 `tnum` `ink-mute`; separators hairline (0.5 px on 2x, 1 px on
1x) inset to the text; hover `rgb(21 22 26 / .03)`, pressed `fill`; chevron 16 `ink-faint`.

`IconTile` v7: the rainbow solid squares become **soft tiles**: 32 (lists), 28 (desktop settings index), `rounded-control`,
background `fill`, glyph `ink-soft` 18 / stroke 1.75. `tile` prop still accepted; it maps to a subtle tinted glyph
colour only where the colour carries meaning (agents use `AgentAvatar`, never tiles). Destructive rows: `danger`
title.

### 3.7 Sheet and modal

Phone: bottom sheet, top radius 24, grabber 36 x 5 `fill-strong`, `surface` (grouped sheets: `canvas`; dark
`surface`, cells `surface-3`), `shadow-xl`, scrim without blur; enters `softSpring` from 100%, exits 240 ms
`ease-accel`; drag to close unchanged. Desktop: centred dialog max 560 (wide 720), `rounded-sheet`, `shadow-xl`, scrim with
`blur-scrim`; enters opacity 0 to 1 + scale .96 to 1, 240 ms `ease-decel`. Title `title-1` desktop / `title-2` phone,
Jakarta (dialogs are working surfaces, not Fraunces). Danger sheets keep the 3 px danger top border.

### 3.8 Toast

Inverted pill card: light `#15161A` with `#F6F1EC` text; dark `#F6F1EC` with `#15161A` text. `rounded-card`, padding
12 / 16, `shadow-md` (toasts are not heroes), min width 280, max 420; leading tone dot or icon (ok green, danger
`red-400`); action button `inverse` ghost. Phone: centred, `bottom: calc(84px + max(8px, var(--safe-bottom) - 12px))`
(above the floating tab bar; viewer override via
`--toast-bottom` stays). Desktop: bottom right 24. In: y 16 to 0 + scale .96 to 1 (`gentleSpring`); out: opacity
160 ms. Live region semantics unchanged.

### 3.9 Skeleton

`fill` block, radius of what it stands in for, shimmer `translateX` 1.6 s `ease-standard` with
`rgb(255 255 255 / .55)` light / `/.05` dark; off under reduced motion. Skeletons mirror final geometry (a stat tile
skeleton is a tile with a 32 px bar where the number goes) so nothing jumps.

### 3.10 EmptyState

A 72 px "token": `rounded-sheet` (24) squircle with `hero-cream` fill, hairline, `shadow-sm`, inner top highlight,
glyph 28 `tint` stroke 1.5 (the token is the one red detail on an empty screen). Optional `AmbientShapes
variant="still"` (2 orbs, no motion) behind the token on full-page empty and done states only. Title `title-2` Jakarta 600; body 15/22
`ink-mute`, max 360; optional action (`secondary` unless it is the screen's main action). Enter: opacity + y 6,
`spring`. Copy unchanged. The token is also exported on its own (`Token`, `tone="ink"` where the screen allows no red: the
Library drop zone at rest).

### 3.11 AnimatedNumber (the "counter")

`<AnimatedNumber value format />` in `Figures.jsx`. **The DOM text always equals the final formatted value** (tests,
screen readers and copy-paste read the truth from the first frame; principle "honest numbers"). The effect is purely
visual: on first view (IntersectionObserver, once) each character rises in (`translateY(40%)` to 0, opacity 0 to 1,
`dur-settle` 480 ms, `ease-decel`, 30 ms per character); on change, the changed digits roll: the digit cell gets
`data-prev="<old digit>"` and the **outgoing digit is drawn by `::before { content: attr(data-prev) }`**, which
moves `translateY` 0 to -100% while the real new digit comes in from 100%; `data-prev` is removed after 240 ms. The
old digit is therefore never a DOM text node, so `innerText` / `textContent` read "10", never "1110", at every frame
(`flows4.cjs` reads tiles with `innerText()`). No count-up from zero (a count-up shows false numbers). Space Grotesk
for standalone figures, `tnum`. The wrapper is `inline-block` + `nowrap`, never `inline-flex` (flex items are
blockified, so Chromium's `innerText` would read "1\n1" for 11); each digit cell is `overflow: clip` (`hidden` as the
fallback), which clips the roll without moving the cell's baseline to its bottom edge. Reduced motion: no animation. About 40 lines of JS
plus 15 of CSS, no dependency. Do not name it `Counter` (that name is the character counter in `ui.jsx`).

### 3.12 Stat tile

`<StatTile label value kind delta spark onClick />`: `plain` card, padding 20 (phone 16), label 13/18 500 `ink-mute`
(top), value `num-l` `ink` via `AnimatedNumber`, below it either the delta line (13/18 Jakarta `tnum`: up/down arrow
icon 14 + "Last week: 31", tone `ok`/`danger` only when "better/worse" is known, else `ink-mute`) or the `KindChip`. Optional
sparkline bottom-right 72 x 24. Unavailable: value "Not connected" in 15/22 `ink-mute` (no em dash glyph). Grid:
2 columns phone, 3 or 4 desktop, gap 12 / 16.

### 3.13 Sparkline and mini bars

`Sparkline`: SVG, 2 px `chart-1` line, `stroke-linecap: round`, area `linear-gradient(chart-1 14% to 0)`, last
point 6 px dot in `chart-1` with a 2 px `surface` ring (never red); no axes, `aria-hidden` with a visually hidden
sentence ("Up from 31 to 46 over 30 days"). Gaps for missing days (never zero). `MiniBars`: bars 4 px wide (6 on
desktop Live now), 2 px gap, top radius 2, `chart-1` at 70%; the current bar is `chart-highlight` **only** on the
Website Live now card (elsewhere `chart-1` at 100%);
bars grow with `scaleY` from the baseline (`transform-origin: bottom`, `dur-settle`, once). Tooltip on hover/touch per
the existing TrendChart rules.

### 3.14 AgentAvatar, StatusDot, presence

`<AgentAvatar agent size status />` (`Agent.jsx`). Sizes 20 (stacks), 28 (rows), 40 (list), 64 (detail hero). Shape:
squircle, radius `0.3 x size`. Fill: `linear-gradient(145deg, from, to)` + gloss
`radial-gradient(circle at 30% 18%, rgb(255 255 255 / .5), transparent 55%)` + `inset 0 0 0 1px rgb(255 255 255 / .2),
inset 0 -2px 4px rgb(0 0 0 / .12)`; size >= 40 adds `0 1px 2px rgb(<to> / .25), 0 8px 18px -8px rgb(<to> / .5)` (dark:
black at .5; dark cards also get the 1 px `rgb(255 255 255 / .10)` ring so the ink avatar stays visible). Glyph:
lucide icon in the glyph colour of the table (white, blog writer coral) at `0.5 x size`, stroke 2 (<= 28) / 1.75. Status dot at bottom right,
`0.28 x size` (min 8), 2 px ring of the surface colour.

The nine identities (registry keys from `lib/agents.js`; glyphs already imported there, so no new icons cost bytes).
Rule: `from` is the `to` colour lightened about 15% in OKLCH (not a pastel), and the glyph keeps **at least 3:1**
against the gradient midpoint (non-text graphic, WCAG 1.4.11). The v6-draft pastels failed this (white on the gold
midpoint was 1.96:1). Measured midpoints below (`cr2.js`, `cr3.js`). The blog writer is **warm ink with a coral
glyph**, not Dhiti red: a red avatar in the always-visible sidebar would be one more red on every screen.

| Agent (key) | Glyph (colour) | From | To | Glyph vs midpoint | Character |
|---|---|---|---|---|---|
| Blog writer (`blog-writer`) | `PenLine` (`#FF8A7C`) | `#4A4D57` | `#15161A` | 5.59 | the brand's ink band, coral pen |
| Publisher (`publisher`) | `Send` (white) | `#F0862A` | `#C85A06` | 3.29 | amber launch |
| Lead researcher (`lead-researcher`) | `UsersRound` (white) | `#8F74F0` | `#5A3BD0` | 4.97 | violet |
| Website & SEO monitor (`website-monitor`) | `Gauge` (white) | `#1FB394` | `#0B7F6E` | 3.56 | teal |
| Storage clean-up (`storage`) | `HardDrive` (white) | `#9A928C` | `#6A6460` | 4.16 | warm stone |
| Video, graphics and carousel maker (`media-maker`) | `Clapperboard` (white) | `#E8558F` | `#B8245A` | 4.56 | rose |
| LinkedIn poster (`linkedin`) | `Linkedin` (white) | `#5B8FF0` | `#2458C8` | 4.42 | blue |
| Scout, market watch (`market-watch`) | `Radar` (white) | `#2BB0CC` | `#0E7487` | 3.66 | cyan |
| Strategist, reports (`digest`) | `Newspaper` (white) | `#D9A21A` | `#A36F00` | 3.10 | gold |

Add `hue: { from, to }` to each `AGENTS` entry (code, not data). Move the registry (`AGENTS`, `AGENT_STATUS`,
`AGENT_BY_KEY`) into `lib/agents-registry.js` and re-export it from `lib/agents.js`, so the shell can show avatars
without pulling `site.js`, `market.js` and the rest into the main chunk.

`StatusDot` (`status` from `AGENT_STATUS`, plus `live`): 8 px (10 on 64 px avatars). Working / live: `ok` + the
existing `.live-ping` ring (scale 1 to 2.6, opacity .55 to 0, 2 s). Waiting for you: `red-500`, no pulse. Waiting for
setup: `warn`. Paused: `ink-faint`, hollow (1.5 px ring). Planned: `info` hollow. Needs attention: `danger` with a
1.6 s opacity pulse. Always paired with a text label somewhere in the row (never colour alone).

Presence stack: at most **5** x 20 px avatars (registry order) overlapping -6 px, each with a 2 px ring in the
container colour, then a "+4" chip (20 px, `fill-strong`, Jakarta 12/16 700 `tnum`, `ink-soft`). The stack is
`aria-hidden`; the link around it carries the name. Hover raises the hovered avatar 2 px (transform) and shows its
name in a tooltip. On the AI Team page all nine are shown (that page is about them).

### 3.15 Avatar (people)

Unchanged API. 28 / 30 / 36 circle; light `#15161A` with `#F6F1EC` initial, dark inverted; initial in Jakarta 600.

---

## 4. Shell

### 4.1 Desktop sidebar (>= 1024)

Width 264, `position: sticky; top: 0; height: 100dvh`. Background `sidebar` (translucent, **no backdrop-filter**: the
fixed ambient layer is the only thing behind it, so it reads as glass for free). Right border: hairline.

- Brand row, 64 high, px 20: `Logo` 22 px + "Studio" in 12/16 600 `ink-mute`.
- Search: 36 high, `rounded-control`, `surface` + hairline + `shadow-xs`, icon 16 `ink-faint`, "Search" 14/20 `ink-mute`,
  `Kbd` right. Unchanged behaviour (opens the palette).
- Nav in the same four `NAV` groups, now **labelled**: "Daily" (Today, AI Team, Review, Calendar, Guides & lessons),
  "Publishing" (To post, Live), "Insights" (Leads, Research, Website, Market, Reports), "Workspace" (Library,
  Settings). Group label 12/16 600 `ink-mute`, px 12, mt 20, mb 4. Labels are visual (`aria-hidden` on the label,
  the nav keeps `aria-label="Studio"`).
- Item: 36 high, `rounded-control`, px 10, gap 10; icon 18 lucide stroke 1.75 `ink-mute` (no coloured tiles); label
  14/20 500 `ink-soft`; hover `fill`. Active: a white raised pill (`surface` + `shadow-sm`; dark `#2A2322` + hairline
  `/.10` + inset highlight `/.05`) that slides between items (`layoutId="nav-active"`, `spring`), label 600 `ink`,
  icon **`ink`** (not red: the raised pill already marks the active item). `aria-current` unchanged. Badges right:
  urgent `CountBadge`, neutral counts.
- Agent presence (above the footer, mx 12, `rounded-card` card `rgb(255 255 255 / .5)` + hairline; dark
  `rgb(255 255 255 / .03)` + hairline): the 5-avatar stack + "+4" (3.14), then "AI Team" 13/18 600 and one line from
  **shared data only**: "1 helper working now" / "N helpers working now" (count of distinct helpers with a `runs` row
  in status `running`), else "See what each helper did". It links to `/team`. It must **not** call
  `useTeam`/`fetchTeam` (that load stays lazy, UI-SPEC V6.6).
- Footer unchanged in content: sync badge, theme `Segmented` (sm), account row with sign out.

### 4.2 Top bar

Desktop: 56 high, overlays the content column, takes no clicks (`pointer-events: none`) as today; transparent at the
top, `glass-bar` + `blur-bar` + hairline (0.5 / 1 px, 2.6) once scrolled; the small title (15/22 600) fades in once
the large title has scrolled away. Phone: 44 + safe area; same behaviour; Search on the right becomes `ink` (not red),
44 x 44. Thresholds = the rendered height of the page header title (measure, do not hard-code 40 / 72). Hidden on the
full-height Review and Live viewers (unchanged).

Phone, Today only: no empty bar at the top. The search button (same component, same accessible name) sits at the
right end of the date eyebrow row; the bar (with its own search button) appears only once the greeting has scrolled
away. Only one of the two search buttons is rendered at a time, so tests and screen readers never see two.

### 4.3 iPhone tab bar and More sheet

A floating glass capsule: `position: fixed; left: 12px; right: 12px;
bottom: max(8px, calc(var(--safe-bottom) - 12px))` (sits in the home-indicator area as iOS 26 does, gaining about
20 px), height 64, radius 32, `glass-bar` + `blur-bar`, hairline border `rgb(255 255 255 / .6)` light /
`rgb(255 255 255 / .08)` dark, `shadow-lg`. Five items (Today, Review, Calendar, Guides, More), each a 44+ px target,
icon 24 stroke 1.75 `ink-mute`, label 12/16 600. Active: icon and label `ink` with a soft pill behind
(`fill-strong`, `rounded-full`, 56 x 52) that slides (`layoutId`, `spring`); the needs-you badge stays red. `main`
bottom padding becomes `calc(84px + max(8px, var(--safe-bottom) - 12px))`; toasts move above it (3.8). Test hooks unchanged: the More item is
a `button` whose name starts with "More"; More rows are buttons named by their label ("AI Team", "Website", ...).

More sheet: grouped bottom sheet (3.7), groups as in the sidebar with the same labels as list headers, rows with soft
tiles (AI Team row uses the presence stack as its leading element), then account and red "Sign out" row.

### 4.4 Page header pattern

`PageHeader({ eyebrow, title, subtitle, actions, hero })` (same props plus optional `hero` node):

- `eyebrow` (optional): `eyebrow` token, `ink-mute`, mb 8. Only when it carries information (a date, a week, a
  module, a brief range); most pages have none. Uppercased by CSS only after the 6.17 test grep.
- `title`: Fraunces 500, `display-m` phone / `display-l` desktop, `ink`, `text-wrap: balance`. This is the page's one
  Fraunces element (principle 3); nothing else in the first viewport uses Fraunces.
- `subtitle`: `body` `ink-mute`, max 60ch, mt 8.
- `actions`: right-aligned on desktop (bottom-aligned with the title), below on phones; `secondary` buttons, at most
  one `primary`.
- `hero` (optional): rendered under the header with 24 / 32 gap; a `hero` or `glass` card (3.2).
- `size="detail"` (optional): the title stays `display-m` (34) on every width, for detail and reading pages (10).
- Spacing to first content: 24 / 32 / 40. Enter animation: title then subtitle then hero, 40 ms stagger.

### 4.5 Demo strip, splash, offline banner, palette

Demo strip: 28 high (unchanged height and copy), `glass-bar` without blur, 12/16 500 `ink-soft`, "Leave demo" ink
underline, 44 px hit area below. Splash: canvas + ambient layer, `AppMark` 64 with `shadow-md`, the
indeterminate bar in `ink` at 60%. Offline banner: `warn-tint`, unchanged copy. Command palette: dialog spec (3.7),
input 52 high Jakarta 17, results as list rows with soft tiles / agent avatars.

---

## 5. Performance budget and how it is met

### 5.1 Budget (production `npm run build`, one pinned measurement)

**The one measurement** (use only this; Vite's printed "gzip" uses a different level and decimal kB, which is why the
brief said ~365 / 142.6 KB and the first draft said 363.9 / 141.7):

```sh
npm run build >/dev/null && node -e '
const fs=require("fs"),z=require("zlib"),d="dist/assets/";let js=0,idx=0,css=0,cssz=0;
for(const f of fs.readdirSync(d)){const b=fs.readFileSync(d+f);const g=z.gzipSync(b,{level:9}).length;
 if(f.endsWith(".js")){js+=g;if(f.startsWith("index-"))idx+=g}else if(f.endsWith(".css")){css+=b.length;cssz+=g}}
console.log(JSON.stringify({js,idx,css,cssz}))'
```

Saved as `scripts/measure.cjs` (dev only, not shipped). Baseline taken on `dashboard-v7` before any v7 change,
3 Dec 2026: `{"js":363913,"idx":141651,"css":80297,"cssz":15441}` (bytes).

| Measure (bytes, gzip -9) | v6 baseline | Gate after **every** step | v7 target (end of part 2) | How |
|---|---|---|---|---|
| Total JS | 363,913 | **<= 363,913** | **<= 355,000** | `LazyMotion` first (part 1, step 0), then lazy splits, no new deps |
| `index` chunk | 141,651 | <= 141,651 | **<= 95,000** | lazy Review stack, lazy palette, registry split |
| `motion` chunk | 40.6 KB (Vite) | | <= 32 KB (Vite) | `LazyMotion` + `m` + `domMax` |
| CSS raw | 80,297 | <= 80,297 | <= 80,000 | tokens replace arbitrary classes; remove dead v5/v6 classes |
| CSS gzip | 15,441 | <= 15,441 | <= 15,000 | same |
| Fonts on first load | 3 OTF, 969 KB (when SF Pro is not installed) | 3 woff2 | **3 woff2, ~68 KB** | 5.2 |
| Demo build total JS | 407.3 KB (Vite) | not above baseline | <= 400 KB | same changes |

A step that ends above a gate is not done: find the bytes (per-module attribution with
`scratchpad/v7/scripts/attrib.cjs` on a `--sourcemap` build in the scratchpad) before moving on. Every step records its
JSON line in `scratchpad/v7/budget.log`.

Why the order matters: lazy-loading Review **moves** about 55 KB out of `index` but does not remove it (the total
grows by about 1 KB of chunk overhead), and the new code (Figures, Agent, AmbientShapes, the pointer light) adds about
2.5 to 3 KB. The only real total saving is `LazyMotion` (`m` + `domMax` instead of the full `motion` component), so
it is done **first**, before any visual code, to make the headroom the later steps spend. If step 0 frees less
than 4 KB, find the rest before the component step (candidates, in order: framer-motion uses that a CSS transition
does equally well, such as simple fades and hover lifts; dead v5/v6 code and classes; icons imported but unused).

### 5.2 Fonts

Two dev-pinned packages (font files only, no JS shipped): `@fontsource-variable/plus-jakarta-sans@5.3.0`,
`@fontsource-variable/space-grotesk@5.3.0`. Do **not** import their index CSS (it declares every subset). Fraunces is
**not** taken from a package at runtime: the static `@fontsource/fraunces` file is the opsz 9 text cut, and the
variable file is 67 KB. Instead one static instance is committed:

- `src/assets/fonts/fraunces-display-latin.woff2`: Fraunces at **opsz 72, wght 500**, latin subset, built once from
  `@fontsource-variable/fraunces@5.3.0` `files/fraunces-latin-opsz-normal.woff2` with
  `fontTools.varLib.instancer` (`{"opsz": 72, "wght": 500}`), saved as woff2. Measured: 18,320 bytes (the 400
  instance is 18,216; the static opsz 9 file 18.0 KB, so no size cost).
- `src/assets/fonts/OFL-Fraunces.txt`: the SIL Open Font License from the package, committed next to it.
- `scripts/fonts/build-fraunces.sh`: the dev-time recipe (`npm pack @fontsource-variable/fraunces@5.3.0` into a
  temp dir, run the instancer, write the woff2). Needs Python `fonttools` + `brotli` on the developer's machine only.
- Weight check in part 1, before committing the instance: Studio title next to the website hero at the same size, in
  400, 450 and 500. 500 matches the site's `.dh-h1`; ship one weight only.

Write `src/styles/fonts.css` by hand, imported first from `index.css`:

| Face | File (latin) | Size | Weights | unicode-range |
|---|---|---|---|---|
| Plus Jakarta Sans Variable | `plus-jakarta-sans-latin-wght-normal.woff2` | 27.3 KB | 200 800 | fontsource latin range |
| Space Grotesk Variable | `space-grotesk-latin-wght-normal.woff2` | 22.3 KB | 300 700 | latin range |
| Fraunces Display | `fraunces-display-latin.woff2` (committed instance) | 18.3 KB | 500 | latin range |

Jakarta and Space Grotesk also get a **latin-ext** face (fetched only if a glyph like the rupee sign U+20B9
appears); Fraunces has no latin-ext face. `src: url(...) format("woff2")` so Vite hashes them into `dist/assets/` (CSP
`font-src 'self'` keeps working; no CDN). `font-display: swap` on all. Delete the SF Pro `@font-face` blocks; the OTFs
in `public/fonts/` stay on disk (gitignored) but are no longer referenced, so they are never downloaded.

Loading plan: a 15-line Vite plugin in `vite.config.js` (`transformIndexHtml`, build only) injects
`<link rel="preload" as="font" type="font/woff2" crossorigin>` for **all three** hashed latin files (about 68 KB,
within the 4-file first-load limit). `fontsReady()` in `App.jsx` waits (max 900 ms, unchanged) for
`400 15px "Plus Jakarta Sans Variable"`, `600 15px "Plus Jakarta Sans Variable"`, `500 34px "Fraunces Display"` and
`500 72px "Space Grotesk Variable"`, so the first painted screen never swaps (the 72 px hero number would otherwise
visibly jump from SF Mono). Metric fallbacks (2.8) cover the timeout case.

### 5.3 Route splitting and the motion swap

0. **First, before any visual change: `LazyMotion`.** Wrap the app in `<LazyMotion features={domMax} strict>`
   (`domMax` is needed for `layoutId` / `layout`, used 26 times) and swap `motion.` to `m.` across the 25 files
   mechanically; `strict` throws on any `motion.` that was missed. No visual change, so `flows4.cjs` and `qa.cjs` must
   pass unchanged after it. Measure; this step makes the headroom for everything after it.
1. `Review.jsx` becomes `lazy()` like the other pages. It carries `marked` (39 KB raw), `dompurify` (32 KB),
   `PostCard`, `VideoViewer`, `BlogViewer`, `RemoveMedia`, `ReviewSheets`, `Facts`, `Wave`: about 190 KB raw,
   ~55 KB gzip out of `index`. To keep "Review now" instant, prefetch it with
   `requestIdleCallback(() => import("./pages/Review.jsx"))` after the first ready render, and on `pointerenter` /
   `focus` of any link to `/review` (a tiny `prefetch` map in `App.jsx`). The same Suspense fallback is used.
2. `CommandPalette` lazy on first open (`mod+k`, `/`, search buttons), prefetched on idle.
3. Today's Market and AI Team cards (they render only after load already) move into a lazy `TodayTeam.jsx`, so
   `agents.js` with `site.js` (21 KB raw), `market.js`, `learning.js` leave `index`. The shell uses
   `lib/agents-registry.js` only.
4. `Login` stays eager (signed-out first paint), it is small (~3 KB gzip).

No new runtime dependency. AnimatedNumber, Sparkline, MiniBars, AgentAvatar, AmbientShapes and the pointer-light /
tilt hook (`usePointerLight`) are hand-written (~6 KB raw total).

### 5.4 Motion and paint plan

- Animate only `transform` and `opacity`. Hover shadows and hover fills are opacity of a pre-rendered layer. Meter and
  bar fills use `scaleX` / `scaleY`. No `filter: blur` anywhere (orbs are gradients). No animated gradients.
- `backdrop-filter` only on: phone top bar (after scroll), phone tab bar, desktop top bar after scroll, viewer
  toolbars, the desktop sign-in card, desktop scrims. **At most 2 per phone screen**, 3 on desktop. Each has a solid
  fallback. Hero "glass" cards are fake glass (no blur).
- The ambient backdrop is one fixed, `contain: strict` layer with `transform: translateZ(0)`, painted and composited
  once; it never moves. This is the one permanent compositing hint.
- `will-change: transform` otherwise only during an active drag or while the pointer is over the sign-in card, removed
  after.
- Sign-in shapes pause off-screen (IntersectionObserver) and in background tabs (CSS animations throttle), and are
  absent under reduced motion.
- Target: 60 fps on an iPhone 12 in Safari while scrolling Today; check with a Playwright trace
  (`page.tracing`) and the Performance panel: no long tasks > 50 ms after load, no layout in scroll frames.

---

## 6. Page plan

Global "must not change" for every page: routes and redirects, `NAV` entries and order, every `data-testid` (355 in
`src/`), every visible copy string unless listed in 6.17, ARIA roles and names (tests use `radiogroup "Issue status"`,
`button /^More/`, `button /^Website/`, `button /^AI Team/`, `dialog`, `Email`, `Digit n of 6`, `Email me a code`),
keyboard shortcuts, data loads (no new fetches, `useTeam` stays lazy), honest-number rules, 44 px phone targets, no
horizontal scroll at 375 px, axe clean (serious/critical 0).

### 6.1 Auth / sign-in (part 1)

Hero concept: the owner's video, translated. A cream (dark: charcoal) scene from the `ambient` gradient with
`AmbientShapes variant="auth"`: three soft orbs (coral 220 px top right, blush 160 px bottom left, warm stone 56 px
near the card corner; no red orb) and one glass squircle token holding the Dhiti mark, drifting slowly.
Layout: centred card, max 440, **real glass** `.glass-blur` on desktop (`rounded-hero`, padding 40; the orbs behind
it are the reason the blur is worth paying for), solid `surface` card on phones (padding 24, no blur), cursor tilt
on desktop at most 1.5 deg and `transform: none` at rest (2.9). Inside: `AppMark` 56 with `shadow-md`; eyebrow
"DHITI STUDIO" in `tint` (the one red eyebrow in the app); Fraunces `display-xl` desktop / `display-m` phone "Sign in
to Studio." with the red full stop; subtitle `body` `ink-mute`; a visible "Email" label (13/18 600 `ink-soft`, a
real `<label for>`, replacing the `aria-label` so the accessible name stays exactly "Email" and
`getByLabel("Email")` still finds one field); email input `lg` (52), placeholder unchanged; primary `lg` full width;
demo `secondary` `lg`; sample-data line; lock line below the card in 13/18 `ink-mute`. Allowed reds: AppMark,
eyebrow, full stop, the primary button (the screen mirrors the website hero, which has the same four).
Code step: same card, six Space Grotesk boxes (3.5), the middle dash, busy row, resend and "Use a
different email" as `plain` buttons, link-paste disclosure.
Striking: the floating scene and the glass card at first sight; this is the first screen the company head sees.
Must not change: states (`signed_out`, `verifying`), labels, notices, `data-testid="login-email"`, autofill
(`one-time-code`), paste behaviour, demo entry/exit, focus order.

### 6.2 Today / Overview (part 2)

Hero concept: "the morning brief". Eyebrow = the long date ("THURSDAY, 3 DECEMBER", `ink-mute`; on phones the
search button sits at the right of this row, 4.2), Fraunces greeting `display-l` 44 desktop / `display-m` 34 phone
with the red full stop: the page's one Fraunces element. Then the **ink hero** (`hero-ink` with the ember glow,
`rounded-hero` desktop / `rounded-sheet` phone, padding 32 / 20, pointer light only, **no tilt, no shapes inside**),
in every state including a failure row:

- Left column (desktop 40%): the count and its sentence inside the **same** `<h2 id="needs-title"
  data-testid="needs-count" data-count>` as now: `<span class="num-hero">4</span> <span class="hero-line">things need
  you</span>`. Desktop: number 72/72 above the sentence (Jakarta `hero-line` 22/28 600). Phone: number 48/48 on the
  **same line** as the sentence, baseline-aligned. `textContent` stays "4 things need you"; the one test reads
  `data-count`, which is unchanged. Then "About 8 minutes" 15/22 `rgb(246 241 236 / .78)` and the `inverse` CTA
  ("Start with the blog"). "Something needs a look" (count 0 with a failure) is `hero-line` alone.
- Right column (60%): the rows as glass rows (`rgb(255 255 255 / .06)`, hairline `/.08`, `rounded-card`, hover
  `/.1`). The failure row's icon is the one red thing in the hero: `red-400` glyph (4.61:1) on a
  `rgb(255 51 34 / .16)` square.
- Phone: single column, rows below the CTA. **Above the fold on an iPhone 13** (about 600 px left after the demo
  strip and the floating tab bar): eyebrow row, greeting, hero with the number line, minutes, CTA and the first row
  all visible without scrolling. Checked by a Playwright assertion in the after shots.
- Caught-up state: `hero-cream` with an `ok` token and the existing copy in Jakarta `hero-line` (the greeting is
  already the Fraunces moment on this screen).

Below, a 12-column bento (desktop) / single column (phone), gap 20: Coming up (7 cols, date tiles 44 x 48 with the
day number in Space Grotesk 22, status chip), Storage (5 cols, `num-xl` "412 MB" + segmented meter with `scaleX`
fill once and Warning / Almost full ticks), This week so far (StatTiles 3 x 2 with AnimatedNumber + KindChip),
Scorecard (StatTiles 2 x 2 with delta lines), Last 30 days (StatTiles with Sparkline), Latest research (`plain` card,
title Jakarta `title-3`, not Fraunces, and not a second hero), Market (list rows), AI Team (presence stack + counts,
lazy card). First-sight choreography as 2.9.
Allowed reds: logo, needs-you badge, red full stop, and the failure icon when there is a failure.
Striking: the ember hero and its number; numbers settling into the bento. Must not change: needs-you computation and
copy, `needs-count` / `needs-*` / `today-week` test ids, the order of what needs the owner, the problem-first rule,
the skeleton heights (update to the new geometry).

### 6.3 AI Team (part 2)

Hero concept: "the team at work". A fake-`glass` hero (no blur; desktop) / `plain` card (phone): the nine
`AgentAvatar`s at 56 px in a row (phone: 3 x 3 grid at 48), each with its `StatusDot`; working ones pulse. Beside it
(desktop) three `num-xl` figures: Active, Waiting for you (the number in `tint` only when > 0), Need attention.
Layout: phone keeps "Waiting for you" list first; then helper cards in a 2-column grid on desktop (`plain`
interactive cards, `rounded-card`, padding 20): avatar 40, name `title-3` + nickname in `footnote` `ink-mute`
("Scout"), what it does (2 lines), status chip + note, "Waiting for you: N" as the neutral chip with a red dot (3.3),
last run in Jakarta 13/18 `tnum`.
Detail (`/team/:id`): `ink-soft` back link, header with avatar 64 + Jakarta `title-1` name (the page's Fraunces is
not used here: the name is a label, not a headline) + status chip, eyebrow = module ("Module 3", `ink-mute`) when
present; facts as StatTiles with KindChip; How it works list; activity as a vertical timeline (8 px dots in tone
colours on a 1 px `border` line, time in Jakarta `tnum`); What it costs card.
Allowed reds: logo, needs-you badge, the "Waiting for you" summary number and the 6 px waiting dots.
Must not change: status rules, the stretched-link rows, badge targets, "no button starts a helper".

### 6.4 Review (part 2, with the lazy split in part 1)

Hero concept: none; this is the work surface, so the craft is in calm and fidelity. Queue column (desktop 320): `Tabs`
look stays `Segmented` (4 short options), date group labels 13/18 600, rows with 48 px `rounded-tag` thumbnails,
title 15/22 600, selected = `surface-raised` + `shadow-sm` + 3 px **`ink`** left bar (not red: Approve is the red
thing on this screen).
Viewer toolbar: sticky `glass-bar` + `blur-bar` (content scrolls under it), title 15/22 600 + "1 of 1 · Travel
operations" all in Jakarta (`tnum` on the counter); `secondary` "Ask for changes" + `primary` "Approve" with `kbd`.
Article: the blog preview uses the website's faces (Fraunces 500 title `display-l`, Fraunces h2, Jakarta body
18/30) so the owner sees what readers will see (a reading view, so several Fraunces elements are fine); facts banner
`ok-tint` card `rounded-card`. Phone: bottom action bar as a floating capsule like the tab bar but **opaque**
(`surface`, `surface-raised` in dark; no blur, no alpha: at .97 the article text showed faintly through it behind
Approve; the toolbar already blurs, and a phone screen gets at most 2). Done screen:
`hero-cream` card, Fraunces `display-s` "All done for today." (existing copy; no red full stop: that detail is only
on Today and sign-in), a check that scales in, `AmbientShapes variant="still"`.
Allowed reds: logo, needs-you badge, the Approve button.
Must not change: J/K/A/R/E keys, `/review/:id` auto-select, sheets and their flows, voice upload, full-height layout
with `--strip-h`, every test id.

### 6.5 To post / Ready (part 2)

Header plus list of LinkedIn post cards (`plain`, preview of the post in LinkedIn-like typography, copy and mark
posted actions). Empty state (the common case now) uses the 3.10 token with the `Send` glyph. Must not change: copy
("Nothing to post by hand", paused-formats sentence), actions.

### 6.6 Calendar (part 2)

Desktop: 7 equal columns in one `plain` card with 1 px column separators; header row day name 12/16 600 `ink-mute` +
Space Grotesk date 22 (`num-m`); today's column has a `red-500` 2 px top bar and the date in `red-700 #C20600` inside
a `red-50` circle (5.75:1; `red-500` text there would be 4.09); go-live days get a soft `cream` column background
(light) / `rgb(255 255 255 / .03)` (dark). Blog cards inside are `raised` mini cards (`rounded-card`, category label
12/16 600 `ink-mute`, title 14/20 600, status chip, time in Jakarta `tnum`).
Allowed reds: logo, needs-you badge, the today marker (bar + date count as one). Week stepper: `secondary` group with chevrons and
"Next week · 7–13 Dec". Phone: vertical agenda (one row per day with date tile). Must not change: moving blogs,
menu actions, navigation to `/review/:id`.

### 6.7 Live / Published (part 2)

List rows with 56 px thumbnails, a working `StatusDot` (live pulse) and "Live since" in Jakarta `tnum`. Detail is the
Review viewer in live mode (6.4 styling). Must not change: `live-row` test id, removal flow.

### 6.8 Library (part 2)

Drop zone as a dashed (`1.5px dashed` `input-border`) `rounded-card` card with the 3.10 token and an `ink` "Choose
files" `secondary` button; on drag-over (a passing state) it turns `red-50` with a `red-700` dashed border. Filters
`Segmented` + search input. Media grid: 4 / 3 / 2 columns, cards `rounded-card`, image 4:3 with the card's top
radius, hover lift + 1.02 image scale (transform), meta in 13/18, "Used 3x" in Jakarta `tnum` `ok`. Voice card
waveform: played part `ink`, the rest `fill-strong` (no red). Must not change:
upload rules, tags, delete flow.

### 6.9 Research (part 2)

Reading page (`page-read` 680): eyebrow "For blogs going live 7–13 Dec" (existing string; `ink-mute`), Fraunces
`display-m` brief title, Jakarta body, a `hero-cream` summary card at the top (the page's one hero), sources as a
numbered list with Jakarta `tnum` indices and domain chips; the brief switcher as a `secondary`
button opening the existing sheet. Must not change: auto-redirect to the latest brief.

### 6.10 Guides & lessons (part 2)

Header; "How this works" disclosure card; suggestion cards (`plain`, `rounded-card`, padding 24): title `title-3`, meta
13/18, why, the before/after diff in two `surface-sunken` wells with the existing diff marks, actions right: `secondary`
"No thanks" + `primary` "Approve". Only the first pending card's Approve is `primary`; the rest are `secondary` (one
red per screen). Must not change: approval semantics, locked-rules line, copy.

### 6.11 Leads (part 2)

Hero concept: "this week's pipeline of attention". A stats strip (`plain` card, 7 cells, Space Grotesk `num-m` with
AnimatedNumber, labels 12/16) under the header with the `MEASURED` chip. `Tabs` for New / Reviewed / With Sales /
Feedback / All (desktop), `Segmented` scroller on phones. Rows: a 36 px score ring (SVG, 3 px `chart-1` arc for the
score, static) with the score in Jakarta 13/18 700 `tnum`, company `title-3`, service · country 13/18, status chip.
Detail: company header (Jakarta `title-1` name), score breakdown as five `MiniBars`-style horizontal bars (`scaleX` once), facts
timeline with dates and sources, contacts list, actions. Must not change: scoring display rules, export CSV, filters,
sort, every lead action and its sheet.

### 6.12 Website (part 2)

Hero concept: "the site is alive". The Live now card is the page hero (fake `glass`, no blur, on desktop; `plain`
on phones): `StatusDot` live + "Live now", `num-hero` visitor count with AnimatedNumber, MiniBars for the last 30
minutes (6 px bars, `chart-1`, the current bar `chart-highlight`: the one place a data mark is red), "30 min ago /
now" axis in Jakarta 12/16 `tnum`. Allowed reds: logo, needs-you badge, the "now" bar. The three breakdown columns as bar
lists with `chart-1` at 14% fills behind text. Today so far: StatTiles. Weekly report: summary card + 8 StatTiles
with Sparklines and KindChips; trends with the validated palette; Sources list; Issues with `Tabs` (radiogroup "Issue
status" kept). Must not change: report readers, UNAVAILABLE reasons, issue moves and sheets, help sheet copy, demo
switches (`&site=...`).

### 6.13 Market (part 2)

Hero concept: "this week's brief". A `hero-cream` card: eyebrow = the existing card title string "This week's brief
· 30 Nov – 6 Dec" (en dash, `ink-soft` on cream, top left out of the glow corner), brief headline in Jakarta
`title-1` (the page title is this screen's Fraunces), "5 items · 3 competitor changes read" in Jakarta 13/18 `tnum`
`ink-soft`, Scout's 40 px avatar.
Items: `plain` cards with a category chip (Competitor `warn`, Market `info`, Rules `neutral`), title `title-3`, "Why
it matters" paragraph, the quote as a `surface-sunken` well with a 2 px `border-strong` left rule, the source link in
`ink` with an arrow (not red), dates in 13/18. Opportunities and competitors as lists with actions. Must not change:
week switcher, confirm/reject flows, the "nothing is published or sent" rule.

### 6.14 Reports (part 2)

Live numbers: StatTile grid (3 x 2) with AnimatedNumber and KindChips, "Live, counted now" chip with a live
StatusDot. `Tabs` Weekly / Monthly, digest list, then the digest as a reading view: Fraunces `display-s` title,
Jakarta body, the Marathi summary card in `hero-cream` (the page's one hero) whose existing heading "Marathi
summary" (`h3#mr-h`, now `text-info`) is styled as the eyebrow in `ink-soft`. Strategist avatar in the header. "Live,
counted now" is the existing chip, restyled only. Must not change: digest selection, "Show every number" disclosure, counting rules.

### 6.15 Settings (part 2)

Desktop: sticky index (240) left with soft-tile rows, content right in `plain` grouped cards; phone: index list then
subpages with `ink-soft` back. Controls: Stepper (`fill` track, Jakarta 15/22 600 `tnum` value), Switch
(`switch-on` `#248A3D` light / `#30D158` dark), go-live days as 7 toggle chips where chosen = `ink` fill + white
text (light) / `#F6F1EC` + ink (dark), not red; tag inputs; storage meter as on Today; Look section shows three theme
preview tiles (mini canvas swatches) as the radiogroup, each tile's accessible name staying exactly "Light", "Dark"
and "Auto" as now (the swatch is `aria-hidden`). Allowed reds: logo, needs-you badge, Save when there are unsaved
changes, the danger-zone button text. Danger
zone keeps the `danger` quiet button and destructive final step. Must not change: every setting, its persistence,
section anchors (`#runs` etc.), the security flows.

### 6.16 Command palette, sheets everywhere (part 1 styling, no logic change)

As 3.7 and 4.5.

### 6.17 Copy: fixes and every new or changed string (house rules: plain English, no em dash, no "!", no hype)

Fixes found in the audit:

- Missing-number placeholder "—" (em dash glyph) on Today "Last 30 days" and any tile: replace with the words already
  beside it ("Not connected") and no glyph, or an en dash "–" where a glyph is needed.
- UI-SPEC copy examples contain "—" in prose; new copy written for v7 uses commas, colons or a middle dot instead.

New visible strings (the complete list; nothing else in v7 adds or changes words):

| String | Where | Note |
|---|---|---|
| "Daily", "Publishing", "Insights", "Workspace" | sidebar group labels, More sheet list headers | `aria-hidden` in the sidebar |
| "1 helper working now" / "N helpers working now" | sidebar presence card | plain English; not "run" (jargon) |
| "See what each helper did" | sidebar presence card when nothing is running | |
| "+4" | presence stack overflow chip | `aria-hidden` |
| "DHITI STUDIO" | sign-in eyebrow | literal uppercase text |
| "Email" | visible label on the sign-in email field | replaces the `aria-label` of the same name |
| "." after the greeting and after "Sign in to Studio" | red full stop | `aria-hidden` span; the visible headings gain a full stop |

Existing strings that v7 only restyles (no word changes): the long date on Today, "Module 3" / "Module 4", "This
week's brief · …", "Marathi summary", "Live, counted now", "For blogs going live …", "Next week · 7–13 Dec",
"4 things need you" (split into two spans inside the same heading, `textContent` unchanged).

Uppercase by CSS is **not** invisible to every test: Chromium's `innerText()` applies `text-transform`, and
`flows4.cjs` uses `innerText()` 32 times with case-sensitive regexes (`textContent` and `getByText` are unaffected).
Rule: before an eyebrow gets `text-transform: uppercase`, grep `qa.cjs`, `flows4.cjs`, `shoot.cjs` and
`v6/ui-v6/*.cjs` for its string; if any `innerText` assertion can see it, that eyebrow stays sentence case (same
style otherwise). `KindChip` keeps its literal "MEASURED" / "ESTIMATE" / "UNAVAILABLE" text with no transform. The grep
result is recorded in `scratchpad/v7/eyebrow-grep.txt`.

---

## 7. Scope split

**Part 1: foundation** (this is what the owner sees first, and everything else inherits it). Every step ends with
the 5.1 measurement under its gate and is recorded in `scratchpad/v7/budget.log`.

0. Performance groundwork, no visual change: `LazyMotion` + `m` + `domMax` (strict), Review lazy + prefetch,
   palette lazy, registry split (`lib/agents-registry.js`), `scripts/measure.cjs`. `qa.cjs` and `flows4.cjs` green.
1. Tokens: `src/index.css` (variables, light + dark, ambient, fake glass, shadows, focus, motion variables, reduced
   motion, hairline media query), `tailwind.config.js` (colours, the new radius names, shadows, font families, type
   scale, timing functions; `semibold` remap removed), the radius codemod (2.4) in this same step, `index.html` and
   `applyTheme()` theme-color values. Radius diff and weight before/after (8) right after this step.
2. Fonts: committed Fraunces instance + licence + build script, `src/styles/fonts.css`, two packages, preload of three
   files, `fontsReady()` with four checks, metric fallbacks, SF Pro removed from CSS.
3. Components: `ui.jsx` (Button, IconButton, Chip, KindChip, CountBadge, Skeleton, EmptyState, Segmented + Tabs,
   Card variants, Field/Input, Switch, Stepper, Avatar), `List.jsx` (soft tiles), `Sheet.jsx`, `Toast.jsx`, new
   `Agent.jsx` (AgentAvatar, StatusDot, PresenceStack), new `Figures.jsx` (AnimatedNumber, StatTile, Sparkline,
   MiniBars), `AmbientShapes`, `usePointerLight` (light + optional tilt), agent hues in the registry.
4. Shell: Sidebar, TopBar (including the phone Today eyebrow-row search), floating TabBar, More sheet, PageHeader (+
   hero slot), DemoStrip, Splash, ambient layer, command palette styling.
5. Auth page (6.1) in full.
6. QA: `qa.cjs`, `flows4.cjs` (139 flows) and `shoot.cjs` green; contrast script green; after shots into
   `scratchpad/v7/after/` with the same names as `before/`.

Pages get the new look "for free" from tokens and components in part 1 (cards, chips, lists, buttons, headers), with
no page-specific work yet.

**Part 2: pages** in this order (owner-visible first): Today, AI Team (+ detail), Review (+ viewers, done screen),
Website, Leads (+ detail), Market, Reports, Calendar, Library, Research, Guides & lessons, To post, Live, Settings;
re-run the chart palette validator for `chart-5`; then a final perf and QA pass against the part 2 targets.

---

## 8. Acceptance checks (every part)

- `npm run build` and `npm run build:demo` succeed; the 5.1 gates hold after every step (total JS <= 363,913 bytes
  gzip -9 at the end of part 1 and of every step in it, not only at the end of part 2); CSS raw and gzip recorded.
- `qa.cjs`: 0 console errors, 0 horizontal scroll at 375 and 393 px, axe serious/critical 0, no phone tap target
  < 44 px, focus ring visible and unclipped on the first 25 tab stops, light and dark.
- `flows4.cjs`: 139 / 139. `shoot.cjs`: website live states render.
- Fonts: on first load the network shows **exactly three** `.woff2` requests, all from `self`, one of them the
  committed `fraunces-display-latin` file (Fraunces at opsz 72, checked by its hash against the committed file); no
  `.otf`, no other Fraunces file.
- Netlify CSP unchanged; served with the CSP header in the scratchpad server, no CSP violations in the console.
- Reduced motion (Playwright `reducedMotion: "reduce"`): no transform animation runs (sample `getAnimations()`).
- Contrast: `scripts/contrast-check.mjs` (dev only, no dependencies, the `cr.js` formula) checks every token pair
  named in 2.1, 2.2, 2.7, 3.5 and 3.14, light and dark, and fails below 4.5:1 for text, 3:1 for large text and
  non-text. Run as `npm run check:contrast` in every QA pass.
- Radius: before/after diff of every element's computed `border-radius` on 5 sample routes (Today, Review, Website,
  Settings, sign-in), desktop light. Every change must be one the spec intends (cards 12 to 16, heroes, sheets); any
  other change is a codemod miss.
- Weight: before/after crops of the same 5 routes after the `semibold` change; anything that reads heavy is moved to
  `font-medium` individually.
- iPhone 13 (390 x 844): on Today the CTA and the first needs-you row are inside the viewport without scrolling.
- Blur count: at most 2 elements with a computed `backdrop-filter` other than `none` on any phone route, 3 on desktop.
- Visual: before/after pairs for every route, both themes, both sizes, reviewed side by side; no text below 12 px; no
  two red fills on one screen except a destructive confirmation.

### 8.1 Allowed reds per screen (acceptance check)

Counted: any element whose computed `color`, `background-color`, `border-color` or SVG `fill`/`stroke` is in the red
family (`#EE0800`, `#FF3322`, `#D3120B` to `#9A0500`, `#FF6A5C`, `#E0140A`, `#C9120B`), sampled by a Playwright
script per route, light and dark, demo data. Not counted: the focus ring, the ember `#5C0A06` glow, `red-50` /
`red-950` tint backgrounds when their text is in the list, and agent avatars (none of them is red after 3.14).

| Screen | Allowed reds (everything else red is a bug) |
|---|---|
| Shell, every signed-in screen | the logo mark; the urgent needs-you `CountBadge` (sidebar or tab bar) |
| Sign-in | AppMark, "DHITI STUDIO" eyebrow, red full stop, the primary button |
| Today | shell + red full stop + the failure icon (only when a failure exists) |
| AI Team | shell + the "Waiting for you" summary number + 6 px waiting dots + the "Needs attention" status dot (only on a helper that really failed; principle 1) |
| AI Team detail | shell + at most one waiting dot (or the "Needs attention" dot, only when that helper failed) |
| Review / Live viewer | shell + Approve |
| Review done | shell only |
| Calendar | shell + today marker (top bar and date) |
| Website | shell + the "now" bar |
| Leads, Market, Research, Reports, To post, Live list, Guides & lessons | shell + at most one primary button (Guides: the first pending Approve only) |
| Library | shell (+ the drop zone border while dragging) |
| Settings | shell + Save when dirty + the danger-zone button text + a failure marker (the warning icon on a failed LinkedIn post, the 6 px dot on a failed History run), only when a failure exists |
| Empty states | shell + the EmptyState token glyph |
| Any sheet | its one primary or its destructive final step, plus whatever is under the scrim |

---

## 9. Decisions on the principal designer review (revision 2)

Accepted as proposed: P0 1 (opsz 72 instance, OFL licence, dev-time script), 2 (semantic radius names, explicit
codemod, five steps + hero, raised cards at 16, weight check), 3 (one ember hero, `hero-ink-plain` deleted), 4 (all of
a to e, plus the allowed-red list), 5 (every measured contrast fix), 6 (fake glass, real blur only where detail sits
behind), 7 (no tilt on Today, sign-in tilt 1.5 deg and `none` at rest, no shapes in heroes), 8 (`LazyMotion` moved
first, per-step gate, one pinned measurement, CSS gzip line), 9 (three preloads, Space Grotesk in `fontsReady()`,
Fraunces metric fallback). P1 10, 12, 13, 14, 16, 17; P2 18 to 22; acceptance additions in 23.

Accepted with a change:

- **1, weight:** the instance is built at **wght 500**, not 400. The site's headings (`.dh-h1`, `.dh-h2s`, `.dh-cta
  h2`) are all 500; I built both instances (18,216 / 18,320 bytes), so 500 costs nothing. The part 1 side-by-side
  still decides, but 500 is the default.
- **4a, Today's date eyebrow:** kept `ink-mute`, not red. The review's own allowed list for Today (logo, badge, full
  stop, failure icon) has no red date, and a red date directly above the red full stop would make two red typographic
  details compete. Red eyebrow only on sign-in.
- **8, order:** `LazyMotion` moved further than proposed, to step **0** before tokens, not step 6. A per-step gate
  is only passable if the saving comes before the code that spends it.
- **11, blog writer:** not just darker. Any red avatar in the always-visible sidebar is one more red on every screen
  (the review counted it), so the blog writer becomes warm ink with a coral pen (5.59:1). The other eight follow the
  review's rule; I measured all nine midpoints (lowest 3.10, gold).
- **12, dark seg thumb:** `#4A4142` is adopted, but it is still only 1.48:1 against its track, so the chosen label's
  600 weight and `ink` colour are part of the spec as the second cue, not decoration.
- **15, KindChip size:** Jakarta 600 with .04em, as proposed, but at **12/16, not 11/16**: the spec's floor is "nothing
  below 12 px".
- **15, eyebrow uppercase:** where a test reads an eyebrow with `innerText`, the eyebrow stays sentence case rather
  than the test being edited (existing QA must pass unchanged).
- **16, phone Today bar:** the search button moves to the eyebrow row, and only one search button exists at a time,
  so tests and screen readers never find two.
- **17, the split heading:** no test reads "4 things need you" as text (the only one reads `data-count`), and both
  spans stay inside the same `h2`, so the heading's name is unchanged.
- **21, toasts:** moved from `shadow-lg` to `shadow-md` so the "only heroes get `shadow-lg`" rule has no exception.
- **23, contrast in CI:** the script is written and run in every QA pass (`npm run check:contrast`), but not wired
  into CI or the Netlify build: the dashboard has no CI job today (the repo's workflows are for the engine), and a
  token tweak should not be able to block a deploy. Adding CI is a separate decision for the owner.

Rejected: none outright. Two measurements in the review were checked and slightly differ, without changing the
decision: the `.48` input border is 3.23:1 on white and 3.15 on canvas (review: about 3.1), and `chart-5 #A67C00` is
3.82:1 (review: about 3.6).

## 10. Part 1 follow-up: the visual and performance reviews of f4c800e

Fixed in the foundation (part 1), so part 2 builds on them:

- **Sidebar:** no AI Team card. The helpers' presence stack sits in the AI Team row (`data-testid="sidebar-team"` moved
  there); rows are 32 px, group labels 12 px apart; the current page's row is scrolled into view on every route
  change. The nav no longer scrolls at 1440x900 or 1280x800 (1366x768 scrolls 27 px, active row kept visible).
- **One frame:** `.page` is 1080 px of content (1176 with gutters) on every route, so the title's left edge never
  moves. `.page.page-read` (detail pages) keeps the same frame and limits its children to the 680 px reading measure;
  no page centres a narrower column any more.
- **One title system:** every H1 is Fraunces 500. Page titles 34 phone / 44 desktop (Today and Review included);
  detail titles (a lead, a helper, a blog, a Settings section on phone) 34 everywhere.
- **Hyphen:** Jakarta's hyphen is almost en-dash wide, so `"Dhiti Hyphen"` (Space Grotesk, `unicode-range: U+002D`
  only, the already-loaded file) is first in the sans stack.
- **Accents:** status chips for "needs you" (brand) and "info" are neutral with a red or blue dot; MEASURED is an
  outline chip (ESTIMATE keeps its tint); links, back links, picker checks and selected rows are ink; chart-1 is a
  warm slate (light `#525663`, dark `#B0A8A2`), red stays the single chart highlight; green tiles are grey.
- **Inputs:** focus is a neutral ink edge plus a 4 px ink halo (`--input-focus`, `--input-ring`); red only marks an
  invalid field. The 3:1 resting edge (`--input-border` .48) stays: lowering it to .22 to .28 as suggested would fail
  WCAG 1.4.11 and `check:contrast`. One `.search-field` (filled) for every search box.
- **Segmented:** opaque `surface-sunken` track; the chosen segment's count is `ink-soft`; dark thumb `#3E3637`.
- **Robustness:** pages and the palette load through `retryable()` (`src/lib/lazy.js`): a failed chunk is imported
  again when its error boundary resets. A chunk the user asked for that fails while online reloads the page once a
  minute at most (idle prefetches never reload); after that the boundary says "Studio was updated or the connection
  dropped" with Reload first, never the browser's raw message. The palette has its own boundary and a toast.
  `netlify.toml` answers a missing `/assets/*` file with a 404 instead of index.html.
- **Performance:** Supabase is a dynamic import, preloaded by `index.html` in production only (the demo never loads
  it); idle prefetch is skipped for Save-Data and 2G; the font wait is 300 ms; Today's skeleton matches the hero
  (no 96 px drop); the Today bar offset moved into the page (no shift on navigation); height and width animations
  became opacity, translate and `scaleX`; box-shadow hover transitions became `.card-interactive`; inert `layout`
  props removed; the sign-in orbs hold still while a field has focus; the pointer light writes its variables on the
  light element and measures once per hover.

Measured after these fixes: see `scratchpad/v7/budget.log` ("review-fix" lines). CSS gzip is still above the 15,441
gate (17,360, down from 17,968): the rest is the v7 visual layer itself (tokens for two themes, ambient, heroes,
buttons, glass, motion utilities). Part 2 must keep replacing arbitrary values with tokens page by page and should
not add any; see 5.1.
