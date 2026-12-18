import type { MoneyOwedEntity } from '#types/models';

/** How a person who has used Venmo pays back, until told otherwise. */
export const DEFAULT_REPAYMENT_METHOD = 'Venmo';

/** What is still owed, in cents: never below 0. */
export function owedLeft(record: Pick<MoneyOwedEntity, 'amount' | 'repaid'>) {
  return Math.max(0, record.amount - record.repaid);
}

export function isPaidBack(
  record: Pick<MoneyOwedEntity, 'amount' | 'repaid'>,
): boolean {
  return owedLeft(record) === 0;
}

/** The ids of the transactions with money still owed on them. */
export function outstandingIds(
  records: ReadonlyArray<Pick<MoneyOwedEntity, 'id' | 'amount' | 'repaid'>>,
): string[] {
  return records.filter(record => !isPaidBack(record)).map(({ id }) => id);
}

export type PersonOwing<Record> = {
  person: string;
  /** Still owed across their records, in cents. */
  left: number;
  records: Record[];
};

/**
 * The records still owed, by person: whoever owes the most first, and their
 * oldest record first. A name matches whatever its case or spacing.
 */
export function groupByPerson<
  Record extends Pick<MoneyOwedEntity, 'person' | 'amount' | 'repaid'> & {
    date: string;
  },
>(records: readonly Record[]): Array<PersonOwing<Record>> {
  const people = new Map<string, PersonOwing<Record>>();
  for (const record of records) {
    if (isPaidBack(record)) continue;
    const key = personKey(record.person);
    const entry = people.get(key) ?? {
      person: record.person.trim(),
      left: 0,
      records: [],
    };
    entry.left += owedLeft(record);
    entry.records.push(record);
    people.set(key, entry);
  }
  return [...people.values()]
    .map(entry => ({
      ...entry,
      records: [...entry.records].sort((a, b) => a.date.localeCompare(b.date)),
    }))
    .sort((a, b) => b.left - a.left || a.person.localeCompare(b.person));
}

/** A person's name as compared: case and spacing ignored. */
export function personKey(person: string): string {
  return person.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Each name once, as most recently written, for picking. */
export function knownPeople(
  records: ReadonlyArray<Pick<MoneyOwedEntity, 'person'>>,
): string[] {
  const people = new Map<string, string>();
  for (const { person } of records) {
    const name = person.trim();
    if (name) people.set(personKey(name), name);
  }
  return [...people.values()].sort((a, b) => a.localeCompare(b));
}
