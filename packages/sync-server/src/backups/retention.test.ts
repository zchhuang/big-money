import { backupsToKeep, backupTime, isPreUpgradeBackup } from './retention';
import { backupName } from './service';

function at(iso: string) {
  return backupName(new Date(iso));
}

function preUpgrade(iso: string, from = '1797330000000') {
  return backupName(new Date(iso), { from, to: '1797400000000' });
}

// The tests' "now": just after the last backup they make.
const NOW = new Date('2026-12-12T04:00:00.000Z');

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
    expect([...backupsToKeep(names, { now: NOW })].sort()).toEqual(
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
    const weeksOnly = {
      policy: { daily: 0, weekly: 2, monthly: 0 },
      now: new Date('2027-01-05T00:00:00.000Z'),
    };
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
    const keep = backupsToKeep(march, {
      policy: { daily: 7, weekly: 0, monthly: 0 },
      now: NOW,
    });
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
    expect(backupsToKeep([ours, ...foreign], { now: NOW })).toEqual(
      new Set([ours]),
    );
  });

  it('counts months, and the last month of a year, by their UTC calendar', () => {
    // 23:30 UTC on 31 December and 00:30 UTC on 1 January are different
    // months and years, whatever the server's local time says.
    const lastOfYear = at('2026-12-31T23:30:00.000Z');
    const firstOfYear = at('2027-01-01T00:30:00.000Z');
    const earlierDecember = at('2026-12-15T03:00:00.000Z');
    const monthsOnly = {
      policy: { daily: 0, weekly: 0, monthly: 2 },
      now: new Date('2027-01-02T00:00:00.000Z'),
    };
    expect(
      backupsToKeep([earlierDecember, lastOfYear, firstOfYear], monthsOnly),
    ).toEqual(new Set([lastOfYear, firstOfYear]));
    // A third month back drops out of a two-month policy.
    const november = at('2026-11-30T03:00:00.000Z');
    expect(
      backupsToKeep([november, lastOfYear, firstOfYear], monthsOnly),
    ).toEqual(new Set([lastOfYear, firstOfYear]));
  });

  it('keeps the newest 3 pre-upgrade backups apart from the daily ones', () => {
    // An upgrade at 00:30 UTC, then the 03:00 run the same day: the daily
    // slot goes to 03:00, and the pre-upgrade backup stays anyway.
    const upgrade = preUpgrade('2026-12-12T00:30:00.000Z');
    const scheduled = at('2026-12-12T03:00:00.000Z');
    expect(isPreUpgradeBackup(upgrade)).toBe(true);
    expect(isPreUpgradeBackup(scheduled)).toBe(false);
    expect(backupsToKeep([upgrade, scheduled], { now: NOW })).toEqual(
      new Set([upgrade, scheduled]),
    );
    // Four upgrades: the oldest goes; the others never take a daily slot.
    const upgrades = [
      preUpgrade('2026-09-01T00:30:00.000Z', '1'),
      preUpgrade('2026-10-01T00:30:00.000Z', '2'),
      preUpgrade('2026-11-01T00:30:00.000Z', '3'),
      upgrade,
    ];
    const daysOnly = { policy: { daily: 1, weekly: 0, monthly: 0 }, now: NOW };
    expect(backupsToKeep([...upgrades, scheduled], daysOnly)).toEqual(
      new Set([...upgrades.slice(1), scheduled]),
    );
  });

  it('gives a future-dated name no slot, and never deletes it', () => {
    // A clock a year ahead wrote this one. Today's backup keeps the day.
    const future = at('2027-12-12T03:00:00.000Z');
    const today = at('2026-12-12T03:00:00.000Z');
    const yesterday = at('2026-12-11T03:00:00.000Z');
    const oneDay = { policy: { daily: 1, weekly: 0, monthly: 0 }, now: NOW };
    expect(backupsToKeep([future, today, yesterday], oneDay)).toEqual(
      new Set([future, today]),
    );
    // Within the margin (a few hours fast) it is an ordinary backup.
    const fast = at('2026-12-12T09:00:00.000Z');
    expect(backupsToKeep([fast, today], oneDay)).toEqual(new Set([fast]));
  });

  it('always keeps the backup just written', () => {
    // Its name says yesterday (a clock that jumped back), and the policy
    // has room for one day, already taken by a newer name.
    const justWritten = at('2026-12-11T03:00:00.000Z');
    const newer = at('2026-12-12T03:00:00.000Z');
    expect(
      backupsToKeep([justWritten, newer], {
        policy: { daily: 1, weekly: 0, monthly: 0 },
        now: NOW,
        justWritten,
      }),
    ).toEqual(new Set([justWritten, newer]));
  });

  it('reads the time from names with and without milliseconds', () => {
    expect(
      backupTime('big-money-20261212T030000Z.tar.gz.age')?.toISOString(),
    ).toBe('2026-12-12T03:00:00.000Z');
    expect(
      backupTime('big-money-20261212T030000123Z.tar.gz.age')?.toISOString(),
    ).toBe('2026-12-12T03:00:00.123Z');
    expect(backupTime('big-money-20261340T030000Z.tar.gz.age')).toBeNull();
    expect(
      backupTime(
        'big-money-20261212T003000Z-pre-upgrade-1797330000000-1797400000000.tar.gz.age',
      )?.toISOString(),
    ).toBe('2026-12-12T00:30:00.000Z');
    expect(
      backupTime('big-money-20261212T003000Z-pre-upgrade-x-y.tar.gz.age'),
    ).toBeNull();
  });
});
