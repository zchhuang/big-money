# 2026-12-23 — Screenshots in the README (claude/readme-screenshots)

- **Workstream:** none; the owner asked for images of the pages for the README,
  to reuse on a personal website later.

## Changes

- `docs/screenshots/`: Wealth and its two companion views, Budget and its table,
  Accounts, Portfolio, Schedules, and three pages at phone width. Desktop images
  are 2x captures with rounded, transparent corners, so they sit on a light or a
  dark page.
- `README.md`: the Wealth image at the top and an "A Look Inside" section.

## How they were made

- A local dev server with temporary data, from main at 1.11.0. The household was
  invented and written through the app's own handlers. The investments are the
  demo investor (`financial/portfolio/demo.ts`) with a local, uncommitted edit:
  its last day moved to 2026-12-22, and its unknown costs, late prices and broker
  mismatch removed. `/dev/demo` was not used: its merchants and amounts are
  random and its accounts are named after real banks.
- Nothing came from the owner's server.

## Left out

- Stock search and watchlists, which are not built, are neither shown nor named.
- The capture script is not in the repository, so new captures are made by hand.
