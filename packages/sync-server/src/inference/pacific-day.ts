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
