---
name: Big Money
description: Dark-first personal finance built on Actual's engine, with tabular figures and one gold signal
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
    fontFamily: 'Figtree Variable, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif'
    fontSize: '30px'
    fontWeight: 600
    letterSpacing: '-0.03em'
  headline:
    fontFamily: 'Figtree Variable, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif'
    fontSize: '20px'
    fontWeight: 600
  title:
    fontFamily: 'Figtree Variable, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif'
    fontSize: '15px'
    fontWeight: 600
  body:
    fontFamily: 'Figtree Variable, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif'
    fontSize: '14px'
    fontWeight: 400
  figure:
    fontFamily: 'Figtree Variable, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif'
    fontSize: '14px'
    fontWeight: 500
    fontFeature: 'tnum'
  label:
    fontFamily: 'Figtree Variable, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif'
    fontSize: '12px'
    fontWeight: 400
rounded:
  sm: '4px'
  md: '6px'
  sheet: '18px'
spacing:
  xs: '5px'
  sm: '10px'
  md: '16px'
  lg: '20px'
components:
  button-primary:
    backgroundColor: '{colors.bullion}'
    textColor: '{colors.on-bullion}'
    rounded: '{rounded.md}'
    padding: '5px 10px'
  button-normal:
    backgroundColor: 'transparent'
    textColor: '{colors.chalk}'
    rounded: '{rounded.md}'
    padding: '5px 10px'
  input:
    backgroundColor: '{colors.carbon}'
    textColor: '{colors.chalk}'
    rounded: '{rounded.md}'
    padding: '5px'
---

# Design System: Big Money

## 0. Status

This document is the **target** design system for Big Money, decided on
2026-11-14 (ROADMAP W7.1). The foundation is implemented: the Night Shift theme
in Normal and Late modes (`packages/component-library/src/themes/night-shift.css`),
Figtree, flat bordered surfaces, desktop top navigation, and the
phone tab bar. New installs default to Normal. Actual's own light, dark, and
midnight palettes are gone: when preferences load, a stored `light` or `auto`
choice becomes Normal (`dark`), and `midnight` stays Late. Custom themes still
load on top. Under a stored `auto`, the theme installed for dark system
appearance is promoted to the one shown, and the change is saved, so Settings
and every later load agree.

Where the code differs from this document, this document is the target:

- **Stat Strip** (section 5) is built (`components/portfolio/StatStrip.tsx`)
  and used on What it's made of. **Portfolio** (section 5) is built
  (`components/portfolio/`, route `/portfolio`); so are its account page
  (`/portfolio/accounts/:id`) and the holding page (`/portfolio/holdings/:id`). "Needs attention" there is `theme.warningText`, which is Bullion
  until a warning color is chosen.
  **The Review Lane** is built (`components/review/`): beside the account
  pages, and Accounts' To review tab on a phone (`/accounts/to-review`);
  `/review` opens it. **Source Health** is built for bank
  connections on Connections (`components/banksync/BankConnections.tsx`); the
  phone alert above the review queue is not.
- **Wealth** (section 5) is built (`components/wealth/`, route `/wealth`) and
  is where a budget opens. Its two companion views, "What it's made of" and
  "What moved it", are built too (`/wealth/made-of`, `/wealth/moved`).
- **Budget** (section 5) is built (`components/budget/overTime/`, route
  `/budget`), except the parts of "the month as a line" that its section marks
  as not built. The table at `/budget/table` is the year grid
  (`components/budget/yearGrid/`); Actual's grid stays at `/budget/classic`.
- `.impeccable/design.json` was generated from the earlier implementation
  write-up, not from this file. Regenerate it before relying on it.

Working rules:

- New and redesigned UI aims at this document.
- Route colors through the `theme.*` semantic tokens; do not hardcode the hexes
  below.
- Sections marked _inherited_ describe behavior that already exists in the
  component library and stays as it is.
- The exploration that led here is archived in
  [design/rebrand-explorations/](design/rebrand-explorations/README.md).

## 1. Overview

**Creative North Star: "Night Shift"**

Big Money feels like a terminal you trust: dark, dense, and direct. It is opened
most days, often late, to clear a review queue, check balances, and see whether
every source is still collecting. Density is high, feedback is instant, and
decoration is close to zero. Aligned tabular figures carry the screen, and one
gold signal color marks the thing to act on.

The system rejects stock-Actual styling (purple accent, navy sidebar,
light-first), fintech gloss (gradients, glass, neon glow), and hacker cosplay
(green-on-black, scanlines). It ships two modes of one theme: **Normal**, the
default, and **Late**, a warmer and dimmer version for evenings.

**Key Characteristics:**

- Dark by default; structure from 1px lines and a ground/panel shift
- Figtree throughout, with tabular numerals for figures
- One accent (Bullion gold) for primary action, selection, and attention
- Top tab navigation on desktop, bottom tabs on phone
- Source health is first-class: every source shows freshness and failures
- Semantic color tokens only; components never hardcode hex values

## 2. Colors

A neutral carbon base, one gold signal, and strict roles for money in and out.

### Normal (default)

| Role               | Name          | Hex       | Use                                          |
| ------------------ | ------------- | --------- | -------------------------------------------- |
| Accent             | Bullion       | `#F2B84B` | Primary button, active tab, focus, needs-you |
| Text on accent     | On Bullion    | `#1A1300` | Label on a Bullion fill                      |
| Ground             | Carbon        | `#0E1014` | Page background, inset areas, inputs         |
| Panel              | Graphite      | `#161A20` | Tables, cards, nav bar, menus, modals        |
| Line               | Graphite Line | `#2A313B` | Borders, dividers, table rules               |
| Text               | Chalk         | `#ECEEF1` | Default text and neutral figures             |
| Dim text           | Chalk Dim     | `#9AA3AF` | Secondary text, table headers, dates         |
| Money in / healthy | Inflow        | `#7FD6A4` | Positive amounts, source OK                  |
| Money out / error  | Outflow       | `#FF8A6B` | Negative amounts, failures, expired logins   |

### Late

Same roles, remapped. Blue is pulled out of every surface, text drops from about
15:1 to about 12:1 contrast against the panel, and each signal is a step less
bright. Nothing changes meaning.

| Role               | Hex       |
| ------------------ | --------- |
| Accent             | `#D9A441` |
| Text on accent     | `#1A1300` |
| Ground             | `#100E0B` |
| Panel              | `#181510` |
| Line               | `#2E2820` |
| Text               | `#D9CFBF` |
| Dim text           | `#9C917F` |
| Money in / healthy | `#8FBF8A` |
| Money out / error  | `#E08A6A` |

Late turns on only from Settings → General → Themes (decided 2026-12-07). It
never follows the system appearance or a schedule; a stored `auto` loads as
Normal, even when Actual's preferred dark theme was Midnight. Radius is 6px on
buttons, cards, inputs, and panels (decided the same day).

### Not yet designed

- A light theme. Big Money is dark by default; do not invent a light palette
  without the user.
- Warning/pending and link/informational colors. Until they are chosen, use
  Bullion for "needs attention" and Chalk with an underline for links.

### Chart series

Six colors for what a chart is made of, decided by the owner on 2026-12-15 with
the prototypes that use them, lilac included. Both modes keep the same hue for
the same role. Tokens: `theme.chartSeries1` to `theme.chartSeries6`.

| Token | Name  | Normal    | Late      | On Wealth    |
| ----- | ----- | --------- | --------- | ------------ |
| 1     | Sky   | `#8fb8e8` | `#8aa6c4` | Cash         |
| 2     | Steel | `#5e86b8` | `#5e7da0` | Investments  |
| 3     | Teal  | `#3fa7a3` | `#4f9a94` | Property     |
| 4     | Rose  | `#c9829b` | `#b88497` | Loans        |
| 5     | Lilac | `#9c8fd0` | `#9387b8` | Credit cards |
| 6     | Slate | `#8792a2` | `#8a8478` | Other        |

Each stands at 3:1 or more on Slate Panel in both modes. Some pairs are close to
each other (Rose and Lilac most of all in Late, and several under red-green
color blindness), so a series color never works alone: a strip of ground
separates segments, the stacking order is fixed, and a table or list names every
series with its figures. A series keeps its color whatever else is shown. The
money colors and Bullion are never series colors. Actual's older Reports still
use `chartQual1` to `chartQual9`.

### Named Rules

**The Semantic Token Rule.** Components never use raw palette values or hex
codes. Every color goes through the `theme.*` semantic layer (`--color-*` custom
properties) so both modes stay correct. A hardcoded hex in a component is a bug.

**The One Signal Rule.** Bullion appears on well under 10% of any screen:
primary action, current selection, and the item that needs the user. It never
decorates, and it is never used for money in.

**The Never-Color-Alone Rule.** Money in versus out is conveyed by sign and
context as well as color. Inflow and Outflow are reinforcement, never the only
signal.

**The Red Below Zero Rule.** A minus sign is never the only sign of a negative
amount (asked for by the owner on 2026-12-17). `#util/moneyColor` decides: a
balance is Outflow below zero and otherwise keeps the text color around it
(`balanceColor`); money that moved is Inflow or Outflow by its direction
(`changeColor`). Zero is neutral. These stay uncolored: transfers, starting
balances and value changes; chart axes; net worth in Bullion; text on a Bullion
fill; and the budget's spent and budgeted columns, where Outflow means over.

**The Same-Meaning Rule.** Late changes how colors look, never what they mean.
Any new role must be defined for both modes at once.

## 3. Typography

**Font:** Figtree, for everything: text, figures, navigation and the wordmark
(owner's decision, 2026-12-15). It is bundled with the app, under the SIL Open
Font License; nothing is fetched from a font service.

**Character:** One family. Hierarchy comes from weight and size, and the
typographic star is the number column. Figures use Figtree's tabular numerals,
so digits still line up.

**Code font:** the system's own monospace (`--font-family-code`), only for what
is copied or typed exactly: keys, commands, formulas. Never for money.

**Other scripts:** Figtree covers Latin. Cyrillic, Greek, Chinese, Japanese,
Korean, Arabic and Hebrew fall back to the system's text font.

**Wordmark:** "Big Money" in Figtree 700, -0.02em tracking, Chalk. No monogram,
no `$` prefix, no cursor. It is the same in the top bar, on the phone and at
sign-in.

**App icon:** "the oversized dollar", chosen by the owner on 2026-12-18. A
Figtree 800 `$` in Bullion on Carbon, set so large that the tile crops it top
and bottom: the name's joke, money too big to fit. It is flat, one gold, with no
gradient or gloss. The source is
[design/app-icon/icon.svg](design/app-icon/icon.svg), a full-bleed 1024 square
with the glyph as a path; `yarn generate:brand-assets` renders every
platform's files from it (web favicons and PWA icons, Electron's `icon.png` and
`icon.icns`, the Windows Store tiles, iOS launchers and splash screens). Each platform's shape is applied there: a rounded square for favicons,
Linux and Windows, an opaque square for iOS and maskable icons, macOS's 824-unit
tile with a soft shadow. The `$` belongs to
the icon only; the wordmark still has none. The candidates that were compared
are listed in the agent ledger entry of 2026-12-18.

### Hierarchy

- **Display** (600, 30px, -0.03em): Net worth and other headline balances.
  Rare.
- **Headline** (600, 20px): Page titles.
- **Title** (600, 15px): Section headings such as "Needs you".
- **Body** (400, 14px): Default text.
- **Figure** (500, tabular, 14px; 22px for stat tiles): Any amount.
- **Label** (400, 12px): Table headers, meta, dense secondary text.

### Standard Component Sizes (_inherited_)

`Button`, `Text` and `Input` accept a `size` prop: `small` | `medium` | `large` | `extra-large` (the `ComponentSize` vocabulary in `packages/component-library/src/tokens.ts`). Omitting the prop renders exactly as before — fully backward compatible. Sizes are responsive: they step up one notch on mobile/narrow for readability and touch targets, and collapse to the compact desktop scale from 512px/730px up. Breakpoint groups mirror the `useResponsive` view modes: narrow <512, small 512–729, medium 730–1099, wide ≥1100.

Text values (fontSize / lineHeight, px):

| Size        | narrow  | small   | medium  | wide    |
| ----------- | ------- | ------- | ------- | ------- |
| small       | 12 / 16 | 12 / 16 | 12 / 16 | 12 / 16 |
| medium      | 13 / 18 | 13 / 18 | 13 / 18 | 13 / 18 |
| large       | 16 / 22 | 15 / 20 | 15 / 20 | 15 / 20 |
| extra-large | 17 / 24 | 17 / 24 | 16 / 22 | 16 / 22 |

Control values for Button/Input (paddingY / paddingX / min-height, px):

| Size        | narrow       | small       | medium      | wide        |
| ----------- | ------------ | ----------- | ----------- | ----------- |
| small       | 3 / 8 / 24   | 3 / 8 / 24  | 3 / 8 / 24  | 3 / 8 / 24  |
| medium      | 5 / 10 / —   | 5 / 10 / —  | 5 / 10 / —  | 5 / 10 / —  |
| large       | 8 / 12 / 36  | 6 / 12 / 32 | 6 / 12 / 32 | 6 / 12 / 32 |
| extra-large | 10 / 14 / 40 | 8 / 12 / 36 | 8 / 12 / 36 | 8 / 12 / 36 |

`size="medium"` reproduces today's default control look exactly (5px/10px padding, 13px text, no min-height) and, on controls, inherits line-height like the default; the other sizes apply their scale line-height. `Text` always applies its size's line-height, while the omitted prop forces no line-height at all. `extra-large` narrow hits the 40px mobile touch target. The touch-target guarantee applies to touch-primary controls: at narrow, use `large` or `extra-large` for controls the user taps; `small` stays the compact 24px desktop-density choice at every breakpoint and is not meant for touch-primary controls.

### Named Rules

**The Tabular Figure Rule.** Every standalone financial figure renders with
tabular numerals (via `FinancialText` or `styles.tnum`) so
digits align in columns. A proportional-figure money column is a bug.

**The Signed Amount Rule.** Amounts in lists show an explicit `+` or `−` sign.
Use the real minus sign (U+2212), not a hyphen.

## 4. Elevation

Flat. Structure comes from 1px Line borders and the shift between Ground and
Panel, not depth. Shadows barely read on dark surfaces, so they exist only to
separate **transient** surfaces (menus, tooltips, popovers, modals) from the
page, paired with a 1px Line border.

### Named Rules

**The Transient-Only Rule.** If a surface stays on screen, it gets a border. If
it appears on interaction and disappears, it may also cast a shadow.

**The No-Glow Rule.** No colored shadows, glows, or gradients, on Bullion or
anything else.

## 5. Components

Utilitarian and quick: compact paddings, instant state feedback, built for daily
repetition. Every color routes through the semantic token layer.

### Buttons

- **Shape:** 6px radius, compact padding (5px 10px); 44px minimum height for
  touch-primary buttons on phone
- **Primary:** Bullion fill, On Bullion text. At most one per view
- **Normal:** Transparent, Chalk text, 1px Chalk Dim border
- **Bare:** Transparent; Panel-to-Line background tint on hover/press. The
  workhorse for in-table actions

### Inputs / Fields

- **Style:** Ground background, 1px Line border, 6px radius, 5px padding
- **Focus:** Border switches to Bullion

### Panels / Containers

- **Corner Style:** 6px radius on panels and tables; mobile bottom sheets use
  18px top corners and a flat bottom edge
- **Background:** Graphite on the Carbon page background
- **Border:** 1px Line. No shadow
- **Internal Padding:** 16-20px

### Navigation

- **Desktop:** A 52px top bar on Graphite: wordmark, then text tabs. The active
  tab is Chalk 600 with a 2px Bullion underline; inactive tabs are Chalk Dim.
  Sync freshness sits at the right in 12px
- **The "…" menu:** Four tabs by default (Wealth, Budget, Accounts and
  Portfolio; the owner asked for fewer on 2026-12-15, and Review became part of
  Accounts on 2026-12-18). Accounts carries the count of transactions to review
  in the needs-you color, as Schedules and Alerts carry theirs. Every other page is in "…"
  right after the last tab, as are tabs with no room on a narrow window.
  Settings moves any page either way. With one of its pages open, "…" carries
  that page's name and the Bullion underline. A count on a page inside (overdue
  and found payments, unread alerts) is on its row, and the sum is on "…"
- **App search:** "Search ⌘K" in the top bar, left of the budget name (icon only
  under 1100px), and a button at the top of the phone's More page. The window
  lists pages and accounts until something is typed, then also settings,
  categories, payees and closed accounts, best match first. A row found by
  another word for it shows that word in Chalk Dim ("Wealth net worth"). The
  last row always searches transactions. A setting it opens gets a 1px Bullion
  outline until focus moves on
- **Phone:** Bottom tab bar with four text tabs: Wealth, Budget, Accounts and
  More. The active tab carries a 2px Bullion line on its top edge. Accounts
  opens on its Transactions tab and carries the count to review; each account
  also opens from Wealth. More lists the rest in the desktop's order, and its
  tab carries the same sum
- **Find (⌘F):** A page with a search field puts the cursor there. Elsewhere,
  and on a second press, the desktop app opens a small bar at the top right:
  a field, "2 of 7", previous, next, close. The match you are on is Bullion
  (the selection); the others are Line with Chalk text
- **Privacy on a phone:** the last thing on the right of a main page's header
  (Wealth, Budget, Accounts with its three tabs and an account, More,
  Portfolio, Equity, Owed to me) is an eye in the header's text color, struck through while
  privacy mode is on. It is the desktop's eye in the title bar (⇧⌘P), the same
  synced setting; never Bullion, since it is a state and not an action. Edit
  pages and sheets leave it out. Privacy mode hides money the same way on
  every width
- **Reports:** In no menu since 2026-12-15 (owner's decision), until the owner
  picks a new design
- **Mobile sheets (_inherited_):** Menus open as bottom sheets with a grab
  handle and hairline row dividers. Rows are full-width bare buttons,
  destructive rows in the error color. Dismiss by swipe down, tap outside or
  Escape; no close button

### Wide Windows

Set on 2026-12-15, after the owner found the pages bad in full screen. `Page`
takes a `width`, and that is the one place the rule lives
(`components/PageFrame.tsx`, `hooks/useWideLayout.ts`). Wealth, Budget over time,
Portfolio and the pages under it, the account pages with their review lane,
and Schedules follow it. New pages do too.

- **One frame:** title, tabs and content share the left and right edges. Above
  1440px the frame is centered; no page is pinned left beside a void. At 1440px
  and below, and on phones, nothing here applies.
- **More side by side, not longer rows:** from 1800px a page opens into more
  columns, up to 2560px. Past that the margins grow. A name and its amount stay
  within one column.
- **`columns`** opens at 1800px: Wealth puts the balance sheet beside the
  chart, with its two sides next to each other once each has 440px. "What moved
  it" has the accounts beside the waterfall. "What it's made of" has the table
  beside the chart while every month fits. Budget has up to four groups across,
  or one or two groups beside the chart. An investment account has its activity
  beside its holdings. Portfolio waits until 2300px to put every holding beside
  the chart, because its table needs the room.
- **`lists`** opens at 2300px: Schedules has what is overdue or due in a week
  beside the rest. Its rows are too full to halve before that.
- **`reading`** is one 1100px column at any width: Money owed.
- **The review lane** docks beside an account page from 1800px: 440px wide,
  560px from 2300px. At 3440px the frame still stops at 2560px and the margins
  grow, so the table keeps its width.
- **Charts** grow taller on a wide window, so a line does not go flat.
- **The Budget table** fills the window and turns width into months: 6 before
  the month chosen below 1800px, 12 below 3000px, 18 from there.
- **Not covered:** the classic budget table at `/budget/classic`, and
  Settings, Alerts and the management lists.

### Wealth (home)

Decided by the owner on 2026-12-15 from three prototypes: the **balance sheet**
is home. "What it's made of" (the stacked chart) is a tab of its own beside it, and
"What moved it" (the month's changes) is to be a view opened from here; neither is
home.

- **Header:** net worth in Display, in Chalk, with the change today,
  in the past 7 days, this month and over the chosen range beside it. No card around it.
  A change has "*" when an account was added after its first day, and a note says
  which and when: it counts them only from then. A class's change in the balance
  sheet has the same mark.
- **Chart:** one Chalk line, no fill. Dashed and Chalk Dim while an account was
  still to be added, with a dotted rule on the day each one was. The arrow keys
  step through its days, each with its change since the one before. A week (1W)
  has a dot and a label a day.
- **Balance sheet:** Assets and Liabilities side by side (see Wide Windows), each class in Chalk
  600 over its accounts in Chalk Dim, and a debt in Outflow. On phone the classes open to their
  accounts. A connected account shows its age, or its failure in Outflow; one
  kept by hand says so, and that label chooses its class. Until then a name such
  as 401k, IRA or brokerage puts it under Investments, unless it also says
  checking or savings, and an off-budget house, condo, land or rental goes
  under Property (L063). A property or other asset kept by hand has a Bare
  "Update" after its label: the Update value dialog takes the estimate and its
  day and, for property, what was paid and when, and shows the gain since in
  the money colors.
- **Changes over:** Day, Week or Month over the balance sheet sets what its
  changes cover, for the three tabs, and the device remembers it. A week is the
  seven days up to today.
- **Unknown:** a balance the app does not know reads "unknown", never zero. A
  total that leaves an account out shows the count beside the figure, the
  headline included, and a note names it. When the server cannot be read, an
  alert says what that leaves out.
- **Disagreement:** where the bank's last reading and the rows here differ,
  needs attention shows both, the reading's date, and which one counts. The
  budget's total does, once the account has a starting balance.
- **Side column:** needs attention, recent changes, this month's budget, which
  says so when nothing is budgeted yet rather than that all is within it. Only
  the first expired login is a Primary button.

**What it's made of** (`/wealth/made-of`): a Stat Strip of net worth and each
class, then one stacked bar a month: assets up from a zero line, debts down, net
worth as a Chalk line with a dot a month, dashed while an account was still to be
added. The table under it has every figure and is the key to the colors. It marks
those months "partial", and puts a * on a figure that counts today's balance
because that month's is unknown. A change in the strip that counts an account only
from the day it was added has a †, as * is taken here, and a note names it. 1W has a bar a day and 1M a bar every seven
days. Long
histories show a bar a quarter or a year, and say so. Investments in the table
opens the Portfolio, whose Accounts panel links back here.

**What moved it** (`/wealth/moved`): one day, seven days or one month, from its
first balance to its last, with arrows to the ones before it.

- **Waterfall:** a short level mark at each end, and between them one bar a
  class, Inflow up and Outflow down, joined by dashed lines. The scale covers
  only the levels reached, and the panel says it does not start at zero. The ends
  are marks, not bars, so nothing suggests a share of the whole. On phone it is
  one bar a row.
- **Not a gain:** an account first counted in the month has its own Chalk Dim
  bar and table row, and stays out of the change. A bank account linked again is
  one account throughout; where its new balance does not follow from the old
  one, the difference is "Unexplained", drawn the same way. What the old link
  is known to have changed still counts when the new one has only a reading.
- **Beside and below:** the month's five largest transactions, leaving out moves
  between accounts; a split payment counts only its parts that stayed out of
  other accounts. Then every class with the accounts that changed, start, change
  and end, on phones too. Start, changes, additions and the unexplained reach the
  end exactly.
- **Address:** an earlier month (`?month=2026-11`), or day or week
  (`?period=week&day=2026-12-16`, its last day); the latest has none.

### Accounts

Layout B, decided by the owner on 2026-12-15 (W9.1).

- **Account list:** 300px on the left of every account page from 1100px. All
  accounts, then On budget and Off budget, then each type in the balance
  sheet's order, with its total over its accounts. Types, sides and accounts
  all open. Below 1100px the accounts stay in the account navigation panel.
- **One set of figures:** types, balances and totals are Wealth's own, today's,
  in the list and in the header of the page beside it. An unknown balance says
  "unknown", and every total above it says how many it leaves out.
  An account with transactions in Review says "2 to review" in Bullion under
  its balance.
- **Filters:** a row of outlined buttons over the table: Account, Date,
  Category, Amount, "Needs category", "To review" and "Owed to me" with their
  counts, More
  filters (every other field and the saved ones), then the search. A set one
  has a Bullion border, says what it is set to and has its own ×. Counts follow
  the other filters. Filters without a button, "all" or "any", and "Clear all
  filters" are on the line below. With no match the table says so and offers
  to clear.
- **Totals line:** right-aligned under the filters: how many transactions, out,
  in. They cover everything the filters and search match, not only the rows
  loaded, and come from the database. Transfers between the owner's own
  accounts, starting balances and value changes are in neither out nor in; each
  has its own figure, shown only when there is one, so the line adds up to the
  change in balance. Out is Outflow and in is Inflow; the others are Chalk. A split is one transaction and counts
  by its parts.
- **Market value:** the owner asked on 2026-12-23 that a move in the market not
  be listed as a transaction; the strip is our proposal. No list of transactions, search, count or Wealth's lists of
  changes has one. An investment account's page and the Investments view have a
  strip above the filters instead: the last three months' changes and the whole
  change, in Inflow or Outflow, then "Open in Portfolio". "See each month" lists
  the rows behind it as a filter, to correct or delete one. Balances, running
  balances and net worth count them as before.
- **Table:** 44px rows on the panel under a heading for each day, which stands
  on the page color: "Today, Tue Dec 15" and what the day moved, out in Outflow
  and in in Inflow, over the amounts. The day's figures cover everything the filters match and
  leave out transfers. There is no row of column names, except over the form
  for a new transaction. Sorting by anything but the date puts the date in the
  row instead of the headings.
- **Row:** payee in Chalk with its note beside it, category, account, one signed
  amount, then the state: a filled dot is cleared, a hollow one is not, a lock is
  reconciled. Money out is Outflow and money in is Inflow; transfers, starting
  balances and value changes are Chalk. Words say what is open: "? needs
  category" in Bullion, "Food ? check" for a category that is only suggested,
  with a Normal small "Accept" after it on every account's table,
  "Split in 2", "pending". Date, group and running balance
  are columns that can be turned on.
- **Amount:** "out" or "in" beside the amount being edited swaps its direction.
- **Expected:** the scheduled payments are one dashed line at the top with how
  many, what is missed or due, and their total. Show opens them, each with the
  day it is expected; they can be posted or skipped from there.
- **Review lane ("Needs you"):** decided by the owner on 2026-12-18 (direction
  B; the comparison is in the agent ledger entry of that day). Review is no
  page of its own: its queue, Transfers, Refunds and repayments, Held back by
  bank sync and Categorized for you sit in a lane on the right of every account
  page, docked from 1800px (Wide Windows). On one account's page it lists that
  account's transactions; on All accounts, a type or budget view, every
  account's. Its title is "Needs you" (Title), with the count and the account
  under it, and its own primary "Categorize all". Rows are the queue's two-line
  rows at desktop sizes. Below 1800px the lane is a drawer over the right of
  the account page, under the title bar, opened by Bare "Needs you 9" in the
  header (the count in Bullion) and closed by Close or Escape: a transient
  surface, border and shadow. `/review`, "See them" and the Needs attention
  link open it. Every account's table also takes a suggestion in place: a
  small Normal "Accept" after "Food ? check" in the row.
- **One transaction, not two:** a transaction waiting in the lane is also a row
  in the table. The pair shares one mark, the 1px inset Bullion ring of the
  keyboard cursor: the lane's cursor rings its row in the table and scrolls the
  table to it (rows not yet loaded are left to the lane); a press on a card
  does the same; the pointer on a waiting row in the table rings its card and
  brings it into view in the lane, and the pointer on a card rings its row.
  Nothing else marks the pair, so the ring keeps one meaning: this one.
- **Phone:** three tabs under the header, Accounts, Transactions and "To
  review" with its count in Bullion, over the app's tab bar. To review is the
  lane at full width, with touch sizes. Accounts is the list at full width: types as headings with their
  totals, 52px rows, "2 to review" beside the balance, and dates only when
  something is wrong. Transactions is the rest in one column: the name and
  balance (a tap on the name opens the account's menu), the search, the filter
  buttons in one row that scrolls sideways, the totals on the left, then the
  days. These stay put and the list scrolls under them. A row is 60px with two
  lines: payee and amount, then category, account, "pending", note and the state
  mark. A selected row has a Bullion bar on its left edge. Buttons are 44px high.
- **Selection bar:** floats over the foot of the table while rows are selected:
  how many, Category, Edit, More, Select all, Clear. Expected rows get Post and
  Skip instead.
- **"…" menu:** sorting, columns, balance chart, reconciled rows, export, and
  group, close or reopen for one account.
- **Second line:** the age of a connected account's reading or its problem in
  Outflow, "by hand" for one kept by hand.
- **Account groups** are subheadings within a type, after the accounts in none.
  An account moves by dragging, within its type, and a type by dragging its
  heading. The phone shows the types in the same order. A type can hold accounts on
  and off the budget; each side keeps an order of its own.
- **Closed accounts** fold away at the end. One that still holds money is
  listed in its type, marked closed, because the total counts it.

### Budget: The Month As a Line

The owner's pick of 2026-12-17, of three directions: `/budget` opens on whether
this month is fine. No pie or donut. The editable table stays its own tab, as
before: the owner was asked and chose only the direction.

- **The answer:** a sentence in the Display size, 24px on a phone: "On track",
  "Tight", "Over by", or only what is left when there is no usual month to judge
  by. Chalk, or Outflow when over. Never Bullion. Under it, what it rests on.
- **The line:** spending adds up through the month. Solid is spent, dotted adds
  the bills to come, each a hollow dot on its day, dashed is the budget, and the
  thin dim line is a usual month (the three finished ones before). Every line is
  named at its end with its figure, below the chart on a phone. No series colors.
- **A dot** is Outflow when overdue and Bullion when due today, as on Schedules.
  What is overdue sits on today, the soonest it can be paid.
- **Still due:** the bills in date order beside the line, after it on a phone.
  A month that is over has none. A bill with no amount is listed, and the
  sentence says it is not counted.
- **What counts as a bill** is money that leaves the budget's accounts. Paying a
  card in the budget does not: its purchases counted already.
- **On a phone** the answer comes before the buttons.
- **Not built:** twelve months in place of seven. Each category's own history
  is the Budget table (below). Plan: `plans/budget-month-line.md`.

### Budget: Where It Went

Under the line, beside the months. It took the place of the group panels and the
"by group" table on 2026-12-17.

- **A row a group**, the most spent first: its share of spending, a bar, spent,
  budgeted, left. The bars of the groups share one scale, and so do those of a
  group's categories. On a phone the bar has a line of its own.
- **The bar:** solid is spent, hollow is scheduled and not paid yet, the tick is
  the budget. A key says so. The figures are beside it.
- **Left** is the table's figure, carried-over money included. Where a bill is due, a
  small line under it says what stays "after bills", in Outflow below zero.
- **Opening a group** shows its categories, with the figures that can be changed,
  and its months. Open at first: the largest (two on a wide window, none on a
  phone) and any with overspending. A closed one says how many are overspent.
- **A bill's category** comes from its schedule's rule, or else its last payment.
  With neither it says "no category yet", is in no group, and the total of those
  is named under the list.
- **Hidden groups** have a row of their own, so the rows add up to the total.
- **Outside the month** (L064): a group kept outside it is not a row of its
  own, and a sorted payment leaves its category's figures. Both are in one
  row, "Outside the month", which opens One-offs This Year. The header's
  spent and budget, Month by month, the month line, a usual month and budget
  alerts leave them out the same way, and Cover never offers a category
  outside the month.

### Suggested Budget

`/budget/suggest` (`components/budget/suggest/`), opened from "Fill the month".

- **The answer first:** "A usual month costs you about X", then what it rests on,
  what the budget comes to, and what that leaves of the usual income. With too
  little history the sentence says that instead.
- **Months:** one column each in `chartSeries1`. A month not covered from its
  first day is hatched, the running one a dashed outline. What was left out, or
  spread over months, stands hollow on top. A dashed line is the budget.
- **What this is based on** lists what was left out and what is missing. Only
  what the person can act on is in the warning color, with its link.
- **Rows:** a tick, the category with its reason in one line, and the amount as a
  field. Ticks are in the text color here, so the one gold thing is the button
  that applies. Typing an amount ticks its row. A category that has a budget
  starts unticked and says what it has.
- **A category's details** stand beside the list, or under the row on a phone:
  what a usual month is in a sentence, its months over a quiet band for the usual
  range, then each month that was out of line with the purchases behind it and
  "Leave it out / Count it", remembered for the next time and undone with the
  app's undo. What setup sorted out of the month, and groups kept outside it,
  are left out here too. Beside the list, the first category with something
  out of line is open from the start.
- **The bar at the foot** stays in view with the total and "Budget N categories".
  On a phone it stands where the tabs are elsewhere.

### Budget Setup

`/budget/setup` (`components/budget/setup/`), opened from "Set up from your
spending" on the Budget page when the month has nothing budgeted. Four steps,
shown as segments under the title (numbers only on a phone): Look back, Sort,
Amounts, Set up. With under 3 full months Sort is skipped.

- **Kinds:** usual spending is solid `chartSeries1`; a yearly cost an outline
  with a dashed foot; a one-off hatched `chartSeries6`; money moved, not spent,
  a dotted outline. The same four marks are used in every step and the key.
- **Look back:** the answer first ("A usual month came to about X"), then the 12
  months as columns stacked by kind. Months outside the usual window are
  dimmer; a partial month is dashed. Under the key, "A usual month from the
  last 3 / 6 / 12 months" picks the window, 6 unless changed. Below, a strip
  of facts, with uncategorized spending linked to Review.
- **Sort:** one panel per suggested kind, side by side on a wide window. Each
  payment has its reason in one line and three choices; the suggestion is
  dashed and nothing is chosen until the person chooses. A month with many
  purchases far above the rest ("Gifts in December") stands under "Probably
  usual" with two choices; called yearly, it is spread but gets no schedule. "Take the suggestions
  for the N left" is one visible press under the panels. A side panel lists
  what goes outside the month and what becomes yearly.
- **Amounts:** one panel per group, side by side on a wide window. A row is the
  category, its reason line, a strip (the usual range as a band, each month a
  dot, left-out payments as rings, the median a tick, each on the category's
  own scale) and the amount as a field. Details stand beside the list, or under
  the row on a phone.
- **Set up:** what will be written, in three panels, and the box "Also move the
  N past one-offs into Outside the month", off by default. One gold press
  writes it all as one change. The result offers Undo and "Copy to the next
  months".
- **The bar at the foot** says the step and holds Back or Cancel and the next
  step; only "Set up budget" is gold. On a phone it stands where the tabs are,
  with 44px targets.

### One-offs This Year

`/budget/one-offs` (`components/budget/one-offs/`), L064. What is kept outside
the month: the categories of the groups outside it, and the past payments
sorted as one-offs or moved money that stayed in their own category.

- **The answer first:** "Outside the month in 2026: X", in the Display size
  (24px on a phone), Chalk. Under it, how much was spent and how much was moved
  to the person's own accounts. Moved is what was sorted so, or a transfer.
- **The year** has arrows either side, as the month does on Budget, and is in
  the address (`?year=`) for any year but this one.
- **The table:** a row a category, with its group under its name in Chalk Dim;
  a column a month and the year's total last, then a Total row. Nothing in a
  month is a dim "·". On a phone it scrolls sideways with the category held at
  the left.
- **The payments** beneath, the newest first: what it was, then the date,
  spent or moved, and its category ("Food, sorted as not usual" when it was only
  sorted), with a signed amount. Side by side on a wide window.
- **No gold:** nothing here is an action. Before setup the page says nothing is
  kept outside the month yet.
- **From "Where it went":** a row "Outside the month" under the hidden groups,
  in Chalk Dim, so the rows still add up to the total. Its name opens this page
  at its year. Its figures are not spending: no bar and no share. With no group
  outside the month and nothing sorted, the row is not there.

### Names Corrected In Place

A name the app filled in (from the bank, the standard set or a payee) can be
corrected where it stands, before or right after it is added.

- **`EditableName`** (`components/common/`): the name is the button, with a small
  pencil that is always there, since a phone has no hover. Enter or pressing
  elsewhere saves, Escape does not. A name that cannot be used says why under the
  field, which stays open.
- **In a line of text**, such as "Added Checking", a "Rename" button follows it.
- Used in Settings, Categories; for accounts just added from a bank; and in
  Found for you.

### Budget: The Year Grid

The owner's pick of 2026-12-20, of three directions (the year grid, rows with
a history, a budget check; the owner also wants the budget check, as a view of
its own). `/budget/table` shows what Over time does not: each category across
the months before the one chosen.

- **A row a category, a column a month,** grouped as the budget is, each group
  with its totals. Figures in whole units. A month over its budget has a faint
  Outflow ground, an Outflow line along its top and Outflow figures, and says
  "over budget" to assistive technology; one under half its budget is dim.
- **The month chosen** sits to the right of the months, on a ground a step
  lighter: Budgeted to change in place, Spent to open its transactions, Left
  to move or cover, as on Over time. A month's name above its column opens it.
- **How the year went:** Usual (the middle of the last 12 finished months),
  how many of them were over budget, and the last 3 months against the 3
  before. Fewer than 3 finished months: "Too new to judge".
- **What is kept outside the month** (L064) is left out of the months, as on
  Over time; a group kept outside it gets no flags.
- **Filters:** All, Over most months (at least half), Rising (15% or more),
  Mostly unused (a usual month and an average one both under 60% of this
  month's budget, so a quarterly bill is not) and Lumpy (at most 3 months over
  twice a usual one hold half the spending, and then no other flag; one or more
  large months up to the last, with none before them, are a change instead),
  each with its count.
- **On a phone:** a row a category with what is left, a strip of 12 squares
  under it (brighter the more of the budget was spent, Outflow when over),
  and its usual month, budget and months over.
- **The classic table** (Actual's grid, with notes, goals and the category
  menus) is a link away, at `/budget/classic`.

### Budget: The Check

The owner's second pick of 2026-12-20, as its own tab after Table
(`/budget/check`, `components/budget/check/`): only the budgets that do not
match how the money is spent, with what would.

- **The answer:** "N of M budgets don't match how you spend", then how many
  are fine. Categories with fewer than 3 finished months are not judged. A month
  with nothing budgeted judges none: it says "No budget for January" and offers
  "Set up from your spending" and "Fill the month", as Over time does.
- **A panel a kind,** in this order, a category under the first that fits:
  over budget most months, rising, mostly unused, lumpy (the year grid's
  flags). Rising spending its budget still covers is fine. Two panels side by
  side from 1800px.
- **A row:** name and group, a bar a month for 12 months against the budget
  (dashed; Outflow when over), budget, usual, last 3, months over, why, and
  the action.
- **What to set:** a usual month plus 10% (the last 3 months for rising; the
  largest of the usual month, the average month and, when rising, the last 3 for
  a mostly unused one, which is never raised), rounded up to 10, as budget
  setup's rule. A budget that is never spent may be savings:
  its row says so and can set 0, but "Set N suggested budgets" leaves it. "Set" changes the month chosen;
  "Set N suggested budgets" changes them all in one step, which one undo takes
  back. A normal button: the check has no gold action. A lumpy budget gets
  "Review one-offs" instead.

### Budget Over Time

Beside "Where it went", seven months of all spending.

- **Header:** the month with arrows either side, spent over budget, To budget,
  Fill the month, and one Primary button: cover the most overspent category. No
  overspending, no gold button.
- **Month by month:** one bar a month, stacked by group. Each total has a row of its
  own above the bars, so the dashed budget line never crosses a figure. A month
  over its budget says "over" ("!" on phone) in Outflow. Pressing a month opens
  it, here and in every group's chart; the arrow keys go from month to month.
- **Net refunds:** a group that got back more than it spent hangs below zero, as
  on Wealth, also inside "Everything else". A solid line then marks the month's total, so it agrees with the
  figure above it, and the chart says so.
- **A group's months** are inside its row, once open, on their own scale, which
  is stated, with the group's budget as the dashed line.
- **Acting on a figure:** a dotted underline means the figure can be changed.
  Budgeted turns into a field; what is left opens move, cover and rollover; spent
  opens its transactions. Its name for screen readers includes the amount,
  except in privacy mode.
- **Opened from an alert:** the category it is about is scrolled to and takes the
  selection tint.
- **Loading:** a month not read yet leaves the last one in place, with a line
  under its name that says which is loading. Nothing moves, and the arrows count
  from the month asked for.
- **Tracking budgets:** To budget gives way to Saved, or to Projected savings
  until the month is over, as in the table.
- **Colors:** by the budget's own order, so a group keeps its color whatever it
  spends. Past six groups, the sixth color is "Everything else".
- **This month** is drawn hollow, or dim when stacked: it is not over yet.

### Portfolio

The owner chose "holdings table first" on 2026-12-15: every holding in one table
with its full detail, under a short summary. `components/portfolio/`.

- **Summary:** no card. The value in the Display size, then day change (with the
  day it is for), unrealized gain and cash. All Chalk, with signed changes in
  the money tokens; none is Bullion, which stays net worth's. Under each, what it
  leaves out ("3 not priced yet"). A price that moved by about the size of a
  split marks the value "uncertain" and says why.
- **Why it changed:** "From the market", "You added" (or "You took out"), then
  the range tabs. The chart is a solid Chalk line for value over a dashed dim
  line for the money put in, each named under it. No area fill, no series color.
  Both cover only the days that can be compared, and the dates beside the figures
  say which: "since Dec 4", or "Dec 4 to Dec 9" while the last days are unsettled.
  A range with no value after its first day, such as YTD on January 1, says so in
  place of the chart and its key.
- **Accounts panel:** value, share, status and the day it was read. Beside the
  chart from 730px; after the holdings on a phone. It ends with the accounts net
  worth leaves out, because they are not in the budget, and what they are worth.
- **Every holding:** a real table, sortable by its headings, searched and filtered
  above, and combined, by account or by type. The names stay in place while the
  figures scroll. On a phone, two lines a holding, and one choice of the second
  figure (Day, Gain, Cost, Share) for all of them.
- **My order:** an account in the panel, a holding, and a type or account the
  table is grouped by move by a grip of six dots in the margin left of the name,
  shown under the pointer and with the keyboard on it (the arrow keys move a
  row). A Bullion line shows where it would go. Moving a holding puts the table
  in "My order", which stays the page's first sort; a heading still sorts for
  the visit. On a phone the grips show while the list is sorted by "My order".
- **An account:** the same summary (with its share of the portfolio), chart and
  table for one account. Tabs switch accounts. Beside the chart, "Does it add
  up?" sets what is held against the broker's own total, in
  `theme.numberPositive` when it does and `theme.warningText` when not, and "How
  fresh is it?" dates each part. Then recent activity. On a phone the two panels
  come after the chart.
- **A holding:** its figures at every account together, its value over time
  against what those shares cost (dashed), where it is held, its tax lots, then
  its buys, sells and dividends with their account. With under ten days read, the
  line has dots and a note says since when. On a phone a holding's whole line in
  the list opens its page.
- **Look up:** a field under the page title ("Look up any stock, ETF or fund
  by ticker or name"), at most 480px wide. Results list under it, one row
  each: the ticker in 600, the name, then kind and exchange in Chalk Dim; a
  held one carries "Held" on a 1px Line chip, never Bullion. App search's last
  row opens it with the words filled in.
- **A security:** any ticker, held or not, under the portfolio: its kind and
  exchange in Chalk Dim, the price in 30px figures with the day change beside
  it, "You hold this" with an underlined link to the holding (the holding's
  page stays the main one), then the price chart and the year's figures as a
  list of name and value.
- **Price ranges:** a stock or ETF adds 1D and 5D before 1M. The sessions sit
  end to end, a 1px Line where one ends; hours are the viewer's own, with the
  New York session hours said under the chart. A fund has neither, and says
  why.
- **Watchlists** (`/portfolio/watchlists`, a link beside the look-up field):
  the lists as tabs, then the look-up field to add a ticker, then a table:
  ticker (with its kind in Chalk Dim), price, day change, the target ("Falls
  to 40.00"), the distance to it ("−8.4% to go", or "Reached" in 600, never
  Bullion), "Held" as an underlined link to the holding, and the note cut to
  one line. Headings sort, as the holdings table's do. "Edit" opens the note
  and the target under the row. On a phone, two lines a ticker (price and day
  change; target, held and note) and a sort list.
- **The star** on a security's page: "Watch" on a 1px Line button with an
  outline star, or the list's name with a filled Chalk star when it is on
  one. It opens the lists to tick, and a new one.
- **Orders** (`/portfolio/orders`, a link beside Watchlists): the trade log.
  Open, Done and All as tabs, "Plan an order" on a 1px Line button, then a
  table: when it was placed, ticker, side, how much, the order ("Limit
  41.50", "Stop 240.00 · limit 238.50"), what it is good for, account,
  status, the broker's order number and the rationale cut to one line.
  "likely expired" follows the status in Chalk Dim at 600, never a warning
  color. On a phone, two lines an order. The form is one panel with a 1px
  Line border above the table: account and ticker, then each choice as
  option tabs, the prices the order type needs, and Bullion only on "Log the
  order". It says Big Money never places an order.
- **Plan order** on a security's page, beside the star, on a 1px Line
  button; as a small dim action on a watchlist row and in its editor. A
  security's page lists its own orders under the chart, without the ticker
  or the order number.
- **The value chart's 1D:** the latest session as one solid line, with no "what
  you put in" line, its change and percent since the close before above it. The
  note under it counts the holdings that stay at their last value.
- **Names that open a page** are underlined, in the color of the text around them.
- **Not known:** "unknown", dim; "not yet" for a price that is a day behind.
  Never 0.00. A sum that leaves something out carries `*` and a note under the
  table says what. Cash has no price, cost or gain: "—".
- **Days apart:** day change is for one day. A coin priced after it keeps its own
  change on its row, and the total counts it as "priced later".
- **Privacy mode** blurs money, quantities and differences here, on phones too.

### Equity

Private-company stock entered by hand (L061), under Accounts as "Equity".
`components/equity/`. It follows Portfolio's language.

- **Companies** are tabs. Under the name, the price per share with where it
  comes from and its date, and "Change estimate" (Primary "Add a price per
  share" while there is none). Forms open in place, in a Line-bordered panel.
- **Summary:** the vested value in the Display size, "Vested, in your net
  worth"; then not vested yet ("Not in your net worth"), shares vested, and
  when the last share vests. All Chalk; nothing here is Bullion.
- **Vesting chart:** one step line of vested value at today's estimate,
  solid Chalk to today and dashed dim after it, a dotted "Today" line, named
  under the chart. No area fill, no series color.
- **Grants:** a real table; a grant's name, underlined, opens its form and its
  documents under the row. Unknown values read "unknown", never 0.00.
- **Not in this budget:** a bordered line with "Add to this budget".
- Privacy mode blurs figures and shares.

### Stat Strip

A row of equal cells divided by 1px Lines, directly under the nav: label in
Label style, value in Figure 22px, one line of context below. Net worth is the
only value set in Bullion. Over a chart, a cell's label carries its series color.
With many cells, a phone or tablet gives each one a single row.

### Source Health

Each source (bank, brokerage, Venmo, PayPal) is a row: name, the accounts it
covers and how it is collected, and a 12px status at the right. Healthy is
`ok · 4m` in Inflow. A failure is `! login expired` in Outflow with the
last-success time and a Normal "Reconnect" button on the row itself. On phone, a
failing source becomes a bordered alert above the review queue.

A bank connection with accounts not in the budget names them under its row,
with "Add to budget" right after the words, not at the far edge. The button is
the view's Primary on the first connection that brings nothing to the budget
yet, and "Connect an account" is Normal meanwhile; on any other row it is
Normal. Its question ("already in this budget?") and its result replace the
line in place, in Chalk; a refused account is in Outflow with the reason.

An account the app adds by itself is announced in a notification that stays
until closed, with "Take it back" and a link to Connections. No question comes
first, and an account kept out on purpose is not named on the row again.

### Owed to Me

Money someone owes the owner back for a transaction, for their tracking only
(owner's decision, 2026-12-17, L060). Nothing is in Bullion: it waits on another
person, not on the owner.

- **Marking:** right-click a transaction on desktop, "Owed to me…"; on a phone,
  the "Owed to me" field on the transaction's page. A dialog asks who, how much
  ("All" or "Half" fill it), and how they pay back (Venmo to start). Once
  marked it also has "Paid back so far" and a "Not owed" button.
- **On the row:** in Chalk Dim words beside "pending", like it: "Sam owes
  30.00", then "Sam paid back".
- **`/owed`** (`components/money-owed/`), in "…" and app search, one `reading`
  column: "Still owed to you" and the total, then a panel per person with what
  they owe on its heading and a row per transaction (date, payee, account,
  "their share of 60.00" or "10.00 of 30.00 paid back via Venmo", what is left,
  Normal "Paid back", Bare "Edit"). What was paid back is folded under
  "Paid back (n)". On a phone each row is two lines with the buttons under them.

### Signature Component: The Review Lane

The core surface of the app: the queue in the "Needs you" lane beside each
account page (Accounts, Review lane). Rows on 1px Line rules: date in Chalk Dim,
payee in Chalk, category in Chalk Dim, amount right-aligned and colored
by the money tokens. A row that needs a decision shows its prompt in Bullion
(for example `? needs category`). The queue header carries the count and the
view's single primary button.

As built: the keyboard cursor is a 1px inset Bullion ring on the row (it never
shifts text); selected rows take the selection tint. A suggestion shows its
category in Chalk with its source in Label Chalk Dim and Normal "Accept" and
Bare "Dismiss" buttons, so Bullion stays on the rows still needing a choice.
One from a model says "suggested by AI", and one from a rule "matches your
rule", in the same style: no icon, color or
badge of its own. A row with no suggestion has a Normal "Categorize" button
beside its prompt, and the header's primary button is "Categorize all"; while
either works, its label is "Categorizing…". When AI has stopped, one Chalk Dim line above the list says why.
A row that Categorize leaves uncategorized says why in one line under its payee,
until the next action.
What was categorized without the person seeing it is its own list above the
queue, "Categorized for you", folded to its count, a run at a time. Its rows
use the queue's grammar: the category is a Bare button that changes it, its
reason follows in Label Chalk Dim in the queue's words, then a Normal "Looks
right" and a Bare "Undo"; each run has Bare "All N look right" and "Undo all N".
Nothing in it is Bullion except the keyboard cursor, since the queue holds what
waits for the person. Its own key legend sits under it on desktop.
**Not like the others** lists new payments that budget setup would have asked
about (L064): a large one ("Looks like a one-off") or money moved to an account
off budget ("Money moved"), in Bullion, with the reason in Label Chalk Dim. A
Normal "Move outside the month", then Bare "Usual", "Every year" and "Dismiss".
Nothing is applied unpressed; each press says what it did with an Undo. With no
such payment there is no list.
A split opens inline under its row, not in a modal, and so does "Pays
back…", the purchase picker on money in. Transfers and Refunds and
repayments sit above the queue as their own lists, in the same row
grammar: the prompt in Bullion only when the row waits for the person. On desktop the key legend
sits under the queue, keys in the code font on 1px Line chips. Its `z`, like
Cmd+Z anywhere, is the app's own undo: the lane has no Undo button, and what
it did is undone and redone with everything else (UNDO.md). On phone each row is
two lines plus its decision, checkboxes have 40px targets, and the selection
bar floats above the tab bar (a transient surface: border plus shadow).

## 6. Do's and Don'ts

### Do:

- **Do** route every color through `theme.*` semantic tokens so Normal and Late
  both work. Check both.
- **Do** set every standalone financial figure in the figure font with tabular
  numerals, with an explicit sign in lists.
- **Do** keep Bullion scarce: primary action, selection, and needs-you only.
- **Do** show where data came from and how fresh it is.
- **Do** reuse the existing component library (`@actual-app/components`) before
  writing new UI.
- **Do** respect the breakpoints: 512px (small), 730px (medium), 1100px (wide),
  and the two in Wide Windows;
  touch-primary targets on phone are at least 40px tall.

### Don't:

- **Don't** carry over Actual Purple, the navy sidebar, or light-first layouts
  into redesigned screens.
- **Don't** use gradients, glassmorphism, glows, or neon. Bullion is flat.
- **Don't** use Bullion or Inflow green interchangeably; gold is "act", green is
  "money in".
- **Don't** hardcode hex values or raw `--palette-*` colors in components.
- **Don't** rely on color alone for money in versus out.
- **Don't** use monospace for money, prose, labels, or decoration.
- **Don't** put shadows on persistent surfaces.
- **Don't** use `border-left`/`border-right` thicker than 1px as a colored
  accent stripe.
- **Don't** animate layout properties; transitions are for color and opacity.
