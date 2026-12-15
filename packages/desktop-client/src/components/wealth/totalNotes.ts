import type { TFunction } from 'i18next';

import { countUnmapped } from './buildAccounts';
import type { WealthAccount } from './wealthModel';
import type { WealthSources } from './wealthSources';

/** What a total of these accounts leaves out, or counts once. */
export function totalNotes(
  t: TFunction,
  accounts: readonly WealthAccount[],
  sources: WealthSources | null,
): string[] {
  const unread = accounts.filter(
    account => account.balance === null && !account.closed,
  );
  const partial = accounts.filter(account => account.isPartial);
  const nameList = (entries: WealthAccount[]) =>
    entries.map(account => account.name).join(', ');

  const notes: string[] = [];
  if (unread.length > 0) {
    notes.push(
      t('Not counting {{names}}: balance unknown.', {
        names: nameList(unread),
      }),
    );
  }
  // The total is the budget's accounts, so it says what else is connected.
  const unmapped = countUnmapped(sources);
  if (unmapped > 0) {
    notes.push(
      t(
        'Not counting {{count}} connected accounts that are not in this budget.',
        {
          count: unmapped,
          defaultValue_one:
            'Not counting {{count}} connected account that is not in this budget.',
        },
      ),
    );
  }
  for (const { name, continuedBy } of accounts) {
    if (continuedBy === null) continue;
    notes.push(
      t(
        '{{old}} and {{current}} are one bank account, linked again. It counts once, as {{current}}.',
        { old: name, current: continuedBy },
      ),
    );
  }
  if (partial.length > 0) {
    notes.push(
      t('{{names}} is partial: some holdings have no price.', {
        names: nameList(partial),
      }),
    );
  }
  return notes;
}
