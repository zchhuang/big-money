import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';

import { useSyncedPref } from '#hooks/useSyncedPref';

import { SettingsRow } from './SettingsRow';

/**
 * Whether what bank sync brings in is categorized unasked. Kept with the
 * budget, unlike the rest of the AI settings: it is the budget that changes.
 */
export function AiAutomaticRow() {
  const { t } = useTranslation();
  const [value, setValue] = useSyncedPref('auto-categorize');
  const isOn = value === 'true';
  return (
    <SettingsRow
      anchor="ai-automatic"
      title={t('Categorize new transactions automatically')}
      description={t(
        'When bank sync adds transactions to this budget, they get the suggested category right away, without you seeing it first. Review lists them for 30 days, with Undo. Transactions already here are left alone, and what gets no suggestion waits in Review.',
      )}
      control={
        <Button onPress={() => setValue(isOn ? 'false' : 'true')}>
          {isOn ? <Trans>Turn off</Trans> : <Trans>Turn on</Trans>}
        </Button>
      }
    />
  );
}
