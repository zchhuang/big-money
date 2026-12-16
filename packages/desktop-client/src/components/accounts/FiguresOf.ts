import type { ReactNode } from 'react';

import type { DayFigures } from '@actual-app/core/server/transactions/figures';
import type { Query } from '@actual-app/core/shared/query';

import { useTransactionFigures } from '#hooks/useTransactionFigures';

type FiguresOfProps = {
  query: Query | null;
  children: (figures: DayFigures[] | undefined) => ReactNode;
};

/** Asks once for what a page's totals line and its day headings both show. */
export function FiguresOf({ query, children }: FiguresOfProps) {
  return children(useTransactionFigures(query));
}
