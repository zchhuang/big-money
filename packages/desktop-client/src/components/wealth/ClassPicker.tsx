import { useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { Menu } from '@actual-app/components/menu';
import { Popover } from '@actual-app/components/popover';
import { theme } from '@actual-app/components/theme';
import { WEALTH_CLASSES } from '@actual-app/core/shared/wealth/wealthModel';
import type { WealthAccount } from '@actual-app/core/shared/wealth/wealthModel';

import { useSyncedPref } from '#hooks/useSyncedPref';

import { classLabel } from './wealthLabels';

/** Says an account is kept by hand, and lets the person say what it is. */
export function ClassPicker({ account }: { account: WealthAccount }) {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const [, setClass] = useSyncedPref(`wealth-class-${account.id}`);
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={triggerRef}
        variant="bare"
        aria-label={t('Entered by hand. Change the group of {{name}}', {
          name: account.name,
        })}
        onPress={() => setIsOpen(true)}
        style={{
          padding: '0 4px',
          minHeight: isNarrowWidth ? 40 : undefined,
          fontSize: 12,
          color: theme.pageTextSubdued,
        }}
      >
        <Trans>by hand</Trans>
      </Button>
      <Popover
        triggerRef={triggerRef}
        placement="bottom start"
        isOpen={isOpen}
        onOpenChange={setIsOpen}
      >
        <Menu
          items={[
            { type: Menu.label, name: 'group', text: t('Show under') },
            ...WEALTH_CLASSES.map(entry => ({
              name: entry,
              text:
                entry === account.class
                  ? `${classLabel(t, entry)} ✓`
                  : classLabel(t, entry),
            })),
          ]}
          onMenuSelect={entry => {
            setIsOpen(false);
            setClass(entry);
          }}
        />
      </Popover>
    </>
  );
}
