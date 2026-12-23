import * as monthUtils from '@actual-app/core/shared/months';
import { countUnmapped } from '@actual-app/core/shared/wealth/buildAccounts';
import { cutsWholeMove } from '@actual-app/core/shared/wealth/spreadValuations';
import { holdsLatestOnly } from '@actual-app/core/shared/wealth/wealthModel';
import type { WealthAccount } from '@actual-app/core/shared/wealth/wealthModel';
import type { WealthSources } from '@actual-app/core/shared/wealth/wealthSources';
import type { TFunction } from 'i18next';

import type { useLocale } from '#hooks/useLocale';

/** What a total of these accounts leaves out, or counts once. */
export function totalNotes(
  t: TFunction,
  accounts: readonly WealthAccount[],
  sources: WealthSources,
  today: string,
  locale: ReturnType<typeof useLocale>,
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
        { old: name, current: continuedBy.name },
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
  for (const { name, knownFrom } of accounts) {
    if (knownFrom === null) continue;
    notes.push(
      t(
        '{{name}} counts from {{date}}, the last bank reading: it has no starting balance, so what it held before is unknown.',
        { name, date: monthUtils.format(knownFrom, 'MMM d', locale) },
      ),
    );
  }
  const held = accounts.filter(holdsLatestOnly);
  if (held.length > 0) {
    notes.push(
      t(
        'Changes leave out {{names}}: past balances are unknown, so the chart holds the latest one.',
        { names: nameList(held) },
      ),
    );
  }
  const monthly = accounts.filter(
    account =>
      cutsWholeMove(account.wholeMoves, monthUtils.subDays(today, 1), today) ||
      cutsWholeMove(account.wholeMoves, monthUtils.subDays(today, 7), today),
  );
  if (monthly.length > 0) {
    notes.push(
      t(
        'Daily and weekly changes leave out {{names}}: its market value is known by the month only.',
        { names: nameList(monthly) },
      ),
    );
  }
  return notes;
}
