# App Links

`bigmoney://` links open the Mac app at a page. Use them from Raycast
(Quicklinks), Alfred, Apple Shortcuts ("Open URLs"), or a terminal:

```bash
open "bigmoney://budget"
```

| Link                                 | Opens                                                   |
| ------------------------------------ | ------------------------------------------------------- |
| `bigmoney://wealth`                  | Wealth                                                  |
| `bigmoney://budget`                  | Budget                                                  |
| `bigmoney://accounts`                | All accounts                                            |
| `bigmoney://accounts/<account ID>`   | One account; the ID is in its address in the app        |
| `bigmoney://portfolio`               | Portfolio                                               |
| `bigmoney://review`                  | The review lane on Accounts; To review on a phone       |
| `bigmoney://schedules`               | Schedules                                               |
| `bigmoney://alerts`                  | Alerts                                                  |
| `bigmoney://payees`, `tags`, `rules` | That page                                               |
| `bigmoney://connections`             | Connections                                             |
| `bigmoney://settings`                | Settings                                                |
| `bigmoney://settings/<setting>`      | Settings, scrolled to one setting (names below)         |
| `bigmoney://search?q=<words>`        | App search with the words typed in; `q` can be left out |

In Raycast, a Quicklink to `bigmoney://search?q={Query}` searches the app from
anywhere.

Settings: `general`, `categories`, `advanced`, `experimental`, and the names in
[settingsAnchors.ts](../../packages/desktop-client/src/components/settings/settingsAnchors.ts),
such as `server-backups`, `phone-notifications` and `themes`.

## Rules

- **A link only shows something.** Any program or web page can call one, so a
  link never changes data, and a name that is not in the table is ignored (the
  app comes forward and stays where it is). Keep it so when adding one.
- **A link can start the app.** The main process keeps the last link until the
  app takes it, which it does once a budget is open. Someone signed out lands
  on the page after signing in.
- **Hidden pages have no link:** Reports has none while it is in no menu.
- **Mac only.** The scheme is registered by the packaged app
  (`build.mac.protocols` in `packages/desktop-electron/package.json`), so a
  development run does not receive links from macOS.

Code: `packages/desktop-electron/app-links.ts` holds the link, and
`packages/desktop-client/src/components/appSearch/appLinks.ts` decides what it
opens.
