import { createInterface } from 'node:readline';

import { questionsFor } from '@actual-app/core/shared/ask/questions';
import type { Command } from 'commander';

import { createMcpServer } from '#ask/mcp';
import { askBudget, requireReadKey } from '#ask/session';

import { withPrivacyOptions } from './ask';

/** What went wrong, without the key, whatever the message held. */
function explain(error: unknown) {
  const message = error instanceof Error ? error.message : 'unknown error';
  return `The budget could not be read: ${message.replace(/bmread_\S*/g, '[key]').slice(0, 300)}`;
}

export function registerMcpCommand(program: Command) {
  withPrivacyOptions(
    program
      .command('mcp')
      .description(
        'Answer questions from an assistant such as Claude (MCP, over stdio). Needs a read-only key. What it reads is sent to the company that runs the assistant.',
      ),
  ).action(async (privacy: { rows: boolean; hideAccounts: boolean }) => {
    const globalOpts = program.opts();
    await requireReadKey(globalOpts);
    // Standard output carries the protocol alone; the engine logs to it.
    console.log = console.info = console.debug = console.error;

    const handle = createMcpServer({
      version: program.version() ?? '',
      questions: questionsFor(privacy),
      answer: (question, args) =>
        askBudget(globalOpts, { question, args, privacy }),
      explain,
    });
    const pending = new Set<Promise<void>>();
    for await (const line of createInterface({ input: process.stdin })) {
      if (line.trim() === '') continue;
      const work = handle(line).then(reply => {
        if (reply) process.stdout.write(`${reply}\n`);
      });
      pending.add(work);
      void work.finally(() => pending.delete(work));
    }
    await Promise.all(pending);
  });
}
