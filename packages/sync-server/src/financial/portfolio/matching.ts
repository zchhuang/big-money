import type { Security } from './models';

// One security held at several brokers (W5.1). Each connection names
// securities its own way, so the same fund at two brokers is stored as two
// securities. Pure.

// Only these are named by their ticker. A bond or an option often carries
// its issuer's, which every other bond of that issuer shares. Cash is joined
// by currency, by whoever shows it.
const NAMED_BY_TICKER = new Set([
  'cryptocurrency',
  'equity',
  'etf',
  'mutual fund',
]);

export type SecurityOrigins = {
  /** The connection each security came from. */
  connections: ReadonlyMap<string, string>;
  /** The currency of each security's latest kept close. */
  currencies: ReadonlyMap<string, string>;
};

/**
 * Each security's holding ID: the ID of the first stored security it is the
 * same as. The same FIGI is the same security. So is the same ticker, type
 * and currency at different connections, when only one reading is possible:
 * the ones that share it must not carry two FIGIs, and no connection may
 * name two of them, since a source that lists two securities means two.
 *
 * Worked out on each read, so an ID can change when a source reports a
 * security differently: never store one. `securities` are in the order they
 * were stored.
 */
export function matchHoldings(
  securities: readonly Security[],
  { connections, currencies }: SecurityOrigins,
): ReadonlyMap<string, string> {
  type Group = { members: Security[]; order: number };
  const groupOf = new Map<string, Group>();
  const byFigi = new Map<string, Group>();
  const byTicker = new Map<string, Security[]>();
  securities.forEach((security, order) => {
    const known = security.figi ? byFigi.get(security.figi) : undefined;
    const group = known ?? { members: [], order };
    group.members.push(security);
    groupOf.set(security.id, group);
    if (security.figi) byFigi.set(security.figi, group);

    // A ticker without a currency can be two companies in two countries.
    const code = security.closePrice?.code ?? currencies.get(security.id);
    if (security.ticker && code && NAMED_BY_TICKER.has(security.type)) {
      const key = JSON.stringify([
        security.ticker.toUpperCase(),
        security.type,
        code,
      ]);
      byTicker.set(key, [...(byTicker.get(key) ?? []), security]);
    }
  });

  for (const sharing of byTicker.values()) {
    const groups = [
      ...new Set(
        sharing.flatMap(({ id }) => {
          const group = groupOf.get(id);
          return group ? [group] : [];
        }),
      ),
    ];
    const figis = new Set(
      groups.flatMap(({ members }) =>
        members.flatMap(({ figi }) => (figi ? [figi] : [])),
      ),
    );
    const origins = groups.flatMap(({ members }) => [
      ...new Set(members.map(({ id }) => connections.get(id))),
    ]);
    const isAmbiguous =
      figis.size > 1 || new Set(origins).size < origins.length;
    if (groups.length < 2 || isAmbiguous) continue;
    const joined: Group = {
      members: groups.flatMap(({ members }) => members),
      order: Math.min(...groups.map(({ order }) => order)),
    };
    for (const { id } of joined.members) groupOf.set(id, joined);
  }
  return new Map(
    securities.map(({ id }) => {
      const group = groupOf.get(id);
      return [id, group ? securities[group.order].id : id];
    }),
  );
}
