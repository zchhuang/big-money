import { Trans, useTranslation } from 'react-i18next';

import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import type { ReviewQueueItem } from '@actual-app/core/server/categorization/app';

import { Link } from '#components/common/Link';

import { ReviewAiNotice } from './ReviewAiNotice';
import {
  describeNoSuggestion,
  describeReviewProblem,
  isWithheldFromAi,
} from './reviewMessages';
import type { ReviewProblem, ReviewRowOutcome } from './useReviewQueue';

type ReviewRowResultProps = {
  item: ReviewQueueItem;
  result: ReviewRowOutcome;
  problem: ReviewProblem | null;
  isNarrow: boolean;
};

/**
 * What came of Categorize on a row that stayed in the queue, under that row:
 * the message above the list can be a long scroll away. That one is announced,
 * so this one is not a live region.
 */
export function ReviewRowResult({
  item,
  result,
  problem,
  isNarrow,
}: ReviewRowResultProps) {
  const { t } = useTranslation();
  return (
    <View
      data-testid="review-row-result"
      style={{
        // Under the payee, past the checkbox and, on desktop, the date.
        padding: isNarrow ? '0 10px 10px 44px' : '0 12px 10px 144px',
      }}
    >
      {problem ? (
        <Text style={{ fontSize: 13, color: theme.errorText }}>
          {describeReviewProblem(t, problem)}
        </Text>
      ) : result.stopped ? (
        <ReviewAiNotice stopped={result.stopped} hasAsked />
      ) : (
        <Text style={{ fontSize: 13, color: theme.tableText }}>
          {describeNoSuggestion(t, item)}
          {isWithheldFromAi(item) && (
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
      )}
    </View>
  );
}
