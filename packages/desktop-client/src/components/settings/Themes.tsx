import React, { useCallback, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { SvgCode } from '@actual-app/components/icons/v1';
import { Menu } from '@actual-app/components/menu';
import { Select } from '@actual-app/components/select';
import { theme as themeStyle } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import type { Theme } from '@actual-app/core/types/prefs';
import { css } from '@emotion/css';

import { useGlobalPref } from '#hooks/useGlobalPref';
import { themeOptions, useTheme } from '#style';
import {
  parseInstalledTheme,
  serializeInstalledTheme,
} from '#style/customThemes';
import type { InstalledTheme } from '#style/customThemes';

import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';
import { ThemeInstaller } from './ThemeInstaller';

const INSTALL_NEW_VALUE = '__install_new__';

// Night Shift has one theme slot: Normal, Late, or a custom theme. Late is
// chosen here and nowhere else (no system-appearance switching).
type InstallerState = { slot: 'light' } | null;

export function ThemeSettings() {
  const { t } = useTranslation();
  const [theme, switchTheme] = useTheme();
  const [showInstaller, setShowInstaller] = useState<InstallerState>(null);
  const showInstallerRef = useRef<InstallerState>(null);
  showInstallerRef.current = showInstaller;

  const [installedLightThemeJson, setInstalledLightThemeJson] = useGlobalPref(
    'installedCustomLightTheme',
  );
  // Clears a dark-slot theme left by an earlier system-appearance setup.
  const [, setInstalledDarkThemeJson] = useGlobalPref(
    'installedCustomDarkTheme',
  );
  const [customCssOverride] = useGlobalPref('customCssOverride');
  const hasCustomCssOverride = Boolean(customCssOverride?.trim());

  const installedCustomLightTheme = parseInstalledTheme(
    installedLightThemeJson,
  );

  const buildOptions = useCallback(() => {
    const options: Array<readonly [string, string] | typeof Menu.line> = [
      ...themeOptions,
    ];

    if (installedCustomLightTheme) {
      options.push([
        `custom:${installedCustomLightTheme.id}`,
        installedCustomLightTheme.name,
      ] as const);
    }
    options.push(Menu.line);
    options.push([INSTALL_NEW_VALUE, t('Custom theme')] as const);

    return options;
  }, [installedCustomLightTheme, t]);

  const getCurrentValue = useCallback(() => {
    if (installedCustomLightTheme) {
      return `custom:${installedCustomLightTheme.id}`;
    }
    return theme;
  }, [installedCustomLightTheme, theme]);

  const handleThemeChange = useCallback(
    (value: string) => {
      if (value === INSTALL_NEW_VALUE) {
        setShowInstaller({ slot: 'light' });
        return;
      }

      if (!value.startsWith('custom:')) {
        setInstalledLightThemeJson(serializeInstalledTheme(null));
        setInstalledDarkThemeJson(serializeInstalledTheme(null));
        switchTheme(value as Theme);
      }
    },
    [setInstalledLightThemeJson, setInstalledDarkThemeJson, switchTheme],
  );

  const handleInstall = useCallback(
    (newTheme: InstalledTheme) => {
      // Read via ref so a late-resolving install (dialog already closed) is
      // dropped instead of writing to a stale slot.
      if (!showInstallerRef.current) return;
      setInstalledLightThemeJson(serializeInstalledTheme(newTheme));
      // A dark-slot theme from an old system-appearance setup would otherwise
      // keep winning over the one just installed (see activeCustomTheme).
      setInstalledDarkThemeJson(serializeInstalledTheme(null));
    },
    [setInstalledLightThemeJson, setInstalledDarkThemeJson],
  );

  const handleInstallerClose = useCallback(() => {
    setShowInstaller(null);
  }, []);

  const handleEditOverride = useCallback(() => {
    setShowInstaller({ slot: 'light' });
  }, []);

  if (showInstaller) {
    return (
      <SettingsGroup
        title={t('Themes')}
        description={
          <Trans>
            <span>Themes</span> change the user interface colors.
          </Trans>
        }
      >
        <View style={{ padding: spacing.lg }}>
          <ThemeInstaller
            onInstall={handleInstall}
            onClose={handleInstallerClose}
            installedTheme={installedCustomLightTheme}
          />
        </View>
      </SettingsGroup>
    );
  }

  return (
    <SettingsGroup
      title={t('Themes')}
      description={
        <Trans>
          <span>Themes</span> change the user interface colors.
        </Trans>
      }
    >
      <SettingsRow
        title={t('Theme')}
        control={
          <Select<string>
            onChange={handleThemeChange}
            value={getCurrentValue()}
            options={buildOptions()}
            className={css({
              '&[data-hovered]': {
                backgroundColor: themeStyle.buttonNormalBackgroundHover,
              },
              maxWidth: '100%',
            })}
          />
        }
      />
      {hasCustomCssOverride && (
        <SettingsRow
          title={t('Custom CSS is active')}
          control={
            <Button
              aria-label={t('Custom CSS override active — click to edit')}
              onPress={handleEditOverride}
              style={{ gap: spacing.xs }}
            >
              <Trans>Edit</Trans>
              <SvgCode style={{ width: 14, height: 14 }} />
            </Button>
          }
        />
      )}
    </SettingsGroup>
  );
}
