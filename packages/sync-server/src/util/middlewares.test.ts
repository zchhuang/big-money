import { format } from 'node:util';

import createDebug from 'debug';
import express from 'express';
import request from 'supertest';

import { getAccountDb } from '#account-db';

import {
  errorMiddleware,
  requireActiveFileMiddleware,
  validateSessionMiddleware,
} from './middlewares';

it.each(['', 'actual:*', 'actual-sensitive:server'])(
  'retains full server errors only with sensitive debugging (%s)',
  async namespaces => {
    const previous = createDebug.disable();
    createDebug.enable(namespaces);
    const debugLog = vi
      .spyOn(createDebug, 'log')
      .mockImplementation(() => undefined);
    const ordinaryLog = vi
      .spyOn(console, 'log')
      .mockImplementation(() => undefined);
    const secret = 'private-error-detail';
    const original = new Error(
      `Provider rejected ${secret}: redirect mismatch`,
    );
    let forwarded: Error | undefined;
    const app = express();
    app.get('/stream', (_req, res, next) => {
      res.write('started');
      next(original);
    });
    app.use(errorMiddleware);
    app.use(
      (
        error: Error,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction,
      ) => {
        forwarded = error;
        res.end();
      },
    );
    try {
      await request(app).get('/stream').expect(200);
      expect(forwarded?.message).not.toContain(secret);
      expect(JSON.stringify(ordinaryLog.mock.calls)).not.toContain(secret);
      const output = debugLog.mock.calls
        .map(args => format(...args))
        .join('\n');
      expect(output.includes(secret)).toBe(
        namespaces === 'actual-sensitive:server',
      );
      if (namespaces === 'actual-sensitive:server') {
        expect(output).toContain('redirect mismatch');
        expect(output).toContain('middlewares.test.ts:');
      }
    } finally {
      debugLog.mockRestore();
      ordinaryLog.mockRestore();
      createDebug.enable(previous);
    }
  },
);

describe('requireActiveFileMiddleware', () => {
  const app = express();
  app.get(
    '/budget',
    validateSessionMiddleware,
    requireActiveFileMiddleware,
    (_req, res) => {
      res.send({ fileId: res.locals.fileId });
    },
  );
  const fileId = 'middleware-owned-file';

  beforeAll(() => {
    getAccountDb().mutate(
      'INSERT INTO files (id, name, deleted, owner) VALUES (?, ?, 0, ?)',
      [fileId, 'owned by the basic user', 'genericUser'],
    );
  });
  afterAll(() => {
    getAccountDb().mutate('DELETE FROM files WHERE id = ?', [fileId]);
  });

  it('lets the owner reach their budget', async () => {
    const res = await request(app)
      .get('/budget')
      .set('X-Actual-Token', 'valid-token-user')
      .set('X-Actual-File-Id', fileId);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ fileId });
  });

  it("refuses an admin another user's budget", async () => {
    const res = await request(app)
      .get('/budget')
      .set('X-Actual-Token', 'valid-token-admin')
      .set('X-Actual-File-Id', fileId);
    expect(res.status).toBe(403);
    expect(res.body.reason).toBe('file-access-denied');
  });
});
