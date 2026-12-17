import { spreadLabels } from './spreadLabels';

describe('spreadLabels', () => {
  it('leaves labels that are apart where they are', () => {
    expect(spreadLabels([80, 10], 30, 200)).toEqual([80, 10]);
  });

  it('moves the lower of two that touch, in any order', () => {
    expect(spreadLabels([50, 40, 45], 30, 200)).toEqual([100, 40, 70]);
  });

  it('moves them up when they would leave the chart', () => {
    expect(spreadLabels([170, 165], 30, 200)).toEqual([170, 140]);
    expect(spreadLabels([-12], 30, 200)).toEqual([0]);
  });
});
