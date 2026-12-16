import type { AccountCollection } from '#types/models';

/** How an account was last collected through one connection, if it was. */
export function collectionThrough(
  // Optional: a server from before collections were listed sends none.
  account: { collections?: AccountCollection[] },
  provider: string,
  connectionId: string,
): AccountCollection | null {
  return (
    (account.collections ?? []).find(
      entry =>
        entry.provider === provider && entry.connectionId === connectionId,
    ) ?? null
  );
}
