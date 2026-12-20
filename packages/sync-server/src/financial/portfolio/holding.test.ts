import { describe, expect, it } from 'vitest';

import { holdingCloses } from './holding';
import type { DailyClose } from './models';

describe('holdingCloses', () => {
  it('lists more than a year of trading days, the newest first', () => {
    // 300 weekdays of closes, oldest first, as the store keeps them.
    const kept: DailyClose[] = [];
    for (let time = Date.UTC(2025, 9, 1); kept.length < 300;) {
      const day = new Date(time).toISOString().slice(0, 10);
      const weekday = new Date(time).getUTCDay();
      if (weekday !== 0 && weekday !== 6) {
        kept.push({
          securityId: 'security-1',
          day,
          price: { code: 'CAD', units: String(10000 + kept.length), scale: 2 },
        });
      }
      time += 86_400_000;
    }
    const closes = holdingCloses(
      new Map([['security-1', kept]]),
      id => id === 'security-1',
      new Map(),
    );
    expect(closes).toHaveLength(300);
    expect(closes[0]).toEqual({ day: kept[299].day, price: kept[299].price });
    expect(closes.at(-1)?.day).toBe(kept[0].day);
  });
});
