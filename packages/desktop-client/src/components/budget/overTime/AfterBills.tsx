import { Trans } from 'react-i18next';

import { theme } from '@actual-app/components/theme';

import { Amount } from './Amount';

/** Under what is left: what of it stays once the bills are paid. */
export function AfterBills({ left, due }: { left: number; due: number }) {
  if (due === 0) return null;
  const after = left - due;
  return (
    <span
      style={{
        display: 'block',
        fontSize: 11,
        whiteSpace: 'nowrap',
        color: after < 0 ? theme.budgetNumberNegative : theme.pageTextSubdued,
      }}
    >
      <Trans>
        <Amount value={after} /> after bills
      </Trans>
    </span>
  );
}
