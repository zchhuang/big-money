/**
 * Whether the app offers Reports anywhere: the top bar, the phone More page,
 * the menu and start page settings, the command bar, the desktop shortcut, the
 * tour and the experimental report switches.
 *
 * Hidden on 2026-12-15 (owner's decision) until a new design is picked. Set to
 * true to bring it all back; nothing was deleted, and `/reports` still opens.
 * The installed web app's shortcuts are static, so put Reports back in
 * `public/site.webmanifest` too (`reportsHidden.test.tsx` checks they agree).
 */
export const areReportsShown: boolean = false;
