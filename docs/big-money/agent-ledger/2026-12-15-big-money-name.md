# 2026-12-15 — Big Money again, set in Figtree (claude/big-money-name)

- **Task:** the owner asked for the name Big Money back and picked Figtree.
- **Changes:** every name a person sees is Big Money: wordmark, page title,
  manifest, sign-in, desktop and mobile display names, docs, artifact names.
  Figtree replaces IBM Plex for text, figures and the wordmark; it is served
  with the app, with its OFL licence at `/licenses/Figtree-OFL.txt`.
- **Decisions:** the app ids, the `know-thy-wealth` executable and the desktop
  data folder keep the old name so an update finds its data. `pinUserDataDir`
  sets the folder, and a test holds it (ledger L006). Money uses tabular
  figures, never monospace; `--font-family-code` is for code and keys.
- **Icons:** unchanged, still the open K, on purpose. Three options are with
  the owner; the phone budget header shows the icon and will follow the pick.
- **Checks:** typecheck and lint; web, and desktop-electron tests; the docker
  visual run, with every changed snapshot regenerated. All ten digits measure
  the same width at weights 400, 600 and 700. An Electron run resolved the old
  data folder under the new name.
- **Limits:** Figtree covers Latin only; other scripts use the system font.
  Packaged desktop and mobile builds were not installed.
