# Rebrand Explorations (November 2026)

Source files for the design canvas used to pick the Big Money visual direction.
They are an archive of the exploration, not application code. The decided
system lives in [DESIGN.md](../../DESIGN.md).

Live canvas (private to its owner): https://claude.ai/artifact/HbXphRPZ9MHRNHT6iejigu

## Outcome

- **Chosen:** direction B, "Night Shift", with the "Bullion" palette. Dark by
  default, with a warmer, dimmer "Late" mode for evenings.
- **Not chosen:** A "Greenback", C "Headline", D "Pocket", and the other seven
  Night Shift palettes. They stay here for reference only.

## Files

Each `.dc.html` file is one artboard; `canvas.json` is the canvas layout. The
artboards load a `support.js` runtime that only exists on the canvas host, so
they do not render when opened directly from disk. Read them as markup, or open
the live canvas.

| File                                                                 | Board                                         |
| -------------------------------------------------------------------- | --------------------------------------------- |
| `NightShift.dc.html`                                                 | Chosen direction, desktop overview (Bullion)  |
| `MobileNightShift.dc.html`                                           | Chosen direction, phone home screen           |
| `BullionLate.dc.html`                                                | Bullion Normal and Late modes with all tokens |
| `Wordmarks.dc.html`                                                  | Eight wordmarks; 3, cursor monogram, chosen   |
| `NightShiftColors.dc.html`                                           | Eight Night Shift palettes that were compared |
| `Main.dc.html`, `MobileGreenback.dc.html`, `GreenbackColors.dc.html` | Direction A, Greenback (not chosen)           |
| `Headline.dc.html`, `MobileHeadline.dc.html`                         | Direction C, Headline (not chosen)            |
| `Pocket.dc.html`, `MobilePocket.dc.html`                             | Direction D, Pocket (not chosen)              |

All figures, payees, and account names in the mockups are invented demo data.
