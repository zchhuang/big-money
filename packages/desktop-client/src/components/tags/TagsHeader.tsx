import React from 'react';
import { useTranslation } from 'react-i18next';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';

import { Cell, SelectCell, TableHeader } from '#components/table';
import { useSelectedDispatch, useSelectedItems } from '#hooks/useSelected';

export function TagsHeader() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const selectedItems = useSelectedItems();
  const dispatchSelected = useSelectedDispatch();

  return (
    <TableHeader height={isNarrowWidth ? 44 : undefined}>
      <SelectCell
        exposed
        style={isNarrowWidth ? { width: 44 } : undefined}
        buttonProps={{ 'aria-label': t('Select all tags') }}
        focused={false}
        selected={selectedItems.size > 0}
        onSelect={e =>
          dispatchSelected({ type: 'select-all', isRangeSelect: e.shiftKey })
        }
      />
      <Cell value={t('Tag')} width={isNarrowWidth ? 'flex' : 250} />
      {!isNarrowWidth && <Cell value={t('Description')} width="flex" />}
    </TableHeader>
  );
}
