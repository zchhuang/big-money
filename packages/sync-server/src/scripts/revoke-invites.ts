// Ends every unused invite, for the person who runs the server.
// Usage: yarn workspace @actual-app/sync-server revoke-invites
import { revokeInvites } from '#auth/service';

const count = revokeInvites();
console.log(
  count === 1 ? 'Revoked 1 unused invite.' : `Revoked ${count} unused invites.`,
);
