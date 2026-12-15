import { useTranslation } from 'react-i18next';

import { useSidebarMenuItemDetails } from '#components/sidebar/useSidebarMenuItemDetails';
import { useSidebarMenu } from '#hooks/useSidebarMenu';

import { getNavigationModel } from './navigationModel';
import type { NavigationModel } from './navigationModel';

export function useNavigationModel(): NavigationModel {
  const { t } = useTranslation();
  const { items: availableItems, sidebarItems } = useSidebarMenu();
  const itemDetails = useSidebarMenuItemDetails();
  const titles = {
    wealth: itemDetails.wealth.title,
    budget: itemDetails.budget.title,
    review: itemDetails.review.title,
    reports: itemDetails.reports.title,
    schedules: itemDetails.schedules.title,
    payees: itemDetails.payees.title,
    tags: itemDetails.tags.title,
    rules: itemDetails.rules.title,
    connections: itemDetails.connections.title,
  };
  return getNavigationModel({ availableItems, sidebarItems, titles, t });
}
