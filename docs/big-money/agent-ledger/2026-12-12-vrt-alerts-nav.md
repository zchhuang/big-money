# 2026-12-12 — Screenshots and release note for the Alerts navigation item (`claude/vrt-alerts-nav`)

- **Workstream/branch:** W10 follow-up to #88 (alerts inbox, M2);
  `claude/vrt-alerts-nav`, from main a2e6069df.
- **Decision (coordinator):** #88 merged without its VRT results; fix main in
  a small PR of its own before self-hosted PR 1b (#97).
- **Changes:**
  - Regenerated, in docker, the e2e screenshots that failed because #88 put
    an always-shown Alerts item in the navigation (183 images in 11 test
    files), with `--update-snapshots=changed` scoped to the failing files.
  - Added #88's missing release note (`upcoming-release-notes/alerts-inbox.md`,
    Features), which is why `check-release-notes` failed on #88.
- **Checks:** a pixel comparison of every changed image against main: 160
  differ only inside the navigation row (x 575–690, y 20–51: Alerts added,
  Settings moved right); the other 23 also have 1–90 scattered
  anti-aliasing pixels outside it (spot-checked by eye, no visible change).
  Full VRT in docker after the update, without updating: see the PR.
- **Remaining:** none for this change.
