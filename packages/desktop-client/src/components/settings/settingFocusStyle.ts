import { theme } from '@actual-app/components/theme';

// Inside the edge: the settings page clips what sits outside a card.
const outline = {
  outline: `1px solid ${theme.formInputBorderSelected}`,
  outlineOffset: -1,
};

/** Marks the setting a link opened, until focus moves on. */
export const settingRowFocusStyle = { ':focus': outline };

/** The same for a group: the outline is on its card, not its heading. */
export const settingGroupFocusStyle = {
  ':focus': { outline: 'none' },
  ':focus > :last-child': outline,
};
