import { useTranslation } from 'react-i18next';

import { SvgCheckmark } from '@actual-app/components/icons/v1';
import { Menu } from '@actual-app/components/menu';

export type Sort = { field: string; ascDesc: 'asc' | 'desc' };

type SortMenuProps = {
  sort: Sort | null;
  onSort: (field: string, ascDesc: Sort['ascDesc']) => void;
  /** Back to the newest first, which is what a page opens with. */
  onReset: () => void;
};

/** The orders for an account page's rows; picking the one in use reverses it. */
export function SortMenu({ sort, onSort, onReset }: SortMenuProps) {
  const { t } = useTranslation();
  const { field, ascDesc } = sort ?? { field: 'date', ascDesc: 'desc' };
  const orders: Record<string, { text: string } & Sort> = {
    newest: { text: t('Newest first'), field: 'date', ascDesc: 'desc' },
    oldest: { text: t('Oldest first'), field: 'date', ascDesc: 'asc' },
    payment: {
      text: t('Largest money out first'),
      field: 'payment',
      ascDesc: 'asc',
    },
    deposit: {
      text: t('Largest money in first'),
      field: 'deposit',
      ascDesc: 'desc',
    },
    payee: { text: t('Payee'), field: 'payee', ascDesc: 'asc' },
    notes: { text: t('Notes'), field: 'notes', ascDesc: 'asc' },
    category: { text: t('Category'), field: 'category', ascDesc: 'asc' },
    account: { text: t('Account'), field: 'account', ascDesc: 'asc' },
    cleared: { text: t('Uncleared first'), field: 'cleared', ascDesc: 'asc' },
  };
  const reversible = ['payee', 'notes', 'category', 'account'];

  return (
    <Menu
      items={Object.entries(orders).map(([name, order]) => {
        const isCurrent =
          order.field === field &&
          (order.ascDesc === ascDesc || reversible.includes(name));
        return {
          name,
          text:
            isCurrent && reversible.includes(name)
              ? ascDesc === 'asc'
                ? t('{{order}}, A to Z', { order: order.text })
                : t('{{order}}, Z to A', { order: order.text })
              : order.text,
          ...(isCurrent && { icon: SvgCheckmark }),
        };
      })}
      onMenuSelect={name => {
        const order = orders[name];
        if (name === 'newest') {
          onReset();
        } else if (reversible.includes(name) && order.field === field) {
          onSort(field, ascDesc === 'asc' ? 'desc' : 'asc');
        } else {
          onSort(order.field, order.ascDesc);
        }
      }}
    />
  );
}
