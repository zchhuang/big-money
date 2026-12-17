import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';
import type { AiSettings } from '@actual-app/core/types/models';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { Link } from '#components/common/Link';
import { payeeQueries } from '#payees';

import { describeNamesStopped } from './describeNamesStopped';
import { describeRenamed } from './describeRenamed';
import type { useRenameAllPayees } from './useRenameAllPayees';
import { whyNotAsk } from './whyNotAsk';

type RenameAllNoteProps = {
  rename: ReturnType<typeof useRenameAllPayees>;
};

/**
 * Beside Rename all: what it does and sends, before it is pressed, then what
 * came of it. Also what was tidied unasked, with its Undo.
 */
export function RenameAllNote({
  rename: { isRenaming, outcome, hasFailed },
}: RenameAllNoteProps) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: tidied } = useQuery(payeeQueries.tidied());
  const [settings, setSettings] = useState<AiSettings | null>(null);

  useEffect(() => {
    let isCurrent = true;
    send('inference-settings-get').then(
      found => {
        if (isCurrent && found && 'data' in found) setSettings(found.data);
      },
      // Without the server nothing is sent, and names are still tidied.
      () => undefined,
    );
    return () => {
      isCurrent = false;
    };
  }, []);

  async function undoTidied() {
    await send('payees-tidied-undo');
    await queryClient.invalidateQueries({ queryKey: payeeQueries.lists() });
  }

  const isAiUsed = settings !== null && !whyNotAsk(settings);
  const isGemini = settings?.provider === 'gemini';
  const stopped = outcome?.stopped && describeNamesStopped(t, outcome.stopped);

  return (
    <View
      style={{
        ...styles.smallText,
        gap: spacing.xs,
        lineHeight: 1.5,
        color: theme.pageTextSubdued,
        maxWidth: 720,
      }}
    >
      <View role="status">
        {isRenaming ? (
          <Text>
            {isAiUsed
              ? t('Asking AI what these businesses are called')
              : t('Tidying names')}
          </Text>
        ) : outcome ? (
          <Text style={{ color: theme.pageText }}>
            {[describeRenamed(t, outcome), stopped?.text]
              .filter(Boolean)
              .join(' ')}
            {stopped?.isFixedInSettings && (
              <>
                {' '}
                <Link variant="internal" to="/settings/general">
                  <Trans>Open Settings</Trans>
                </Link>
              </>
            )}
          </Text>
        ) : (
          <Text>
            <Trans>
              Rename all replaces the bank's wording and joins payees that end
              up with one name.
            </Trans>{' '}
            {isAiUsed &&
              (isGemini
                ? t(
                    "It sends the names you have not changed to Google's Gemini, and nothing else.",
                  )
                : t(
                    'It sends the names you have not changed to your own AI server, and nothing else.',
                  ))}
            {isAiUsed &&
              settings.sendAllNames &&
              ` ${t("People's names are included.")}`}
            {isAiUsed &&
              isGemini &&
              settings.geminiTier === 'free' &&
              ` ${t('Google may use them to improve its products, and people may read them.')}`}
          </Text>
        )}
      </View>
      {hasFailed && (
        <Text role="alert" style={{ color: theme.errorText }}>
          <Trans>That did not work. Try again.</Trans>
        </Text>
      )}
      {!!tidied?.shared && (
        <Text>
          {tidied.shared === 1
            ? t(
                "1 payee keeps the bank's wording, as its tidy name is another payee's too.",
              )
            : t(
                "{{count}} payees keep the bank's wording, as their tidy name is another payee's too.",
                { count: tidied.shared },
              )}
        </Text>
      )}
      {!!tidied?.tidied && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing.xs,
          }}
        >
          <Text>
            {tidied.tidied === 1
              ? t('1 name was tidied for you.')
              : t('{{count}} names were tidied for you.', {
                  count: tidied.tidied,
                })}
          </Text>
          <Button
            variant="bare"
            aria-label={t('Undo the tidied names')}
            onPress={undoTidied}
          >
            <Trans>Undo</Trans>
          </Button>
        </View>
      )}
    </View>
  );
}
