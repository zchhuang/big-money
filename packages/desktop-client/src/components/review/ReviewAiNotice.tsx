import { Trans, useTranslation } from 'react-i18next';

import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';

import { Link } from '#components/common/Link';

import { describeAiProblem } from './reviewMessages';

type ReviewAiNoticeProps = {
  /** Why the AI stopped, as the last round of asking reported it. */
  stopped: { reason: string; problem: string | null } | null;
  /** Whether the person asked for AI here, with Categorize. */
  hasAsked: boolean;
};

/**
 * One quiet line when AI suggestions are on but cannot arrive. The queue works
 * without them, so it is a note and not an error, and with AI off there is
 * nothing to say until they press Categorize.
 */
export function ReviewAiNotice({ stopped, hasAsked }: ReviewAiNoticeProps) {
  const { t } = useTranslation();
  const problem = stopped && describeAiProblem(t, stopped, hasAsked);
  if (!problem) return null;
  return (
    <Text style={{ fontSize: 13, color: theme.pageTextSubdued }}>
      {problem.text}
      {problem.isFixedInSettings && (
        <>
          {' '}
          <Link
            variant="internal"
            to="/settings/general"
            style={{ whiteSpace: 'nowrap' }}
          >
            <Trans>Open Settings</Trans>
          </Link>
        </>
      )}
    </Text>
  );
}
