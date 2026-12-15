// The "Test connection" button: one fixed sentence, nothing of the owner's.
import type { TaskDefinition } from '#inference/models';

export const connectionTest: TaskDefinition<null, 'ready'> = {
  id: 'connection-test',
  version: 1,
  dataClass: 'none',
  countItems: () => 1,
  prompt: () => ({
    system:
      'You are checking that a connection works. Reply with JSON only, in the form {"answer":"ready"}.',
    input: 'Reply with the word ready.',
  }),
  schema: {
    type: 'object',
    properties: { answer: { type: 'string', enum: ['ready'] } },
    required: ['answer'],
    additionalProperties: false,
  },
  // Thinking counts towards the limit, so this leaves room for it.
  maxOutputTokens: 1024,
  check: output =>
    typeof output === 'object' &&
    output !== null &&
    'answer' in output &&
    output.answer === 'ready'
      ? 'ready'
      : null,
};
