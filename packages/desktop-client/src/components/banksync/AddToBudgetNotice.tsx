import { useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { AddToBudgetResult } from './AddToBudgetResult';
import { DEFAULT_START_DAYS } from './defaultStartDate';
import type { AddRun } from './useAddToBudget';

// Enough to recognise them; the rest are under Accounts.
const NAMES_SHOWN = 4;

type AddToBudgetNoticeProps = {
  /** The connection's name, for the button's name aloud. */
  connectionName: string;
  /** The names of the bank accounts the button adds. */
  waiting: string[];
  /** The budget accounts one of them may already be: asks first. */
  possibleMatches: string[];
  /** The page's one primary button, when nothing of it is in the budget. */
  isPrimary: boolean;
  isDisabled: boolean;
  run: AddRun | null;
  onAdd: () => void;
  /** Opens the accounts, to choose an existing budget account there. */
  onChooseExisting: () => void;
};

/**
 * On a connection's row: the bank accounts that are not in this budget yet,
 * with the one press that adds them, and what came of it.
 */
export function AddToBudgetNotice({
  connectionName,
  waiting,
  possibleMatches,
  isPrimary,
  isDisabled,
  run,
  onAdd,
  onChooseExisting,
}: AddToBudgetNoticeProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const size = isNarrowWidth ? 'extra-large' : undefined;
  const [isAsking, setIsAsking] = useState(false);
  const question = useRef<HTMLDivElement>(null);
  const isWorking = run?.phase === 'adding' || run?.phase === 'importing';
  const count = waiting.length;
  const asks = isAsking && !isWorking && count > 0;
  useEffect(() => {
    // The pressed button is gone: the question is read in its place.
    if (asks) question.current?.focus();
  }, [asks]);

  function list(names: string[]) {
    const shown = names.slice(0, NAMES_SHOWN).join(', ');
    const more = names.length - NAMES_SHOWN;
    return more > 0
      ? t('{{names}} and {{count}} more', { names: shown, count: more })
      : shown;
  }

  return (
    <View style={{ flexBasis: '100%', gap: 8 }}>
      {run && <AddToBudgetResult run={run} />}
      {count > 0 && !isWorking && !asks && (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <View style={{ flex: '0 1 auto', minWidth: 0, gap: 2 }}>
            <Text style={{ color: theme.pageText }}>
              {t('{{count}} accounts are not in this budget yet: {{names}}', {
                count,
                names: list(waiting),
                defaultValue_one:
                  '{{count}} account is not in this budget yet: {{names}}',
              })}
            </Text>
            <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
              {t(
                'Adding brings the last {{days}} days. To start earlier, choose under Accounts instead.',
                { days: DEFAULT_START_DAYS },
              )}
            </Text>
          </View>
          <Button
            size={size}
            variant={isPrimary ? 'primary' : 'normal'}
            isDisabled={isDisabled}
            aria-label={t('Add to budget: {{name}}', { name: connectionName })}
            onPress={() => {
              if (possibleMatches.length > 0) setIsAsking(true);
              else onAdd();
            }}
          >
            <Trans>Add to budget</Trans>
          </Button>
        </View>
      )}
      {asks && (
        <View
          innerRef={question}
          role="group"
          aria-label={t('Already in this budget?')}
          tabIndex={-1}
          style={{ gap: 8, outline: 'none' }}
        >
          <Text style={{ color: theme.pageText, maxWidth: '75ch' }}>
            {t(
              'Are any of these already in this budget: {{names}}? They may be: {{matches}}.',
              {
                count,
                names: list(waiting),
                matches: list(possibleMatches),
                defaultValue_one:
                  'Is {{names}} already in this budget? It may be: {{matches}}.',
              },
            )}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Button
              size={size}
              variant="normal"
              onPress={() => {
                setIsAsking(false);
                onChooseExisting();
              }}
            >
              <Trans>Yes, choose which</Trans>
            </Button>
            <Button
              size={size}
              variant="normal"
              isDisabled={isDisabled}
              onPress={() => {
                setIsAsking(false);
                onAdd();
              }}
            >
              {t('No, add {{count}} new accounts', {
                count,
                defaultValue_one: 'No, add it as new',
              })}
            </Button>
            <Button
              size={size}
              variant="bare"
              onPress={() => setIsAsking(false)}
            >
              <Trans>Cancel</Trans>
            </Button>
          </View>
        </View>
      )}
    </View>
  );
}
