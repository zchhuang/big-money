import type { CSSProperties, ReactNode } from 'react';
import { Trans } from 'react-i18next';

import * as monthUtils from '@actual-app/core/shared/months';

import { PortfolioLink as TextLink } from '#components/portfolio/PortfolioLink';

type OutsideMonthRowProps = {
  month: string;
  style: CSSProperties;
  /** Spent and budgeted, as the other rows have them. */
  children: ReactNode;
};

/**
 * "Where it went"'s row for what is kept outside the month (L064), so the
 * rows still add up to the total. It opens the year's tally.
 */
export function OutsideMonthRow({
  month,
  style,
  children,
}: OutsideMonthRowProps) {
  const year = monthUtils.getYear(month);
  const isThisYear = year === monthUtils.getYear(monthUtils.currentMonth());
  return (
    <div data-testid="outside-the-month" style={style}>
      <span style={{ textAlign: 'left' }}>
        <TextLink
          to={isThisYear ? '/budget/one-offs' : `/budget/one-offs?year=${year}`}
        >
          <Trans>Outside the month</Trans>
        </TextLink>
      </span>
      {children}
    </div>
  );
}
