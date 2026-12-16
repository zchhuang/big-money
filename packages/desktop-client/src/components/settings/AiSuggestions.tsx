import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { Select } from '@actual-app/components/select';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';
import type {
  AiSettings,
  AiSettingsChange,
} from '@actual-app/core/types/models';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { Link } from '#components/common/Link';

import { AiAllNamesRow } from './AiAllNamesRow';
import { AiAutomaticRow } from './AiAutomaticRow';
import { AiCategoriesRow } from './AiCategoriesRow';
import { aiRefusalText, aiTestFailureText } from './aiReasons';
import { AiTextSetting } from './AiTextSetting';
import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';

const QUERY_KEY = ['ai-settings'];

type Loaded =
  | { kind: 'ready'; settings: AiSettings }
  | { kind: 'problem'; reason: string };

async function loadSettings(): Promise<Loaded> {
  const result = await send('inference-settings-get');
  return 'error' in result
    ? { kind: 'problem', reason: result.error }
    : { kind: 'ready', settings: result.data };
}

type TestOutcome = { worked: boolean; text: string };

/**
 * Which AI model may make suggestions (W11), off until turned on: the
 * provider, its key or address, free or paid, what is sent and whether Google's
 * free tier may have it, a daily limit, and a test that sends nothing of the
 * owner's. The key goes to the server and never back.
 */
export function AiSuggestions() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: QUERY_KEY, queryFn: loadSettings });
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [refusal, setRefusal] = useState<{
    field: keyof AiSettingsChange;
    text: string;
  } | null>(null);
  const [outcome, setOutcome] = useState<TestOutcome | null>(null);

  if (!query.data) return null;
  const title = t('AI suggestions');
  if (query.data.kind === 'problem') {
    return (
      <SettingsGroup anchor="ai-suggestions" title={title}>
        <SettingsRow
          title={t('Unavailable')}
          description={
            query.data.reason === 'inference-no-key'
              ? t(
                  'The server needs its encryption key (PLAID_ENCRYPTION_KEY) to keep an API key safe. Set it on the server to use AI.',
                )
              : aiRefusalText(t, query.data.reason)
          }
        />
      </SettingsGroup>
    );
  }
  const { settings } = query.data;

  async function change(
    field: keyof AiSettingsChange,
    next: AiSettingsChange,
  ): Promise<boolean> {
    setIsSaving(true);
    const result = await send('inference-settings-set', next);
    setIsSaving(false);
    if ('error' in result) {
      setRefusal({ field, text: aiRefusalText(t, result.error) });
      return false;
    }
    setRefusal(null);
    // An earlier test says nothing about what is set now.
    setOutcome(null);
    const loaded: Loaded = { kind: 'ready', settings: result.data };
    queryClient.setQueryData(QUERY_KEY, loaded);
    return true;
  }

  async function test() {
    setIsTesting(true);
    setOutcome(null);
    const result = await send('inference-test');
    setIsTesting(false);
    if ('error' in result) {
      setOutcome({ worked: false, text: aiRefusalText(t, result.error) });
    } else if (result.data.status === 'ok') {
      setOutcome({
        worked: true,
        text: t('It works. {{model}} answered.', {
          model: result.data.provenance.model,
        }),
      });
    } else {
      setOutcome({
        worked: false,
        text: aiTestFailureText(t, result.data, isGemini),
      });
    }
    await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  }

  const isGemini = settings.provider === 'gemini';
  const isSetUp = isGemini
    ? settings.hasGeminiKey
    : Boolean(settings.localAddress && settings.localModel);
  // Off with something saved still shows it, so that a key can be removed.
  const showsDetails =
    settings.enabled || settings.hasGeminiKey || settings.localAddress !== null;

  const refused = (...fields: Array<keyof AiSettingsChange>) =>
    refusal &&
    fields.includes(refusal.field) && (
      <Text
        role="alert"
        style={{ ...styles.smallText, color: theme.errorText }}
      >
        {refusal.text}
      </Text>
    );

  return (
    <SettingsGroup
      anchor="ai-suggestions"
      title={title}
      description={t(
        'A model can suggest categories for new transactions in Review. It can only suggest: nothing changes until you accept it.',
      )}
    >
      <SettingsRow
        title={
          <View
            style={{ flexDirection: 'row', gap: 8, alignItems: 'baseline' }}
          >
            <Text>
              <Trans>Use AI</Trans>
            </Text>
            <Text
              style={{
                fontSize: 12,
                color: settings.enabled
                  ? theme.noticeText
                  : theme.pageTextSubdued,
              }}
            >
              {settings.enabled ? t('on') : t('off')}
            </Text>
          </View>
        }
        description={
          settings.enabled
            ? t('The server may ask the model below.')
            : t('While this is off, nothing is sent to any model.')
        }
        control={
          <Button
            isDisabled={isSaving}
            onPress={() =>
              void change('enabled', { enabled: !settings.enabled })
            }
          >
            {settings.enabled ? t('Turn off') : t('Turn on')}
          </Button>
        }
      >
        {refused('enabled')}
      </SettingsRow>
      {showsDetails && (
        <>
          {settings.canUseLocal && (
            <SettingsRow
              title={t('Model runs at')}
              htmlFor="settings-ai-provider"
              description={
                isGemini
                  ? t('What a task sends goes to Google.')
                  : t(
                      'Big Money sends a task only to the address below. What that server does with it depends on how it is set up.',
                    )
              }
              control={
                <Select
                  id="settings-ai-provider"
                  value={settings.provider}
                  disabled={isSaving}
                  options={[
                    ['gemini', t('Google (Gemini)')],
                    ['local', t('My own server')],
                  ]}
                  onChange={provider => void change('provider', { provider })}
                />
              }
            >
              {refused('provider')}
            </SettingsRow>
          )}
          {isGemini ? (
            <>
              <SettingsRow
                title={t('Gemini API key')}
                htmlFor="settings-ai-key"
                description={
                  settings.hasGeminiKey ? (
                    t(
                      'A key is saved, encrypted on the server. It is never shown again.',
                    )
                  ) : (
                    <Trans>
                      Make one in Google AI Studio (
                      <Link
                        variant="external"
                        to="https://aistudio.google.com/docs/api-key"
                      >
                        how to
                      </Link>
                      ). It is kept encrypted on the server.
                    </Trans>
                  )
                }
                control={
                  settings.hasGeminiKey && (
                    <Button
                      variant="bare"
                      isDisabled={isSaving}
                      onPress={() =>
                        void change('geminiKey', { geminiKey: null })
                      }
                    >
                      <Trans>Remove key</Trans>
                    </Button>
                  )
                }
              >
                <AiTextSetting
                  id="settings-ai-key"
                  type="password"
                  saved=""
                  placeholder={
                    settings.hasGeminiKey
                      ? t('Paste another key to replace it')
                      : t('Paste the key')
                  }
                  isPrimary={!settings.hasGeminiKey}
                  isDisabled={isSaving}
                  onSave={geminiKey => change('geminiKey', { geminiKey })}
                />
                {refused('geminiKey')}
              </SettingsRow>
              <SettingsRow
                title={t('Google project')}
                htmlFor="settings-ai-tier"
                description={
                  settings.geminiTier === 'free'
                    ? t(
                        "Google may use what is sent to a free project to improve its products, and people may read it, so business names go there only if you allow it below. Paid is recommended: at one person's volume it should cost cents a month.",
                      )
                    : t(
                        'Google does not use what is sent to a paid project to improve its products. It still keeps it for a limited time, 55 days by its documentation, to detect abuse. Big Money cannot check that a project is paid: choose Paid only if it has billing turned on.',
                      )
                }
                control={
                  <Select
                    id="settings-ai-tier"
                    value={settings.geminiTier}
                    disabled={isSaving}
                    options={[
                      ['free', t('Free')],
                      ['paid', t('Paid')],
                    ]}
                    onChange={geminiTier =>
                      void change('geminiTier', { geminiTier })
                    }
                  />
                }
              >
                {refused('geminiTier')}
              </SettingsRow>
              <SettingsRow title={t('Model')} htmlFor="settings-ai-model">
                <AiTextSetting
                  id="settings-ai-model"
                  saved={settings.geminiModel}
                  isDisabled={isSaving}
                  onSave={geminiModel => change('geminiModel', { geminiModel })}
                />
                {refused('geminiModel')}
              </SettingsRow>
            </>
          ) : (
            <>
              <SettingsRow
                title={t('Server address')}
                htmlFor="settings-ai-address"
                description={t(
                  'Ollama, LM Studio or another server with an OpenAI-compatible API, on this server or your own network.',
                )}
              >
                <AiTextSetting
                  id="settings-ai-address"
                  inputMode="url"
                  placeholder="http://localhost:11434"
                  saved={settings.localAddress ?? ''}
                  isDisabled={isSaving}
                  onSave={localAddress =>
                    change('localAddress', { localAddress })
                  }
                />
                {refused('localAddress')}
              </SettingsRow>
              <SettingsRow
                title={t('Model')}
                htmlFor="settings-ai-local-model"
                description={t('The name the local server knows it by.')}
              >
                <AiTextSetting
                  id="settings-ai-local-model"
                  saved={settings.localModel ?? ''}
                  isDisabled={isSaving}
                  onSave={localModel => change('localModel', { localModel })}
                />
                {refused('localModel')}
              </SettingsRow>
            </>
          )}
          <AiCategoriesRow
            settings={settings}
            isSaving={isSaving}
            onAllow={freeMerchantConsent =>
              void change('freeMerchantConsent', { freeMerchantConsent })
            }
          >
            {refused('freeMerchantConsent')}
          </AiCategoriesRow>
          <AiAllNamesRow
            settings={settings}
            isSaving={isSaving}
            onChange={sendAllNames =>
              void change('sendAllNames', { sendAllNames })
            }
          >
            {refused('sendAllNames')}
          </AiAllNamesRow>
          <AiAutomaticRow />
          <SettingsRow
            title={t('Daily limit')}
            htmlFor="settings-ai-cap"
            description={
              <span style={styles.tnum}>
                {t(
                  'The most calls in a day. Used today: {{today}}. This month: {{month}}.',
                  settings.usage,
                )}
              </span>
            }
          >
            <AiTextSetting
              id="settings-ai-cap"
              inputMode="numeric"
              saved={String(settings.dailyCap)}
              isDisabled={isSaving}
              onSave={cap => change('dailyCap', { dailyCap: Number(cap) })}
            />
            {refused('dailyCap')}
          </SettingsRow>
          <SettingsRow
            title={t('Connection test')}
            description={t(
              'Sends one fixed sentence and nothing of yours. It counts as one call.',
            )}
            control={
              <Button
                isDisabled={
                  !settings.enabled || !isSetUp || isSaving || isTesting
                }
                onPress={() => void test()}
              >
                {isTesting ? t('Testing…') : t('Test')}
              </Button>
            }
          >
            {outcome && (
              <Text
                role={outcome.worked ? 'status' : 'alert'}
                style={{
                  ...styles.smallText,
                  color: outcome.worked ? theme.noticeText : theme.errorText,
                }}
              >
                {outcome.text}
              </Text>
            )}
          </SettingsRow>
        </>
      )}
    </SettingsGroup>
  );
}
