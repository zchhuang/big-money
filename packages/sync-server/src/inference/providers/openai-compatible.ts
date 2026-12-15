// The OpenAI-compatible chat API that Ollama, LM Studio and llama.cpp serve,
// translated. Pure, like gemini.ts. Only for a server on the owner's own
// machine or network; transport.ts enforces that.
import type {
  Failure,
  ModelReply,
  ModelRequest,
  ProviderRequest,
} from '#inference/models';

import { isRecord, tokenCount } from './json';

export function openAiCompatibleRequest(
  address: string,
  request: ModelRequest,
): ProviderRequest {
  return {
    url: `${address}/v1/chat/completions`,
    headers: {},
    body: {
      model: request.model,
      messages: [
        { role: 'system', content: request.system },
        { role: 'user', content: request.input },
      ],
      temperature: 0,
      max_tokens: request.maxOutputTokens,
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'answer', strict: true, schema: request.schema },
      },
    },
  };
}

export function readOpenAiCompatibleReply(body: unknown): ModelReply {
  const choice: unknown =
    isRecord(body) && Array.isArray(body.choices) ? body.choices[0] : undefined;
  if (!isRecord(body) || !isRecord(choice)) return failed('malformed');
  if (choice.finish_reason === 'length') return failed('cut-short');
  const content = isRecord(choice.message) ? choice.message.content : undefined;
  if (typeof content !== 'string' || !content) return failed('malformed');
  const usage = isRecord(body.usage) ? body.usage : {};
  return {
    kind: 'text',
    text: content,
    inputTokens: tokenCount(usage.prompt_tokens),
    outputTokens: tokenCount(usage.completion_tokens),
  };
}

export function openAiCompatibleFailure(status: number): Failure {
  if (status === 429) {
    return { reason: 'rate-limited', problem: 'provider-busy' };
  }
  if (status === 404) {
    return { reason: 'unavailable', problem: 'model-unknown' };
  }
  return {
    reason: 'unavailable',
    problem: status >= 500 ? 'provider-error' : 'request-refused',
  };
}

function failed(problem: 'malformed' | 'cut-short'): ModelReply {
  return { kind: 'failed', failure: { reason: 'invalid-output', problem } };
}
