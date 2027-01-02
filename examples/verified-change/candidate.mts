// A deliberately incomplete proposal for the exercise. Never loaded by the app.
export function shouldCheck(
  months: ReadonlyArray<{ month: string; budgeted: number }>,
  selected: string,
): boolean {
  return (
    months.some(entry => entry.month === selected) &&
    months.some(entry => entry.budgeted > 0)
  );
}
