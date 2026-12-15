// Gemini's Interactions API, translated. Pure: limits, checks and the request
// itself sit above it. Google's pages, read 2026-12-15 (aistudio.google.com):
// - docs/interactions: the recommended API; generateContent is called legacy.
// - api-reference/interactions-api?api-version=v1: POST /v1/interactions,
//   `steps[].content[].text`, `usage.total_*_tokens`.
// - docs/structured-output: `response_format` with a JSON schema.
// - docs/api-errors: `{error: {code, message}}` and its codes.
import type {
  Failure,
  ModelReply,
  ModelRequest,
  ProviderRequest,
} from '#inference/models';

import { isRecord, tokenCount } from './json';

export const GEMINI_URL = 'https://generativelanguage.googleapis.com';

export function geminiRequest(
  baseUrl: string,
  key: string,
  request: ModelRequest,
): ProviderRequest {
  return {
    url: `${baseUrl}/v1/interactions`,
    // A header, never the URL: URLs end up in logs.
    headers: { 'x-goog-api-key': key },
    body: {
      model: request.model,
      system_instruction: request.system,
      input: request.input,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: request.schema,
      },
      generation_config: {
        max_output_tokens: request.maxOutputTokens,
        // The least thinking that every Gemini 3 and 4 text model accepts.
        thinking_level: 'low',
      },
      // Google's default keeps each call for later retrieval (a day on the
      // free tier, 55 on paid). Nothing here reads one back.
      store: false,
    },
  };
}

export function readGeminiReply(body: unknown): ModelReply {
  if (!isRecord(body)) return malformed();
  if (body.status === 'failed') {
    return failed({ reason: 'unavailable', problem: 'provider-error' });
  }
  if (body.status === 'incomplete') {
    return failed({ reason: 'invalid-output', problem: 'cut-short' });
  }
  if (body.status !== 'completed' || !Array.isArray(body.steps)) {
    return malformed();
  }
  const steps: unknown[] = body.steps;
  const text = steps
    .flatMap(step =>
      isRecord(step) &&
      step.type === 'model_output' &&
      Array.isArray(step.content)
        ? (step.content as unknown[])
        : [],
    )
    .map(part =>
      isRecord(part) && part.type === 'text' && typeof part.text === 'string'
        ? part.text
        : '',
    )
    .join('');
  if (!text) return malformed();
  const usage = isRecord(body.usage) ? body.usage : {};
  return {
    kind: 'text',
    text,
    inputTokens: tokenCount(usage.total_input_tokens),
    // Thinking is billed as output.
    outputTokens:
      tokenCount(usage.total_output_tokens) +
      tokenCount(usage.total_thought_tokens),
  };
}

/** Google's status and error code, as ours. Its message is never read. */
export function geminiFailure(status: number, body: unknown): Failure {
  const code =
    isRecord(body) && isRecord(body.error) ? body.error.code : undefined;
  if (status === 429) {
    return {
      reason: 'rate-limited',
      problem: code === 'quota_exceeded' ? 'provider-quota' : 'provider-busy',
    };
  }
  if (status === 401 || status === 403 || code === 'authentication') {
    return { reason: 'unavailable', problem: 'key-refused' };
  }
  if (status === 402 || code === 'failed_precondition') {
    return { reason: 'unavailable', problem: 'billing' };
  }
  if (status === 404) {
    return { reason: 'unavailable', problem: 'model-unknown' };
  }
  if (status === 504) return { reason: 'unavailable', problem: 'timeout' };
  return {
    reason: 'unavailable',
    problem: status >= 500 ? 'provider-error' : 'request-refused',
  };
}

function failed(failure: Failure): ModelReply {
  return { kind: 'failed', failure };
}

function malformed(): ModelReply {
  return failed({ reason: 'invalid-output', problem: 'malformed' });
}
