const format = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * The date (YYYY-MM-DD) in Pacific time, where Google's daily limits reset at
 * midnight. The app's own daily cap follows it, so both start over together.
 */
export function pacificDay(at: number): string {
  const parts = new Map(
    format.formatToParts(at).map(part => [part.type, part.value]),
  );
  return `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`;
}

/** When the Pacific day `at` falls in ends (epoch ms), to the second. */
export function nextPacificMidnight(at: number): number {
  const today = pacificDay(at);
  // A day is 23 to 25 hours long, so 25 hours on is always a later one.
  let same = Math.floor(at / 1000);
  let later = same + 25 * 3600;
  while (later - same > 1) {
    const middle = Math.floor((same + later) / 2);
    if (pacificDay(middle * 1000) === today) same = middle;
    else later = middle;
  }
  return later * 1000;
}
