import type { NameLeftReason } from '@actual-app/core/server/payees/suggest-names';
import type { TFunction } from 'i18next';

import type { RenameAllOutcome } from './useRenameAllPayees';

/**
 * What Rename all did, and why it left the others. When the AI stopped, the
 * line about that gives the reason.
 */
export function describeRenamed(
  t: TFunction,
  { named, joined, left, stopped }: RenameAllOutcome,
): string {
  const done =
    named === 0
      ? left.length === 0 && !stopped
        ? t('No names to change.')
        : ''
      : named === 1
        ? t('Renamed 1 payee.')
        : t('Renamed {{count}} payees.', { count: named });
  const together =
    joined === 0
      ? ''
      : joined === 1
        ? t('1 of them joined another payee.')
        : t('{{count}} of them joined another payee.', { count: joined });
  const kept =
    left.length === 0
      ? ''
      : left.length === 1
        ? t('1 kept its name.')
        : t('{{count}} kept their names.', { count: left.length });
  return [done, together, kept, describeLeft(t, left)]
    .filter(Boolean)
    .join(' ');
}

function describeLeft(t: TFunction, left: NameLeftReason[]): string {
  const of = (reason: NameLeftReason) => left.filter(r => r === reason).length;
  const say: [number, (count: number) => string][] = [
    [of('unsure'), count => t('AI did not know {{count}}.', { count })],
    [
      of('withheld'),
      count =>
        t('AI was not asked about {{count}}, because of Settings.', { count }),
    ],
    [
      of('names-anyone'),
      count =>
        t(
          'Checks, transfers and payment apps are left for you to name: {{count}}.',
          { count },
        ),
    ],
    [
      of('not-bank'),
      count =>
        t('AI does not look at {{count}}, not from a linked bank.', { count }),
    ],
    [
      of('dismissed'),
      count => t('You dismissed the name for {{count}}.', { count }),
    ],
  ];
  return say
    .filter(([count]) => count > 0)
    .map(([count, text]) => text(count))
    .join(' ');
}
