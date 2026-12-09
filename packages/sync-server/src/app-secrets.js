import express from 'express';

import { isConnectorSecretName } from './profiles/secrets';
import { SecretName, secretsService } from './services/secrets-service';
import {
  requestLoggerMiddleware,
  requireProfileMiddleware,
  validateSessionMiddleware,
} from './util/middlewares';

const app = express();

export { app as handlers };
app.use(express.json());
app.use(requestLoggerMiddleware);
app.use(validateSessionMiddleware);
// Connector secrets belong to the request's financial profile
// (docs/big-money/PROFILES.md): any signed-in person manages their own, and
// nobody reads or changes another's. X-Actual-File-Id no longer picks a scope.
app.use(requireProfileMiddleware);

function keyMissing(res) {
  res.status(503).send({
    status: 'error',
    reason: 'secrets-key-missing',
    details: 'PLAID_ENCRYPTION_KEY is required to store bank connector secrets',
  });
}

app.post('/', async (req, res) => {
  const { name, value } = req.body || {};

  if (!isConnectorSecretName(name)) {
    res.status(400).send({
      status: 'error',
      reason: 'invalid-secret-name',
      details: 'Unknown secret name',
    });
    return;
  }

  if (value != null && typeof value !== 'string') {
    res.status(400).send({
      status: 'error',
      reason: 'invalid-secret-value',
      details: 'A secret value is a string',
    });
    return;
  }

  try {
    if (value == null) {
      secretsService.reset(name, res.locals.profileId);
    } else {
      secretsService.set(name, value, res.locals.profileId);
      // A new SimpleFIN setup token makes the access key claimed from the old
      // one stale; /simplefin/accounts claims the new token only without one.
      if (name === SecretName.simplefin_token) {
        secretsService.reset(
          SecretName.simplefin_accessKey,
          res.locals.profileId,
        );
      }
    }
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'profile-secrets-key-missing'
    ) {
      keyMissing(res);
      return;
    }
    if (
      error instanceof Error &&
      error.message === 'profile-secrets-key-mismatch'
    ) {
      res.status(503).send({
        status: 'error',
        reason: 'secrets-key-mismatch',
        details:
          'PLAID_ENCRYPTION_KEY does not open the secrets this server already stores',
      });
      return;
    }
    throw error;
  }

  res.status(200).send({ status: 'ok' });
});

app.delete('/:name', async (req, res) => {
  const name = req.params.name;
  if (!isConnectorSecretName(name)) {
    res.status(404).send('key not found');
    return;
  }

  secretsService.reset(name, res.locals.profileId);
  res.status(200).send({ status: 'ok' });
});

app.get('/:name', async (req, res) => {
  const name = req.params.name;
  if (!isConnectorSecretName(name)) {
    res.status(404).send('key not found');
    return;
  }

  if (secretsService.exists(name, res.locals.profileId)) {
    res.sendStatus(204);
  } else {
    res.status(404).send('key not found');
  }
});
