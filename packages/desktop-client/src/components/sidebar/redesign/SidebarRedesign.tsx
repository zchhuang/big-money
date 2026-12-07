import { useTranslation } from 'react-i18next';

import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';

import { SidebarShell } from '#components/sidebar/SidebarShell';

import { AccountsSection } from './AccountsSection';
import { SidebarFooter } from './SidebarFooter';
import { SidebarHeader } from './SidebarHeader';

const DEFAULT_SIDEBAR_WIDTH = 270;

export function SidebarRedesign() {
  const { t } = useTranslation();

  return (
    <SidebarShell
      defaultWidth={DEFAULT_SIDEBAR_WIDTH}
      className="sidebar-redesign"
    >
      <View
        role="navigation"
        aria-label={t('Sidebar')}
        style={{ flex: 1, minHeight: 0 }}
      >
        <SidebarHeader />

        <View
          style={{
            height: 1,
            margin: `${spacing.sm}px ${spacing.md}px`,
            backgroundColor: theme.sidebarBorder,
            flexShrink: 0,
          }}
        />

        <AccountsSection />

        <SidebarFooter />
      </View>
    </SidebarShell>
  );
}
