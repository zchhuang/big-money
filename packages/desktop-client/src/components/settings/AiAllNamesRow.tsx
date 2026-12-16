import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import type { AiSettings } from '@actual-app/core/types/models';

import { SettingsRow } from './SettingsRow';

type AiAllNamesRowProps = {
  settings: AiSettings;
  isSaving: boolean;
  onChange: (isAllowed: boolean) => void;
  /** Why a change here was refused. */
  children?: ReactNode;
};

/**
 * Whether AI is also told names that can be a person's, so that it is asked
 * about every bank transaction. Off until the owner turns it on, and on
 * Google's free tier only after they allowed business names.
 */
export function AiAllNamesRow({
  settings,
  isSaving,
  onChange,
  children,
}: AiAllNamesRowProps) {
  const { t } = useTranslation();
  const isGemini = settings.provider === 'gemini';
  const isFree = isGemini && settings.geminiTier === 'free';
  const isOn = settings.sendAllNames;
  const isWaiting = isFree && !settings.freeMerchantConsent;

  return (
    <SettingsRow
      anchor="ai-all-names"
      title={t('Ask about every bank transaction')}
      description={t(
        "Also sends names your bank connection does not recognize, people's names, and the bank's own wording when there is no name, such as for Venmo, Zelle, checks and bill payments. Transfers matched between your own accounts are still left out. This covers categories and Suggest names on the Payees page.",
      )}
      control={
        <Button
          isDisabled={isSaving || isWaiting}
          onPress={() => onChange(!isOn)}
        >
          {isOn ? <Trans>Turn off</Trans> : <Trans>Turn on</Trans>}
        </Button>
      }
    >
      <Text
        style={{
          ...styles.smallText,
          lineHeight: 1.5,
          color: theme.settingsCardTextSubdued,
        }}
      >
        {isWaiting
          ? t('Allow category suggestions above first.')
          : isFree
            ? t(
                'On a free project, Google may use these names to improve its products, and people may read them.',
              )
            : isGemini
              ? t('These names go to Google.')
              : t('These names go only to the server address above.')}
      </Text>
      {children}
    </SettingsRow>
  );
}
