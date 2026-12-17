import { useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button, ButtonWithLoading } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { q } from '@actual-app/core/shared/query';
import {
  dismissalPrefs,
  restoreDismissedPrefs,
} from '@actual-app/core/shared/schedule-discovery';
import { getExpectedAmount } from '@actual-app/core/shared/schedule-month';
import type { DiscoverScheduleEntity } from '@actual-app/core/types/models';
import { useQuery } from '@tanstack/react-query';

import { EditableName } from '#components/common/EditableName';
import { FinancialText } from '#components/FinancialText';
import { PrivacyFilter } from '#components/PrivacyFilter';
import { useAccounts } from '#hooks/useAccounts';
import { useDateFormat } from '#hooks/useDateFormat';
import { useLocale } from '#hooks/useLocale';
import { usePayees } from '#hooks/usePayees';
import { saveSyncedPrefs } from '#prefs/prefsSlice';
import { aqlQuery } from '#queries/aqlQuery';
import { useDispatch } from '#redux';
import { getRecurringDescription } from '#util/schedule';

import { acceptSuggestion } from './acceptSuggestion';
import { scheduleSuggestionQueries } from './queries';
import { getAmountColor } from './scheduleColors';
import type { ScheduleText } from './useScheduleText';

type Decision = {
  suggestion: DiscoverScheduleEntity;
  name: string;
  outcome: 'accepted' | 'dismissed' | 'failed';
};

/**
 * Payments that repeat but are not tracked. Nothing here counts anywhere
 * until it is accepted.
 */
export function FoundForYou({ text }: { text: ScheduleText }) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const { isNarrowWidth, atLeastMediumWidth } = useResponsive();
  const { data: suggestions = [] } = useQuery(
    scheduleSuggestionQueries.pending(),
  );
  const { data: payees = [] } = usePayees();
  const { data: accounts = [] } = useAccounts();
  const locale = useLocale();
  const dateFormat = useDateFormat() || 'MM/dd/yyyy';

  const [isOpen, setIsOpen] = useState(false);
  const [working, setWorking] = useState<string | null>(null);
  const [last, setLast] = useState<Decision | null>(null);
  // Names corrected before accepting; the others go by their payee's.
  const [names, setNames] = useState<Readonly<Record<string, string>>>({});
  const createdIds = useRef(new Map<string, string>());
  const statusRef = useRef<HTMLDivElement>(null);

  async function onRename(id: string, name: string) {
    const { data: sameName } = await aqlQuery(
      q('schedules').filter({ name }).select('id'),
    );
    if (sameName.length > 0) {
      return t('There is already a schedule with this name');
    }
    setNames(previous => ({ ...previous, [id]: name }));
    return null;
  }

  // The button that was pressed leaves with its row.
  function settle(decision: Decision | null) {
    setLast(decision);
    statusRef.current?.focus();
  }

  async function onAccept(suggestion: DiscoverScheduleEntity, name: string) {
    setWorking(suggestion.id);
    try {
      await acceptSuggestion(
        suggestion,
        createdIds.current,
        names[suggestion.id],
      );
      settle({ suggestion, name, outcome: 'accepted' });
    } catch (error) {
      console.error('Failed to accept a suggestion:', error);
      settle({ suggestion, name, outcome: 'failed' });
    } finally {
      setWorking(null);
    }
  }

  async function onDismiss(suggestion: DiscoverScheduleEntity, name: string) {
    await dispatch(saveSyncedPrefs({ prefs: dismissalPrefs([suggestion]) }));
    settle({ suggestion, name, outcome: 'dismissed' });
  }

  async function onUndoDismiss({ suggestion }: Decision) {
    await dispatch(
      saveSyncedPrefs({
        prefs: restoreDismissedPrefs(dismissalPrefs([suggestion])),
      }),
    );
    settle(null);
  }

  if (suggestions.length === 0 && last == null) {
    return null;
  }

  const touchStyle = isNarrowWidth
    ? { minHeight: styles.mobileMinHeight }
    : undefined;

  return (
    <section
      aria-label={t('Found for you')}
      style={{
        flexShrink: 0,
        margin: isNarrowWidth ? '0 12px' : undefined,
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: isNarrowWidth ? '4px 6px 4px 14px' : '8px 8px 8px 14px',
        }}
      >
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
          <Trans>Found for you</Trans>{' '}
          <span data-testid="found-count" style={{ color: theme.brand }}>
            {suggestions.length}
          </span>
        </h2>
        <span style={{ flex: 1, fontSize: 12, color: theme.pageTextSubdued }}>
          {!isNarrowWidth && (
            <Trans>
              Payments that repeat. None are tracked until you accept.
            </Trans>
          )}
        </span>
        {suggestions.length > 0 && (
          <Button
            variant="bare"
            aria-expanded={isOpen}
            aria-label={
              isOpen ? t('Hide suggestions') : t('Review suggestions')
            }
            style={{
              ...touchStyle,
              textDecoration: 'underline',
              textUnderlineOffset: 3,
            }}
            onPress={() => setIsOpen(!isOpen)}
          >
            {isOpen ? <Trans>Hide</Trans> : <Trans>Review</Trans>}
          </Button>
        )}
      </div>

      <div ref={statusRef} tabIndex={-1} role="status" style={{ outline: 0 }}>
        {last && (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 10,
              padding: '6px 14px',
              borderTop: `1px solid ${theme.tableBorder}`,
              color:
                last.outcome === 'failed'
                  ? theme.errorText
                  : theme.pageTextSubdued,
            }}
          >
            {last.outcome === 'accepted' &&
              t('{{name}} is tracked now.', { name: last.name })}
            {last.outcome === 'dismissed' &&
              t('{{name}} is dismissed.', { name: last.name })}
            {last.outcome === 'failed' &&
              t('{{name}} could not be fully added.', { name: last.name })}
            {last.outcome === 'dismissed' && (
              <Button
                variant="bare"
                style={touchStyle}
                onPress={() => void onUndoDismiss(last)}
              >
                <Trans>Undo</Trans>
              </Button>
            )}
            {last.outcome === 'failed' && (
              <Button
                style={touchStyle}
                isDisabled={working != null}
                onPress={() => void onAccept(last.suggestion, last.name)}
              >
                <Trans>Try again</Trans>
              </Button>
            )}
          </div>
        )}
      </div>

      {isOpen && suggestions.length > 0 && (
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {suggestions.map(suggestion => {
            const name =
              names[suggestion.id] ??
              payees.find(({ id }) => id === suggestion.payee)?.name ??
              t('Unnamed payee');
            const account = accounts.find(
              ({ id }) => id === suggestion.account,
            )?.name;
            const { amount, isAbout } = getExpectedAmount({
              _amount: suggestion.amount,
              _amountOp:
                suggestion._conditions.find(({ field }) => field === 'amount')
                  ?.op ?? 'is',
            });
            const isWorking = working === suggestion.id;

            return (
              <li
                key={suggestion.id}
                data-testid="suggestion"
                style={{
                  display: 'grid',
                  gridTemplateColumns: atLeastMediumWidth
                    ? 'minmax(0, 1fr) 210px 130px auto'
                    : 'minmax(0, 1fr) auto',
                  alignItems: 'center',
                  gap: '4px 14px',
                  padding: '8px 14px',
                  borderTop: `1px solid ${theme.tableBorder}`,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <EditableName
                    name={name}
                    onSave={newName => onRename(suggestion.id, newName)}
                    style={{ fontWeight: 500 }}
                  />
                  <div style={{ fontSize: 12, color: theme.pageTextSubdued }}>
                    {getRecurringDescription(
                      suggestion.date,
                      dateFormat,
                      locale,
                    )}
                    {account && ` · ${account}`}
                  </div>
                </div>
                <FinancialText
                  style={{
                    textAlign: 'right',
                    whiteSpace: 'nowrap',
                    order: atLeastMediumWidth ? 1 : undefined,
                    color: getAmountColor({ amount, flow: 'payment' }),
                  }}
                >
                  <PrivacyFilter>{text.amount(amount, isAbout)}</PrivacyFilter>
                </FinancialText>
                <div style={{ fontSize: 12, color: theme.pageTextSubdued }}>
                  {suggestion.evidence &&
                    t('{{count}} transactions, last seen {{date}}', {
                      count: suggestion.evidence.transactionCount,
                      date: text.day(suggestion.evidence.lastDate),
                    })}
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'flex-end',
                    gap: 4,
                    order: 2,
                  }}
                >
                  <ButtonWithLoading
                    aria-label={t('Accept {{name}}', { name })}
                    isLoading={isWorking}
                    isDisabled={working != null}
                    style={touchStyle}
                    onPress={() => void onAccept(suggestion, name)}
                  >
                    <Trans>Accept</Trans>
                  </ButtonWithLoading>
                  <Button
                    variant="bare"
                    aria-label={t('Dismiss {{name}}', { name })}
                    isDisabled={working != null}
                    style={touchStyle}
                    onPress={() => void onDismiss(suggestion, name)}
                  >
                    <Trans>Dismiss</Trans>
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
