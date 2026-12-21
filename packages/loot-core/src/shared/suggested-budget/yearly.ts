/** A year after a date; February 29 becomes the 28th. */
export function aYearAfter(date: string) {
  const next = `${Number(date.slice(0, 4)) + 1}${date.slice(4)}`;
  return next.endsWith('-02-29') ? next.replace(/-29$/, '-28') : next;
}
