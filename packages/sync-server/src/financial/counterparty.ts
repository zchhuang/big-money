import type { Counterparty } from './models';

/**
 * A source's counterparty, named the same way by every adapter: the name
 * trimmed with its runs of spaces collapsed, and none for a blank name, so a
 * row the source names nobody on is still kept. Pure.
 */
export function counterpartyOf(
  name: string | null | undefined,
  kind: Counterparty['kind'],
  entityId?: string | null,
): Counterparty | undefined {
  const clean = name?.replace(/\s+/g, ' ').trim();
  if (!clean) return undefined;
  return { name: clean, kind, ...(entityId ? { entityId } : {}) };
}
