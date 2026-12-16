import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button, ButtonWithLoading } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';
import {
  countPlan,
  movableCategories,
  planStandardSet,
  suggestChoice,
} from '@actual-app/core/shared/categorization/standard-set';
import type { StandardChoice } from '@actual-app/core/shared/categorization/standard-set';
import { useQueryClient } from '@tanstack/react-query';

import { categoryQueries } from '#budget';
import { useCategories } from '#hooks/useCategories';
import { addNotification } from '#notifications/notificationsSlice';
import { useDispatch } from '#redux';
import { undo } from '#undo';

import { OwnCategoriesList } from './OwnCategoriesList';
import { StandardSetList } from './StandardSetList';

/** Where each of the person's categories goes, for them to decide. */
export function StandardCategories() {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const {
    data: { grouped: groups } = { grouped: [] },
    isPlaceholderData: isLoading,
  } = useCategories();
  // What they changed; until then, the suggestion.
  const [draft, setDraft] = useState<StandardChoice | null>(null);
  const [isApplying, setIsApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (isLoading) return null;

  const own = movableCategories(groups);
  const chosen = draft ?? suggestChoice(groups);
  // One may have been deleted elsewhere since it was chosen.
  const ids = new Set(own.map(category => category.id));
  const choice = {
    ...chosen,
    moves: Object.fromEntries(
      Object.entries(chosen.moves).filter(([id]) => ids.has(id)),
    ),
  };
  const plan = planStandardSet(groups, choice);
  const { added, renamed, moved, joined } = countPlan(groups, plan);
  const hasChanges = added + renamed + moved + joined > 0;

  function onMove(id: string, key: string | null) {
    const { [id]: _, ...moves } = choice.moves;
    setDraft({
      included:
        key && !choice.included.includes(key)
          ? [...choice.included, key]
          : choice.included,
      moves: key ? { ...moves, [id]: key } : moves,
    });
  }

  function onInclude(key: string, isIncluded: boolean) {
    setDraft(
      isIncluded
        ? { ...choice, included: [...choice.included, key] }
        : {
            included: choice.included.filter(other => other !== key),
            // What was going there stays as it is.
            moves: Object.fromEntries(
              Object.entries(choice.moves).filter(([, to]) => to !== key),
            ),
          },
    );
  }

  async function onApply() {
    setIsApplying(true);
    setError(null);
    try {
      const result = await send('categorization-apply-standard-set', choice);
      await queryClient.invalidateQueries({
        queryKey: categoryQueries.lists(),
      });
      if ('error' in result) {
        setError(
          t('Your categories changed in the meantime. Look again, then apply.'),
        );
        return;
      }
      setDraft(null);
      dispatch(
        addNotification({
          notification: {
            type: 'message',
            message: t('Your categories are up to date.'),
            button: { title: t('Undo'), action: undo },
          },
        }),
      );
    } catch {
      setError(t('The categories could not be changed. Try again.'));
    } finally {
      setIsApplying(false);
    }
  }

  const summary = [
    added > 0 && t('{{count}} added', { count: added }),
    renamed > 0 && t('{{count}} renamed', { count: renamed }),
    moved > 0 && t('{{count}} moved to another group', { count: moved }),
    joined > 0 && t('{{count}} merged into another', { count: joined }),
  ].filter(Boolean);

  return (
    <>
      <OwnCategoriesList own={own} moves={choice.moves} onMove={onMove} />
      <StandardSetList plan={plan} own={own} onInclude={onInclude} />
      <View style={{ gap: spacing.md }}>
        <Text style={{ ...styles.smallText, lineHeight: 1.5 }} role="status">
          {hasChanges ? summary.join(', ') : t('Nothing to change.')}
        </Text>
        <Text
          style={{
            ...styles.smallText,
            lineHeight: 1.5,
            color: theme.settingsCardTextSubdued,
          }}
        >
          <Trans>
            Transactions, rules and budgeted amounts follow a merged category.
            Its notes and budget goals do not. Undo takes it all back.
          </Trans>
        </Text>
        {error && (
          <Text
            role="alert"
            style={{ ...styles.smallText, color: theme.errorText }}
          >
            {error}
          </Text>
        )}
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <ButtonWithLoading
            variant="primary"
            isLoading={isApplying}
            isDisabled={!hasChanges}
            onPress={onApply}
          >
            <Trans>Apply</Trans>
          </ButtonWithLoading>
          {draft && (
            <Button isDisabled={isApplying} onPress={() => setDraft(null)}>
              <Trans>Back to suggestions</Trans>
            </Button>
          )}
        </View>
      </View>
    </>
  );
}
