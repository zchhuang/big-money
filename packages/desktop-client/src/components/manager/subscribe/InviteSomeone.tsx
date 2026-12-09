import React, { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button, ButtonWithLoading } from '@actual-app/components/button';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';

import { useNavigate } from '#hooks/useNavigate';

import { getAccountErrorMessage } from './accountErrors';
import { Title } from './common';

type CreatedInvite = { invite: string; expiresAt: number };

/** For the server's owner: makes a single-use invite code for one person. */
export function InviteSomeone() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [created, setCreated] = useState<CreatedInvite | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onCreate() {
    setError(null);
    setLoading(true);
    const result = await send('subscribe-create-invite');
    setLoading(false);
    if ('error' in result) {
      setError(result.error);
      return;
    }
    setCreated(result);
  }

  const link = created
    ? `${window.location.origin}/signup?invite=${encodeURIComponent(created.invite)}`
    : null;

  return (
    <View style={{ width: '100%', maxWidth: 500, color: theme.pageText }}>
      <Title text={t('Invite someone')} />
      <Text
        style={{ fontSize: 16, color: theme.pageTextDark, lineHeight: 1.4 }}
      >
        <Trans>
          Sign-up on this server is invite-only. Each code creates one account
          and stops working after seven days. Their budgets and bank connections
          stay separate from yours.
        </Trans>
      </Text>

      {created && link && (
        <View style={{ marginTop: 20, gap: 8 }}>
          <Text style={{ color: theme.pageTextSubdued }}>
            <Trans>Invite code</Trans>
          </Text>
          <Text
            aria-label={t('Invite code')}
            style={{
              fontFamily: 'var(--font-family-figure)',
              fontSize: 15,
              color: theme.pageTextPositive,
              userSelect: 'all',
              wordBreak: 'break-all',
            }}
          >
            {created.invite}
          </Text>
          <Text style={{ color: theme.pageTextSubdued }}>
            <Trans>Or share this link</Trans>
          </Text>
          <Text
            aria-label={t('Invite link')}
            style={{ userSelect: 'all', wordBreak: 'break-all' }}
          >
            {link}
          </Text>
          <Text style={{ color: theme.pageTextSubdued }}>
            {t('Works once, until {{date}}.', {
              date: new Date(created.expiresAt * 1000).toLocaleString(
                i18n.language,
              ),
            })}
          </Text>
        </View>
      )}

      {error && (
        <Text
          role="alert"
          style={{ marginTop: 20, color: theme.errorText, lineHeight: 1.4 }}
        >
          {getAccountErrorMessage(error, t)}
        </Text>
      )}

      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'flex-end',
          marginTop: 20,
          gap: 10,
        }}
      >
        <Button variant="bare" onPress={() => navigate('/')}>
          <Trans>Done</Trans>
        </Button>
        <ButtonWithLoading
          variant="primary"
          isLoading={loading}
          onPress={onCreate}
        >
          {created ? t('Create another code') : t('Create invite code')}
        </ButtonWithLoading>
      </View>
    </View>
  );
}
