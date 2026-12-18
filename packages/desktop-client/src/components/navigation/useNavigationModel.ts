import { useTranslation } from 'react-i18next';

import { useSidebarMenuItemDetails } from '#components/sidebar/useSidebarMenuItemDetails';
import { useSidebarMenu } from '#hooks/useSidebarMenu';

import { getNavigationModel } from './navigationModel';
import type { NavigationModel } from './navigationModel';

export function useNavigationModel(): NavigationModel {
  const { t } = useTranslation();
  const { sidebarItems, settingsItems } = useSidebarMenu();
  const details = useSidebarMenuItemDetails();
  const titles = {
    wealth: details.wealth.title,
    budget: details.budget.title,
    accounts: details.accounts.title,
    portfolio: details.portfolio.title,
    review: details.review.title,
    reports: details.reports.title,
    schedules: details.schedules.title,
    owed: details.owed.title,
    alerts: details.alerts.title,
    payees: details.payees.title,
    tags: details.tags.title,
    rules: details.rules.title,
    connections: details.connections.title,
    settings: details.settings.title,
  };
  return getNavigationModel({
    sidebarItems,
    moreItems: settingsItems,
    titles,
    t,
  });
}
