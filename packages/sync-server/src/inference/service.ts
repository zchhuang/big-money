// Runs a named task: the one way to a model. Everything that decides whether
// a request may leave (off, the task's data class, the daily cap) is here,
// before any adapter, and reads the stored settings itself, so a caller has
// nothing to pass that could loosen it.
import type { Dispatcher } from 'undici';

import { createPrivateNetworkDispatcher } from '#util/ssrf';

import { readLocalAddress } from './local-address';
import type {
  Failure,
  InferenceSettings,
  ModelReply,
  ModelRequest,
  ProviderRequest,
  TaskDefinition,
  TaskResult,
} from './models';
import { pacificDay } from './pacific-day';
import { mayReceive } from './policy';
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
import type { InferenceRepository } from './repository';
import { readInferenceSettings } from './settings-service';
import { connectionTest } from './tasks/connection-test';
import { postJson } from './transport';
import type { TransportResult } from './transport';

const TASKS = { 'connection-test': connectionTest };

/** A model on the owner's machine may have to load first. */
const TIMEOUT_MS = { gemini: 30_000, local: 60_000 };

/** A provider that is set up, with everything needed to ask it. */
type Route = {
  model: string;
  timeoutMs: number;
  dispatcher?: Dispatcher;
  request: (request: ModelRequest) => ProviderRequest;
  read: (body: unknown) => ModelReply;
  failure: (status: number, body: unknown) => Failure;
};

let privateNetwork: Dispatcher | undefined;

// oxlint-disable-next-line typescript/no-explicit-any -- each task has its own input and output
type AnyTask = TaskDefinition<any, any>;
type InputOf<T> =
  T extends TaskDefinition<infer Input, infer _> ? Input : never;
type OutputOf<T> =
  T extends TaskDefinition<infer _, infer Output> ? Output : never;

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

  return {
    async runTask<Id extends keyof Tasks & string>(
      id: Id,
      input: InputOf<Tasks[Id]>,
    ): Promise<TaskResult<OutputOf<Tasks[Id]>>> {
      const task = tasks[id];
      const settings = readInferenceSettings(repository);
      const none = (failure: Failure) =>
        ({ status: 'none', ...failure }) as const;

      if (!settings.enabled) return none({ reason: 'off', problem: null });
      if (!mayReceive(settings.provider, settings.geminiTier, task.dataClass)) {
        return none({ reason: 'not-allowed', problem: null });
      }
      const to = route(settings);
      if ('reason' in to) return none(to);

      const provenance = {
        provider: settings.provider,
        model: to.model,
        task: task.id,
        version: task.version,
      };
      const at = options.now();
      const call = repository.reserveCall(
        { ...provenance, items: task.countItems(input) },
        settings.dailyCap,
        at,
        pacificDay(at),
      );
      if (call === null) {
        return none({ reason: 'rate-limited', problem: 'daily-cap' });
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
      return failure ? none(failure) : { status: 'ok', value, provenance };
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
