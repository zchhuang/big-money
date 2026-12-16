import { useTranslation } from 'react-i18next';

import { v4 as uuidv4 } from 'uuid';

import { listAccountTypes } from '#components/accounts/list/accountListModel';
import { useAccountsWealth } from '#components/accounts/list/accountsWealth';
import { classLabel } from '#components/wealth/wealthLabels';
import { useAccounts } from '#hooks/useAccounts';
import { useNavigate } from '#hooks/useNavigate';

import type { PageFilters } from './FilterBar';
import { FilterChip } from './FilterChip';
import { PickList } from './PickList';

const ALL = 'all';

type AccountFilterProps = {
  /** The type, side or account the page shows; none for all of them. */
  view: string | undefined;
  name: string;
  filters: PageFilters;
};

/**
 * Which accounts, as in the account list: picking one opens its page, and the
 * other filters come along.
 */
export function AccountFilter({ view, name, filters }: AccountFilterProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: accounts = [] } = useAccounts();
  const wealth = useAccountsWealth();
  const known = wealth?.kind === 'ready' ? wealth.accounts : [];
  const { types } = listAccountTypes(accounts, [], known);

  function open(id: string) {
    void navigate(id === ALL ? '/accounts' : `/accounts/${id}`, {
      // The key starts the page again, with these.
      state: { ...filters, searchKey: uuidv4() },
    });
  }

  return (
    <FilterChip
      name={t('Account')}
      value={view ? name : null}
      onClear={() => open(ALL)}
    >
      {({ close }) => (
        <PickList
          placeholder={t('Find an account')}
          emptyText={t('No accounts')}
          pickedId={view ?? ALL}
          onPick={id => {
            close();
            open(id);
          }}
          groups={[
            {
              items: [
                { id: ALL, text: t('All accounts') },
                { id: 'onbudget', text: t('On budget') },
                { id: 'offbudget', text: t('Off budget') },
                ...types.map(entry => ({
                  id: entry.class,
                  text: classLabel(t, entry.class),
                })),
              ],
            },
            {
              heading: t('Accounts'),
              items: accounts
                .filter(account => !account.closed)
                .map(account => ({ id: account.id, text: account.name })),
            },
          ]}
        />
      )}
    </FilterChip>
  );
}
