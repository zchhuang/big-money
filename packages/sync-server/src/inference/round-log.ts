// The log line that says how one round of asking a model about transactions
// went (docs/big-money/LOGS.md): counts and our own codes, never a name.
import type { FieldsOf } from '#logging/events';
import { log, newLogId } from '#logging/logger';

import type { SkipReason } from './merchants';
import type { Failure, ItemAnswer } from './models';
import type { ItemsResult } from './service';

type Round = {
  task: NonNullable<FieldsOf<'ai.round'>['task']>;
  /** Transactions the app asked about. */
  asked: number;
  categories?: number;
};

export function startRound({ task, asked, categories }: Round) {
  const round = newLogId();
  const start = performance.now();

  function finish(stopped: Failure | null, fields: FieldsOf<'ai.round'>) {
    log[stopped && stopped.reason !== 'off' ? 'warn' : 'info']('ai.round', {
      task,
      asked,
      categories,
      ...fields,
      stopped: stopped?.reason,
      problem: stopped?.problem,
      round,
      ms: Math.round(performance.now() - start),
    });
  }
  return {
    id: round,
    /** Nobody was asked. */
    refused: (why: Failure) => finish(why, {}),
    finished(result: ItemsResult<unknown>, skipped: SkipReason[]) {
      const why: Partial<Record<SkipReason, number>> = {};
      for (const reason of skipped) why[reason] = (why[reason] ?? 0) + 1;
      const of = (kind: ItemAnswer<unknown>['kind']) =>
        result.answers.filter(answer => answer?.kind === kind).length;
      finish(result.stopped, {
        version: result.provenance?.version,
        provider: result.provenance?.provider,
        model: result.provenance?.model,
        skipped: skipped.length,
        skipped_why: why,
        sent: result.sent,
        remembered: result.remembered,
        answered: of('answer'),
        abstained: of('abstained'),
        invalid: of('invalid'),
        left: result.answers.filter(answer => answer === null).length,
      });
    },
  };
}
