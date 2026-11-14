# Night Shift implementation review

Reviewed on 2026-11-14 on `codex/big-money-rebrand`, following design commit
`11476b744`. This is evidence for the restyle, not completion of planned W7 workflows.

## Rendered coverage

Successive production builds were inspected with synthetic demo data on desktop,
768px tablet, 390px phone, and 320px phone layouts. Normal and Late modes were
checked; Late is selected manually in Settings → General → Themes.

- Budget: envelope and tracking, month navigation, category rows, overspending.
- Accounts and transactions: account list, account drawer, ledger, transaction editor.
- Reports: dashboard, Net Worth, Cash Flow, Age of Money, Spending, Summary,
  Calendar, Custom, Crossover, Budget Analysis, Balance Forecast, Monte Carlo,
  Formula, and Sankey, including mobile options and scrolling.
- Management: schedules and editor, payees, tags and creation, rules, bank sync,
  settings (General, Advanced, Experimental), and notifications.
- Setup: bootstrap, welcome, server selection, import, empty accounts, and files.
- Administration: User Directory and User Access rendered from their real
  components with synthetic users and stubbed transport; desktop, 390px and 320px.

## Final corrections verified

The final rebuilt app resolves the independent review's seven interface findings:
month headers and long report titles fit, phone report controls have 44px targets,
payee rule actions are neutral, the selected account marker is 1px, and admin
pages stack their search areas, preserve directory column widths in a bounded
scroller, and name user access checkboxes with 44px tap targets. Owner access
remains disabled. Escape closes the account drawer and returns focus to its trigger.

The user approved the documentation refresh on 2026-11-14.
[DESIGN.md](../../DESIGN.md) now records the implemented system, manual Late-mode
selection, and the 44px phone touch floor, while identifying planned workflows.
The generated [.impeccable/design.json](../../.impeccable/design.json) adds
component specimens and metadata; BRAND.md records the implemented identity.
The independent reviewer's final verdict was `ship`: documentation finding 4 is
resolved, and the seven previously reviewed interface findings remain resolved.
This verdict covers those eight findings within the rendered scope above.

## Representative captures

![Normal budget on a 390px phone](budget-normal-mobile.png)

![Late budget on a 390px phone](budget-late-mobile.png)

![Late reports on desktop](reports-late-desktop.png)

![User Access at 320px with synthetic users](admin-access-mobile.png)

## Checks and limits

- Full typecheck and browser/server production builds passed. The browser build
  used `build:browser --skip-translations`; translation generation also passed.
- Web: 119 test files, 1,391 tests passed, one skipped. Components: 29 tests passed.
- Scoped lint completed with no errors; repository React/accessibility warnings
  remain. Formatting and whitespace checks passed.
- Source metadata is embedded in the raster assets and these review captures;
  decoded pixels and dimensions were verified unchanged after the metadata audit.
- Real bank/provider authentication, authenticated multi-user administration,
  native installers, and Docker visual regression snapshots were not tested.
- Custom category/tag/chart colors are retained as data choices. Review Queue,
  Source Health, and broader financial workstreams remain planned.
