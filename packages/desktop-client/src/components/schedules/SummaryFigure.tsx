import type { ReactNode } from 'react';

import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';

import { FinancialText } from '#components/FinancialText';

import { SubduedLine } from './SubduedLine';

type SummaryFigureProps = {
  title: string;
  value: ReactNode;
  note: ReactNode;
  color?: string;
  testId?: string;
  children?: ReactNode;
};

/** One of the month's figures: what it is, the figure, and a note. */
export function SummaryFigure({
  title,
  value,
  note,
  color,
  testId,
  children,
}: SummaryFigureProps) {
  return (
    <div
      style={{
        minWidth: 0,
        padding: '12px 16px',
        backgroundColor: theme.tableBackground,
      }}
    >
      <SubduedLine>{title}</SubduedLine>
      <FinancialText
        as="div"
        data-testid={testId}
        title={typeof value === 'string' ? value : undefined}
        style={{
          ...styles.ellipsisText,
          fontSize: 22,
          fontWeight: 500,
          lineHeight: 1.3,
          color,
        }}
      >
        {value}
      </FinancialText>
      <SubduedLine>{note}</SubduedLine>
      {children}
    </div>
  );
}
