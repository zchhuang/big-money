import { useEffect, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Input } from '@actual-app/components/input';
import { Menu } from '@actual-app/components/menu';
import { Select } from '@actual-app/components/select';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';
import type {
  AccountEntity,
  FinancialAccountEntity,
} from '@actual-app/core/types/models';

import { Checkbox } from '#components/forms';

import { describeError } from './connectionStatus';
import type { MappingChoice } from './useFinancialAccounts';

type BankAccountMappingRowProps = {
  account: FinancialAccountEntity;
  /** A line under the account kind, such as why it has no holdings. */
  note?: string | null;
  /** When a refresh last brought it, or that the last one left it out. */
  collected?: { text: string; isMissing: boolean } | null;
  /** The budget's open accounts it can go to. */
  budgetAccounts: AccountEntity[];
  /** Other bank accounts of this budget that fill the same budget account. */
  sharedWith: string[];
  isSaving: boolean;
  error: string | null;
  onChoose: (choice: MappingChoice, importStartDate: string | null) => void;
};

const NONE = 'none';
const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/;
// How far back a new mapping starts unless the person chooses (PLAID.md).
const DEFAULT_START_DAYS = 90;

function defaultStartDate() {
  return monthUtils.subDays(monthUtils.currentDay(), DEFAULT_START_DAYS);
}
const NEW = 'new';

function choiceValue(account: FinancialAccountEntity) {
  return account.actualAccountId ? `account:${account.actualAccountId}` : NONE;
}

function parseChoice(value: string): MappingChoice {
  if (value === NEW) return { kind: 'new' };
  if (value.startsWith('account:')) {
    return { kind: 'account', accountId: value.slice('account:'.length) };
  }
  return { kind: 'none' };
}

/**
 * One bank account and where its transactions go in this budget: a budget
 * account (shared with other bank accounts or not), a new one, or nowhere,
 * from a start date.
 */
export function BankAccountMappingRow({
  account,
  note = null,
  collected = null,
  budgetAccounts,
  sharedWith,
  isSaving,
  error,
  onChoose,
}: BankAccountMappingRowProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const mappedTo = account.actualAccountId;
  const saved = account.importStartDate;
  // A new mapping starts 90 days back unless the person picks another date
  // or ticks "All history": importing everything is never a side effect of
  // an empty field.
  const [startDate, setStartDate] = useState(
    saved ?? (mappedTo ? '' : defaultStartDate()),
  );
  const [isAllHistory, setIsAllHistory] = useState(
    mappedTo !== null && saved === null,
  );
  // A date typed only in part reads as '' but is not a date.
  const [isDateIncomplete, setIsDateIncomplete] = useState(false);
  const [needsDate, setNeedsDate] = useState(false);
  const dateInput = useRef<HTMLInputElement>(null);
  // After a save or a failed one, show what is stored.
  useEffect(() => {
    setStartDate(saved ?? (mappedTo ? '' : defaultStartDate()));
    setIsAllHistory(mappedTo !== null && saved === null);
    setIsDateIncomplete(false);
    setNeedsDate(false);
  }, [saved, mappedTo]);
  // The start the person chose: a date, null for all history, or undefined
  // while there is neither.
  const chosenStart = isAllHistory
    ? null
    : !isDateIncomplete && CALENDAR_DAY.test(startDate)
      ? startDate
      : undefined;
  const dateChanged =
    mappedTo !== null && chosenStart !== undefined && chosenStart !== saved;
  // A mapping to an account closed or deleted since still shows its target.
  const missing =
    mappedTo !== null &&
    !budgetAccounts.some(budgetAccount => budgetAccount.id === mappedTo);
  const options: Array<readonly [string, string] | typeof Menu.line> = [
    [NONE, t("Don't import")],
    Menu.line,
    ...budgetAccounts.map(
      budgetAccount =>
        [`account:${budgetAccount.id}`, budgetAccount.name] as const,
    ),
    ...(missing
      ? [[`account:${mappedTo}`, t('A closed or deleted account')] as const]
      : []),
    Menu.line,
    [NEW, t('New account: {{name}}', { name: account.name })],
  ];
  const kind = {
    bank: t('Bank account'),
    credit_card: t('Credit card'),
    wallet: t('Wallet'),
    loan: t('Loan'),
    investment: t('Investment'),
    other: t('Other account'),
  }[account.type];

  return (
    <View
      role="listitem"
      aria-label={account.name}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 10,
        padding: '10px 0',
        borderTop: `1px solid ${theme.tableBorder}`,
      }}
    >
      <View style={{ flex: '1 1 180px', minWidth: 0, gap: 2 }}>
        <Text style={{ color: theme.pageText }}>{account.name}</Text>
        <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          {kind}
        </Text>
        {note && (
          <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
            {note}
          </Text>
        )}
        {collected && (
          <Text
            style={{
              ...styles.tnum,
              fontFamily: 'var(--font-family-figure)',
              fontSize: 12,
              color: collected.isMissing
                ? theme.warningText
                : theme.pageTextSubdued,
            }}
          >
            {collected.text}
          </Text>
        )}
      </View>
      <View style={{ flex: '1 1 200px', gap: 4 }}>
        <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <Trans>Goes to</Trans>
        </Text>
        <Select
          options={options}
          value={choiceValue(account)}
          disabled={isSaving}
          onChange={value => {
            const choice = parseChoice(value);
            if (choice.kind === 'none') {
              onChoose(choice, null);
              return;
            }
            if (dateInput.current?.validity.badInput) {
              setIsDateIncomplete(true);
            }
            if (
              chosenStart === undefined ||
              dateInput.current?.validity.badInput
            ) {
              setNeedsDate(true);
              return;
            }
            onChoose(choice, chosenStart);
          }}
          style={{
            width: '100%',
            minHeight: isNarrowWidth ? 40 : undefined,
          }}
        />
      </View>
      <View style={{ flex: '0 1 160px', gap: 4 }}>
        <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <Trans>From</Trans>
        </Text>
        <Input
          ref={dateInput}
          type="date"
          aria-label={t('Import transactions from')}
          value={isAllHistory ? '' : startDate}
          disabled={isSaving || isAllHistory}
          onChangeValue={(value, event) => {
            setStartDate(value);
            setIsDateIncomplete(event.currentTarget.validity.badInput);
            setNeedsDate(false);
          }}
          style={{ height: isNarrowWidth ? 40 : undefined }}
        />
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            fontSize: 12,
            color: theme.pageTextSubdued,
          }}
        >
          <Checkbox
            checked={isAllHistory}
            disabled={isSaving}
            onChange={event => {
              setIsAllHistory(event.currentTarget.checked);
              setNeedsDate(false);
            }}
          />
          <Trans>All history</Trans>
        </label>
      </View>
      {dateChanged && mappedTo && (
        <Button
          variant="normal"
          isDisabled={isSaving}
          onPress={() =>
            onChoose({ kind: 'account', accountId: mappedTo }, chosenStart)
          }
          style={{ alignSelf: 'flex-end' }}
        >
          {chosenStart === null
            ? t('Import all history')
            : t('Import from {{date}}', { date: chosenStart })}
        </Button>
      )}
      {(sharedWith.length > 0 ||
        error ||
        isSaving ||
        isDateIncomplete ||
        needsDate) && (
        <View style={{ flexBasis: '100%', gap: 2 }}>
          {(isDateIncomplete || needsDate) && (
            <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
              <Trans>Choose a start date, or tick All history.</Trans>
            </Text>
          )}
          {isSaving && (
            <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
              <Trans>Saving…</Trans>
            </Text>
          )}
          {sharedWith.length > 0 && (
            <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
              {t(
                'Shares its budget account with {{names}}; their transactions add up there.',
                { names: sharedWith.join(', ') },
              )}
            </Text>
          )}
          {error && (
            <Text role="alert" style={{ fontSize: 12, color: theme.errorText }}>
              {describeError(t, error)}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}
