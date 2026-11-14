---
name: Know Thy Wealth
description: Dark-first personal finance built on Actual's engine, with monospace figures and one gold signal
# Unprefixed color values are the Normal (default) mode. `late-*` values are the
# Late mode, which remaps the same semantic roles. Components never use these
# hexes directly (see The Semantic Token Rule).
colors:
  bullion: '#F2B84B'
  on-bullion: '#1A1300'
  carbon: '#0E1014'
  graphite: '#161A20'
  graphite-line: '#2A313B'
  chalk: '#ECEEF1'
  chalk-dim: '#9AA3AF'
  inflow: '#7FD6A4'
  outflow: '#FF8A6B'
  late-bullion: '#D9A441'
  late-on-bullion: '#1A1300'
  late-carbon: '#100E0B'
  late-graphite: '#181510'
  late-graphite-line: '#2E2820'
  late-chalk: '#D9CFBF'
  late-chalk-dim: '#9C917F'
  late-inflow: '#8FBF8A'
  late-outflow: '#E08A6A'
typography:
  display:
    fontFamily: 'IBM Plex Mono, ui-monospace, SFMono-Regular, Menlo, monospace'
    fontSize: '30px'
    fontWeight: 600
  headline:
    fontFamily: 'IBM Plex Sans, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif'
    fontSize: '20px'
    fontWeight: 600
  title:
    fontFamily: 'IBM Plex Sans, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif'
    fontSize: '15px'
    fontWeight: 500
  body:
    fontFamily: 'IBM Plex Sans, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif'
    fontSize: '14px'
    fontWeight: 400
  figure:
    fontFamily: 'IBM Plex Mono, ui-monospace, SFMono-Regular, Menlo, monospace'
    fontFeature: 'tnum'
  label:
    fontFamily: 'IBM Plex Sans, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif'
    fontSize: '12px'
    fontWeight: 400
rounded:
  sm: '6px'
  editor: '4px'
  sheet: '18px'
  pill: '999px'
spacing:
  xxs: '2px'
  xs: '4px'
  sm: '8px'
  md: '12px'
  lg: '16px'
  xl: '24px'
components:
  button-primary:
    backgroundColor: '{colors.bullion}'
    textColor: '{colors.on-bullion}'
    rounded: '{rounded.sm}'
    padding: '5px 10px'
  button-normal:
    backgroundColor: 'transparent'
    textColor: '{colors.chalk}'
    rounded: '{rounded.sm}'
    padding: '5px 10px'
  button-bare:
    backgroundColor: 'transparent'
    textColor: '{colors.chalk}'
    rounded: '{rounded.sm}'
    padding: '5px'
  button-menu:
    backgroundColor: 'transparent'
    textColor: '{colors.chalk}'
    rounded: '{rounded.sm}'
    padding: '5px 10px'
  button-menu-selected:
    backgroundColor: 'color-mix(in srgb, #f2b84b 12%, #161a20)'
    textColor: '{colors.chalk}'
    rounded: '{rounded.sm}'
    padding: '5px 10px'
  card:
    backgroundColor: '{colors.graphite}'
    rounded: '{rounded.sm}'
  editor-pill:
    backgroundColor: '{colors.graphite}'
    textColor: '{colors.chalk}'
    rounded: '{rounded.editor}'
    padding: '3px 5px'
  desktop-navigation:
    backgroundColor: '{colors.graphite}'
  phone-navigation:
    backgroundColor: '{colors.graphite}'
  input:
    backgroundColor: '{colors.carbon}'
    textColor: '{colors.chalk}'
    rounded: '{rounded.sm}'
    padding: '5px'
---

# Design System: Know Thy Wealth

## Overview

**Creative North Star: "Night Shift"**

Know Thy Wealth feels like a terminal you trust: dark, dense, and direct. It is opened
most days, often late, to review transactions, check balances, and understand cash flow. Density is high, feedback is instant, and
decoration is close to zero. Monospace figures carry the screen, and one gold
signal color marks the thing to act on.

The system rejects stock-Actual styling (purple accent, navy sidebar,
light-first), fintech gloss (gradients, glass, neon glow), and hacker cosplay
(green-on-black, scanlines). It ships two modes of one theme: **Normal**, the
default, and **Late**, a warmer and dimmer version for evenings.

**Key Characteristics:**

- Dark by default; structure from 1px lines and a ground/panel shift
- Figures in IBM Plex Mono, labels and prose in IBM Plex Sans
- One accent (Bullion gold) for primary action, selection, and attention
- Top tab navigation on desktop, bottom tabs on phone
- Signed amounts and clear financial hierarchy carry the working surface
- Semantic interface colors; user and data colors retain their meaning

### Implementation status

This document describes the implemented Night Shift/Bullion presentation system
for Know Thy Wealth. Normal is the default; Late is selected manually in
Settings → General → Themes. The shared semantic theme layer, IBM Plex fonts, app assets,
desktop top tabs, and four phone tabs implement this direction.

- Existing `light` and `dark` preferences both resolve to Normal; `midnight`
  resolves to Late. These compatibility identifiers are not product names.
  Existing `auto` configurations and custom theme slots remain compatible; the
  Normal/Late picker adds no automatic activation schedule.
- Custom themes, user-defined tag colors, and categorical chart colors remain
  supported. Zero-crossing chart fills retain their data meaning.
- Source-health aggregation and the unified review queue below describe planned
  workstreams; this restyle does not implement those financial workflows.
- The rendered review is recorded in
  [design/night-shift-review/](design/night-shift-review/README.md).
  The implemented first viewport is the existing finance workspace and its
  current route, with navigation above or below it.
- The exploration that led here is archived in
  [design/rebrand-explorations/](design/rebrand-explorations/README.md).

## Colors

A neutral carbon base, one gold signal, and strict roles for money in and out.

### Primary

Bullion is the sole action accent; On Bullion is its contrasting label color.
Use them for the primary button, current selection, focus, and an item needing
attention. The frontmatter contains Normal values and their `late-*` companions.

### Neutral

| Role     | Name          | Use                                      |
| -------- | ------------- | ---------------------------------------- |
| Ground   | Carbon        | Page background, inset areas, inputs     |
| Panel    | Graphite      | Tables, cards, navigation, menus, modals |
| Line     | Graphite Line | Borders, dividers, table rules           |
| Text     | Chalk         | Default text and neutral figures         |
| Dim text | Chalk Dim     | Secondary text, table headers, dates     |

### Financial and status roles

Inflow reinforces positive amounts and healthy states; Outflow reinforces
negative amounts and errors. Category, tag, and categorical chart colors carry
user or data meaning and are separate from the single action accent.

### Late

Same roles, remapped. Blue is pulled out of the surfaces, text is warmer, and
each signal is a step less bright. Nothing changes meaning.

Late is a manual choice in Settings → General → Themes, as chosen by the user on
2026-11-14. Normal remains the default. There is no automatic evening schedule.

### Not yet designed

- A light theme. Know Thy Wealth is dark by default; do not invent a light palette
  without the user.
- Warning/pending and link/informational colors. Until they are chosen, use
  Bullion for "needs attention" and Chalk with an underline for links.

### Named Rules

**The Semantic Token Rule.** Interface colors go through the `theme.*` semantic
layer (`--color-*` custom properties) so both modes stay correct. Components
never hardcode interface palette values. Explicit user tag/category colors and
categorical chart data colors remain supported as data, not interface accents.

**The One Signal Rule.** Bullion appears on well under 10% of any screen:
primary action, current selection, and the item that needs the user. It never
decorates, and it is never used for money in.

**The Never-Color-Alone Rule.** Money in versus out is conveyed by sign and
context as well as color. Inflow and Outflow are reinforcement, never the only
signal.

**The Same-Meaning Rule.** Late changes how colors look, never what they mean.
Any new role must be defined for both modes at once.

## Typography

**Figure font:** IBM Plex Mono (amounts, balances, financial comparisons,
identifiers where explicitly styled, and the wordmark)
**Text font:** IBM Plex Sans (labels, navigation, prose, buttons)

**Character:** Two members of one family. Hierarchy comes from weight and size,
and the typographic star is the number column. Monospace is for things you
compare or copy, never for mood.

**Wordmark:** `$knowthywealth` in IBM Plex Mono (17px, 600), lowercase, with
the `$` in Bullion.

### Hierarchy

- **Display** (Mono, 30px): Headline financial totals. The shared large-text
  style is 600; existing balance and report surfaces override weight as needed.
- **Headline** (Sans 600, 20px): Page titles.
- **Title** (Sans 500, 15px): Compact headings and emphasized content; individual
  section headings may increase the weight.
- **Body** (Sans 400, 14px): Default text.
- **Figure** (Mono with tabular numerals): Any standalone financial amount.
  `FinancialText` inherits size and weight from its context; common summaries
  use 15px, 22px, or the display size.
- **Label** (Sans 400, 12px): Table headers, meta, dense secondary text.

### Standard Component Sizes

`Button`, `Text` and `Input` accept a `size` prop: `small` | `medium` | `large` | `extra-large` (the `ComponentSize` vocabulary in `packages/component-library/src/tokens.ts`). Omitting the prop uses the compact default. The larger sizes step up on mobile/narrow for readability; small and medium text retain their compact scale. Breakpoint groups mirror the `useResponsive` view modes: narrow <512, small 512–729, medium 730–1099, wide ≥1100.

Text values (fontSize / lineHeight, px):

| Size        | narrow  | small   | medium  | wide    |
| ----------- | ------- | ------- | ------- | ------- |
| small       | 12 / 16 | 12 / 16 | 12 / 16 | 12 / 16 |
| medium      | 13 / 18 | 13 / 18 | 13 / 18 | 13 / 18 |
| large       | 16 / 22 | 15 / 20 | 15 / 20 | 15 / 20 |
| extra-large | 17 / 24 | 17 / 24 | 16 / 22 | 16 / 22 |

### Named Rules

**The Mono Figure Rule.** Every standalone financial figure renders in the
figure font with tabular numerals (via `FinancialText` or `styles.tnum`) so
digits align in columns. A proportional-figure money column is a bug.

**The Signed Amount Rule.** Nonzero transaction amounts in list displays show
an explicit `+` or `−` sign; zero remains unsigned. Use the real minus sign
(U+2212), not a hyphen. Editable values retain their existing input format.

## Layout

Dense working surfaces keep balances, transaction rows, and controls close to
the task. Desktop navigation sits above the current route; below 512px the four
phone tabs sit at the bottom with safe-area spacing. Tables preserve the space
needed to compare numbers, using bounded scrolling where necessary.

The shared spacing scale is 2, 4, 8, 12, 16, and 24px. Existing compact controls
also use 5px and 10px padding; route and report containers commonly use 20px.
These are source values, not a new global spacing scale.

Breakpoint groups mirror `useResponsive`: narrow below 512px, small from
512–729px, medium from 730–1099px, and wide from 1100px. Desktop tabs scroll
horizontally when space runs short, and the budget name at the right is hidden
at 1100px and below.

Base control values for Button (paddingY / paddingX / min-height, px), before the phone touch-size floor. Input uses the same vertical padding on all
sides:

| Size        | narrow       | small       | medium      | wide        |
| ----------- | ------------ | ----------- | ----------- | ----------- |
| small       | 3 / 8 / 24   | 3 / 8 / 24  | 3 / 8 / 24  | 3 / 8 / 24  |
| medium      | 5 / 10 / —   | 5 / 10 / —  | 5 / 10 / —  | 5 / 10 / —  |
| large       | 8 / 12 / 36  | 6 / 12 / 32 | 6 / 12 / 32 | 6 / 12 / 32 |
| extra-large | 10 / 14 / 40 | 8 / 12 / 36 | 8 / 12 / 36 | 8 / 12 / 36 |

`size="medium"` uses the compact 5px/10px padding and 13px text scale.
Below 512px, touch buttons receive a 44px minimum height and width, inputs a
44px minimum height with 16px text, and toggle labels a 44px hit area around
their compact visible track. Report category/account labels are full-width
44px rows on phone. Hidden drag handles remain excluded from the touch floor.
Desktop controls retain their compact sizes. `Text` sizes do not imply a touch
target.

## Elevation & Depth

Flat by default. Structure comes from 1px Line borders and the shift between Ground and
Panel, not depth. Shadows barely read on dark surfaces, so they exist only to
separate **transient** surfaces (menus, tooltips, popovers, modals) from the
page, paired with a 1px Line border.

Shared shadow styles use the floating-shadow semantic token: compact
(`0 2px 4px`), large (`0 8px 24px`), and upward sheet (`0 -4px 24px`). Normal and
Late both resolve it to black at 25% opacity. Persistent card shadows resolve
to none or transparent.

### Named Rules

**The Transient-Only Rule.** If a surface stays on screen, it gets a border. If
it appears on interaction and disappears, it may also cast a shadow.

**The No-Glow Rule.** No colored shadows, glows, or decorative gradients.
Data gradients, including chart fills that distinguish zero crossings, retain
their meaning.

## Shapes

Quiet, gently rounded rectangles carry the interface. Shared controls and cards
use 6px corners; table containers round their top corners. Editor pills use 4px
corners. Mobile sheets use 18px top corners and a flat bottom edge. The token
library also retains a fully rounded pill radius for controls that need it.

Borders and row rules are 1px. Active navigation uses a 2px horizontal Bullion
line. Selected account markers remain a 1px edge; broad colored side stripes
are outside this visual language.

## Components

Utilitarian and quick: compact paddings, instant state feedback, built for daily
repetition. Interface colors route through the semantic token layer.

### Buttons

- **Shape:** 6px radius, compact padding (5px 10px); 44px minimum height for
  buttons on phone, excluding drag handles
- **Primary:** Bullion fill, On Bullion text. At most one per view
- **Normal:** Transparent, Chalk text, 1px Chalk Dim border
- **Bare:** Transparent; Panel-to-Line background tint on hover/press. The
  workhorse for in-table actions
- **Menu / selected menu:** Transparent with a Line border; selection uses a
  subtle Bullion tint and Bullion border
- **States:** Color transitions take 120ms; keyboard focus has a 2px Bullion
  outline with a 2px offset. Framed buttons retain the inherited 1px press shift;
  bare buttons change background on press. Disabled states use dim text and a
  quiet panel fill

### Inputs / Fields

- **Style:** Ground background, 1px Line border, 6px radius, 5px padding
- **Focus:** Border switches to Bullion; the selected input shadow is transparent.
  Placeholder and disabled text use Chalk Dim

### Panels / Containers

- **Corner Style:** 6px radius on panels and tables; mobile bottom sheets use
  18px top corners and a flat bottom edge
- **Background:** Graphite on the Carbon page background
- **Border:** 1px Line. No shadow
- **Internal Padding:** Content owns its padding; the base `Card` adds none.
  Report card headers commonly use 20px

### Navigation

- **Desktop:** A 52px top bar on Graphite: wordmark, then text tabs. The active
  tab is Chalk 600 with a 2px Bullion underline; inactive tabs are Chalk Dim.
  The editable budget name sits at the right on wide screens
- **Phone:** A fixed bottom bar (60px minimum height plus safe-area inset)
  holds Budget, Accounts, Reports, and More. Active text is Chalk 600 with a
  2px Bullion line on its top edge. More opens the remaining management routes
- **Mobile sheets (_inherited_):** Menus open as bottom sheets with a grab
  handle and hairline row dividers. Rows are full-width bare buttons,
  destructive rows in the error color. Dismiss by swipe down, tap outside or
  Escape; no close button

### Report Cards

Existing report widgets use a Graphite surface, Line border, and 6px corners.
Headers pair the report name and date range with right-aligned financial values.
Clickable cards brighten their border on hover; persistent surfaces remain flat.
There is no universal stat strip beneath the navigation.

### Editor Pills

Compact values in editors use a Graphite fill, Chalk text, 4px corners, and
3px 5px padding. User tag colors retain their data meaning.

### Toggles

The visible track remains compact (32px by 16px) with a 12px thumb; the phone
label grows to a 44px hit area. The selected track uses Bullion, and keyboard
focus marks the surrounding label.

### Source Health (planned)

The proposed source-health surface presents each source as a row: name, the accounts it
covers and how it is collected, and a Mono 12px status at the right. Healthy is
`ok · 4m` in Inflow. A failure is `! login expired` in Outflow with the
last-success time and a Normal "Reconnect" button on the row itself. On phone, a
failing source becomes a bordered alert above the review queue.

### Signature Component: The Review Queue (planned)

The planned review surface uses rows on 1px Line rules: date in Mono Chalk Dim,
payee in Chalk, category in Chalk Dim, amount right-aligned in Mono and colored
by the money tokens. A row that needs a decision shows its prompt in Bullion
(for example `? needs category`). The queue header carries the count and the
view's single primary button.

## Do's and Don'ts

### Do:

- **Do** route interface colors through `theme.*` semantic tokens so Normal
  and Late both work. Check both; preserve explicit user and chart data colors.
- **Do** set every standalone financial figure in the figure font with tabular
  numerals, with explicit signs on nonzero transaction amounts in list displays.
- **Do** keep Bullion scarce: primary action, selection, and needs-you only.
- **Do** show available source and freshness information; describe unbuilt
  source-health workflows as planned.
- **Do** reuse the existing component library (`@actual-app/components`) before
  writing new UI.
- **Do** respect the breakpoints: 512px (small), 730px (medium), 1100px (wide);
  shared phone touch targets are at least 44px tall.

### Don't:

- **Don't** carry over Actual Purple, the navy sidebar, or light-first layouts
  into redesigned screens.
- **Don't** use decorative gradients, glassmorphism, glows, or neon. Bullion
  is flat; meaningful chart data gradients remain supported.
- **Don't** use Bullion or Inflow green interchangeably; gold is "act", green is
  "money in".
- **Don't** hardcode interface hex values or raw `--palette-*` colors in
  components; user-selected tag/category colors and chart data colors are exempt.
- **Don't** rely on color alone for money in versus out.
- **Don't** use monospace for prose, labels, or decoration.
- **Don't** put shadows on persistent surfaces.
- **Don't** use `border-left`/`border-right` thicker than 1px as a colored
  accent stripe.
- **Don't** animate layout properties; transitions are for color and opacity.
