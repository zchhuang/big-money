import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';

import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { css } from '@emotion/css';

import { UnreadCount } from '#components/alerts/UnreadCount';
import {
  ALERTS_PATH,
  SCHEDULES_PATH,
} from '#components/navigation/navigationModel';
import { useNavigationModel } from '#components/navigation/useNavigationModel';
import { Page } from '#components/Page';
import { SuggestionCount } from '#components/schedules/SuggestionCount';
import { EditableBudgetName } from '#components/sidebar/BudgetName';
import { Wordmark } from '#components/Wordmark';

export function MorePage() {
  const { t } = useTranslation();
  const { phoneMore } = useNavigationModel();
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
          {phoneMore.map(({ path, label }) => (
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
              {path === ALERTS_PATH && <UnreadCount />}
              {path === SCHEDULES_PATH && <SuggestionCount />}
            </NavLink>
          ))}
        </nav>
      </View>
    </Page>
  );
}
