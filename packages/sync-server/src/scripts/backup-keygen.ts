// Makes a new backup key pair (docs/big-money/BACKUP.md).
// Usage: yarn workspace @actual-app/sync-server backup:keygen <new-key-file>
import { writeBackupKey } from '#backups/keys';

const file = process.argv[2];
if (!file) {
  console.log('Usage: backup:keygen <new-key-file>');
  process.exit(1);
}

try {
  const recipient = await writeBackupKey(file);
  console.log(`Public key (set BACKUP_RECIPIENTS to this):\n${recipient}\n`);
  console.log(
    'The private key is in the file you named, readable only by you. Copy it into your password manager, print a copy for a safe place, then delete the file. Never put it on the server, in the repository, or in a chat.',
  );
} catch (error) {
  if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
    console.log('That file already exists. Name a new file.');
  } else {
    console.log('Could not write the key file.');
  }
  process.exit(1);
}
