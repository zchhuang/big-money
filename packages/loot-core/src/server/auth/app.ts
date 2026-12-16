import * as asyncStorage from '#platform/server/asyncStorage';
import { logger } from '#platform/server/log';
import { createApp } from '#server/app';
import {
  claimUntaggedBudgets,
  getCurrentAccountUserId,
} from '#server/budgetfiles/ownership';
import * as encryption from '#server/encryption';
import { PostError } from '#server/errors';
import { del, get, post } from '#server/post';
import { setReadOnlySession } from '#server/read-only';
import { getServer, isValidBaseURL } from '#server/server-config';
import type { OpenIdConfig } from '#types/models';

export type AuthHandlers = {
  'subscribe-needs-bootstrap': typeof needsBootstrap;
  'subscribe-bootstrap': typeof bootstrap;
  'subscribe-get-login-methods': typeof getLoginMethods;
  'subscribe-get-user': typeof getUser;
  'subscribe-change-password': typeof changePassword;
  'subscribe-sign-in': typeof signIn;
  'subscribe-sign-up': typeof signUp;
  'subscribe-create-invite': typeof createInvite;
  'subscribe-get-read-keys': typeof getReadKeys;
  'subscribe-create-read-key': typeof createReadKey;
  'subscribe-remove-read-key': typeof removeReadKey;
  'subscribe-sign-out': typeof signOut;
  'subscribe-set-token': typeof setToken;
  'enable-openid': typeof enableOpenId;
  'get-openid-config': typeof getOpenIdConfig;
  'enable-password': typeof enablePassword;
};

export const app = createApp<AuthHandlers>();
app.method('subscribe-needs-bootstrap', needsBootstrap);
app.method('subscribe-bootstrap', bootstrap);
app.method('subscribe-get-login-methods', getLoginMethods);
app.method('subscribe-get-user', getUser);
app.method('subscribe-change-password', changePassword);
app.method('subscribe-sign-in', signIn);
app.method('subscribe-sign-up', signUp);
app.method('subscribe-create-invite', createInvite);
app.method('subscribe-get-read-keys', getReadKeys);
app.method('subscribe-create-read-key', createReadKey);
app.method('subscribe-remove-read-key', removeReadKey);
app.method('subscribe-sign-out', signOut);
app.method('subscribe-set-token', setToken);
app.method('enable-openid', enableOpenId);
app.method('get-openid-config', getOpenIdConfig);
app.method('enable-password', enablePassword);

async function needsBootstrap({ url }: { url?: string } = {}) {
  if (url && !isValidBaseURL(url)) {
    return { error: 'get-server-failure' };
  }

  let serverConfig: ReturnType<typeof getServer>;

  try {
    serverConfig = getServer(url);
    if (!serverConfig) {
      return { bootstrapped: true, hasServer: false };
    }
  } catch {
    return { error: 'get-server-failure' };
  }

  let resText: string;
  try {
    resText = await get(serverConfig.SIGNUP_SERVER + '/needs-bootstrap');
  } catch {
    return { error: 'network-failure' };
  }

  let res: {
    status: 'ok';
    data: {
      bootstrapped: boolean;
      loginMethod: 'password' | 'openid' | string;
      availableLoginMethods: Array<{
        method: string;
        displayName: string;
        active: boolean;
      }>;
      multiuser: boolean;
      hasAccounts?: boolean;
      needsClaim?: boolean;
      inviteRequired?: boolean;
      needsOperator?: boolean;
    };
  };

  try {
    res = JSON.parse(resText);
  } catch {
    return { error: 'parse-failure' };
  }

  return {
    bootstrapped: res.data.bootstrapped,
    availableLoginMethods: res.data.availableLoginMethods || [
      { method: 'password', active: true, displayName: 'Password' },
    ],
    multiuser: res.data.multiuser || false,
    hasAccounts: res.data.hasAccounts ?? false,
    needsClaim: res.data.needsClaim ?? false,
    inviteRequired: res.data.inviteRequired ?? false,
    needsOperator: res.data.needsOperator ?? false,
    hasServer: true,
  };
}

async function bootstrap(loginConfig: {
  password?: string;
  openId?: OpenIdConfig;
}) {
  try {
    const serverConfig = getServer();
    if (!serverConfig) {
      throw new Error('No sync server configured.');
    }
    await post(serverConfig.SIGNUP_SERVER + '/bootstrap', loginConfig);
  } catch (err) {
    if (err instanceof PostError) {
      return {
        error: err.reason || 'network-failure',
      };
    }

    throw err;
  }
  return {};
}

async function getLoginMethods() {
  let res: {
    methods?: Array<{ method: string; displayName: string; active: boolean }>;
  };
  try {
    const serverConfig = getServer();
    if (!serverConfig) {
      throw new Error('No sync server configured.');
    }
    res = await fetch(serverConfig.SIGNUP_SERVER + '/login-methods').then(res =>
      res.json(),
    );
  } catch (err) {
    if (err instanceof PostError) {
      return {
        error: err.reason || 'network-failure',
      };
    }

    throw err;
  }

  if (res.methods) {
    return { methods: res.methods };
  }
  return { error: 'internal' };
}

async function getUser() {
  // Nobody is signed in until the app knows its server. Budgeting without a
  // server (Actual's "Don't use a server") is gone, so a device left in that
  // state signs in again.
  const serverConfig = getServer();
  if (!serverConfig) {
    return null;
  }

  const userToken = await asyncStorage.getItem('user-token');

  if (!userToken) {
    return null;
  }

  try {
    const res = await get(serverConfig.SIGNUP_SERVER + '/validate', {
      headers: {
        'X-ACTUAL-TOKEN': userToken,
      },
    });
    let tokenExpired = false;
    const {
      status,
      reason,
      data: {
        userName = null,
        permission = '',
        userId = null,
        displayName = null,
        loginMethod = null,
        readOnly = false,
        prefs: serverPrefs,
      } = {},
    } = JSON.parse(res) || {};

    if (status === 'error') {
      if (reason === 'unauthorized') {
        return null;
      } else if (reason === 'token-expired') {
        tokenExpired = true;
      } else {
        return { offline: true };
      }
    }

    setReadOnlySession(readOnly === true);
    return {
      offline: false,
      userName,
      permission,
      userId,
      displayName,
      loginMethod,
      tokenExpired,
      serverPrefs,
    };
  } catch (e) {
    logger.log(e);
    return { offline: true };
  }
}

async function changePassword({
  password,
  currentPassword,
}: {
  password: string;
  currentPassword: string;
}) {
  const userToken = await asyncStorage.getItem('user-token');
  if (!userToken) {
    return { error: 'not-logged-in' };
  }

  try {
    const serverConfig = getServer();
    if (!serverConfig) {
      throw new Error('No sync server configured.');
    }
    // The server ends every session of the account and returns a new one
    // for this device.
    const res: { token?: string } = await post(
      serverConfig.SIGNUP_SERVER + '/change-password',
      { token: userToken, password, currentPassword },
    );
    if (res?.token) {
      await asyncStorage.setItem('user-token', res.token);
    }
  } catch (err) {
    if (err instanceof PostError) {
      return {
        error: err.reason || 'network-failure',
      };
    }

    throw err;
  }

  return {};
}

type SignInInfo =
  | { email: string; password: string; loginMethod?: 'account' }
  | { password: string; loginMethod?: string }
  | { returnUrl: string; loginMethod?: 'openid' };

async function signIn(loginInfo: SignInInfo) {
  const body =
    'email' in loginInfo
      ? { email: loginInfo.email, password: loginInfo.password }
      : { loginMethod: 'password', ...loginInfo };
  return startSession('/login', body);
}

async function signUp({
  email,
  password,
  legacyPassword,
  invite,
}: {
  email: string;
  password: string;
  legacyPassword?: string;
  invite?: string;
}) {
  return startSession('/signup', { email, password, legacyPassword, invite });
}

/** For the server's owner: a single-use invite code for one new account. */
async function createInvite(): Promise<
  { invite: string; expiresAt: number } | { error: string }
> {
  const userToken = await asyncStorage.getItem('user-token');
  const serverConfig = getServer();
  if (!userToken || !serverConfig) {
    return { error: 'not-logged-in' };
  }
  try {
    const res: { invite?: string; expiresAt?: number } = await post(
      serverConfig.SIGNUP_SERVER + '/invites',
      { token: userToken },
    );
    if (!res?.invite || typeof res.expiresAt !== 'number') {
      return { error: 'internal' };
    }
    return { invite: res.invite, expiresAt: res.expiresAt };
  } catch (err) {
    if (err instanceof PostError) {
      return { error: err.reason || 'network-failure' };
    }
    throw err;
  }
}

/**
 * Posts credentials, then stores the session token and the account it
 * belongs to. Local budget copies are filtered by that account, and untagged
 * copies are given to it.
 */
async function startSession(
  path: '/login' | '/signup',
  body: Record<string, unknown>,
): Promise<{ error?: string; redirectUrl?: string }> {
  let res: {
    token?: string;
    returnUrl?: string;
  };

  try {
    const serverConfig = getServer();
    if (!serverConfig) {
      throw new Error('No sync server configured.');
    }
    res = await post(serverConfig.SIGNUP_SERVER + path, body);
  } catch (err) {
    if (err instanceof PostError) {
      return {
        error: err.reason || 'network-failure',
      };
    }

    throw err;
  }

  if (res.returnUrl) {
    return { redirectUrl: res.returnUrl };
  }

  if (!res.token) {
    throw new Error('login: User token not set');
  }

  await asyncStorage.setItem('user-token', res.token);
  const user = await getUser();
  if (!user || !('userId' in user) || !user.userId) {
    await asyncStorage.removeItem('user-token');
    return { error: 'network-failure' };
  }
  if (user.userId !== (await getCurrentAccountUserId())) {
    // Another account was signed in on this device: its keys and last
    // budget must not carry over.
    encryption.unloadAllKeys();
    await asyncStorage.multiRemove(['encrypt-keys', 'lastBudget', 'readOnly']);
  }
  await asyncStorage.setItem('account-user-id', user.userId);
  await claimUntaggedBudgets(user.userId);
  return {};
}

async function signOut() {
  const token = await asyncStorage.getItem('user-token');
  const server = getServer();
  if (token && server) {
    try {
      await post(server.SIGNUP_SERVER + '/logout', { token }, {}, 5000);
    } catch {
      // Local sign-out must still work offline or with an older server.
      logger.log('Could not revoke the server session; signing out locally.');
    }
  }

  await forgetSession();
  return 'ok';
}

/**
 * Forgets who is signed in on this device, and what belonged to them here:
 * their session, keys and last budget. Their budget copies stay.
 */
export async function forgetSession() {
  encryption.unloadAllKeys();
  await asyncStorage.multiRemove([
    'user-token',
    'account-user-id',
    'encrypt-keys',
    'lastBudget',
    'readOnly',
  ]);
}

type ReadKey = {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
};

/** Asks the server about the signed-in person's read-only keys. */
async function readKeysRequest<T>(
  send: (url: string, headers: Record<string, string>) => Promise<T>,
): Promise<T | { error: string }> {
  const userToken = await asyncStorage.getItem('user-token');
  const serverConfig = getServer();
  if (!userToken || !serverConfig) {
    return { error: 'not-logged-in' };
  }
  try {
    return await send(serverConfig.SIGNUP_SERVER + '/read-keys', {
      'X-ACTUAL-TOKEN': userToken,
    });
  } catch (err) {
    if (err instanceof PostError) {
      return { error: err.reason || 'network-failure' };
    }
    throw err;
  }
}

async function getReadKeys() {
  return readKeysRequest<{ keys: ReadKey[] }>(async (url, headers) => {
    let res: { status?: string; reason?: string; data?: { keys: ReadKey[] } };
    try {
      res = JSON.parse(await get(url, { headers }));
    } catch {
      throw new PostError('network-failure');
    }
    if (res.status !== 'ok' || !res.data) {
      throw new PostError(res.reason ?? 'network-failure');
    }
    return res.data;
  });
}

/** Makes a key and returns it. The server keeps only its hash. */
async function createReadKey({ name }: { name: string }) {
  return readKeysRequest<ReadKey & { key: string }>((url, headers) =>
    post(url, { name }, headers),
  );
}

async function removeReadKey({ id }: { id: string }) {
  return readKeysRequest<object>((url, headers) =>
    del(`${url}/${encodeURIComponent(id)}`, {}, headers),
  );
}

async function setToken({ token }: { token: string }) {
  await asyncStorage.setItem('user-token', token);
}

async function enableOpenId(openIdConfig: { openId: OpenIdConfig }) {
  try {
    const userToken = await asyncStorage.getItem('user-token');

    if (!userToken) {
      return { error: 'unauthorized' };
    }

    const serverConfig = getServer();
    if (!serverConfig) {
      throw new Error('No sync server configured.');
    }

    await post(serverConfig.BASE_SERVER + '/openid/enable', openIdConfig, {
      'X-ACTUAL-TOKEN': userToken,
    });
  } catch (err) {
    if (err instanceof PostError) {
      return {
        error: err.reason || 'network-failure',
      };
    }

    throw err;
  }
  return {};
}

async function getOpenIdConfig({ password }: { password: string }) {
  try {
    const userToken = await asyncStorage.getItem('user-token');

    const serverConfig = getServer();
    if (!serverConfig) {
      throw new Error('No sync server configured.');
    }

    const res = await post(
      serverConfig.BASE_SERVER + '/openid/config',
      { password },
      {
        'X-ACTUAL-TOKEN': userToken,
      },
    );

    if (res) {
      return res as { openId: OpenIdConfig };
    }

    return null;
  } catch (err) {
    if (err instanceof PostError) {
      return {
        error: err.reason || 'network-failure',
      };
    }

    throw err;
  }
}

async function enablePassword(passwordConfig: { password: string }) {
  try {
    const userToken = await asyncStorage.getItem('user-token');

    if (!userToken) {
      return { error: 'unauthorized' };
    }

    const serverConfig = getServer();
    if (!serverConfig) {
      throw new Error('No sync server configured.');
    }

    await post(serverConfig.BASE_SERVER + '/openid/disable', passwordConfig, {
      'X-ACTUAL-TOKEN': userToken,
    });
  } catch (err) {
    if (err instanceof PostError) {
      return {
        error: err.reason || 'network-failure',
      };
    }

    throw err;
  }
  return {};
}
