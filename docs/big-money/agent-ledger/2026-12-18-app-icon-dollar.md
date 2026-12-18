# 2026-12-18 — App icon: the oversized dollar (claude/elegant-almeida-baf8d5)

- **Task:** replace the last rebrand leftover, the open "K" app icon, with one
  that reflects the name Big Money (W7 visual identity follow-up). Branch
  `claude/elegant-almeida-baf8d5`.
- **Candidates:** six were drawn and compared at 16, 180 and 1024 px on dark
  and light wallpapers: the coin too big to fit (earlier option C, which was
  recommended), gold bars (earlier option A), a coin stack running off the top,
  one oversized ingot, the oversized dollar, and a column breaking out of the
  tile. The earlier night coin (option B) was dropped as being about the theme
  rather than the name, and a coin with a "B" was dropped as reading like a
  crypto coin. The owner chose **the oversized dollar**.
- **Changes:**
  - `design/app-icon/icon.svg`: the master, a full-bleed 1024 square with the
    Figtree 800 `$` outline as a path (Bullion on Carbon), cropped top and
    bottom by the tile.
  - `bin/generate-brand-assets.mjs` (run with `yarn generate:brand-assets`,
    a new root script) now renders every icon file from the master with
    `sharp` (and `iconutil` for `.icns`), applying each platform's shape. It
    replaces the earlier version of the same script, which scaled
    `brand-icon.svg` to every size and did not cover the Windows Store tiles.
    BRAND.md points at the new source.
  - Regenerated, same names and pixel sizes as before: web favicons,
    `favicon.ico` (now 16/32/48/256), `apple-touch-icon.png`, PWA and maskable
    icons, `mstile`, `brand-icon.svg`; Electron `icon.png` and `icon.icns`
    (macOS tile grid with a shadow, previously a full-bleed square); all
    Windows Store tiles in `packages/desktop-electron/appx/` (these still
    showed Actual's purple icon); iOS AppIcon (now opaque, as Apple requires)
    and splash; Android launchers, round launchers, adaptive foregrounds and
    splash screens.
  - `DESIGN.md`: the status note about the K is gone; an **App icon** paragraph
    sits under the wordmark in Typography.
  - Not changed: `packages/docs/static/img/favicon.*`, since the docs site is
    still Actual Budget's own documentation.
- **Checks:** every regenerated PNG kept its original pixel size (compared
  against `HEAD`); the `.icns` and `.ico` were unpacked and inspected;
  before/after sheets are in `docs/pr-evidence/app-icon/`.
- **Remaining:** the in-app logo
  (`packages/component-library/src/icons/logo/logo.svg`, shown in modals, the
  phone budget page and the sidebar header) is still the K; it is in-app UI,
  not the app icon, and was left for a separate change. The Mac and iPhone builds are started by hand
  (`mac-builds.yml`); `DESIGN.json` was not regenerated.
