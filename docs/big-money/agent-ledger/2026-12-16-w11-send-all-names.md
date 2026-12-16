# 2026-12-16 — Let AI be asked about every bank transaction (w11-send-all-names)

- **Task:** the owner did not want transfers to people and unrecognized
  businesses skipped, and agreed to their names going to Google. W11, on
  `claude/w11-send-all-names`.
- **Changes:** a switch in Settings > General > AI suggestions, off by default;
  `send_all_names` (migration `1798300000000`); data class `names`; task
  `categorize-names`. Rows skipped or left before are asked about again once it
  is on. Review's message for a row AI was not asked about links to Settings.
- **Decisions:** L041.
- **Checks:** in the PR.
- **Not verified:** a real Gemini answer about such names.
- **Limits:** a person's name says little about what was paid for, so many stay
  for the owner. Rows with no bank record are still never sent.
