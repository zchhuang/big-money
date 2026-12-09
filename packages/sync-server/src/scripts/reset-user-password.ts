// Sets a new password for one account, for the person who runs the server.
// Usage: yarn workspace @actual-app/sync-server reset-user-password <email>
import { MIN_PASSWORD_LENGTH } from '#auth/models';
import { resetPassword } from '#auth/service';
import { promptPassword } from '#util/prompt';

const email = process.argv[2];
if (!email) {
  console.log('Usage: reset-user-password <email>');
  process.exit(1);
}

console.log(
  `Choose a new password for ${email} (at least ${MIN_PASSWORD_LENGTH} characters).`,
);
const password = await promptPassword();
const result = await resetPassword(email, password);

if ('error' in result) {
  const messages: Record<string, string> = {
    'account-not-found': 'No enabled account uses that email.',
    'invalid-password': `The password must be ${MIN_PASSWORD_LENGTH} to 1024 characters.`,
  };
  console.log(messages[result.error] ?? `Could not reset: ${result.error}`);
  process.exit(1);
}

console.log(
  'Password changed. Every device signed in to that account is now signed out.',
);
