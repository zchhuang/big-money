import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { css } from '@emotion/css';

import { Page } from '#components/Page';
import { EditableBudgetName } from '#components/sidebar/BudgetName';
import { getSidebarMenuItemPath } from '#components/sidebar/sidebarMenu';
import { useSidebarMenuItemDetails } from '#components/sidebar/useSidebarMenuItemDetails';
import { Wordmark } from '#components/Wordmark';
import { useSidebarMenu } from '#hooks/useSidebarMenu';

export function MorePage() {
  const { t } = useTranslation();
  const { availableItems, sidebarItems } = useSidebarMenu();
  const itemDetails = useSidebarMenuItemDetails();
  return (
    <Page header={t('More')}>
      <View style={{ padding: 20, paddingBottom: 80, gap: 24 }}>
        <Wordmark />
        <EditableBudgetName />
        <nav
          aria-label={t('More pages')}
          className={css({
            display: 'flex',
            flexDirection: 'column',
            borderTop: `1px solid ${theme.tableBorder}`,
          })}
        >
          {[
            ['/transactions/new', t('Add transaction')],
            ...availableItems
              .filter(item => item.id !== 'budget' && item.id !== 'reports')
              .map(item => [
                getSidebarMenuItemPath(
                  item.id,
                  sidebarItems.some(visible => visible.id === item.id),
                ),
                itemDetails[item.id].title,
              ]),
            ['/settings', t('Settings')],
            ['/notifications', t('Notifications')],
          ].map(([path, label]) => (
            <NavLink
              key={path}
              to={path}
              className={css({
                minHeight: 52,
                padding: '16px 0',
                color: theme.pageText,
                borderBottom: `1px solid ${theme.tableBorder}`,
                textDecoration: 'none',
              })}
            >
              {label}
            </NavLink>
          ))}
        </nav>
      </View>
    </Page>
  );
}
