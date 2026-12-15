import type { ItemAnswer } from '#inference/models';

import type { LabelledTransaction } from './transactions';

export type Score = {
  total: number;
  /** A right category, or rightly none. */
  right: number;
  wrong: number;
  /** Unsure about something that has an answer. */
  abstained: number;
  /** A category that is not on the list, or no readable answer. */
  refused: number;
  /** Never asked: a limit, or the provider stopped answering. */
  notAsked: number;
  mistakes: Array<{ name: string; right: string[]; answer: string }>;
};

/** How a model did. `answers` are in the order of `labelled`. */
export function score(
  labelled: LabelledTransaction[],
  answers: Array<ItemAnswer<string> | null>,
): Score {
  const result: Score = {
    total: labelled.length,
    right: 0,
    wrong: 0,
    abstained: 0,
    refused: 0,
    notAsked: 0,
    mistakes: [],
  };
  labelled.forEach(({ name, right }, i) => {
    const answer = answers[i] ?? null;
    if (answer === null) {
      result.notAsked++;
    } else if (answer.kind === 'invalid') {
      result.refused++;
    } else if (answer.kind === 'abstained') {
      if (right.length === 0) result.right++;
      else result.abstained++;
    } else if (right.some(category => category === answer.value)) {
      result.right++;
    } else {
      result.wrong++;
      result.mistakes.push({ name, right, answer: answer.value });
    }
  });
  return result;
}

const percent = (part: number, whole: number) =>
  whole === 0 ? 'n/a' : `${((100 * part) / whole).toFixed(1)}%`;

export function report(model: string, result: Score): string {
  const asked = result.total - result.notAsked;
  return [
    model,
    `  asked        ${asked} of ${result.total}`,
    `  right        ${result.right} (${percent(result.right, asked)})`,
    `  wrong        ${result.wrong} (${percent(result.wrong, asked)})`,
    `  abstained    ${result.abstained} (${percent(result.abstained, asked)}), where there was an answer`,
    `  refused      ${result.refused} (${percent(result.refused, asked)}), not on the list or unreadable`,
    ...result.mistakes.map(
      ({ name, right, answer }) =>
        `  - ${name}: said ${answer}, expected ${right.join(' or ') || 'no answer'}`,
    ),
  ].join('\n');
}
