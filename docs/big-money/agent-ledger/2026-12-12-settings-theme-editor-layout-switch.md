# 2026-12-12 — settings:74 waits for the phone layout (`claude/settings-test-waits-for-phone-layout`)

- **Workstream/branch:** e2e stability;
  `claude/settings-test-waits-for-phone-layout`, from main 65f2ac6af.
- **Problem:** `e2e/settings.test.ts:74` ("keeps the global CSS override
  readable after switching themes") timed out on GitHub CI: #78, and #97
  (921aa77cc, Functional and Visual regression shard 3/3, both attempts).
- **Trace (#97, shard 3, retry):** the viewport went to 375 at 8.50 s;
  the test then opened the theme editor from the override indicator (8.69 s),
  filled it (8.74 s), and the "Apply" click never found its button: the
  editor was gone by 8.77 s, 270 ms after the resize. A sync had finished at
  8.48 s, which made a prefs reload look like the cause; it is not.
- **Cause:** `useResponsive` debounces the window width by 250 ms, and
  `Settings` (`components/settings/index.tsx`) renders its `<Outlet />` bare
  at narrow width but inside `<Page>` at desktop width. When the debounced
  width crosses the 512 px breakpoint the routed section moves in the tree and
  remounts, so `ThemeSettings` loses its open editor. The phone tab bar the
  test waits for appears before that, so on a fast runner the test opened the
  editor inside the 250 ms window.
- **Change (test only):** after resizing to 375 the test waits until the
  desktop settings menu (`navigation` "Settings", rendered only in the
  desktop tree) is gone before it touches the theme controls. Before that
  resize it asserts the menu is visible at desktop width, so the absence
  check cannot pass because of a wrong name (review fix).
- **Checks:** a throwaway probe (not committed) resizes from 1024 to 375 and
  opens the theme editor at once: on main the editor was gone 600 ms later in
  10/10 runs; with the same wait added, 10/10 passed. `settings.test.ts`
  with the change, `--repeat-each=10`: 40 passed. After the review fix, the
  test alone `--repeat-each=10`: 10 passed; with the menu's name changed to a
  wrong one it fails at the new visibility check. The original test had not
  failed locally (3/3 passed), so local runs of it prove little alone.
- **Remaining, an app behaviour, not changed here:** crossing 512 px
  (rotating a phone to landscape, resizing a window) remounts the open
  settings section, closing the theme editor and dropping CSS typed but not
  applied. Fixing it means keeping the settings tree the same shape at both
  widths, which touches the layout and the screenshots.
