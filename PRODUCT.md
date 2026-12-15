# Product

## Register

product

## Users

One primary user managing their own money on one local deployment, with a path
to additional independent users and selectively shared data later. They check in
daily or weekly, often in the evening, on desktop and phone: reviewing new
transactions, fixing categories, reconciling accounts, checking net worth and
holdings, and watching recurring charges. They are technical, privacy-minded,
and comfortable with dense information.

## Product Purpose

Big Money is a heavily modified fork of Actual Budget. It reuses Actual's
local-first financial engine and replaces the interface and feature set. It
exists to give one person a complete, trustworthy picture of their money in one
place: banks, credit cards, Fidelity, Venmo, and PayPal collected automatically,
reconciled without double counting, categorized with optional local AI, and
extended with portfolio and subscription tracking. Everything stays on the
user's own machine, unless they turn on a cloud AI model, which is off by
default. Success looks like trusting the numbers, clearing the review
queue in a few minutes, and seeing at a glance when a source needs attention.

Big Money is positioned like Copilot Money: the person connects their
institutions once through Plaid (bank accounts, credit cards, investments,
loans) and the app keeps them current. Plaid is the only way to connect an
account; Actual's own bank-sync providers are not offered (owner's decision,
2026-12-14). Accounts kept by hand, and bank files imported into them, remain
as a secondary way in.

See [ROADMAP.md](docs/big-money/ROADMAP.md) for workstreams and what is actually built.

## Brand Personality

A terminal you trust: dense, direct, and calm. Big Money is dark by default and
speaks plainly. Figures line up in columns and carry the screen; one gold
signal color says "act here" and nothing else competes with it. The name is a
little cheeky; the interface is not.

## Anti-references

- Stock Actual Budget: purple accent, navy sidebar, light-first. Big Money
  should not read as a reskin.
- Fintech-startup gloss: gradient heroes, glassmorphism, neon glows,
  crypto-dashboard styling. One flat gold signal is not a license for neon.
- Corporate banking portals: ornamental gold, enterprise chrome, legalese
  energy.
- Hacker cosplay: green-on-black, fake scanlines, ASCII decoration. Monospace is
  for keys and commands, not for money or mood.

## Design Principles

- **The numbers are the interface.** Financial figures are the primary content.
  They are tabular, right-aligned, and never decorated.
- **One signal.** Gold means the primary action, the current selection, or the
  thing that needs the user. If everything is gold, nothing is.
- **Say where it came from.** Every balance and transaction can show its source
  and when it was last collected. Stale or broken sources are visible, with the
  fix one step away.
- **Review beats automation.** Suggestions from rules or a local model are
  proposals. The user's explicit decisions always win and are never silently
  overwritten.
- **Easy late.** The default is comfortable in a dark room, and a Late mode
  goes warmer and dimmer without changing what any color means.
- **Local-first honesty.** No dark patterns, no upsells, no attention-grabbing.
  The app works when optional providers or local inference are unavailable.

## Accessibility & Inclusion

Target WCAG 2.1 AA in both Normal and Late modes: text contrast of at least
4.5:1 (including dim text), full keyboard navigation, and respect for
reduced-motion preferences. Never use color alone for money in versus money out:
amounts always carry a sign, and inflow and outflow colors differ in lightness
as well as hue.
