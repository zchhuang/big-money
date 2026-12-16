import React from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { SvgFilter } from '@actual-app/components/icons/v1';

type FiltersButtonProps = { onPress: () => void; label?: string };

export function FiltersButton({ onPress, label }: FiltersButtonProps) {
  const { t } = useTranslation();
  return (
    <Button variant="bare" onPress={onPress}>
      <SvgFilter
        style={{ width: 12, height: 12, marginRight: 5, flexShrink: 0 }}
      />{' '}
      {label ?? t('Filter')}
    </Button>
  );
}
