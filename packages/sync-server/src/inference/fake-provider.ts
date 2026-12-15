// For tests: a provider on 127.0.0.1 that records what reaches it.
import { createServer } from 'node:http';
import type { IncomingHttpHeaders, ServerResponse } from 'node:http';

export type Received = {
  url: string;
  headers: IncomingHttpHeaders;
  body: unknown;
};

export async function startFakeProvider() {
  const received: Received[] = [];
  let answer: (res: ServerResponse) => void = () => undefined;
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      received.push({
        url: req.url ?? '',
        headers: req.headers,
        body: text ? JSON.parse(text) : null,
      });
      answer(res);
    });
  });
  await new Promise<void>(resolve =>
    server.listen(0, '127.0.0.1', () => resolve()),
  );
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    port,
    received,
    answerWith(next: (res: ServerResponse) => void) {
      answer = next;
    },
    answerJson(
      status: number,
      body: unknown,
      headers: Record<string, string> = {},
    ) {
      answer = res => {
        res.writeHead(status, {
          'content-type': 'application/json',
          ...headers,
        });
        res.end(typeof body === 'string' ? body : JSON.stringify(body));
      };
    },
    async stop() {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    },
  };
}
export type FakeProvider = Awaited<ReturnType<typeof startFakeProvider>>;

/** Gemini's reply (v1 Interactions API), with a thought step before the text. */
export function geminiReply(text: string, status = 'completed') {
  return {
    id: 'fixture-interaction',
    object: 'interaction',
    status,
    steps: [
      { type: 'thought', signature: 'fixture' },
      { type: 'model_output', content: [{ type: 'text', text }] },
    ],
    usage: {
      total_input_tokens: 40,
      total_output_tokens: 6,
      total_thought_tokens: 3,
    },
  };
}

/** An OpenAI-compatible server's reply. */
export function chatReply(content: string, finishReason = 'stop') {
  return {
    choices: [
      {
        message: { role: 'assistant', content },
        finish_reason: finishReason,
      },
    ],
    usage: { prompt_tokens: 30, completion_tokens: 5 },
  };
}
