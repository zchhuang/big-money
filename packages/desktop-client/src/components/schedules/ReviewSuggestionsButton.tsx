import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';

import { pushModal } from '#modals/modalsSlice';
import { useDispatch } from '#redux';

import { useScheduleSuggestionCount } from './useScheduleSuggestionCount';

type ReviewSuggestionsButtonProps = Pick<
  ComponentProps<typeof Button>,
  'style'
>;

/** Opens the review window; absent when there is nothing to review. */
export function ReviewSuggestionsButton({
  style,
}: ReviewSuggestionsButtonProps) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const count = useScheduleSuggestionCount();
  if (count === 0) return null;
  return (
    <Button
      style={style}
      onPress={() =>
        dispatch(pushModal({ modal: { name: 'schedules-discover' } }))
      }
    >
      {count === 1
        ? t('Review 1 suggestion')
        : t('Review {{count}} suggestions', { count })}
    </Button>
  );
}
