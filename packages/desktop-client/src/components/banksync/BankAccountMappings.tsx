import { useTranslation } from 'react-i18next';

import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { HistoryPreview } from '@actual-app/core/server/financial-sync/history-preview';
import { collectionThrough } from '@actual-app/core/shared/account-collections';
import type {
  AccountEntity,
  BankConnectionEntity,
  FinancialAccountEntity,
  FinancialAccountListEntity,
} from '@actual-app/core/types/models';

import { BankAccountMappingRow } from './BankAccountMappingRow';
import { accountCollection } from './connectionStatus';
import type { ConfirmedPreview, MappingChoice } from './useFinancialAccounts';

type Institutions = Readonly<Record<string, string | null>>;

/** A bank account's name with its bank, so two of the same name read apart. */
function labelOf(
  { name, connections }: FinancialAccountEntity,
  institutions: Institutions,
) {
  const bank = connections
    .map(c => institutions[c.connectionId])
    .find(institution => institution);
  return bank ? `${name} (${bank})` : name;
}

/** For each budget account, the other bank accounts filling it. */
function filledFrom(
  accounts: readonly FinancialAccountEntity[],
  except: string,
  institutions: Institutions,
): Record<string, string[]> {
  const names: Record<string, string[]> = {};
  for (const account of accounts) {
    const { id, actualAccountId } = account;
    if (id === except || actualAccountId === null) continue;
    (names[actualAccountId] ??= []).push(labelOf(account, institutions));
  }
  return names;
}

type BankAccountMappingsProps = {
  connectionName: string;
  /** Whether the connection brings investments, or could. */
  investments: BankConnectionEntity['investments'];
  /** This connection's bank accounts. */
  accounts: FinancialAccountListEntity[];
  /** Every bank account of the profile, to tell which share a budget account. */
  allAccounts: FinancialAccountEntity[];
  /** Each connection's bank, by connection ID. */
  institutions: Institutions;
  budgetAccounts: AccountEntity[];
  /** Bank accounts with a change in flight. */
  saving: string[];
  errors: Record<string, string>;
  /** The connection listed, whose collection of each account is shown. */
  provider: string;
  connectionId: string;
  /** The time ages are measured from. */
  now: number;
  /** Accounts the owner said are not the account they look like. */
  // Each account the owner said is not the account it looks like, and the
  // account it was shown.
  distinct: Readonly<Record<string, string>>;
  onMarkDistinct: (account: FinancialAccountListEntity) => void;
  onPreview: (
    account: FinancialAccountEntity,
    choice: Exclude<MappingChoice, { kind: 'none' }>,
    importStartDate: string | null,
  ) => Promise<{ data: HistoryPreview } | { error: string }>;
  onChoose: (
    account: FinancialAccountEntity,
    choice: MappingChoice,
    importStartDate: string | null,
    confirmed?: ConfirmedPreview,
  ) => Promise<string | null>;
};

/**
 * Where each bank account of one connection sends its transactions in this
 * budget. Several bank accounts may go to the same budget account.
 */
export function BankAccountMappings({
  connectionName,
  investments,
  accounts,
  allAccounts,
  institutions,
  budgetAccounts,
  saving,
  errors,
  provider,
  connectionId,
  now,
  distinct,
  onMarkDistinct,
  onPreview,
  onChoose,
}: BankAccountMappingsProps) {
  const { t } = useTranslation();
  // Why an investment account has no holdings, rather than a silent zero.
  function holdingsNote(account: FinancialAccountListEntity) {
    if (account.holdings !== 'missing') return null;
    if (investments === 'collected') {
      return t("Holdings don't come through this connection");
    }
    if (investments === 'can_add') {
      return t(
        'Holdings are not collected yet. Add investments to bring them in.',
      );
    }
    return t('Holdings are not collected for this connection');
  }

  // A bank account linked again beside its old link: the server refuses to
  // import both (plans/w2-3-replace.md, decision 6).
  function relinkNote(account: FinancialAccountListEntity) {
    const twin = allAccounts.find(other => other.id === account.looksLike);
    if (!twin) return null;
    const target = budgetAccounts.find(a => a.id === twin.actualAccountId);
    return {
      text: t(
        "This looks like {{name}}, linked before and already importing into {{account}}. Importing both would add every transaction twice. Replacing a linked bank is coming; for now, keep the old link and don't import this one if it's the same account.",
        {
          name: labelOf(twin, institutions),
          account: target?.name ?? t('a budget account'),
        },
      ),
      // Asked again if it now looks like another account.
      isConfirmed: distinct[account.id] === twin.id,
      onConfirm: () => onMarkDistinct(account),
    };
  }

  return (
    <View style={{ flexBasis: '100%', gap: 6, paddingTop: 4 }}>
      <Text style={{ fontSize: 12, color: theme.pageTextSubdued }}>
        {t(
          "Choose where each account's transactions go in this budget. Several accounts can go to the same budget account, and changes apply at the next bank sync. A budget account that holds only bank transactions gets a Starting Balance at the next bank sync, so its balance matches the bank's. An account with transactions of its own keeps its own starting balance. An account imported before and chosen again takes back the transactions already in the budget from its start date: they follow the bank again where they are.",
        )}
      </Text>
      {accounts.length === 0 ? (
        <Text style={{ padding: '8px 0', color: theme.pageTextSubdued }}>
          {t(
            'No accounts from {{name}} yet. They appear after its first refresh.',
            { name: connectionName },
          )}
        </Text>
      ) : (
        <View
          role="list"
          aria-label={t('Accounts from {{name}}', { name: connectionName })}
        >
          {accounts.map(account => (
            <BankAccountMappingRow
              key={account.id}
              account={account}
              note={holdingsNote(account)}
              relink={relinkNote(account)}
              collected={accountCollection(
                t,
                collectionThrough(account, provider, connectionId),
                now,
              )}
              budgetAccounts={budgetAccounts}
              sharedWith={allAccounts
                .filter(
                  other =>
                    other.id !== account.id &&
                    account.actualAccountId !== null &&
                    other.actualAccountId === account.actualAccountId,
                )
                .map(other => labelOf(other, institutions))}
              filledFrom={filledFrom(allAccounts, account.id, institutions)}
              isSaving={saving.includes(account.id)}
              error={errors[account.id] ?? null}
              onPreview={(choice, importStartDate) =>
                onPreview(account, choice, importStartDate)
              }
              onChoose={(choice, importStartDate, confirmed) =>
                onChoose(account, choice, importStartDate, confirmed)
              }
            />
          ))}
        </View>
      )}
    </View>
  );
}
