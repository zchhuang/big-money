# 2026-12-18 — Accept a pasted Bark URL with invisible characters (claude/bark-url-hidden-chars)

W10 (alerts), phone delivery.

## Why

The owner pasted the push URL Bark showed into Settings → Phone notifications
and got "Paste the push URL Bark shows". The URL itself passes
`parseBarkTarget`; a zero-width character carried by the copy does not, and
`trim()` leaves it.

## Changes

- `alerts/delivery/bark.ts`: `parseBarkTarget` removes whitespace, soft
  hyphens, zero-width characters, word joiners and byte-order marks before
  reading the URL or key. Neither a URL nor a device key holds any of them.

## Checks

- New service test (four targets with invisible characters, a line break and
  a no-break space; each push reaches the right device key) failed before the
  change with `invalid-bark-target` and passes after.
- Alerts suites: 11 files, 177 passed, 2 expected fail. Typecheck and lint
  clean.
- Not exercised: a paste from the Bark app itself on an iPhone.
