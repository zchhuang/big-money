import React, { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';

import { ButtonWithLoading } from '@actual-app/components/button';
import { BigInput } from '@actual-app/components/input';
import { Text } from '@actual-app/components/text';
import { theme } from '@actual-app/components/theme';
import { View } from '@actual-app/components/view';
import { send } from '@actual-app/core/platform/client/connection';

import { Link } from '#components/common/Link';
import { markAutoOpenPending } from '#components/manager/accountHomeChoice';
import { useNavigate } from '#hooks/useNavigate';
import { useDispatch } from '#redux';
import { loggedIn } from '#users/usersSlice';

import { getAccountErrorMessage } from './accountErrors';
import { Title, useAccountServer } from './common';

export function SignUp() {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const server = useAccountServer();
  const location = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [legacyPassword, setLegacyPassword] = useState('');
  // An owner can share a link with the code in it: /signup?invite=<code>.
  const [invite, setInvite] = useState(
    () => new URLSearchParams(location.search).get('invite') ?? '',
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Once read, the code leaves the address bar and the history entry.
  const hasInviteInUrl = new URLSearchParams(location.search).has('invite');
  useEffect(() => {
    if (hasInviteInUrl) {
      void navigate(location.pathname, { replace: true });
    }
  }, [hasInviteInUrl, location.pathname, navigate]);

  if (!server.checked) {
    return null;
  }
  const { hasAccounts, needsClaim, inviteRequired } = server;

  async function onSubmit() {
    if (loading || email === '' || password === '') {
      return;
    }
    if (password !== confirmPassword) {
      setError('password-match');
      return;
    }
    setError(null);
    setLoading(true);
    const result = await send('subscribe-sign-up', {
      email,
      password,
      ...(needsClaim ? { legacyPassword } : {}),
      ...(inviteRequired ? { invite: invite.trim() } : {}),
    });
    setLoading(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    markAutoOpenPending();
    void dispatch(loggedIn());
  }

  return (
    <View style={{ width: '100%', maxWidth: 420, color: theme.pageText }}>
      <Title text={t('Create your account')} />

      {needsClaim && (
        <Text
          style={{
            marginBottom: 15,
            color: theme.pageTextSubdued,
            lineHeight: 1.4,
          }}
        >
          <Trans>
            This server already holds budgets from before accounts. Enter the
            server password you used until now, and they become yours.
          </Trans>
        </Text>
      )}

      {inviteRequired && (
        <Text
          style={{
            marginBottom: 15,
            color: theme.pageTextSubdued,
            lineHeight: 1.4,
          }}
        >
          <Trans>
            This server is invite-only. Ask the person who runs it for an invite
            code.
          </Trans>
        </Text>
      )}

      <View style={{ gap: 10 }}>
        {inviteRequired && (
          <BigInput
            aria-label={t('Invite code')}
            placeholder={t('Invite code')}
            autoComplete="off"
            value={invite}
            onChangeValue={setInvite}
            onEnter={onSubmit}
          />
        )}
        <BigInput
          autoFocus
          aria-label={t('Email')}
          placeholder={t('Email')}
          type="email"
          autoComplete="username"
          value={email}
          onChangeValue={setEmail}
          onEnter={onSubmit}
        />
        <BigInput
          aria-label={t('Password')}
          placeholder={t('Password (at least 12 characters)')}
          type="password"
          autoComplete="new-password"
          value={password}
          onChangeValue={setPassword}
          onEnter={onSubmit}
        />
        <BigInput
          aria-label={t('Confirm password')}
          placeholder={t('Confirm password')}
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChangeValue={setConfirmPassword}
          onEnter={onSubmit}
        />
        {needsClaim && (
          <BigInput
            aria-label={t('Current server password')}
            placeholder={t('Current server password')}
            type="password"
            autoComplete="off"
            value={legacyPassword}
            onChangeValue={setLegacyPassword}
            onEnter={onSubmit}
          />
        )}
      </View>

      {error && (
        <Text
          role="alert"
          style={{ marginTop: 15, color: theme.errorText, lineHeight: 1.4 }}
        >
          {getAccountErrorMessage(error, t)}
        </Text>
      )}

      <ButtonWithLoading
        variant="primary"
        isLoading={loading}
        style={{ marginTop: 20, padding: 10, fontSize: 15 }}
        onPress={onSubmit}
      >
        <Trans>Create account</Trans>
      </ButtonWithLoading>

      {hasAccounts && (
        <Text style={{ marginTop: 20, color: theme.pageTextSubdued }}>
          <Trans>
            Already have an account?{' '}
            <Link variant="internal" to="/login">
              Log in
            </Link>
          </Trans>
        </Text>
      )}
    </View>
  );
}
