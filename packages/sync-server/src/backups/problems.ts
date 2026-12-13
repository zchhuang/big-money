// What went wrong with a backup, in a closed set of codes with one fixed
// phrase each. The job log and the `backup.attention` alert use these, never
// a path, a host name or a library's text: an alert may reach a lock screen.

export const BACKUP_PROBLEMS = [
  'key',
  'folder',
  'space',
  'access',
  'offsite',
  'offsite-skipped',
  'other',
] as const;

export type BackupProblem = (typeof BACKUP_PROBLEMS)[number];

const PHRASES: Record<BackupProblem, string> = {
  key: 'The backup key is missing or not valid.',
  folder: 'No backup folder is set.',
  space: 'The backup folder is full.',
  access: "The server can't write to the backup folder.",
  offsite:
    'The off-site copy could not be uploaded; the local backups are fine.',
  'offsite-skipped':
    'Some backups could not be uploaded off-site; the others are there.',
  other: 'The backup could not be made.',
};

const ACCESS_ERRNOS = new Set([
  'EACCES',
  'EPERM',
  'EROFS',
  'ENOTDIR',
  'ENOENT',
]);
const SPACE_ERRNOS = new Set(['ENOSPC', 'EDQUOT']);

/** The problem behind a `backups.run` job error code (`backup.ENOSPC`, …). */
export function backupProblem(jobErrorCode: string | null): BackupProblem {
  const code = jobErrorCode?.startsWith('backup.')
    ? jobErrorCode.slice('backup.'.length)
    : '';
  if (code === 'no-recipients' || code === 'invalid-recipient') return 'key';
  if (code === 'no-directory') return 'folder';
  if (code.startsWith('offsite-')) return 'offsite';
  if (SPACE_ERRNOS.has(code)) return 'space';
  if (ACCESS_ERRNOS.has(code)) return 'access';
  return 'other';
}

export function isBackupProblem(value: unknown): value is BackupProblem {
  return (BACKUP_PROBLEMS as readonly unknown[]).includes(value);
}

export function backupProblemPhrase(problem: BackupProblem): string {
  return PHRASES[problem];
}
