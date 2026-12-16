import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Popover } from '@actual-app/components/popover';
import { styles } from '@actual-app/components/styles';
import type { OverTimeCategory } from '@actual-app/core/shared/budget-over-time';

import { CoverMenu } from '#components/budget/envelope/CoverMenu';
import { useFormat } from '#hooks/useFormat';

import { Amount } from './Amount';

type CoverButtonProps = {
  category: OverTimeCategory;
  month: string;
  onBudgetAction: (month: string, action: string, arg?: unknown) => void;
};

/** The page's one gold action: cover the most overspent category. */
export function CoverButton({
  category: { id, name, left },
  month,
  onBudgetAction,
}: CoverButtonProps) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const format = useFormat();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Button
        ref={triggerRef}
        variant="primary"
        onPress={() => setIsOpen(true)}
        style={{
          minHeight: isNarrowWidth ? styles.mobileMinHeight : undefined,
        }}
      >
        {t('Cover {{name}}', { name })}&nbsp;(
        <Amount value={left} />)
      </Button>
      <Popover
        triggerRef={triggerRef}
        placement="bottom end"
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        style={{ width: 220 }}
      >
        <CoverMenu
          categoryId={id}
          initialAmount={left}
          onClose={() => setIsOpen(false)}
          onSubmit={(amount, from) =>
            onBudgetAction(month, 'cover-overspending', {
              to: id,
              from,
              amount,
              currencyCode: format.currency.code,
            })
          }
        />
      </Popover>
    </>
  );
}
