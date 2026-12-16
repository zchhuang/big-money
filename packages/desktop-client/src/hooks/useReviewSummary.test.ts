import { summarizeReview } from './useReviewSummary';

it('counts by account and keeps only suggestions still to check', () => {
  const suggestion = {
    category: 'food',
    explanation: '',
    source: 'ai',
  } as const;
  expect(
    summarizeReview([
      { id: 'a', account: 'checking', state: 'suggested', suggestion },
      { id: 'b', account: 'checking', state: 'pending' },
      { id: 'c', account: 'card', state: 'pending' },
    ]),
  ).toEqual({
    countByAccount: { checking: 2, card: 1 },
    suggestions: { a: 'food' },
  });
});
