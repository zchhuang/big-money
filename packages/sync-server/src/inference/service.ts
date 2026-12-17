// Runs a named task: the one way to a model. Everything that decides whether
// a request may leave (off, the task's data class and the owner's consent, a
// pause after a failure, the daily cap) is here, before any adapter, and reads
// the stored settings itself for every call, so a caller has nothing to pass
// that could loosen it.
import type { Dispatcher } from 'undici';

import type { FieldsOf } from '#logging/events';
import { log } from '#logging/logger';
import { createPrivateNetworkDispatcher } from '#util/ssrf';

import { readLocalAddress } from './local-address';
import type {
  Failure,
  InferenceSettings,
  ItemAnswer,
  ItemTask,
  ModelReply,
  ModelRequest,
  Provenance,
  ProviderId,
  ProviderRequest,
  TaskDefinition,
  TaskResult,
} from './models';
import { nextPacificMidnight, pacificDay } from './pacific-day';
import { refusalFor } from './policy';
import {
  GEMINI_URL,
  geminiFailure,
  geminiRequest,
  readGeminiReply,
} from './providers/gemini';
import {
  openAiCompatibleFailure,
  openAiCompatibleRequest,
  readOpenAiCompatibleReply,
} from './providers/openai-compatible';
import { inLane } from './queue';
import type { InferenceRepository } from './repository';
import { readInferenceSettings } from './settings-service';
import { categorize, categorizeNames } from './tasks/categorize';
import { connectionTest } from './tasks/connection-test';
import { suggestAnyNames, suggestNames } from './tasks/suggest-names';
import { postJson } from './transport';
import type { TransportResult } from './transport';

const TASKS = {
  'connection-test': connectionTest,
  categorize,
  'categorize-names': categorizeNames,
  'suggest-names': suggestNames,
  'suggest-any-names': suggestAnyNames,
};

/** A model on the owner's machine may have to load first. */
const TIMEOUT_MS = { gemini: 30_000, local: 60_000 };

/** After a failure: half a minute, doubling to an hour. */
const FIRST_PAUSE_MS = 30_000;
const LONGEST_PAUSE_MS = 3_600_000;

/** A provider that is set up, with everything needed to ask it. */
type Route = {
  model: string;
  timeoutMs: number;
  dispatcher?: Dispatcher;
  request: (request: ModelRequest) => ProviderRequest;
  read: (body: unknown) => ModelReply;
  failure: (status: number, body: unknown) => Failure;
};

/** Where a task would go now, and what its answers will be credited to. */
type Ready = { to: Route; provenance: Provenance; dailyCap: number };

let privateNetwork: Dispatcher | undefined;

// oxlint-disable-next-line typescript/no-explicit-any -- each task has its own input and output
type AnyTask = TaskDefinition<any, any>;
type InputOf<T> =
  T extends TaskDefinition<infer Input, infer _> ? Input : never;
type OutputOf<T> =
  T extends TaskDefinition<infer _, infer Output> ? Output : never;
// oxlint-disable-next-line typescript/no-explicit-any -- as above
type AnyItemTask = ItemTask<any, any, any>;
type ItemTaskId<Tasks> = {
  [Id in keyof Tasks]: Tasks[Id] extends AnyItemTask ? Id : never;
}[keyof Tasks] &
  string;
type ItemOf<T> =
  T extends ItemTask<infer Item, infer _, infer __> ? Item : never;
type ContextOf<T> =
  T extends ItemTask<infer _, infer Context, infer __> ? Context : never;
type AnswerOf<T> =
  T extends ItemTask<infer _, infer __, infer Answer> ? Answer : never;

/**
 * Answers in the order of the items. `null` was not asked about, because of
 * what `stopped` says.
 */
export type ItemsResult<Answer> = {
  answers: Array<ItemAnswer<Answer> | null>;
  stopped: Failure | null;
  provenance: Provenance | null;
  /** Distinct questions the model was asked now, and those it had answered. */
  sent: number;
  remembered: number;
};

export function createInferenceService<
  Tasks extends Record<string, AnyTask> = typeof TASKS,
>(
  repository: InferenceRepository,
  options: {
    now: () => number;
    /** For tests: a fake Google, other tasks, shorter waits. */
    geminiUrl?: string;
    tasks?: Tasks;
    timeoutMs?: number;
  },
) {
  const tasks: Record<string, AnyTask> = options.tasks ?? TASKS;

  function route(settings: InferenceSettings): Route | Failure {
    const unavailable = (problem: Failure['problem']): Failure => ({
      reason: 'unavailable',
      problem,
    });
    if (settings.provider === 'gemini') {
      const key = repository.geminiKey();
      if (!key) return unavailable('key-missing');
      return {
        model: settings.geminiModel,
        timeoutMs: options.timeoutMs ?? TIMEOUT_MS.gemini,
        request: request =>
          geminiRequest(options.geminiUrl ?? GEMINI_URL, key, request),
        read: readGeminiReply,
        failure: geminiFailure,
      };
    }
    // Checked again, not only when saved: the owner may have changed since.
    if (!repository.isServerOwners()) return unavailable('address-owner-only');
    if (!settings.localAddress) return unavailable('address-missing');
    if (!settings.localModel) return unavailable('model-missing');
    const address = readLocalAddress(settings.localAddress);
    if ('refused' in address) return unavailable('address-not-local');
    privateNetwork ??= createPrivateNetworkDispatcher();
    return {
      model: settings.localModel,
      timeoutMs: options.timeoutMs ?? TIMEOUT_MS.local,
      dispatcher: privateNetwork,
      request: request => openAiCompatibleRequest(address.origin, request),
      read: readOpenAiCompatibleReply,
      failure: openAiCompatibleFailure,
    };
  }

  /** Whether a task may go out now, whatever it would carry. */
  function ready(task: AnyTask): Ready | Failure {
    const settings = readInferenceSettings(repository);
    if (!settings.enabled) return { reason: 'off', problem: null };
    const refusal = refusalFor(settings, task.dataClass);
    if (refusal) return refusal;
    const to = route(settings);
    if ('reason' in to) return to;
    return {
      to,
      provenance: {
        provider: settings.provider,
        model: to.model,
        task: task.id,
        version: task.version,
      },
      dailyCap: settings.dailyCap,
    };
  }

  /** The provider failed: leave it alone for a while, longer each time. */
  function pauseAfter(failure: Failure, asked: Provenance) {
    const at = options.now();
    const failures = (repository.pause(asked)?.failures ?? 0) + 1;
    repository.savePause(asked, {
      ...failure,
      failures,
      until:
        failure.problem === 'provider-quota'
          ? nextPacificMidnight(at)
          : at +
            Math.min(
              LONGEST_PAUSE_MS,
              FIRST_PAUSE_MS * 2 ** Math.min(failures - 1, 10),
            ),
    });
  }

  /** One request, counted before it leaves. */
  async function ask(
    task: AnyTask,
    input: unknown,
    { to, provenance, dailyCap }: Ready,
  ): Promise<{ value: ReturnType<AnyTask['check']> } | Failure> {
    const at = options.now();
    const start = performance.now();
    const items = task.countItems(input);
    const call = repository.reserveCall(
      { ...provenance, items },
      dailyCap,
      at,
      pacificDay(at),
    );
    function logCall(failure: Failure | null, reply?: ModelReply) {
      log[failure ? 'warn' : 'info']('ai.call', {
        task: provenance.task as FieldsOf<'ai.call'>['task'],
        version: provenance.version,
        provider: provenance.provider,
        model: provenance.model,
        outcome: failure?.reason ?? 'ok',
        problem: failure?.problem,
        items,
        tokens_in: reply?.kind === 'text' ? reply.inputTokens : null,
        tokens_out: reply?.kind === 'text' ? reply.outputTokens : null,
        ms: Math.round(performance.now() - start),
      });
    }
    if (call === null) {
      const refused: Failure = { reason: 'rate-limited', problem: 'daily-cap' };
      logCall(refused);
      return refused;
    }

    const reply = readResult(
      to,
      await postJson(
        to.request({
          model: to.model,
          ...task.prompt(input),
          schema: task.schema,
          maxOutputTokens: task.maxOutputTokens,
        }),
        { timeoutMs: to.timeoutMs, dispatcher: to.dispatcher },
      ),
    );
    const value =
      reply.kind === 'text' ? checkedAnswer(task, reply.text, input) : null;
    const failure: Failure | null =
      reply.kind === 'failed'
        ? reply.failure
        : value === null
          ? { reason: 'invalid-output', problem: 'malformed' }
          : null;
    repository.finishCall(call, {
      status: failure ? failure.reason : 'ok',
      inputTokens: reply.kind === 'text' ? reply.inputTokens : 0,
      outputTokens: reply.kind === 'text' ? reply.outputTokens : 0,
    });
    logCall(failure, reply);
    if (!failure) {
      repository.clearPauses(provenance);
      return { value };
    }
    // An answer we cannot use says nothing about the next question.
    if (failure.reason !== 'invalid-output') pauseAfter(failure, provenance);
    return failure;
  }

  return {
    /**
     * One call, now: for something a person is waiting on, so it goes out
     * even while the provider is paused, and ends the pause if it works.
     */
    async runTask<Id extends keyof Tasks & string>(
      id: Id,
      input: InputOf<Tasks[Id]>,
    ): Promise<TaskResult<OutputOf<Tasks[Id]>>> {
      const task = tasks[id];
      const to = ready(task);
      if ('reason' in to) {
        log.info('ai.call', {
          task: task.id as FieldsOf<'ai.call'>['task'],
          outcome: to.reason,
          problem: to.problem,
        });
        return { status: 'none', ...to };
      }
      const result = await ask(task, input, to);
      return 'reason' in result
        ? { status: 'none', ...result }
        : { status: 'ok', value: result.value, provenance: to.provenance };
    },

    /** Why a task would not go out now, or null. Asks no one. */
    refusal(id: keyof Tasks & string): Failure | null {
      const to = ready(tasks[id]);
      return 'reason' in to ? to : null;
    },

    /** Who would be asked now, for choosing what to ask. */
    provider(): ProviderId {
      return readInferenceSettings(repository).provider;
    },

    /**
     * Asks about many things, in as few calls as it takes: each distinct
     * question once, none that was answered before, a batch at a time behind
     * whatever this profile is already asking. A failure stops the rest;
     * answers had by then are kept. `onlyFor` is the provider the items were
     * chosen for: what may go to one may be too much for another.
     */
    async runItems<Id extends ItemTaskId<Tasks>>(
      id: Id,
      items: Array<ItemOf<Tasks[Id]>>,
      context: ContextOf<Tasks[Id]>,
      { onlyFor }: { onlyFor?: ProviderId } = {},
    ): Promise<ItemsResult<AnswerOf<Tasks[Id]>>> {
      type Known = ItemAnswer<AnswerOf<Tasks[Id]>>;
      const task = tasks[id] as AnyItemTask;
      const keys = items.map(item => task.cacheKey(item, context));
      const questions = new Map(keys.map((key, i) => [key, items[i]]));
      const known = new Map<string, Known>();
      let stopped: Failure | null = null;
      let provenance: Provenance | null = null;
      let sent = 0;
      let remembered = 0;
      const lane = `${repository.profileId}:${readInferenceSettings(repository).provider}`;

      while (!stopped && known.size < questions.size) {
        // Everything is read again for each batch: the owner may have turned
        // AI off, or another device may have had the answer, since the last.
        stopped = await inLane(lane, async () => {
          const to = ready(task);
          if ('reason' in to) return to;
          if (onlyFor && to.provenance.provider !== onlyFor) {
            return { reason: 'not-allowed', problem: null };
          }
          if (
            provenance &&
            (provenance.model !== to.provenance.model ||
              provenance.provider !== to.provenance.provider)
          ) {
            // Answers are credited to one model: start over with the new one.
            known.clear();
            remembered = 0;
          }
          provenance = to.provenance;
          const asked = (key: string) =>
            JSON.stringify([
              task.id,
              task.version,
              to.provenance.provider,
              to.provenance.model,
              key,
            ]);
          const unknown: string[] = [];
          for (const key of questions.keys()) {
            if (known.has(key)) continue;
            const saved = repository.answer(asked(key), options.now());
            if (saved) {
              known.set(key, saved.answer as Known);
              remembered++;
            } else {
              unknown.push(key);
            }
          }
          const batch = unknown.slice(0, task.batchSize);
          if (batch.length === 0) return null;

          const pause = repository.pause(to.provenance);
          if (pause && pause.until > options.now()) {
            return { reason: pause.reason, problem: pause.problem };
          }
          const result = await ask(
            task,
            { items: batch.map(key => questions.get(key)), context },
            to,
          );
          const isSent = !(
            'reason' in result && result.problem === 'daily-cap'
          );
          if (isSent) sent += batch.length;
          if ('reason' in result) {
            if (result.reason !== 'invalid-output') return result;
            for (const key of batch) known.set(key, { kind: 'invalid' });
            return null;
          }
          const answers: Known[] = result.value;
          batch.forEach((key, i) => known.set(key, answers[i]));
          repository.saveAnswers(
            batch.flatMap((key, i) =>
              answers[i].kind === 'invalid'
                ? []
                : [{ question: asked(key), answer: answers[i] }],
            ),
            options.now(),
          );
          return null;
        });
      }
      return {
        answers: keys.map(key => known.get(key) ?? null),
        stopped,
        provenance,
        sent,
        remembered,
      };
    },
  };
}

function readResult(to: Route, result: TransportResult): ModelReply {
  if (result.kind === 'reply') {
    return result.status >= 200 && result.status < 300
      ? to.read(result.body)
      : { kind: 'failed', failure: to.failure(result.status, result.body) };
  }
  return {
    kind: 'failed',
    failure: {
      reason: result.kind === 'too-large' ? 'invalid-output' : 'unavailable',
      problem: result.kind,
    },
  };
}

/** The answer its task accepts, or null for anything else. */
function checkedAnswer(
  task: AnyTask,
  text: string,
  input: unknown,
): ReturnType<AnyTask['check']> {
  try {
    return task.check(JSON.parse(text), input);
  } catch {
    return null;
  }
}

export type InferenceService = ReturnType<typeof createInferenceService>;
