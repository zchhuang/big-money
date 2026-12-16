import type { ReactNode } from 'react';

import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';

import { settingGroupFocusStyle } from './settingFocusStyle';
import { settingElementId } from './settingsAnchors';
import type { SettingsAnchor } from './settingsAnchors';

type SettingsGroupProps = {
  /** Lets a link open this group. */
  anchor?: SettingsAnchor;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
};

export function SettingsGroup({
  anchor,
  title,
  description,
  children,
}: SettingsGroupProps) {
  return (
    <View
      id={anchor && settingElementId(anchor)}
      tabIndex={anchor && -1}
      style={{
        flexShrink: 0,
        gap: spacing.sm,
        ...settingGroupFocusStyle,
      }}
    >
      <View style={{ gap: spacing.xxs }}>
        <h2 style={{ ...styles.mediumText, fontWeight: 600, margin: 0 }}>
          {title}
        </h2>
        {description && (
          <Text
            style={{
              ...styles.smallText,
              lineHeight: 1.5,
              color: theme.settingsCardTextSubdued,
            }}
          >
            {description}
          </Text>
        )}
      </View>
      <View
        style={{
          color: theme.settingsCardText,
          backgroundColor: theme.settingsCardBackground,
          border: `1px solid ${theme.settingsCardBorder}`,
          borderRadius: 6,
          '&& > * + *': {
            borderTop: `1px solid ${theme.settingsCardBorder}`,
          },
        }}
      >
        {children}
      </View>
    </View>
  );
}
