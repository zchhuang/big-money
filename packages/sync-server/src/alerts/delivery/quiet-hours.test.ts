import { describe, expect, it } from 'vitest';

import { sendableAt } from './quiet-hours';

// Quiet hours on the person's wall clock, across both daylight-saving
// changes. America/Chicago: CST is UTC-6, CDT UTC-5.
const night = { start: '22:00', end: '07:00' };
const chicago = 'America/Chicago';

describe('sendableAt', () => {
  it.each([
    [
      'an ordinary night',
      '2026-12-13T04:30:00Z', // 22:30 CST
      '2026-12-13T13:00:00Z', // 07:00 CST
    ],
    [
      'the night clocks spring forward',
      '2027-03-14T04:30:00Z', // 22:30 CST, 13 March
      '2027-03-14T12:00:00Z', // 07:00 CDT, 14 March
    ],
    [
      'the night clocks fall back',
      '2027-11-07T03:30:00Z', // 22:30 CDT, 6 November
      '2027-11-07T13:00:00Z', // 07:00 CST, 7 November
    ],
    [
      'after midnight, before the end',
      '2027-03-14T09:15:00Z', // 04:15 CDT
      '2027-03-14T12:00:00Z',
    ],
  ])('ends %s at 07:00 local', (_name, now, end) => {
    expect(
      new Date(sendableAt(Date.parse(now), night, chicago)).toISOString(),
    ).toBe(new Date(end).toISOString());
  });

  it('sends at once outside quiet hours, or with none', () => {
    const noon = Date.parse('2027-03-14T17:00:00Z');
    expect(sendableAt(noon, night, chicago)).toBe(noon);
    const late = Date.parse('2027-03-14T04:30:00Z');
    expect(sendableAt(late, null, chicago)).toBe(late);
  });

  it('keeps a window that does not cross midnight', () => {
    const lunch = { start: '12:00', end: '13:30' };
    expect(
      new Date(
        sendableAt(Date.parse('2027-03-14T17:10:00Z'), lunch, chicago),
      ).toISOString(),
    ).toBe('2027-03-14T18:30:00.000Z');
  });
});
