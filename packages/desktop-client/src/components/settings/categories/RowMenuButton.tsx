import { useRef, useState } from 'react';

import { Button } from '@actual-app/components/button';
import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { SvgDotsHorizontalTriple } from '@actual-app/components/icons/v1';
import { Menu } from '@actual-app/components/menu';
import type { MenuItem } from '@actual-app/components/menu';
import { Popover } from '@actual-app/components/popover';
import { styles } from '@actual-app/components/styles';

type RowMenuButtonProps = {
  label: string;
  items: MenuItem[];
  /** Gives back true to keep the menu open, with other items. */
  onSelect: (item: string) => boolean | void;
  onClose?: () => void;
};

/** The actions on one row, behind one button. */
export function RowMenuButton({
  label,
  items,
  onSelect,
  onClose,
}: RowMenuButtonProps) {
  const { isNarrowWidth } = useResponsive();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);

  function close() {
    setIsOpen(false);
    onClose?.();
  }

  return (
    <>
      <Button
        ref={triggerRef}
        variant="bare"
        aria-label={label}
        onPress={() => setIsOpen(true)}
        style={{
          flexShrink: 0,
          ...(isNarrowWidth && {
            width: styles.mobileMinHeight,
            height: styles.mobileMinHeight,
          }),
        }}
      >
        <SvgDotsHorizontalTriple width={15} height={15} />
      </Button>
      <Popover
        triggerRef={triggerRef}
        placement="bottom end"
        isOpen={isOpen}
        onOpenChange={open => {
          if (!open) close();
        }}
        style={{ minWidth: 180, maxHeight: 360, overflowY: 'auto' }}
      >
        <Menu
          // The other items start from their first one.
          key={items.length}
          items={items}
          onMenuSelect={item => {
            if (!onSelect(item)) close();
          }}
        />
      </Popover>
    </>
  );
}
