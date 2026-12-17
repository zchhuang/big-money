import express from 'express';
import request from 'supertest';

import { app } from './app';
import { logRequests } from './logging/http';
import { log } from './logging/logger';
import { captureLog } from './logging/testing';

/** The lines of one event, without the time, the duration and the IDs. */
async function linesOf(logged: ReturnType<typeof captureLog>, many = 1) {
  await vi.waitFor(() => expect(logged.of('http.request')).toHaveLength(many));
  return logged
    .of('http.request')
    .map(line => line.replace(/^\S+ /, '').replace(/ ms=\d+| req=\w{8}/g, ''));
}

describe('the request log of the whole server', () => {
  it('has one line for a request to any module, with its path once', async () => {
    const logged = captureLog();
    await request(app).get('/account/needs-bootstrap');
    await request(app)
      .get('/plaid/status')
      .set('x-actual-token', 'valid-token');
    await request(app)
      .get('/inference/settings')
      .set('x-actual-token', 'valid-token');
    await request(app).post('/sync/sync').send({});
    expect(await linesOf(logged, 4)).toEqual([
      'info http.request method=GET route=/account/needs-bootstrap status=200',
      'info http.request method=GET route=/plaid/status status=200',
      'warn http.request method=GET route=/inference/settings status=503 reason=inference-no-key',
      'info http.request method=POST route=/sync/* status=401 reason=unauthorized',
    ]);
  });

  it('never holds an ID, a query, a header or a body', async () => {
    const logged = captureLog();
    const stderr = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const secret = 'private-fixture-value';
    await request(app)
      .get(`/plaid/items/${secret}/records/${secret}?code=${secret}`)
      .set('x-actual-token', 'valid-token')
      .set('x-actual-file-id', secret);
    await request(app).get(`/plaid/${secret}`).set('x-actual-token', secret);
    // The parser's error quotes the body it could not read.
    const malformed = await request(app)
      .post('/inference/categorize')
      .set('content-type', 'application/json')
      .send(`${secret} {`);
    expect(malformed.status).toBe(400);
    expect(malformed.text).not.toContain(secret);

    expect(await linesOf(logged, 3)).toEqual([
      expect.stringContaining('route=/plaid/items/:id/records/:kind'),
      'info http.request method=GET route=/plaid/* status=401 reason=unauthorized',
      'info http.request method=POST route=/inference/* status=400 reason=invalid-request',
    ]);
    expect(logged.text()).not.toContain(secret);
    expect(JSON.stringify(stderr.mock.calls)).not.toContain(secret);
    stderr.mockRestore();
  });

  it('leaves out the screens and the health check', async () => {
    const logged = captureLog();
    await request(app).get('/health');
    await request(app).get('/mode');
    await request(app).get('/info');
    expect(logged.lines).toEqual([]);
  });
});

describe('logRequests', () => {
  it('ties what a request logs, after its body was read, to its own line', async () => {
    const logged = captureLog();
    const server = express()
      .use(logRequests)
      .use(express.json())
      .post('/plaid/link', async (_req, res) => {
        await new Promise(resolve => setTimeout(resolve, 1));
        log.info('bank.linked', {});
        res.send({ status: 'ok' });
      });
    await request(server).post('/plaid/link').send({ a: 1 });
    await linesOf(logged);
    const ids = logged.lines.map(line => / req=(\w{8})$/.exec(line)?.[1]);
    expect(ids).toEqual([expect.any(String), ids[0]]);
  });

  it("does not repeat a provider's words from the connectors that pass them on", async () => {
    const logged = captureLog();
    const server = express()
      .use(logRequests)
      .get('/simplefin/accounts', (_req, res) => {
        res.status(500).send({ status: 'error', reason: 'provider-words' });
      });
    await request(server).get('/simplefin/accounts');
    expect(await linesOf(logged)).toEqual([
      'warn http.request method=GET route=/simplefin/simplefin/accounts status=500',
    ]);
  });
});
