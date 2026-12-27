import { Trans, useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { theme } from '@actual-app/components/theme';
import type {
  CheckRow,
  CheckSection,
} from '@actual-app/core/shared/budget-check';
import type { GridFlag } from '@actual-app/core/shared/budget-year-grid';

import { CHECK_COLUMNS, CheckRowItem } from './CheckRowItem';

type CheckSectionPanelProps = {
  section: CheckSection;
  isSetting: boolean;
  onSet: (row: CheckRow) => void;
};

/** One kind of budget that does not fit, and the budgets of that kind. */
export function CheckSectionPanel({
  section: { kind, rows },
  isSetting,
  onSet,
}: CheckSectionPanelProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const text: Record<GridFlag, [string, string]> = {
    over: [
      t('Over budget most months'),
      t('Spent more than its budget in at least half of the last 12 months.'),
    ],
    rising: [
      t('Rising'),
      t(
        'The last 3 months are over the budget, and up 15% or more on the 3 before.',
      ),
    ],
    unused: [
      t('Mostly unused'),
      t('Usual and average months spend less than 60% of the budget.'),
    ],
    lumpy: [
      t('Lumpy'),
      t(
        'A few large months hold most of the spending. Keeping them outside the month may fit better than a monthly budget.',
      ),
    ],
  };
  const [title, description] = text[kind];
  const head = { fontSize: 12, color: theme.pageTextSubdued };
  return (
    <section
      aria-label={title}
      style={{
        backgroundColor: theme.tableBackground,
        border: `1px solid ${theme.tableBorder}`,
        borderRadius: 6,
      }}
    >
      <div style={{ padding: '12px 16px 6px' }}>
        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
          {title}{' '}
          <span style={{ ...head, fontSize: 13, fontWeight: 400 }}>
            {rows.length}
          </span>
        </h3>
        <p style={{ margin: 0, fontSize: 13, color: theme.pageTextSubdued }}>
          {description}
        </p>
      </div>
      <div role={isNarrowWidth ? undefined : 'table'} aria-label={title}>
        {!isNarrowWidth && (
          <div
            role="row"
            style={{
              ...head,
              display: 'grid',
              gridTemplateColumns: CHECK_COLUMNS,
              columnGap: 12,
              padding: '0 16px 4px',
            }}
          >
            <span role="columnheader">
              <Trans>Category</Trans>
            </span>
            <span role="columnheader">
              <Trans>Last 12 months</Trans>
            </span>
            <span role="columnheader" style={{ textAlign: 'right' }}>
              <Trans>Budget</Trans>
            </span>
            <span role="columnheader" style={{ textAlign: 'right' }}>
              <Trans>Usual</Trans>
            </span>
            <span role="columnheader" style={{ textAlign: 'right' }}>
              <Trans>Last 3</Trans>
            </span>
            <span role="columnheader" style={{ textAlign: 'right' }}>
              <Trans>Over</Trans>
            </span>
            <span role="columnheader" />
            <span role="columnheader" />
          </div>
        )}
        {rows.map(row => (
          <CheckRowItem
            key={row.id}
            kind={kind}
            row={row}
            isSetting={isSetting}
            onSet={onSet}
          />
        ))}
      </div>
    </section>
  );
}
