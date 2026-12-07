import { useParams } from 'react-router';

import { useDashboardPages } from '#hooks/useDashboardPages';

import { MobileNavTabs } from './MobileNavTabs';

export function MobileDashboardNavTabs() {
  const { dashboardId } = useParams<{ dashboardId: string }>();
  const { data: dashboards = [] } = useDashboardPages();

  return dashboards.some(dashboard => dashboard.id === dashboardId) ? (
    <MobileNavTabs />
  ) : null;
}
