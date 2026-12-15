import {
  chatReply,
  geminiReply,
  startFakeProvider,
} from '#inference/fake-provider';
import type { FakeProvider } from '#inference/fake-provider';

import { evaluate } from './evaluate';
import { report } from './score';
import { CATEGORIES, LABELLED } from './transactions';

let provider: FakeProvider;
beforeEach(async () => {
  provider = await startFakeProvider();
});
afterEach(() => provider.stop());

const KEY = 'fixture-gemini-key-0001';

describe('the labelled set', () => {
  it('is at least 100 different transactions, some with no right answer', () => {
    expect(new Set(LABELLED.map(({ name }) => name)).size).toBe(
      LABELLED.length,
    );
    expect(LABELLED.length).toBeGreaterThanOrEqual(100);
    const used = new Set(LABELLED.flatMap(({ right }) => right));
    expect([...used].sort()).toEqual([...CATEGORIES].sort());
    expect(LABELLED.some(({ right }) => right.length === 0)).toBe(true);
  });
});

describe('evaluating a model', () => {
  type Item = { item: number; business: string };
  /** A model that answers each business with `answer`. */
  function model(
    answer: (business: string) => string | null,
    reply: (text: string) => unknown,
  ) {
    provider.answerWith(res => {
      const body = provider.received.at(-1)!.body as {
        input?: string;
        messages?: { content: string }[];
      };
      const { items } = JSON.parse(body.input ?? body.messages![1].content) as {
        items: Item[];
      };
      const answers = items.map(({ item, business }) => ({
        item,
        category: answer(business),
      }));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(reply(JSON.stringify({ answers }))));
    });
  }

  it('counts right, wrong, unsure and refused answers', async () => {
    model(business => {
      if (business === 'Chipotle') return 'Eating out';
      if (business === 'Uber') return 'Pets';
      if (business === 'Disney Plus') return 'Cartoons';
      return null;
    }, geminiReply);
    const { score, stopped } = await evaluate(
      { provider: 'gemini', model: 'fixture', key: KEY },
      { geminiUrl: provider.url },
    );
    expect(stopped).toBeNull();
    const unanswerable = LABELLED.filter(t => t.right.length === 0).length;
    expect(score).toEqual({
      total: LABELLED.length,
      right: 1 + unanswerable,
      wrong: 1,
      refused: 1,
      abstained: LABELLED.length - unanswerable - 3,
      notAsked: 0,
      mistakes: [{ name: 'Uber', right: ['Transport'], answer: 'Pets' }],
    });
    expect(report('fixture', score)).toContain(
      '- Uber: said Pets, expected Transport',
    );
  });

  it('asks a local server too, and says what a limit left unasked', async () => {
    model(() => null, chatReply);
    const target = {
      provider: 'local',
      model: 'fixture:1b',
      address: provider.url,
    } as const;
    expect((await evaluate(target)).score.notAsked).toBe(0);
    provider.answerJson(429, {});
    const { score, stopped } = await evaluate(target);
    expect(stopped).toEqual({
      reason: 'rate-limited',
      problem: 'provider-busy',
    });
    expect(score.notAsked).toBeGreaterThan(100);
  });
});
