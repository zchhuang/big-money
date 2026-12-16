import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Dialog } from 'react-aria-components';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { SvgDotsHorizontalTriple } from '@actual-app/components/icons/v1';
import { Popover } from '@actual-app/components/popover';
import { View } from '@actual-app/components/view';

type PageMenuProps = {
  /** Each menu is given what closes it, and the first what opens the second. */
  children: (menu: { close: () => void; openSort: () => void }) => ReactNode;
  sortMenu: (close: () => void) => ReactNode;
};

/** The "…" button of an account page. */
export function PageMenu({ children, sortMenu }: PageMenuProps) {
  const { t } = useTranslation();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<'menu' | 'sort' | null>(null);
  const close = () => setOpen(null);

  return (
    <View style={{ flex: '0 0 auto' }}>
      <Button
        ref={triggerRef}
        variant="bare"
        aria-label={t('Account menu')}
        onPress={() => setOpen('menu')}
      >
        <SvgDotsHorizontalTriple
          width={15}
          height={15}
          style={{ transform: 'rotateZ(90deg)' }}
        />
      </Button>
      <Popover
        triggerRef={triggerRef}
        isOpen={open === 'menu'}
        onOpenChange={isOpen => {
          if (!isOpen) setOpen(now => (now === 'menu' ? null : now));
        }}
        style={{ minWidth: 275 }}
      >
        <Dialog aria-label={t('Account menu')}>
          {children({ close, openSort: () => setOpen('sort') })}
        </Dialog>
      </Popover>
      <Popover
        triggerRef={triggerRef}
        isOpen={open === 'sort'}
        onOpenChange={isOpen => {
          if (!isOpen) setOpen(null);
        }}
        style={{ minWidth: 275 }}
      >
        <Dialog aria-label={t('Sort by')}>{sortMenu(close)}</Dialog>
      </Popover>
    </View>
  );
}
