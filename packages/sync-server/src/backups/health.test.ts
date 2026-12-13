import { readBackupConfig } from './config';
import { BACKUP_NOTES, backupStatusHealth } from './health';
import { createOffsiteReport } from './offsite';
import { resolveBackupSetup } from './settings';

function setup(
  env: NodeJS.ProcessEnv,
  recipient: string | null = 'age1fixture',
) {
  return resolveBackupSetup(
    readBackupConfig(env),
    { enabled: true, recipient },
    '/data',
  );
}

describe('what /health says of backups', () => {
  it('says plainly when they are off or not set up', () => {
    expect(backupStatusHealth(null, null, null)).toEqual({
      state: 'off',
      note: BACKUP_NOTES.off,
    });
    expect(backupStatusHealth(setup({}, null), null, null)).toEqual({
      state: 'no-key',
      note: BACKUP_NOTES['no-key'],
    });
  });

  it('warns that backups on the same disk do not survive losing it', () => {
    expect(backupStatusHealth(setup({}), null, null)).toMatchObject({
      state: 'on',
      sameDiskOnly: true,
      note: BACKUP_NOTES.sameDisk,
    });
    for (const [env, offsite] of [
      [{ BACKUP_DIR: '/mnt/disk' }, false],
      [{}, true],
    ] as const) {
      const health = backupStatusHealth(
        setup(env),
        null,
        offsite ? createOffsiteReport() : null,
      );
      expect(health).toMatchObject({ state: 'on', sameDiskOnly: false });
      expect(health).not.toHaveProperty('note');
    }
  });
});
