import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { AnimatedLoading } from '@actual-app/components/icons/AnimatedLoading';
import { Paragraph } from '@actual-app/components/paragraph';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { spacing } from '@actual-app/components/tokens';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';
import type { PayeeNameSuggestions } from '@actual-app/core/server/payees/suggest-names';
import type { AiFailure, AiSettings } from '@actual-app/core/types/models';
import { useQueryClient } from '@tanstack/react-query';

import {
  Modal,
  ModalButtons,
  ModalCloseButton,
  ModalHeader,
} from '#components/common/Modal';
import { useNavigate } from '#hooks/useNavigate';
import { addNotification } from '#notifications/notificationsSlice';
import { payeeQueries } from '#payees';
import { useDispatch } from '#redux';
import { undo } from '#undo';

import { describeNamesStopped } from './describeNamesStopped';
import { SuggestedNameRow } from './SuggestedNameRow';
import type { NameChoice } from './SuggestedNameRow';
import { WhatNamesAreSent } from './WhatNamesAreSent';

/** What stands in the way of asking, as the server would say it. */
function whyNotAsk(settings: AiSettings): AiFailure | null {
  if (!settings.enabled) return { reason: 'off', problem: null };
  return settings.provider === 'gemini' &&
    settings.geminiTier === 'free' &&
    !settings.freeMerchantConsent
    ? { reason: 'not-allowed', problem: 'consent-needed' }
    : null;
}

/** Names the AI suggests for payees that still go by the bank's wording. */
export function SuggestNamesModal() {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [blocked, setBlocked] = useState<AiFailure | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [result, setResult] = useState<PayeeNameSuggestions | null>(null);
  const [choices, setChoices] = useState<NameChoice[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    send('inference-settings-get').then(
      found => {
        if (!isCurrent) return;
        if ('error' in found) {
          setBlocked({ reason: 'no-server', problem: found.error });
        } else {
          setSettings(found.data);
          setBlocked(whyNotAsk(found.data));
        }
      },
      () => isCurrent && setHasFailed(true),
    );
    return () => {
      isCurrent = false;
    };
  }, []);

  async function ask() {
    setIsAsking(true);
    setHasFailed(false);
    try {
      const found = await send('payees-suggest-names');
      setResult(found);
      setChoices(
        found.suggestions.map(suggestion => ({
          suggestion,
          name: suggestion.name,
          isUsed: true,
          isDismissed: false,
        })),
      );
    } catch {
      setHasFailed(true);
    }
    setIsAsking(false);
  }

  function change(index: number, changes: Partial<NameChoice>) {
    setChoices(current =>
      current.map((choice, i) =>
        i === index ? { ...choice, ...changes } : choice,
      ),
    );
  }

  async function dismiss(index: number, isDismissed: boolean) {
    change(index, { isDismissed });
    setHasFailed(false);
    try {
      await Promise.all(
        choices[index].suggestion.payees.map(({ id }) =>
          send('preferences/save', {
            id: `dismissed-payee-name:${id}`,
            value: String(isDismissed),
          }),
        ),
      );
    } catch {
      change(index, { isDismissed: !isDismissed });
      setHasFailed(true);
    }
  }

  const used = choices.filter(
    choice => choice.isUsed && !choice.isDismissed && choice.name.trim() !== '',
  );

  async function apply(close: () => void) {
    setIsSaving(true);
    setHasFailed(false);
    try {
      const { named } = await send('payees-apply-names', {
        names: used.map(({ name, suggestion }) => ({
          name,
          payeeIds: suggestion.payees.map(payee => payee.id),
        })),
      });
      void queryClient.invalidateQueries({ queryKey: payeeQueries.lists() });
      dispatch(
        addNotification({
          notification: {
            type: 'message',
            timeout: 10000,
            message:
              named === 1
                ? t('Renamed 1 payee.')
                : t('Renamed {{count}} payees.', { count: named }),
            button: { title: t('Undo'), action: undo },
          },
        }),
      );
      close();
    } catch {
      setHasFailed(true);
      setIsSaving(false);
    }
  }

  const failure = result?.stopped ?? blocked;
  const stopped = failure && describeNamesStopped(t, failure);
  const canAsk = settings !== null && !blocked && !result;

  return (
    <Modal
      name="suggest-payee-names"
      containerProps={{ style: { width: 720, maxWidth: '100%' } }}
    >
      {({ state }) => (
        <>
          <ModalHeader
            title={t('Suggest names')}
            rightContent={<ModalCloseButton onPress={() => state.close()} />}
          />
          {canAsk && !isAsking && <WhatNamesAreSent settings={settings} />}
          {isAsking && (
            <View
              role="status"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: spacing.sm,
                padding: spacing.xl,
              }}
            >
              <AnimatedLoading width={16} height={16} />
              <Trans>Asking AI what these businesses are called</Trans>
            </View>
          )}
          {choices.length > 0 && (
            <>
              <Paragraph>
                <Trans>
                  Payees given one name become one payee. Names you set yourself
                  are never changed.
                </Trans>
              </Paragraph>
              <View
                role="list"
                style={{
                  border: `1px solid ${theme.tableBorder}`,
                  borderBottomWidth: 0,
                  borderRadius: 6,
                  maxHeight: '50vh',
                  overflow: 'auto',
                }}
              >
                {choices.map((choice, index) => (
                  <SuggestedNameRow
                    key={choice.suggestion.name}
                    choice={choice}
                    onChange={changes => change(index, changes)}
                    onDismiss={isDismissed => dismiss(index, isDismissed)}
                  />
                ))}
              </View>
            </>
          )}
          <View
            style={{
              ...styles.smallText,
              gap: spacing.sm,
              marginTop: spacing.md,
              lineHeight: 1.5,
              color: theme.pageTextSubdued,
            }}
          >
            {result && choices.length === 0 && !stopped && (
              <Text style={{ color: theme.pageText }}>
                <Trans>No new names to suggest.</Trans>
              </Text>
            )}
            {stopped && (
              <Text style={{ color: theme.pageText }}>{stopped.text}</Text>
            )}
            {result && result.unsure > 0 && (
              <Text>
                {result.unsure === 1
                  ? t('AI did not know 1 payee. Name it yourself.')
                  : t('AI did not know {{count}} payees. Name them yourself.', {
                      count: result.unsure,
                    })}
              </Text>
            )}
            {result && result.withheld > 0 && (
              <Text>
                {result.withheld === 1
                  ? t(
                      '1 payee was not sent to AI, as it can be a person or a business your bank connection does not recognize. Settings has a switch to send every name.',
                    )
                  : t(
                      '{{count}} payees were not sent to AI, as they can be people or businesses your bank connection does not recognize. Settings has a switch to send every name.',
                      { count: result.withheld },
                    )}
              </Text>
            )}
            {hasFailed && (
              <Text role="alert" style={{ color: theme.errorText }}>
                <Trans>That did not work. Close this and try again.</Trans>
              </Text>
            )}
          </View>
          <ModalButtons style={{ marginTop: spacing.lg, gap: spacing.sm }}>
            {(stopped?.isFixedInSettings || (result?.withheld ?? 0) > 0) && (
              <Button
                onPress={() => {
                  state.close();
                  void navigate('/settings/general');
                }}
              >
                <Trans>Open Settings</Trans>
              </Button>
            )}
            {canAsk && (
              <Button variant="primary" isDisabled={isAsking} onPress={ask}>
                <Trans>Ask AI</Trans>
              </Button>
            )}
            {choices.length > 0 && (
              <Button
                variant="primary"
                isDisabled={isSaving || used.length === 0}
                onPress={() => apply(() => state.close())}
              >
                {used.length === 1
                  ? t('Use 1 name')
                  : t('Use {{count}} names', { count: used.length })}
              </Button>
            )}
          </ModalButtons>
        </>
      )}
    </Modal>
  );
}
