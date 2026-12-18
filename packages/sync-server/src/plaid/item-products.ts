// What an Item was initialized with, read from its stored Plaid metadata.
// Shared by the refresh connector and the manual product routes, so neither
// calls a product the Item only consented to (that call would start billing).

/** The Item's products, or null when its metadata has none recorded. */
export function itemProducts(metadata: unknown): Set<string> | null {
  if (typeof metadata !== 'object' || metadata === null) return null;
  const found = new Set<string>();
  let recorded = false;
  // `products` and `billed_products` are what the Item was initialized
  // with. A product that is only consented would be billed when first used.
  const fields: unknown[] = [
    'products' in metadata ? metadata.products : undefined,
    'billed_products' in metadata ? metadata.billed_products : undefined,
  ];
  for (const value of fields) {
    if (Array.isArray(value)) {
      recorded = true;
      for (const product of value) {
        if (typeof product === 'string') found.add(product);
      }
    }
  }
  return recorded ? found : null;
}

/**
 * Whether the person allowed this product in Plaid's sign-in
 * (`consented_products`), so its first read needs nothing more from them.
 */
export function isConsented(metadata: unknown, product: string): boolean {
  if (typeof metadata !== 'object' || metadata === null) return false;
  const consented =
    'consented_products' in metadata ? metadata.consented_products : undefined;
  return Array.isArray(consented) && consented.includes(product);
}
