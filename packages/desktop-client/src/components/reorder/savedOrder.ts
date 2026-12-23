// An order a person dragged things into: a synced preference holding a JSON
// array of ids. It may name things that are gone or not shown, and miss ones
// that are new. Pure.

/** The saved ids. A broken value means none. */
export function parseOrder(value: string | undefined): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? [...new Set(parsed.filter(id => typeof id === 'string'))]
      : [];
  } catch {
    return [];
  }
}

/** In the saved order; what it does not name comes after, as it came. */
export function applyOrder<Item>(
  items: readonly Item[],
  idOf: (item: Item) => string,
  order: readonly string[],
): Item[] {
  const rank = new Map(order.map((id, index) => [id, index]));
  const rankOf = (item: Item) => rank.get(idOf(item)) ?? order.length;
  return [...items].sort((a, b) => rankOf(a) - rankOf(b));
}

/**
 * The saved order with `ids` in their new order. They take the places they
 * held before, so whatever is not among them (filtered out, or in another
 * account) stays where it was.
 */
export function mergeOrder(
  order: readonly string[],
  ids: readonly string[],
): string[] {
  const unique = [...new Set(ids)];
  const moved = new Set(unique);
  const known = new Set(order);
  const held = unique.filter(id => known.has(id)).length;
  const next = unique.values();
  const merged = order.map(id =>
    moved.has(id) ? (next.next().value ?? id) : id,
  );
  return [...merged, ...unique.slice(held)];
}

/** `ids` with one of them put at `index`, counted before it is taken out. */
export function moveTo(
  ids: readonly string[],
  id: string,
  index: number,
): string[] {
  const from = ids.indexOf(id);
  if (from === -1) return [...ids];
  const rest = ids.filter(entry => entry !== id);
  rest.splice(index > from ? index - 1 : index, 0, id);
  return rest;
}
