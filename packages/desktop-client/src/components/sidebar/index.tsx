import { useEffect, useRef } from 'react';
import { FocusScope, useOverlay } from 'react-aria';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';

import { APP_NAVIGATION_HEIGHT } from '#components/AppNavigation';
import { isOutsideOverlayIgnore } from '#components/common/overlayIgnore';
import { useFeatureFlag } from '#hooks/useFeatureFlag';

import { SidebarRedesign } from './redesign/SidebarRedesign';
import { Sidebar } from './Sidebar';
import { useSidebar } from './SidebarProvider';

export function FloatableSidebar() {
  const { t } = useTranslation();
  const newSidebarUIEnabled = useFeatureFlag('newSidebarUI');
  const { hidden, setHidden } = useSidebar();
  const location = useLocation();
  const { isNarrowWidth } = useResponsive();
  const ref = useRef<HTMLDivElement>(null);
  const isOpen = !hidden && !isNarrowWidth;
  const { overlayProps } = useOverlay(
    {
      isOpen,
      isDismissable: true,
      onClose: () => setHidden(true),
      // The trigger toggles the panel itself, and layers that mark themselves
      // to be ignored (a guided tour over the panel) must not close it.
      shouldCloseOnInteractOutside: element =>
        !element.closest('#account-navigation-trigger') &&
        isOutsideOverlayIgnore(element),
    },
    ref,
  );

  useEffect(() => setHidden(true), [location.pathname, setHidden]);

  if (!isOpen) return null;

  return (
    <FocusScope autoFocus restoreFocus>
      <View
        {...overlayProps}
        ref={ref}
        role="dialog"
        aria-label={t('Account navigation')}
        data-testid="account-navigation"
        style={{
          position: 'absolute',
          top: APP_NAVIGATION_HEIGHT,
          bottom: 8,
          zIndex: 1001,
          border: `1px solid ${theme.tableBorder}`,
          borderRadius: '0 6px 6px 0',
          overflow: 'hidden',
          ...styles.shadowLarge,
        }}
      >
        {newSidebarUIEnabled ? <SidebarRedesign /> : <Sidebar />}
      </View>
    </FocusScope>
  );
}
