import { Trans, useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';

import { useResponsive } from '@actual-app/components/hooks/useResponsive';
import { AnimatedLoading } from '@actual-app/components/icons/AnimatedLoading';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';
import * as monthUtils from '@actual-app/core/shared/months';
import { useQuery } from '@tanstack/react-query';

import { MobileBackButton } from '#components/mobile/MobileBackButton';
import { MOBILE_NAV_HEIGHT } from '#components/mobile/MobileNavTabs';
import { MobilePageHeader, Page, PageHeader } from '#components/Page';
import { PortfolioLink as TextLink } from '#components/portfolio/PortfolioLink';
import { WealthAlert } from '#components/wealth/WealthAlert';
import { useNavigate } from '#hooks/useNavigate';

import { OneOffsAnswer } from './OneOffsAnswer';
import { OneOffsPayments } from './OneOffsPayments';
import { OneOffsTable } from './OneOffsTable';
import { useOneOffs } from './useOneOffs';
import { YearStepper } from './YearStepper';

/**
 * One-offs this year, `/budget/one-offs` (L064): what is kept outside the
 * month, by category and month, and the payments it is made of.
 */
export function OneOffsPage() {
  const { t } = useTranslation();
  const { isNarrowWidth } = useResponsive();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const current = monthUtils.getYear(monthUtils.currentMonth());
  const asked = params.get('year');
  const year = asked && /^\d{4}$/.test(asked) ? asked : current;
  const state = useOneOffs(year);
  const bounds = useQuery({
    queryKey: ['budget-over-time', 'bounds'],
    queryFn: () => send('get-budget-bounds'),
  });
  const first = bounds.data ? monthUtils.getYear(bounds.data.start) : year;
  const last = current > year ? current : year;
  const title = t('One-offs this year');

  return (
    <Page
      width="columns"
      header={
        isNarrowWidth ? (
          <MobilePageHeader
            title={t('One-offs')}
            leftContent={
              <MobileBackButton onPress={() => void navigate('/budget')} />
            }
          />
        ) : (
          <View>
            <nav
              aria-label={t('Up')}
              style={{
                marginLeft: 20,
                fontSize: 12,
                color: theme.pageTextSubdued,
              }}
            >
              <TextLink to="/budget">
                <Trans>Budget</Trans>
              </TextLink>
            </nav>
            <PageHeader title={title} />
          </View>
        )
      }
    >
      <View
        data-testid="one-offs"
        style={{
          marginTop: 10,
          flexShrink: 0,
          gap: 18,
          paddingBottom: isNarrowWidth ? MOBILE_NAV_HEIGHT + 20 : 24,
        }}
      >
        <View style={{ alignSelf: isNarrowWidth ? 'stretch' : 'start' }}>
          <YearStepper
            year={year}
            first={first < year ? first : year}
            last={last}
            onSelect={next =>
              setParams(next === current ? {} : { year: next }, {
                replace: true,
              })
            }
          />
        </View>
        {state.kind === 'loading' && (
          <View style={{ alignItems: 'center', padding: 30 }}>
            <AnimatedLoading
              aria-label={t('Loading the one-offs')}
              style={{ width: 20, height: 20, ...styles.delayedFadeIn }}
            />
          </View>
        )}
        {state.kind === 'failed' && (
          <WealthAlert onRetry={() => window.location.reload()}>
            <Trans>The one-offs could not be read.</Trans>
          </WealthAlert>
        )}
        {state.kind === 'none' && (
          <p style={{ margin: 0, maxWidth: '70ch', fontSize: 15 }}>
            <Trans>
              Nothing is kept outside the month yet. Budget setup puts one-offs
              and money moved to your own accounts in a group of their own,
              which this page counts.
            </Trans>
          </p>
        )}
        {state.kind === 'ready' &&
          (state.tally.payments.length === 0 ? (
            <p style={{ margin: 0, maxWidth: '70ch', fontSize: 15 }}>
              <Trans>Nothing outside the month in {{ year }}.</Trans>
            </p>
          ) : (
            <>
              <OneOffsAnswer tally={state.tally} />
              <OneOffsTable tally={state.tally} />
              <OneOffsPayments tally={state.tally} />
            </>
          ))}
      </View>
    </Page>
  );
}
