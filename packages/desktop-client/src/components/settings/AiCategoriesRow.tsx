import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import type { AiSettings } from '@actual-app/core/types/models';

import { SettingsRow } from './SettingsRow';

type AiCategoriesRowProps = {
  settings: AiSettings;
  isSaving: boolean;
  onAllow: (isAllowed: boolean) => void;
  /** Why a change here was refused. */
  children?: ReactNode;
};

/**
 * Exactly what category suggestions send, and, on Google's free tier, the
 * owner's permission for it. Nothing is sent there until they give it.
 */
export function AiCategoriesRow({
  settings,
  isSaving,
  onAllow,
  children,
}: AiCategoriesRowProps) {
  const { t } = useTranslation();
  const isFree =
    settings.provider === 'gemini' && settings.geminiTier === 'free';
  const isAllowed = settings.freeMerchantConsent;

  return (
    <SettingsRow
      title={t('What AI suggestions send')}
      description={t(
        'For a bank transaction without a category: the name of the business, whether money went out or came in, and the names of your categories. Never amounts, dates, balances, account names or notes. Suggest names on the Payees page sends only names, and only when you ask.',
      )}
      control={
        isFree &&
        settings.hasGeminiKey && (
          <Button
            variant={isAllowed || !settings.enabled ? 'normal' : 'primary'}
            isDisabled={isSaving}
            onPress={() => onAllow(!isAllowed)}
          >
            {isAllowed ? <Trans>Stop sending</Trans> : <Trans>Allow</Trans>}
          </Button>
        )
      }
    >
      <Text
        style={{
          ...styles.smallText,
          lineHeight: 1.5,
          color: theme.settingsCardTextSubdued,
        }}
      >
        {settings.sendAllNames
          ? t('You chose below to have every bank transaction asked about.')
          : settings.provider === 'gemini'
            ? t(
                'Only businesses your bank connection recognizes are sent. Transfers and payments between people, such as Venmo or Zelle, are left out.',
              )
            : t(
                'Transfers and payments between people, such as Venmo or Zelle, are left out.',
              )}{' '}
        {t(
          'Transactions you add by hand or import from a file get no suggestion. A suggestion you dismiss stays away on this device only.',
        )}
      </Text>
      {isFree && (
        <Text
          style={{
            ...styles.smallText,
            lineHeight: 1.5,
            color: theme.pageText,
          }}
        >
          {isAllowed
            ? t(
                'You allowed this for the free project. Google may use it to improve its products, and people may read it.',
              )
            : t(
                'Nothing is sent until you allow it. Your project is free, so Google may use what is sent to improve its products, and people may read it.',
              )}
        </Text>
      )}
      {children}
    </SettingsRow>
  );
}
