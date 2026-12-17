import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import {
  SvgCheveronDown,
  SvgCheveronRight,
} from '@actual-app/components/icons/v1';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { ShareGroup } from '@actual-app/core/shared/budget-month-shares';
import type { BudgetType } from '@actual-app/core/shared/budget-over-time';

import { Swatch } from '#components/charts/Swatch';
import { PrivacyFilter } from '#components/PrivacyFilter';

import { AfterBills } from './AfterBills';
import { Amount } from './Amount';
import { CategoryTable } from './CategoryTable';
import { GroupMonths } from './GroupMonths';
import { SERIES_COLORS } from './seriesColors';
import { ShareBar } from './ShareBar';
import { SHARE_COLUMNS } from './shareColumns';
import { useLinkedCategory } from './useBudgetLink';

type ShareGroupRowProps = {
  budgetType: BudgetType;
  group: ShareGroup;
  month: string;
  /** The amount the whole width of every group's bar stands for. */
  scale: number;
  /** Opens it, until the person says otherwise. */
  isOpenAtFirst: boolean;
  onSelectMonth: (month: string) => void;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
  onShowActivity: (categoryId: string) => void;
};

/** One group's part of the month; press it for its categories and months. */
export function ShareGroupRow({
  budgetType,
  group,
  month,
  scale,
  isOpenAtFirst,
  onSelectMonth,
  onBudgetAction,
  onShowActivity,
}: ShareGroupRowProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const [isOpened, setIsOpened] = useState<boolean | null>(null);
  // Once opened it stays, or covering a category would close it.
  const linked = useLinkedCategory();
  const isLinked = group.categories.some(({ id }) => id === linked);
  if ((isOpenAtFirst || isLinked) && isOpened === null) setIsOpened(true);
  const isOpen = isOpened === true;
  const { name, share, spent, budgeted, left, due, overspentCount } = group;
  const color = SERIES_COLORS[group.colorIndex];
  const Chevron = isOpen ? SvgCheveronDown : SvgCheveronRight;

  const title = (
    <span
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        minWidth: 0,
        textAlign: 'left',
      }}
    >
      <Swatch color={color} />
      <span
        style={{
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          fontWeight: 600,
        }}
      >
        {name}
      </span>
      <Chevron
        width={12}
        height={12}
        style={{ flexShrink: 0, color: theme.pageTextSubdued }}
      />
    </span>
  );
  const part = (
    <span style={{ ...styles.tnum, color: theme.pageTextSubdued }}>
      <PrivacyFilter>
        {share == null
          ? '–'
          : t('{{percent}}%', { percent: Math.round(share * 100) })}
      </PrivacyFilter>
    </span>
  );
  const over = !isOpen && overspentCount > 0 && (
    <span style={{ fontSize: 11, color: theme.budgetNumberNegative }}>
      {t('{{count}} overspent', { count: overspentCount })}
    </span>
  );
  const bar = (
    <ShareBar
      spent={spent}
      due={due}
      budgeted={budgeted}
      scale={scale}
      color={color}
    />
  );

  return (
    <View
      role="region"
      aria-label={name}
      style={{
        flexShrink: 0,
        borderTop: `1px solid ${theme.tableBorder}`,
        paddingBottom: isOpen ? 14 : 0,
      }}
    >
      <Button
        variant="bare"
        aria-expanded={isOpen}
        onPress={() => setIsOpened(!isOpen)}
        style={{
          display: 'grid',
          gridTemplateColumns: isNarrowWidth
            ? 'minmax(0, 1fr) auto'
            : SHARE_COLUMNS.desktop,
          alignItems: 'center',
          justifyContent: 'stretch',
          columnGap: 10,
          rowGap: 2,
          width: '100%',
          minHeight: 44,
          padding: isNarrowWidth ? '8px 0' : '6px 0',
          borderRadius: 2,
          fontSize: 14,
          textAlign: 'right',
        }}
      >
        {isNarrowWidth ? (
          <>
            {title}
            <span style={{ whiteSpace: 'nowrap' }}>
              <Amount value={spent} />
              <span style={{ color: theme.pageTextSubdued }}>
                {' / '}
                <Amount value={budgeted} />
              </span>
            </span>
            <span style={{ gridColumn: '1 / -1' }}>{bar}</span>
            <span
              style={{
                gridColumn: '1 / -1',
                display: 'flex',
                gap: 10,
                fontSize: 12,
              }}
            >
              {part}
              {over}
              <span style={{ marginLeft: 'auto' }}>
                <AfterBills left={left} due={due} />
              </span>
            </span>
          </>
        ) : (
          <>
            <span style={{ minWidth: 0 }}>
              {title}
              {over && (
                <span
                  style={{
                    display: 'block',
                    paddingLeft: 18,
                    textAlign: 'left',
                  }}
                >
                  {over}
                </span>
              )}
            </span>
            {part}
            {bar}
            <Amount value={spent} />
            <span style={{ color: theme.pageTextSubdued }}>
              <Amount value={budgeted} />
            </span>
            <span>
              <span
                style={{
                  color: left < 0 ? theme.budgetNumberNegative : undefined,
                }}
              >
                {left < 0 && '! '}
                <Amount value={left} />
              </span>
              <AfterBills left={left} due={due} />
            </span>
          </>
        )}
      </Button>
      {isOpen && (
        <View style={{ gap: 14 }}>
          <CategoryTable
            budgetType={budgetType}
            group={group}
            month={month}
            onBudgetAction={onBudgetAction}
            onShowActivity={onShowActivity}
          />
          <GroupMonths
            group={group}
            month={month}
            onSelectMonth={onSelectMonth}
          />
        </View>
      )}
    </View>
  );
}
