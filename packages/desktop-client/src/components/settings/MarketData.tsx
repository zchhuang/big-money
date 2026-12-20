import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { send } from '@actual-app/core/platform/client/connection';
import type {
  MarketDataSettings,
  MarketDataSettingsChange,
} from '@actual-app/core/types/models';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { TFunction } from 'i18next';

import { Link } from '#components/common/Link';

import { AiTextSetting } from './AiTextSetting';
import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';

const QUERY_KEY = ['market-data-settings'];

type Loaded =
  | { kind: 'ready'; settings: MarketDataSettings }
  | { kind: 'problem'; reason: string };

async function loadSettings(): Promise<Loaded> {
  const result = await send('market-data-settings-get');
  return 'error' in result
    ? { kind: 'problem', reason: result.error }
    : { kind: 'ready', settings: result.data };
}

function refusalText(t: TFunction, reason: string) {
  switch (reason) {
    case 'secrets-key-missing':
      return t(
        'The server needs its encryption key (PLAID_ENCRYPTION_KEY) to keep an API key safe. Set it on the server to look up prices.',
      );
    case 'market-data-invalid-key':
      return t(
        'That does not look like a key. Paste it again, without spaces.',
      );
    default:
      return t('The server could not save the key. Try again.');
  }
}

type Field = keyof MarketDataSettingsChange;

/**
 * The keys Big Money uses to look up stock, ETF and mutual fund prices
 * (W5.8): Tiingo first, Alpha Vantage as a fallback for quotes and search.
 * Each key goes to the server, sealed for this profile, and never back.
 */
export function MarketData() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: QUERY_KEY, queryFn: loadSettings });
  const [isSaving, setIsSaving] = useState(false);
  const [refusal, setRefusal] = useState<{
    field: Field;
    text: string;
  } | null>(null);

  if (!query.data) return null;
  const title = t('Market data');
  if (query.data.kind === 'problem') {
    return (
      <SettingsGroup anchor="market-data" title={title}>
        <SettingsRow
          title={t('Unavailable')}
          description={refusalText(t, query.data.reason)}
        />
      </SettingsGroup>
    );
  }
  const { settings } = query.data;

  async function change(field: Field, value: string | null) {
    setIsSaving(true);
    const result = await send('market-data-settings-set', { [field]: value });
    setIsSaving(false);
    if ('error' in result) {
      setRefusal({ field, text: refusalText(t, result.error) });
      return false;
    }
    setRefusal(null);
    const loaded: Loaded = { kind: 'ready', settings: result.data };
    queryClient.setQueryData(QUERY_KEY, loaded);
    return true;
  }

  const refused = (field: Field) =>
    refusal?.field === field && (
      <Text
        role="alert"
        style={{ ...styles.smallText, color: theme.errorText }}
      >
        {refusal.text}
      </Text>
    );

  const rows: {
    field: Field;
    id: string;
    title: string;
    hasKey: boolean;
    howTo: string;
    description: string;
  }[] = [
    {
      field: 'tiingoKey',
      id: 'settings-market-tiingo-key',
      title: t('Tiingo API key'),
      hasKey: settings.hasTiingoKey,
      howTo: 'https://www.tiingo.com/account/api/token',
      description: t(
        'Prices, search and daily history. A free account allows 50 requests an hour and 500 tickers a month, for personal use only.',
      ),
    },
    {
      field: 'alphaVantageKey',
      id: 'settings-market-alpha-vantage-key',
      title: t('Alpha Vantage API key (optional)'),
      hasKey: settings.hasAlphaVantageKey,
      howTo: 'https://www.alphavantage.co/support/#api-key',
      description: t(
        'Used for prices and search only when Tiingo cannot answer. A free key allows 25 requests a day.',
      ),
    },
  ];

  return (
    <SettingsGroup
      anchor="market-data"
      title={title}
      description={t(
        'Look up any US stock, ETF or mutual fund and keep its daily prices on your server. Prices are public: nothing about your accounts is sent.',
      )}
    >
      {rows.map(row => (
        <SettingsRow
          key={row.field}
          title={row.title}
          htmlFor={row.id}
          description={
            row.hasKey ? (
              t(
                'A key is saved, encrypted on the server. It is never shown again.',
              )
            ) : (
              <>
                {row.description}{' '}
                <Link variant="external" to={row.howTo}>
                  <Trans>Get a free key</Trans>
                </Link>
              </>
            )
          }
          control={
            row.hasKey && (
              <Button
                variant="bare"
                isDisabled={isSaving}
                onPress={() => void change(row.field, null)}
              >
                <Trans>Remove key</Trans>
              </Button>
            )
          }
        >
          <AiTextSetting
            id={row.id}
            type="password"
            saved=""
            placeholder={
              row.hasKey
                ? t('Paste another key to replace it')
                : t('Paste the key')
            }
            isPrimary={!row.hasKey && row.field === 'tiingoKey'}
            isDisabled={isSaving}
            onSave={value => change(row.field, value)}
          />
          {refused(row.field)}
        </SettingsRow>
      ))}
    </SettingsGroup>
  );
}
