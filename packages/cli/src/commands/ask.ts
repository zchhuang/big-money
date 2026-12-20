import type { AskPrivacy } from '@actual-app/core/shared/ask/models';
import { QUESTIONS } from '@actual-app/core/shared/ask/questions';
import type { Question } from '@actual-app/core/shared/ask/questions';
import type { Command } from 'commander';

import { askBudget } from '#ask/session';
import { printOutput } from '#output';

/** How much is let out. The person sets it, not the assistant. */
export function withPrivacyOptions(command: Command) {
  return command
    .option('--rows', 'Also share single transactions and payee names', false)
    .option(
      '--hide-accounts',
      'Show accounts and banks as "Account 1" instead of by name',
      false,
    );
}

const flagOf = (key: string) =>
  key.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);

function addQuestion(parent: Command, program: Command, question: Question) {
  const command = withPrivacyOptions(
    parent
      .command(flagOf(question.name.replaceAll('_', '-')))
      .description(question.description),
  );
  for (const [key, rule] of Object.entries(question.parameters)) {
    const about =
      rule.type === 'string' && rule.enum
        ? `${rule.description}. One of: ${rule.enum.join(', ')}`
        : rule.description;
    if (rule.type === 'boolean') {
      command.option(`--${flagOf(key)}`, about);
    } else if (rule.type === 'integer') {
      command.option(`--${flagOf(key)} <number>`, about, Number);
    } else if (rule.required) {
      command.requiredOption(`--${flagOf(key)} <value>`, about);
    } else {
      command.option(`--${flagOf(key)} <value>`, about);
    }
  }
  command.action(
    async ({ rows, hideAccounts, ...args }: AskPrivacy & object) => {
      printOutput(
        await askBudget(program.opts(), {
          question: question.name,
          args,
          privacy: { rows: rows || question.needsRows === true, hideAccounts },
        }),
      );
    },
  );
}

export function registerAskCommand(program: Command) {
  const command = program
    .command('ask')
    .description(
      'Ask about your finances: the figures the app shows, with their dates and gaps. Needs a read-only key.',
    );
  for (const question of QUESTIONS) addQuestion(command, program, question);
}
