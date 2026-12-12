import { backupsToKeep, backupTime } from './retention';
import { backupName } from './service';

function at(iso: string) {
  return backupName(new Date(iso));
}

// One backup a day at 03:00 UTC through 2026, ending Saturday 12 December.
function dailyThrough2026() {
  const names: string[] = [];
  for (
    let day = Date.UTC(2026, 0, 1, 3);
    day <= Date.UTC(2026, 11, 12, 3);
    day += 24 * 60 * 60 * 1000
  ) {
    names.push(backupName(new Date(day)));
  }
  return names;
}

describe('backup retention', () => {
  it('keeps the newest of each of 7 days, 4 ISO weeks and 12 months', () => {
    const earlierToday = at('2026-12-12T01:00:00.000Z');
    const names = [...dailyThrough2026(), earlierToday];
    expect([...backupsToKeep(names)].sort()).toEqual(
      [
        // 7 days: 6–12 December; 12 December's newest is the 03:00 one.
        '2026-12-12',
        '2026-12-11',
        '2026-12-10',
        '2026-12-09',
        '2026-12-08',
        '2026-12-07',
        '2026-12-06',
        // 4 ISO weeks end on Sundays: the 12th and the 6th above, then:
        '2026-11-29',
        '2026-11-22',
        // 12 months, each month's last day (December's is the 12th):
        '2026-11-30',
        '2026-10-31',
        '2026-09-30',
        '2026-08-31',
        '2026-07-31',
        '2026-06-30',
        '2026-05-31',
        '2026-04-30',
        '2026-03-31',
        '2026-02-28',
        '2026-01-31',
      ]
        .map(day => at(`${day}T03:00:00.000Z`))
        .sort(),
    );
  });

  it('counts weeks as ISO weeks across a new year', () => {
    // Thursday 31 Dec 2026 and Friday 1 Jan 2027 share week 2026-W53;
    // Monday 4 Jan 2027 starts 2027-W01.
    const thursday = at('2026-12-31T03:00:00.000Z');
    const friday = at('2027-01-01T03:00:00.000Z');
    const monday = at('2027-01-04T03:00:00.000Z');
    const weeksOnly = { daily: 0, weekly: 2, monthly: 0 };
    expect(backupsToKeep([thursday, friday], weeksOnly)).toEqual(
      new Set([friday]),
    );
    expect(backupsToKeep([thursday, friday, monday], weeksOnly)).toEqual(
      new Set([friday, monday]),
    );
  });

  it('keeps the last backups of a server that was off for months', () => {
    // Nothing since March: the most recent backups are still kept.
    const march = [1, 2, 3, 4, 5, 6, 7, 8].map(day =>
      at(`2026-03-0${day}T03:00:00.000Z`),
    );
    const keep = backupsToKeep(march, { daily: 7, weekly: 0, monthly: 0 });
    expect([...keep].sort()).toEqual(march.slice(1));
  });

  it('never keeps, and so never offers to delete, a file that is not a backup', () => {
    const ours = at('2026-12-12T03:00:00.000Z');
    const foreign = [
      'notes.txt',
      `${ours}.sha256`,
      'big-money-20261212T030000Z.tar.gz',
      'big-money-latest.tar.gz.age',
    ];
    expect(backupsToKeep([ours, ...foreign])).toEqual(new Set([ours]));
  });

  it('reads the time from names with and without milliseconds', () => {
    expect(
      backupTime('big-money-20261212T030000Z.tar.gz.age')?.toISOString(),
    ).toBe('2026-12-12T03:00:00.000Z');
    expect(
      backupTime('big-money-20261212T030000123Z.tar.gz.age')?.toISOString(),
    ).toBe('2026-12-12T03:00:00.123Z');
    expect(backupTime('big-money-20261340T030000Z.tar.gz.age')).toBeNull();
  });
});
