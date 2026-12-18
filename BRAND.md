# Big Money Identity

- Product name: **Big Money**.
- Product line: **Your money, in view.**
- Repository and support: <https://github.com/zchhuang/big-money>.
- App mark: still the open K of an earlier name, until the owner picks a new
  one. Use the authored SVG source for generated app icons.
- Implemented icon palette: carbon `#0e1014` with bullion `#f2b84b`.
  The in-app mark inherits the current text/accent color.
- Wordmark: **Big Money** in Figtree 700. No monogram, no `$` prefix.

Use Big Money in application titles, onboarding, settings, errors, install
metadata, native display names, release notifications, and new project docs.
Describe planned features as planned; the brand is not evidence of availability.

Actual Budget attribution belongs in credits, license notices, and explanations
of compatible upstream file formats. Preserve the MIT license and original
copyright notices. Historical upstream documentation and release history remain
reference material, not Big Money marketing.

## Compatibility

The `@actual-app/*` workspace packages, `window.Actual` desktop bridge,
`X-Actual-*` network headers, `ACTUAL_*` configuration variables, SQLite schemas,
and existing budget paths retain their identifiers. Renaming those requires a
separate compatibility/migration change. Mobile bundle identifiers also remain
stable so existing installed mobile data is not silently orphaned.

The name went from Actual to Know Thy Wealth and, on 2026-12-15, to Big Money.
Only what people read changed. The desktop app ID `com.knowthywealth.desktop`,
the Linux executable `know-thy-wealth`, the Windows store identity and the data
folder `Know Thy Wealth` keep the earlier name, so an update finds its data.
Existing budget folders retain their old names and can be
selected explicitly. Native store signing/publisher identities must be provided
by Big Money's distributor; do not ship Actual's publisher certificate identity.

The app fetches this fork's release and news endpoints. New releases/news should
be published for Big Money, independent of upstream Actual releases.

## Assets

`packages/component-library/src/icons/logo/logo.svg` is the in-app source;
`design/app-icon/icon.svg` is the installed-app icon source (DESIGN.md, App
icon). Run `yarn generate:brand-assets` (`bin/generate-brand-assets.mjs`) to
regenerate `brand-icon.svg` and every web, desktop, Windows Store and mobile
icon and splash file from it.
Regenerate the React logo through the component library's SVG generator rather
than editing generated icon components by hand.

## Design Target

The 2026-11-14 Night Shift/Bullion direction in `DESIGN.md` supersedes the
forest/mint styling. Normal and Late modes, Figtree typography,
flat bordered surfaces, and the Big Money wordmark are implemented.
Late is selected manually in Settings. The oversized-dollar app icon uses the same carbon/bullion
identity across web and native assets. Custom themes and user-defined data
colors remain supported. Planned Review Queue and Source Health workflows
remain separate roadmap work; the product name remains Big Money.
