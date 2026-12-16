import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';

import { Page } from '#components/Page';
import type { PageWidth } from '#components/PageFrame';
import { useSidebarMenu } from '#hooks/useSidebarMenu';

import { getSidebarMenuItemPath, isSettingsSection } from './sidebarMenu';
import type { SidebarMenuItemId } from './sidebarMenu';
import { useSidebarMenuItemDetails } from './useSidebarMenuItemDetails';

type SidebarMenuRouteProps = {
  id: SidebarMenuItemId;
  isInSettings?: boolean;
  /** When the page is called something other than its place in the menu. */
  title?: string;
  width?: PageWidth;
  children: ReactNode;
};

export function SidebarMenuRoute({
  id,
  isInSettings = false,
  title,
  width,
  children,
}: SidebarMenuRouteProps) {
  const { isNarrowWidth } = useResponsive();
  const { sidebarItems } = useSidebarMenu();
  const itemDetails = useSidebarMenuItemDetails();
  const location = useLocation();

  const isSection = isSettingsSection(id);
  const isMobilePage = isNarrowWidth && !isSection;
  const isSettingsPage =
    isSection && (isNarrowWidth || !sidebarItems.some(item => item.id === id));

  if (isSettingsPage !== isInSettings) {
    return (
      <Navigate
        to={{
          pathname: getSidebarMenuItemPath(id, isInSettings),
          search: location.search,
          hash: location.hash,
        }}
        state={location.state}
        replace
      />
    );
  }

  if (isInSettings || isMobilePage) {
    return children;
  }

  return (
    <Page width={width} header={title ?? itemDetails[id].title}>
      {children}
    </Page>
  );
}
