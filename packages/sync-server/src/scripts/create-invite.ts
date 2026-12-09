// Creates a single-use invite to sign up, for the person who runs the server.
// Usage: yarn workspace @actual-app/sync-server create-invite [days]
import { INVITE_TTL_SECONDS, MAX_INVITE_TTL_SECONDS } from '#auth/models';
import { createInvite } from '#auth/service';

const DAY = 24 * 60 * 60;
const daysArg = process.argv[2];
const days = daysArg === undefined ? INVITE_TTL_SECONDS / DAY : Number(daysArg);
if (
  !Number.isInteger(days) ||
  days < 1 ||
  days * DAY > MAX_INVITE_TTL_SECONDS
) {
  console.log(
    `Usage: create-invite [days], where days is 1 to ${MAX_INVITE_TTL_SECONDS / DAY}.`,
  );
  process.exit(1);
}

const invite = createInvite({ ttlSeconds: days * DAY });
console.log(
  `Invite code (works once, until ${new Date(invite.expiresAt * 1000).toISOString()}):`,
);
console.log(invite.token);
console.log('Give it to one person. They enter it on Sign up.');
