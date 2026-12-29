import * as monthUtils from '@actual-app/core/shared/months';
import type { WealthJoin } from '@actual-app/core/shared/wealth/wealthModel';
import type { TFunction } from 'i18next';

import type { useLocale } from '#hooks/useLocale';

/** What `mark` means after a change: the accounts it counts only in part. */
export function joinsNote(
  t: TFunction,
  mark: string,
  joins: readonly WealthJoin[],
  locale: ReturnType<typeof useLocale>,
): string {
  return t(
    '{{mark}} Counts these only from the day they were added: {{accounts}}.',
    {
      mark,
      accounts: joins
        .map(
          ({ date, names }) =>
            `${names.join(', ')} (${monthUtils.format(date, 'MMM d, yyyy', locale)})`,
        )
        .join('; '),
    },
  );
}
