// For tests: collects the lines logged until the test is over.
import { Writable } from 'node:stream';

import { onTestFinished } from 'vitest';
import * as winston from 'winston';

import { sink } from './logger';

export function captureLog() {
  const lines: string[] = [];
  const transport = new winston.transports.Stream({
    stream: new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk).trimEnd());
        done();
      },
    }),
  });
  sink.add(transport);
  onTestFinished(() => {
    sink.remove(transport);
  });
  return {
    lines,
    text: () => lines.join('\n'),
    of: (event: string) => lines.filter(line => line.split(' ')[2] === event),
  };
}
