import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

type ReviewDrawerProps = {
  onClose: () => void;
  children: ReactNode;
};

/**
 * The review lane on a window under 1800px: over the right of the account
 * page, below the bars above it, until closed. A transient surface: border and shadow.
 * Escape closes it, and focus goes into it when it opens.
 */
export function ReviewDrawer({ onClose, children }: ReviewDrawerProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    function onKeyDown(event: KeyboardEvent) {
      // A menu or dialog over the drawer closes first.
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  return (
    <View
      innerRef={ref}
      tabIndex={-1}
      role="dialog"
      aria-modal={false}
      aria-label={t('Needs you')}
      style={{
        position: 'absolute',
        // Below the title bar over the page's top.
        top: 36,
        right: 0,
        bottom: 0,
        width: 'min(480px, calc(100% - 40px))',
        zIndex: 100,
        padding: '16px 16px 0',
        backgroundColor: theme.pageBackground,
        borderLeft: `1px solid ${theme.tableBorder}`,
        boxShadow: `0 4px 16px ${theme.floatingShadow}`,
        outline: 'none',
      }}
    >
      {children}
    </View>
  );
}
