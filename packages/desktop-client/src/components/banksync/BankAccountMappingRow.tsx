import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Input } from '@actual-app/components/input';
import { Menu } from '@actual-app/components/menu';
import { Select } from '@actual-app/components/select';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type {
  AccountEntity,
  FinancialAccountEntity,
} from '@actual-app/core/types/models';

import { describeError } from './connectionStatus';
import type { MappingChoice } from './useFinancialAccounts';

type BankAccountMappingRowProps = {
  account: FinancialAccountEntity;
  /** The budget's open accounts it can go to. */
  budgetAccounts: AccountEntity[];
  /** Other bank accounts of this budget that fill the same budget account. */
  sharedWith: string[];
  isSaving: boolean;
  error: string | null;
  onChoose: (choice: MappingChoice, importStartDate: string | null) => void;
};

const NONE = 'none';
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
  budgetAccounts,
  sharedWith,
  isSaving,
  error,
  onChoose,
}: BankAccountMappingRowProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const [startDate, setStartDate] = useState(account.importStartDate ?? '');
  const mappedTo = account.actualAccountId;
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
      </View>
      <View style={{ flex: '1 1 200px', gap: 4 }}>
        <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          <Trans>Goes to</Trans>
        </Text>
        <Select
          options={options}
          value={choiceValue(account)}
          disabled={isSaving}
          onChange={value =>
            onChoose(parseChoice(value), startDate === '' ? null : startDate)
          }
          style={{
            width: '100%',
            minHeight: isNarrowWidth ? 40 : undefined,
          }}
        />
      </View>
      <View style={{ flex: '0 1 160px', gap: 4 }}>
        <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
          {t('From (empty: all history)')}
        </Text>
        <Input
          type="date"
          aria-label={t('Import transactions from')}
          value={startDate}
          disabled={isSaving}
          onChangeValue={setStartDate}
          // A mapped account takes the new date at once; otherwise it is
          // used when a budget account is chosen.
          onUpdate={value => {
            if (mappedTo && value !== (account.importStartDate ?? '')) {
              onChoose(
                { kind: 'account', accountId: mappedTo },
                value === '' ? null : value,
              );
            }
          }}
          style={{ height: isNarrowWidth ? 40 : undefined }}
        />
      </View>
      {(sharedWith.length > 0 || error || isSaving) && (
        <View style={{ flexBasis: '100%', gap: 2 }}>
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
