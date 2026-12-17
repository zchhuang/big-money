import { Trans, useTranslation } from 'react-i18next';

import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { describeError } from './connectionStatus';
import { DEFAULT_START_DAYS } from './defaultStartDate';
import type { AddedAccount, AddRun } from './useAddToBudget';

type AddToBudgetResultProps = {
  run: AddRun;
};

/** What "Add to budget" did: each account added, then each refused, and why. */
export function AddToBudgetResult({ run }: AddToBudgetResultProps) {
  const { t } = useTranslation();
  const { phase, added, failed, importProblem } = run;

  function describeAdded({ name, isTracked, transactions }: AddedAccount) {
    if (isTracked) return t('Added {{name}}, off budget.', { name });
    if (transactions) {
      return t(
        'Added {{name}} with {{count}} transactions from the last {{days}} days.',
        {
          name,
          count: transactions,
          days: DEFAULT_START_DAYS,
          defaultValue_one:
            'Added {{name}} with {{count}} transaction from the last {{days}} days.',
        },
      );
    }
    if (phase === 'adding' || importProblem) {
      return t('Added {{name}}.', { name });
    }
    if (phase === 'importing') {
      return t('Added {{name}}. Bringing in its transactions…', { name });
    }
    if (phase === 'settling') {
      return t(
        'Added {{name}}. The bank has not sent its transactions yet; they come in here on their own.',
        { name },
      );
    }
    return t(
      'Added {{name}}. The bank sent no transactions from the last {{days}} days; new ones come in with the next refresh.',
      { name, days: DEFAULT_START_DAYS },
    );
  }

  return (
    <View style={{ gap: 4, maxWidth: '75ch' }}>
      <View role="status" style={{ gap: 4 }}>
        {phase === 'adding' && (
          <Text style={{ color: theme.pageTextSubdued }}>
            <Trans>Adding to this budget…</Trans>
          </Text>
        )}
        {added.map(account => (
          <Text
            key={account.actualAccountId}
            style={{ ...styles.tnum, color: theme.pageText }}
          >
            {describeAdded(account)}
          </Text>
        ))}
        {importProblem && (
          <Text style={{ color: theme.warningText }}>
            {importProblem === 'busy'
              ? t(
                  'Another bank sync is still running, so the transactions are not in yet. They come in with the next refresh.',
                )
              : t(
                  'The transactions could not be brought in yet. They come in with the next refresh.',
                )}
          </Text>
        )}
      </View>
      {failed.length > 0 && (
        <View role="alert" style={{ gap: 4 }}>
          {failed.map(({ id, name, error }) => (
            <Text key={id} style={{ color: theme.errorText }}>
              {t('{{name}} was not added. {{reason}}', {
                name,
                reason: describeError(t, error),
              })}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}
