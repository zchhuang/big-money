# 2026-12-16 — Renamed and merged payees last (claude/payee-names-last)

- **Workstream:** W3, merchant cleanup; the first part of aliases by hand.
- **Why:** an import finds a payee by name. After a rename or a merge on the
  Payees page the bank's old name matched nothing, so the next import made the
  old payee again.
- **Change:** both now add the bank's name to the payee's rename rule (L045).
  The dialog shown after editing a transaction's payee still asks
  with its own checkbox. Rule counts on the Payees page refresh after a rename.
- **Not changed:** payees renamed before this have no rule. If the old name came
  back, merging it once now settles it.
- **Remaining:** one alias for every store number, search by the bank's name,
  account names on Portfolio and in alerts, suggested names.
- **Checks:** `server/payees/app.test.ts` imports through the real import path;
  the rest are in the PR.
