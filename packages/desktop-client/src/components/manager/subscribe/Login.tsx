import React, { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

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

export function Login() {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const server = useAccountServer();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // A server with no accounts is claimed by its first sign-up. One that
  // needs its operator first stays on Log in.
  const hasNoAccounts =
    server.checked && !server.hasAccounts && !server.needsOperator;
  useEffect(() => {
    if (hasNoAccounts) {
      void navigate('/signup', { replace: true });
    }
  }, [hasNoAccounts, navigate]);

  async function onSubmit() {
    if (loading || email === '' || password === '') {
      return;
    }
    setError(null);
    setLoading(true);
    const result = await send('subscribe-sign-in', { email, password });
    setLoading(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    markAutoOpenPending();
    void dispatch(loggedIn());
  }

  if (!server.checked || hasNoAccounts) {
    return null;
  }

  return (
    <View style={{ width: '100%', maxWidth: 420, color: theme.pageText }}>
      <Title text={t('Log in')} />

      {server.needsOperator && (
        <Text
          role="status"
          style={{
            marginBottom: 15,
            color: theme.pageTextSubdued,
            lineHeight: 1.4,
          }}
        >
          {getAccountErrorMessage('needs-operator', t)}
        </Text>
      )}

      <View style={{ gap: 10 }}>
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
          placeholder={t('Password')}
          type="password"
          autoComplete="current-password"
          value={password}
          onChangeValue={setPassword}
          onEnter={onSubmit}
        />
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
        <Trans>Log in</Trans>
      </ButtonWithLoading>

      <Text style={{ marginTop: 20, color: theme.pageTextSubdued }}>
        <Trans>
          New here?{' '}
          <Link variant="internal" to="/signup">
            Create an account
          </Link>
        </Trans>
      </Text>
      <Text
        style={{ marginTop: 8, color: theme.pageTextSubdued, fontSize: 13 }}
      >
        <Trans>
          Forgot your password? Whoever runs your server can reset it.
        </Trans>
      </Text>
    </View>
  );
}
