import { useTranslation } from 'react-i18next';

import { isPaidBack, owedLeft } from '@actual-app/core/shared/money-owed';

import { useFormat } from '#hooks/useFormat';
import { useOwedOn } from '#money-owed/useOwedOn';

/**
 * The words a transaction row shows when someone owes it back: "Sam owes
 * $30.00", or "Sam paid back" once they have. Null when nothing is owed.
 */
export function useOwedLabel(id: string | undefined): string | null {
  const { t } = useTranslation();
  const format = useFormat();
  const record = useOwedOn(id);
  if (!record) return null;
  if (isPaidBack(record)) {
    return t('{{person}} paid back', {
      person: record.person,
      interpolation: { escapeValue: false },
    });
  }
  return t('{{person}} owes {{amount}}', {
    person: record.person,
    amount: format(owedLeft(record), 'financial'),
    interpolation: { escapeValue: false },
  });
}
