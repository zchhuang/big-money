import type { ComponentType, SVGProps } from 'react';
import { useTranslation } from 'react-i18next';

import {
  SvgChartArea,
  SvgChartPie,
  SvgCog,
  SvgInboxCheck,
  SvgLibrary,
  SvgMoneyBag,
  SvgNotifications,
  SvgPiggyBank,
  SvgReports,
  SvgTag,
  SvgTuning,
  SvgUserGroup,
  SvgWallet,
} from '@actual-app/components/icons/v1';
import { SvgCalendar3 } from '@actual-app/components/icons/v2';

import type { SidebarMenuItemId } from './sidebarMenu';

type SidebarMenuItemDetails = {
  title: string;
  Icon:
    | ComponentType<SVGProps<SVGElement>>
    | ComponentType<SVGProps<SVGSVGElement>>;
};

export function useSidebarMenuItemDetails(): Record<
  SidebarMenuItemId,
  SidebarMenuItemDetails
> {
  const { t } = useTranslation();

  return {
    wealth: { title: t('Wealth'), Icon: SvgChartArea },
    budget: { title: t('Budget'), Icon: SvgWallet },
    accounts: { title: t('Accounts'), Icon: SvgPiggyBank },
    portfolio: { title: t('Portfolio'), Icon: SvgChartPie },
    review: { title: t('Review'), Icon: SvgInboxCheck },
    reports: { title: t('Reports'), Icon: SvgReports },
    schedules: { title: t('Schedules'), Icon: SvgCalendar3 },
    owed: { title: t('Owed to me'), Icon: SvgMoneyBag },
    alerts: { title: t('Alerts'), Icon: SvgNotifications },
    payees: { title: t('Payees'), Icon: SvgUserGroup },
    tags: { title: t('Tags'), Icon: SvgTag },
    rules: { title: t('Rules'), Icon: SvgTuning },
    connections: { title: t('Connections'), Icon: SvgLibrary },
    settings: { title: t('Settings'), Icon: SvgCog },
  };
}
