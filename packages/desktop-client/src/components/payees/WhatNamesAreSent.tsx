import { useTranslation } from 'react-i18next';

import { Paragraph } from '@actual-app/components/paragraph';
import type { AiSettings } from '@actual-app/core/types/models';

type WhatNamesAreSentProps = { settings: AiSettings };

/** What Suggest names sends and to whom, read before anything goes. */
export function WhatNamesAreSent({ settings }: WhatNamesAreSentProps) {
  const { t } = useTranslation();
  const isGemini = settings.provider === 'gemini';

  return (
    <>
      <Paragraph>
        {isGemini
          ? t(
              "This sends the names of payees you have not named yet to Google's Gemini, and nothing else: no amounts, dates or accounts.",
            )
          : t(
              'This sends the names of payees you have not named yet to your own AI server, and nothing else: no amounts, dates or accounts.',
            )}
      </Paragraph>
      <Paragraph>
        {settings.sendAllNames
          ? t(
              "You chose in Settings to send every name, so people's names and the bank's own wording are included.",
            )
          : isGemini
            ? t('Only businesses your bank connection recognizes are sent.')
            : t('Transfers and payments between people are left out.')}
        {isGemini &&
          settings.geminiTier === 'free' &&
          ` ${t('Your project is free, so Google may use the names to improve its products, and people may read them.')}`}
      </Paragraph>
    </>
  );
}
